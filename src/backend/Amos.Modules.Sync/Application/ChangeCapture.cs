using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Sync.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.Options;

namespace Amos.Modules.Sync.Application;

/// <summary>A change to record in this server's sync outbox.</summary>
public sealed record RecordedChange(
    SyncTypeInfo Info, string Key, SyncOperation Operation, string? Payload, Guid? TournamentId, Guid? MatchId,
    bool OverrideBase = false, SyncVersion? Base = null);

/// <summary>Writes outbox rows and entity versions for changes made on this server (origin = this node).</summary>
public static class ChangeRecorder
{
    public static async Task RecordAsync(AmosDbContext db, IReadOnlyList<RecordedChange> changes, Guid origin, DateTime now,
        ICollection<object>? added, CancellationToken ct)
    {
        if (changes.Count == 0) return;
        var last = await SyncSql.ReserveSequencesAsync(db, changes.Count, ct);
        var first = last - changes.Count + 1;
        var versions = await LoadVersionsAsync(db, changes.Select(c => (c.Info.Name, c.Key)), ct);

        for (var i = 0; i < changes.Count; i++)
        {
            var c = changes[i];
            var sequence = first + i;
            versions.TryGetValue((c.Info.Name, c.Key), out var existing);
            var @base = c.OverrideBase ? c.Base : existing?.Version;
            var item = new SyncOutboxItem
            {
                Sequence = sequence,
                OriginNodeId = origin,
                OriginSequence = sequence,
                BaseOriginNodeId = @base?.Origin,
                BaseSequence = @base?.Sequence,
                EntityType = c.Info.Name,
                EntityKey = c.Key,
                Operation = c.Operation,
                Payload = c.Payload,
                TournamentId = c.TournamentId,
                MatchId = c.MatchId,
                OccurredAt = now,
            };
            db.Add(item);
            added?.Add(item);
            SetVersion(db, versions, c.Info.Name, c.Key, new SyncVersion(origin, sequence), now, added);
        }
    }

    public static async Task<Dictionary<(string, string), SyncEntityVersion>> LoadVersionsAsync(AmosDbContext db,
        IEnumerable<(string Type, string Key)> keys, CancellationToken ct)
    {
        var result = new Dictionary<(string, string), SyncEntityVersion>();
        foreach (var group in keys.Distinct().GroupBy(k => k.Type))
        {
            var typeKeys = group.Select(k => k.Key).ToList();
            foreach (var chunk in typeKeys.Chunk(500))
            {
                var rows = await db.Set<SyncEntityVersion>().Where(v => v.EntityType == group.Key && chunk.Contains(v.EntityKey)).ToListAsync(ct);
                foreach (var r in rows) result[(r.EntityType, r.EntityKey)] = r;
            }
        }
        return result;
    }

    public static void SetVersion(AmosDbContext db, Dictionary<(string, string), SyncEntityVersion> versions, string type, string key,
        SyncVersion version, DateTime now, ICollection<object>? added = null)
    {
        if (versions.TryGetValue((type, key), out var existing))
        {
            existing.OriginNodeId = version.Origin;
            existing.OriginSequence = version.Sequence;
            existing.UpdatedAt = now;
            added?.Add(existing);
            return;
        }
        var row = new SyncEntityVersion { EntityType = type, EntityKey = key, OriginNodeId = version.Origin, OriginSequence = version.Sequence, UpdatedAt = now };
        db.Add(row);
        versions[(type, key)] = row;
        added?.Add(row);
    }
}

/// <summary>
/// Change capture (§41.2 Outbox): every SaveChanges that touches replicated rows also writes, in the same
/// transaction, one ordered outbox row per changed row and the row's new version. Also enforces tournament write
/// leases: Cloud cannot change a checked-out tournament, a Local Server can only change the tournaments it holds.
/// </summary>
public sealed class SyncChangeCapture(
    IOptions<SyncOptions> options,
    SyncModelAccessor models,
    ScopeResolver resolver,
    LeaseRegistry leases,
    SyncCaptureScope scope,
    IClock clock) : SaveChangesInterceptor
{
    private IDbContextTransaction? _ownTransaction;
    private readonly List<object> _added = [];

    public override InterceptionResult<int> SavingChanges(DbContextEventData eventData, InterceptionResult<int> result)
    {
        if (options.Value.Enabled && !scope.Suppressed)
            throw new InvalidOperationException("Synchronous SaveChanges is not supported while synchronization is enabled; use SaveChangesAsync");
        return result;
    }

    public override async ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData, InterceptionResult<int> result,
        CancellationToken cancellationToken = default)
    {
        var o = options.Value;
        if (!o.Enabled || scope.Suppressed || eventData.Context is not AmosDbContext db) return result;

        db.ChangeTracker.DetectChanges();
        var model = models.Get(db);
        var changes = Collect(db, model);
        if (changes.Count == 0) return result;

        if (db.Database.CurrentTransaction is null) _ownTransaction = await db.Database.BeginTransactionAsync(cancellationToken);
        try
        {
            var owners = await leases.GetAsync(db, cancellationToken);
            var recorded = new List<RecordedChange>(changes.Count);
            foreach (var (info, entry, operation) in changes)
            {
                var (tournament, match) = await resolver.ResolveAsync(db, info,
                    name => entry.Metadata.FindProperty(name) is null ? null : entry.Property(name).CurrentValue, cancellationToken);
                if (!info.LeaseExempt && tournament is { } tid) EnforceLease(o, owners, tid);
                recorded.Add(new RecordedChange(info, model.KeyOf(info, entry), operation, model.PayloadOf(info, entry), tournament, match));
            }
            await ChangeRecorder.RecordAsync(db, recorded, o.NodeId, clock.UtcNow, _added, cancellationToken);
        }
        catch
        {
            await CleanupAsync(db);
            throw;
        }
        return result;
    }

    public override async ValueTask<int> SavedChangesAsync(SaveChangesCompletedEventData eventData, int result, CancellationToken cancellationToken = default)
    {
        _added.Clear();
        if (_ownTransaction is not null)
        {
            var tx = _ownTransaction;
            _ownTransaction = null;
            await tx.CommitAsync(cancellationToken);
            await tx.DisposeAsync();
        }
        return result;
    }

    public override async Task SaveChangesFailedAsync(DbContextErrorEventData eventData, CancellationToken cancellationToken = default)
    {
        if (eventData.Context is AmosDbContext db) await CleanupAsync(db);
    }

    public override async Task SaveChangesCanceledAsync(DbContextEventData eventData, CancellationToken cancellationToken = default)
    {
        if (eventData.Context is AmosDbContext db) await CleanupAsync(db);
    }

    /// <summary>Failed save: forget the sync rows of this attempt (a retry captures again) and release the sequence lock.</summary>
    private async Task CleanupAsync(AmosDbContext db)
    {
        foreach (var row in _added)
        {
            var entry = db.Entry(row);
            if (entry.State != EntityState.Detached) entry.State = EntityState.Detached;
        }
        _added.Clear();
        if (_ownTransaction is not null)
        {
            var tx = _ownTransaction;
            _ownTransaction = null;
            try { await tx.RollbackAsync(); }
            finally { await tx.DisposeAsync(); }
        }
    }

    private static void EnforceLease(SyncOptions o, IReadOnlyDictionary<Guid, Guid> owners, Guid tournamentId)
    {
        var parameters = new Dictionary<string, object?> { ["tournamentId"] = tournamentId };
        if (o.Role == SyncRole.Cloud && owners.ContainsKey(tournamentId))
            throw new ConflictException(ErrorCodes.SyncTournamentReadOnly, parameters);
        if (o.Role == SyncRole.Local && !(owners.TryGetValue(tournamentId, out var owner) && owner == o.NodeId))
            throw new ConflictException(ErrorCodes.SyncLeaseRequired, parameters);
    }

    private static List<(SyncTypeInfo Info, EntityEntry Entry, SyncOperation Operation)> Collect(AmosDbContext db, SyncModel model)
    {
        var result = new List<(SyncTypeInfo, EntityEntry, SyncOperation)>();
        foreach (var entry in db.ChangeTracker.Entries())
        {
            if (entry.Metadata.IsOwned()) continue;
            if (model.Find(entry.Metadata) is not { } info) continue;
            switch (entry.State)
            {
                case EntityState.Added:
                case EntityState.Modified:
                    result.Add((info, entry, SyncOperation.Upsert));
                    break;
                case EntityState.Deleted:
                    result.Add((info, entry, SyncOperation.Delete));
                    break;
                case EntityState.Unchanged when info.OwnedNavigations.Any(n =>
                    entry.Reference(n.Name).TargetEntry is { State: EntityState.Added or EntityState.Modified or EntityState.Deleted }):
                    result.Add((info, entry, SyncOperation.Upsert));
                    break;
            }
        }
        // Parents before children for writes, children before parents for deletes (the receiver applies in this order).
        return result.Where(r => r.Item3 == SyncOperation.Delete).OrderByDescending(r => r.Item1.Rank)
            .Concat(result.Where(r => r.Item3 == SyncOperation.Upsert).OrderBy(r => r.Item1.Rank))
            .ToList();
    }
}
