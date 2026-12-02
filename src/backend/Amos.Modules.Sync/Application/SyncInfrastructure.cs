using System.Collections.Concurrent;
using System.Data;
using System.Data.Common;
using System.Text.Json;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Sync.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace Amos.Modules.Sync.Application;

/// <summary>Lazily builds the <see cref="SyncModel"/> from the (shared) EF model.</summary>
public sealed class SyncModelAccessor
{
    private SyncModel? _model;
    public SyncModel Get(DbContext db) => _model ??= new SyncModel(db.Model);
}

internal static class SyncSql
{
    public static DbCommand Command(AmosDbContext db, string sql)
    {
        var cmd = db.Database.GetDbConnection().CreateCommand();
        cmd.CommandText = sql;
        cmd.Transaction = db.Database.CurrentTransaction?.GetDbTransaction();
        return cmd;
    }

    public static void AddParameter(this DbCommand cmd, string name, object? value)
    {
        var p = cmd.CreateParameter();
        p.ParameterName = name;
        p.Value = value ?? DBNull.Value;
        cmd.Parameters.Add(p);
    }

    /// <summary>
    /// Reserves <paramref name="count"/> sequence numbers and returns the last one. Must run inside the capturing
    /// transaction: the counter row stays locked until commit, so sequence order equals commit order (no reader can
    /// see sequence n+1 committed before n).
    /// </summary>
    public static async Task<long> ReserveSequencesAsync(AmosDbContext db, int count, CancellationToken ct)
    {
        if (db.Database.CurrentTransaction is null) throw new InvalidOperationException("Sequence reservation requires a transaction");
        await using var cmd = Command(db, "UPDATE [sync].[Counters] WITH (ROWLOCK) SET [Value] = [Value] + @n OUTPUT inserted.[Value] WHERE [Id] = 1");
        cmd.AddParameter("@n", (long)count);
        return (long)(await cmd.ExecuteScalarAsync(ct) ?? throw new InvalidOperationException("sync.Counters row missing"));
    }

    public static async Task<long> CurrentSequenceAsync(AmosDbContext db, CancellationToken ct) =>
        await db.Set<SyncCounter>().AsNoTracking().Where(c => c.Id == 1).Select(c => c.Value).FirstAsync(ct);
}

/// <summary>
/// Resolves the tournament (write-lease scope) and match (realtime scope) of a replicated row by following its
/// parent references (Season, Stage, Match, Game, Attempt…). Parents never move between tournaments, so results are cached.
/// </summary>
public sealed class ScopeResolver(SyncModelAccessor models)
{
    private static readonly (string Property, string Parent)[] Parents =
    [
        ("SeasonId", "Season"), ("StageId", "Stage"), ("GroupId", "Group"), ("TableId", "StandingsTable"),
        ("ViolationId", "Violation"), ("MatchId", "Match"), ("GameId", "Game"), ("AttemptId", "GameAttempt"),
        ("WindowId", "ConfirmationWindow"), ("NotificationId", "Notification"),
    ];

    private static readonly HashSet<string> MatchBearing = ["MatchId", "GameId", "AttemptId", "WindowId", "NotificationId"];

    private readonly ConcurrentDictionary<(string Type, Guid Id), (Guid? Tournament, Guid? Match)> _cache = new();

    public async Task<(Guid? Tournament, Guid? Match)> ResolveAsync(AmosDbContext db, SyncTypeInfo info, Func<string, object?> value, CancellationToken ct)
    {
        Guid? tournament = null, match = null;
        if (info.ClrName == "Tournament") tournament = value("Id") as Guid?;
        if (info.ClrName == "Match") match = value("Id") as Guid?;
        if (Has(info, "TournamentId")) tournament ??= value("TournamentId") as Guid?;
        if (Has(info, "MatchId")) match ??= value("MatchId") as Guid?;

        var model = models.Get(db);
        foreach (var (property, parent) in Parents)
        {
            if (tournament is not null && (match is not null || !MatchBearing.Contains(property))) continue;
            if (!Has(info, property) || value(property) is not Guid id) continue;
            if (model.FindByClrName(parent) is not { } parentInfo) continue;
            var (pt, pm) = await ResolveParentAsync(db, parentInfo, id, ct);
            tournament ??= pt;
            match ??= pm;
        }
        return (tournament, match);
    }

    /// <summary>Payload-based variant (incoming changes): GUID values are read from the JSON payload.</summary>
    public Task<(Guid? Tournament, Guid? Match)> ResolveAsync(AmosDbContext db, SyncTypeInfo info, string? payload, CancellationToken ct)
    {
        if (payload is null) return Task.FromResult<(Guid?, Guid?)>((null, null));
        var values = JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(payload, SyncModel.Json)!;
        return ResolveAsync(db, info, name =>
            values.TryGetValue(name, out var v) && v.ValueKind == JsonValueKind.String && Guid.TryParse(v.GetString(), out var g) ? g : null, ct);
    }

    private async Task<(Guid?, Guid?)> ResolveParentAsync(AmosDbContext db, SyncTypeInfo parent, Guid id, CancellationToken ct)
    {
        if (_cache.TryGetValue((parent.Name, id), out var cached)) return cached;

        var tracked = db.ChangeTracker.Entries()
            .FirstOrDefault(e => e.Metadata == parent.EntityType && e.Metadata.FindProperty("Id") is not null && e.Property("Id").CurrentValue is Guid g && g == id);
        Func<string, object?> getter;
        if (tracked is not null)
        {
            getter = name => tracked.Metadata.FindProperty(name) is null ? null : tracked.Property(name).CurrentValue;
        }
        else
        {
            var row = await ReadScopeColumnsAsync(db, parent, id, ct);
            if (row is null) return (null, null);
            getter = name => row.GetValueOrDefault(name);
        }

        var result = await ResolveAsync(db, parent, getter, ct);
        _cache[(parent.Name, id)] = result;
        return result;
    }

    private static async Task<Dictionary<string, object?>?> ReadScopeColumnsAsync(AmosDbContext db, SyncTypeInfo info, Guid id, CancellationToken ct)
    {
        var et = info.EntityType;
        var idProperty = et.FindProperty("Id");
        if (idProperty is null) return null;
        var names = new[] { "TournamentId", "MatchId" }.Concat(Parents.Select(p => p.Property)).Where(n => et.FindProperty(n) is not null).Distinct().ToList();
        if (names.Count == 0) return [];
        var columns = string.Join(", ", names.Select(n => $"[{et.FindProperty(n)!.GetColumnName()}] AS [{n}]"));
        var sql = $"SELECT {columns} FROM [{et.GetSchema() ?? "dbo"}].[{et.GetTableName()}] WHERE [{idProperty.GetColumnName()}] = @id";
        var opened = false;
        if (db.Database.GetDbConnection().State != ConnectionState.Open)
        {
            await db.Database.OpenConnectionAsync(ct);
            opened = true;
        }
        try
        {
            await using var cmd = SyncSql.Command(db, sql);
            cmd.AddParameter("@id", id);
            await using var reader = await cmd.ExecuteReaderAsync(ct);
            if (!await reader.ReadAsync(ct)) return null;
            var row = new Dictionary<string, object?>();
            foreach (var n in names)
            {
                var v = reader[n];
                row[n] = v is DBNull ? null : v;
            }
            return row;
        }
        finally
        {
            if (opened) await db.Database.CloseConnectionAsync();
        }
    }

    private static bool Has(SyncTypeInfo info, string property) => info.EntityType.FindProperty(property) is not null;
}

/// <summary>
/// In-memory view of tournament write leases (OQ-SYNC-02), used by the change capture to enforce:
/// Cloud never writes a checked-out tournament; a Local Server writes only the tournaments it holds.
/// </summary>
public sealed class LeaseRegistry(IClock clock)
{
    private static readonly TimeSpan Ttl = TimeSpan.FromSeconds(10);
    private volatile IReadOnlyDictionary<Guid, Guid> _owners = new Dictionary<Guid, Guid>();
    private DateTime _loadedAt = DateTime.MinValue;
    private readonly SemaphoreSlim _lock = new(1, 1);

    public async Task<IReadOnlyDictionary<Guid, Guid>> GetAsync(AmosDbContext db, CancellationToken ct)
    {
        if (clock.UtcNow - _loadedAt < Ttl) return _owners;
        await _lock.WaitAsync(ct);
        try
        {
            if (clock.UtcNow - _loadedAt < Ttl) return _owners;
            _owners = await db.Set<SyncLease>().AsNoTracking().ToDictionaryAsync(l => l.TournamentId, l => l.OwnerNodeId, ct);
            _loadedAt = clock.UtcNow;
            return _owners;
        }
        finally
        {
            _lock.Release();
        }
    }

    public void Invalidate() => _loadedAt = DateTime.MinValue;
}

/// <summary>Per-DbContext switches used by the replication engine.</summary>
public sealed class SyncCaptureScope
{
    /// <summary>True while applying replicated changes: tracked changes are written as received (not captured again, no lease check).</summary>
    public bool Suppressed { get; set; }

    public IDisposable Suppress(AmosDbContext db)
    {
        var previousSuppressed = Suppressed;
        var previousPreserve = db.PreserveAuditTimestamps;
        Suppressed = true;
        db.PreserveAuditTimestamps = true;
        return new Restore(() =>
        {
            Suppressed = previousSuppressed;
            db.PreserveAuditTimestamps = previousPreserve;
        });
    }

    private sealed class Restore(Action action) : IDisposable
    {
        public void Dispose() => action();
    }
}
