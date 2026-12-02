using System.Linq.Expressions;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Sync.Domain;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace Amos.Modules.Sync.Application;

/// <summary>A change received from another server (push on Cloud, pull/snapshot on a Local Server).</summary>
public sealed record IncomingChange(
    long Sequence, Guid OriginNodeId, long OriginSequence, Guid? BaseOriginNodeId, long? BaseSequence,
    string EntityType, string EntityKey, SyncOperation Operation, string? Payload, DateTime OccurredAt)
{
    public SyncVersion Version => new(OriginNodeId, OriginSequence);
    public SyncVersion? Base => BaseOriginNodeId is { } o && BaseSequence is { } s ? new SyncVersion(o, s) : null;

    public static IncomingChange From(SyncOutboxItem i) =>
        new(i.Sequence, i.OriginNodeId, i.OriginSequence, i.BaseOriginNodeId, i.BaseSequence, i.EntityType, i.EntityKey, i.Operation, i.Payload, i.OccurredAt);
}

public enum ApplyMode
{
    /// <summary>Ordered change stream with version checks.</summary>
    Incremental,
    /// <summary>Full copy from Cloud (Local provisioning): rows are written as received.</summary>
    Snapshot,
}

public sealed class ApplyContext
{
    /// <summary>Server that delivered the changes.</summary>
    public required Guid SourceNodeId { get; init; }
    public required ApplyMode Mode { get; init; }
    /// <summary>Cloud: the pushing node must hold the lease of every tournament-scoped change.</summary>
    public Guid? RequireLeaseOf { get; init; }
    /// <summary>Cloud: applied changes are re-published in the Cloud outbox (with their original version) for other servers.</summary>
    public bool FanOut { get; init; }
}

public sealed class ApplyResult
{
    public int Applied { get; set; }
    public int Duplicates { get; set; }
    public int Outdated { get; set; }
    public int Converged { get; set; }
    public int Merged { get; set; }
    public int Conflicts { get; set; }
    public HashSet<Guid> Matches { get; } = [];
    public HashSet<Guid> Tournaments { get; } = [];
    /// <summary>CLR names of the entity types written by this batch.</summary>
    public HashSet<string> Types { get; } = [];

    /// <summary>Tells modules which replicated types changed (call after the transaction committed).</summary>
    public void NotifyObservers(IServiceProvider services)
    {
        if (Types.Count == 0) return;
        foreach (var observer in services.GetServices<IReplicatedChangeObserver>()) observer.OnReplicatedChanges(Types);
    }
}

/// <summary>
/// Applies incoming changes idempotently and in order (§41.2): duplicates are ignored, older data never overwrites newer
/// data (versions), concurrent changes are recorded as conflicts (never silently overwritten), lease violations are rejected.
/// Each change is written in its own savepoint; constraint failures are retried after the rest of the batch
/// (keeping per-row order) and recorded as conflicts if they still fail.
/// </summary>
public sealed class ApplyEngine(
    AmosDbContext db,
    SyncModelAccessor models,
    ScopeResolver resolver,
    SyncCaptureScope captureScope,
    LeaseRegistry leases,
    Microsoft.Extensions.Options.IOptions<SyncOptions> options,
    IServiceProvider services,
    IClock clock,
    ILogger<ApplyEngine> logger)
{
    private const int MaxPasses = 4;

    private enum Outcome { Applied, Duplicate, Outdated, Converged, Merged, Conflict, Retry }

    /// <summary>Applies a batch. The caller owns the transaction.</summary>
    public async Task<ApplyResult> ApplyAsync(IReadOnlyList<IncomingChange> changes, ApplyContext context, CancellationToken ct)
    {
        if (db.Database.CurrentTransaction is null) throw new InvalidOperationException("ApplyAsync requires a transaction");
        var model = models.Get(db);
        var result = new ApplyResult();
        using var _ = captureScope.Suppress(db);

        var pending = changes.ToList();
        var lastErrors = new Dictionary<IncomingChange, string>();
        for (var pass = 1; pass <= MaxPasses && pending.Count > 0; pass++)
        {
            var retry = new List<IncomingChange>();
            var deferredKeys = new HashSet<(string, string)>();
            foreach (var change in pending)
            {
                var key = (change.EntityType, change.EntityKey);
                if (deferredKeys.Contains(key))
                {
                    retry.Add(change);
                    continue;
                }
                Outcome outcome;
                try
                {
                    outcome = await ApplyOneAsync(model, change, context, result, ct);
                }
                catch (DbUpdateException ex) when (IsRetryable(ex))
                {
                    // Missing parent / unique order dependency: retried after the rest of the batch.
                    db.ChangeTracker.Clear();
                    lastErrors[change] = (ex.InnerException ?? ex).Message;
                    outcome = Outcome.Retry;
                }
                catch (Exception ex) when (ex is not OperationCanceledException)
                {
                    // Never block the stream on one bad change: it becomes a conflict for Admin review.
                    db.ChangeTracker.Clear();
                    var info = model.Find(change.EntityType);
                    await RecordConflictAsync(info, change, context, SyncConflictReason.ApplyFailed, null, null, (ex.InnerException ?? ex).Message, ct);
                    outcome = Outcome.Conflict;
                }
                if (outcome == Outcome.Retry)
                {
                    retry.Add(change);
                    deferredKeys.Add(key);
                    continue;
                }
                Count(result, outcome);
            }
            if (retry.Count == pending.Count && pass > 1) { pending = retry; break; }
            pending = retry;
        }

        foreach (var change in pending)
        {
            var info = model.Find(change.EntityType);
            await RecordConflictAsync(info, change, context, SyncConflictReason.ApplyFailed, null, null,
                lastErrors.GetValueOrDefault(change) ?? "Not applied", ct);
            result.Conflicts++;
        }
        return result;
    }

    private static void Count(ApplyResult r, Outcome o)
    {
        switch (o)
        {
            case Outcome.Applied: r.Applied++; break;
            case Outcome.Duplicate: r.Duplicates++; break;
            case Outcome.Outdated: r.Outdated++; break;
            case Outcome.Converged: r.Converged++; break;
            case Outcome.Merged: r.Merged++; break;
            case Outcome.Conflict: r.Conflicts++; break;
        }
    }

    private async Task<Outcome> ApplyOneAsync(SyncModel model, IncomingChange change, ApplyContext context, ApplyResult result, CancellationToken ct)
    {
        var now = clock.UtcNow;
        var info = model.Find(change.EntityType);
        if (info is null)
        {
            await RecordConflictAsync(null, change, context, SyncConflictReason.ApplyFailed, null, null, "Unknown entity type", ct);
            return Outcome.Conflict;
        }

        var versions = await ChangeRecorder.LoadVersionsAsync(db, [(info.Name, change.EntityKey)], ct);
        var current = versions.GetValueOrDefault((info.Name, change.EntityKey))?.Version;
        if (context.Mode == ApplyMode.Incremental)
        {
            if (current == change.Version) return Outcome.Duplicate;
            if (current is { } c && c.Origin == change.OriginNodeId && c.Sequence > change.OriginSequence) return Outcome.Outdated;
        }

        var keyValues = model.ParseKey(info, change.EntityKey);
        var row = await FindAsync(info, keyValues, ct);
        var currentPayload = row is null ? null : model.PayloadOf(info, db.Entry(row));
        var (tournament, match) = await resolver.ResolveAsync(db, info, change.Payload ?? currentPayload, ct);

        // Lease: a Local Server may only send changes of tournaments it holds (Cloud decides).
        if (context.RequireLeaseOf is { } node && !info.LeaseExempt && tournament is { } tid)
        {
            var owners = await leases.GetAsync(db, ct);
            if (!(owners.TryGetValue(tid, out var owner) && owner == node))
            {
                if (SameState(change, currentPayload, row)) return await ConvergeAsync(versions, info, change, now, ct);
                await RecordConflictAsync(info, change, context, SyncConflictReason.LeaseNotHeld, currentPayload, current, null, ct, tournament, match);
                return Outcome.Conflict;
            }
        }

        var fastForward = context.Mode == ApplyMode.Snapshot || current == change.Base;
        if (!fastForward)
        {
            if (SameState(change, currentPayload, row)) return await ConvergeAsync(versions, info, change, now, ct);

            string? merged = null;
            if (row is not null && change.Operation == SyncOperation.Upsert && change.Payload is not null)
            {
                if (info.Merge == MergePolicy.FillNulls) merged = SyncModel.MergeFillNulls(currentPayload!, change.Payload);
                else if (info.LatestWins.Count > 0 && SyncModel.SameContent(currentPayload, change.Payload, info.LatestWins))
                    merged = SyncModel.MergeLatest(currentPayload!, change.Payload, info.LatestWins);
            }
            if (merged is not null)
            {
                model.ApplyPayload(info, db.Entry(row!), merged);
                if (SyncModel.SameContent(merged, change.Payload!))
                {
                    ChangeRecorder.SetVersion(db, versions, info.Name, change.EntityKey, change.Version, now);
                    PublishFanOut(context, change, tournament, match);
                }
                else
                {
                    // Our merged state differs from both sides: record it as a local change so the other side converges.
                    await ChangeRecorder.RecordAsync(db, [new RecordedChange(info, change.EntityKey, SyncOperation.Upsert, merged, tournament, match,
                        OverrideBase: true, Base: change.Version)], options.Value.NodeId, now, null, ct);
                }
                await SaveAsync(ct);
                Track(result, tournament, match);
                result.Types.Add(info.ClrName);
                return Outcome.Merged;
            }

            await RecordConflictAsync(info, change, context, SyncConflictReason.ConcurrentChange, currentPayload, current, null, ct, tournament, match);
            return Outcome.Conflict;
        }

        await WriteAsync(model, info, row, keyValues, change, ct);
        if (change.OriginNodeId != Guid.Empty) ChangeRecorder.SetVersion(db, versions, info.Name, change.EntityKey, change.Version, now);
        else if (versions.GetValueOrDefault((info.Name, change.EntityKey)) is { } stale) db.Remove(stale); // snapshot row never versioned on Cloud
        PublishFanOut(context, change, tournament, match);
        await SupersedeConflictsAsync(info.Name, change.EntityKey, ct);
        await SaveAsync(ct);
        await AfterApplyAsync(info, change, ct);
        Track(result, tournament, match);
        result.Types.Add(info.ClrName);
        return Outcome.Applied;
    }

    private async Task<Outcome> ConvergeAsync(Dictionary<(string, string), SyncEntityVersion> versions, SyncTypeInfo info, IncomingChange change, DateTime now, CancellationToken ct)
    {
        ChangeRecorder.SetVersion(db, versions, info.Name, change.EntityKey, change.Version, now);
        await SupersedeConflictsAsync(info.Name, change.EntityKey, ct);
        await SaveAsync(ct);
        return Outcome.Converged;
    }

    private static bool SameState(IncomingChange change, string? currentPayload, object? row) =>
        change.Operation == SyncOperation.Delete ? row is null : row is not null && SyncModel.SameContent(currentPayload, change.Payload);

    private static void Track(ApplyResult result, Guid? tournament, Guid? match)
    {
        if (tournament is { } t) result.Tournaments.Add(t);
        if (match is { } m) result.Matches.Add(m);
    }

    /// <summary>Writes the incoming row state (used by apply and by "accept incoming" conflict resolution).</summary>
    internal async Task WriteAsync(SyncModel model, SyncTypeInfo info, object? row, object?[] keyValues, IncomingChange change, CancellationToken ct)
    {
        if (change.Operation == SyncOperation.Delete)
        {
            if (row is not null) db.Remove(row);
            return;
        }
        if (change.Payload is null) throw new InvalidOperationException("Upsert without payload");
        if (row is null)
        {
            row = model.CreateEntity(info, keyValues);
            var entry = db.Entry(row);
            entry.State = EntityState.Added;
            if (info.UsesSyncId) entry.Property(AmosDbContext.SyncIdProperty).CurrentValue = keyValues[0];
            model.ApplyPayload(info, entry, change.Payload);
        }
        else
        {
            model.ApplyPayload(info, db.Entry(row), change.Payload);
        }
        await Task.CompletedTask;
    }

    private void PublishFanOut(ApplyContext context, IncomingChange change, Guid? tournament, Guid? match)
    {
        if (!context.FanOut) return;
        _fanOut.Add(new SyncOutboxItem
        {
            OriginNodeId = change.OriginNodeId,
            OriginSequence = change.OriginSequence,
            BaseOriginNodeId = change.BaseOriginNodeId,
            BaseSequence = change.BaseSequence,
            EntityType = change.EntityType,
            EntityKey = change.EntityKey,
            Operation = change.Operation,
            Payload = change.Payload,
            TournamentId = tournament,
            MatchId = match,
            OccurredAt = change.OccurredAt,
        });
    }

    private readonly List<SyncOutboxItem> _fanOut = [];

    /// <summary>Saves the current item (own savepoint) together with its fan-out outbox row.</summary>
    private async Task SaveAsync(CancellationToken ct)
    {
        if (_fanOut.Count > 0)
        {
            var last = await SyncSql.ReserveSequencesAsync(db, _fanOut.Count, ct);
            var first = last - _fanOut.Count + 1;
            for (var i = 0; i < _fanOut.Count; i++)
            {
                _fanOut[i].Sequence = first + i;
                db.Add(_fanOut[i]);
            }
        }
        try
        {
            await db.SaveChangesAsync(ct);
        }
        finally
        {
            _fanOut.Clear();
        }
        db.ChangeTracker.Clear();
    }

    private async Task SupersedeConflictsAsync(string type, string key, CancellationToken ct)
    {
        var open = await db.Set<SyncConflict>().Where(c => c.EntityType == type && c.EntityKey == key && c.Status == SyncConflictStatus.Pending).ToListAsync(ct);
        foreach (var c in open)
        {
            c.Status = SyncConflictStatus.Superseded;
            c.ResolvedAt = clock.UtcNow;
            c.ResolutionReason = "Superseded by a newer synchronized change";
        }
    }

    private async Task RecordConflictAsync(SyncTypeInfo? info, IncomingChange change, ApplyContext context, SyncConflictReason reason,
        string? currentPayload, SyncVersion? current, string? error, CancellationToken ct, Guid? tournament = null, Guid? match = null)
    {
        db.ChangeTracker.Clear();
        db.Add(new SyncConflict
        {
            DetectedAt = clock.UtcNow,
            Reason = reason,
            Status = SyncConflictStatus.Pending,
            SourceNodeId = context.SourceNodeId,
            EntityType = change.EntityType,
            EntityKey = change.EntityKey,
            TournamentId = tournament,
            MatchId = match,
            IncomingOperation = change.Operation,
            IncomingPayload = change.Payload,
            IncomingOriginNodeId = change.OriginNodeId,
            IncomingOriginSequence = change.OriginSequence,
            IncomingOccurredAt = change.OccurredAt,
            CurrentPayload = currentPayload,
            CurrentOriginNodeId = current?.Origin,
            CurrentOriginSequence = current?.Sequence,
            Error = error is { Length: > 1900 } ? error[..1900] : error,
        });
        await db.SaveChangesAsync(ct);
        db.ChangeTracker.Clear();
        logger.LogWarning("Synchronization conflict {Reason} on {EntityType} {EntityKey} from {Source}", reason, change.EntityType, change.EntityKey, context.SourceNodeId);
    }

    /// <summary>Side effects of some replicated rows on the receiving server.</summary>
    private async Task AfterApplyAsync(SyncTypeInfo info, IncomingChange change, CancellationToken ct)
    {
        if (info.EntityType.ClrType == typeof(SessionRevocationNotice) && change.Operation == SyncOperation.Upsert && change.Payload is not null)
        {
            var notice = System.Text.Json.JsonSerializer.Deserialize<SessionRevocationNotice>(change.Payload, SyncModel.Json)!;
            if (services.GetService<IRemoteSessionRevocationHandler>() is { } handler)
            {
                await handler.RevokeAsync(notice.UserId, notice.RevokedAt, notice.ReasonKey, ct);
                db.ChangeTracker.Clear();
            }
        }
    }

    // ------------------------------------------------------------------ lookup

    internal async Task<object?> FindAsync(SyncTypeInfo info, object?[] keyValues, CancellationToken ct)
    {
        if (!info.UsesSyncId) return await db.FindAsync(info.EntityType.ClrType, keyValues, ct);
        var method = typeof(ApplyEngine).GetMethod(nameof(FindBySyncIdAsync), System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance)!
            .MakeGenericMethod(info.EntityType.ClrType);
        return await (Task<object?>)method.Invoke(this, [(Guid)keyValues[0]!, ct])!;
    }

    private async Task<object?> FindBySyncIdAsync<T>(Guid syncId, CancellationToken ct) where T : class =>
        await db.Set<T>().FirstOrDefaultAsync(e => EF.Property<Guid>(e, AmosDbContext.SyncIdProperty) == syncId, ct);

    private static bool IsRetryable(DbUpdateException ex) =>
        ex.InnerException is SqlException sql && sql.Number is 547 or 2601 or 2627;
}
