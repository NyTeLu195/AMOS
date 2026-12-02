using System.Linq.Expressions;
using System.Security.Cryptography;
using System.Text;
using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Realtime;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Sync.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Amos.Modules.Sync.Application;

/// <summary>Node credentials (OQ-SYNC-01): 256-bit random key, only its SHA-256 is stored on Cloud.</summary>
public static class NodeKeys
{
    public static string NewKey() => Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    public static string Hash(string key) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(key))).ToLowerInvariant();

    public static bool Matches(string key, string hash)
    {
        var computed = Encoding.ASCII.GetBytes(Hash(key));
        var stored = Encoding.ASCII.GetBytes(hash);
        return CryptographicOperations.FixedTimeEquals(computed, stored);
    }
}

/// <summary>Cloud side of replication: Inbox for pushes, change feed for pulls, snapshots, leases, files.</summary>
public sealed class CloudSyncService(
    AmosDbContext db,
    ApplyEngine engine,
    SyncModelAccessor models,
    LeaseRegistry leases,
    IRealtimePublisher realtime,
    IAuditLogger audit,
    IOptions<SyncOptions> options,
    IServiceProvider services,
    IClock clock)
{
    public void EnsureCloud()
    {
        if (options.Value.Role != SyncRole.Cloud) throw new NotFoundException(SyncErrors.NotAvailable);
    }

    public async Task<SyncNode> AuthenticateAsync(string? nodeId, string? key, CancellationToken ct)
    {
        EnsureCloud();
        if (!Guid.TryParse(nodeId, out var id) || string.IsNullOrWhiteSpace(key)) throw new UnauthorizedException(SyncErrors.NodeUnauthorized);
        var node = await db.Set<SyncNode>().AsNoTracking().FirstOrDefaultAsync(n => n.Id == id, ct);
        if (node is null || !node.IsActive || !NodeKeys.Matches(key, node.KeyHash)) throw new UnauthorizedException(SyncErrors.NodeUnauthorized);
        return node;
    }

    // ------------------------------------------------------------------ push (Inbox)

    public async Task<PushResponse> PushAsync(SyncNode node, PushRequest request, CancellationToken ct)
    {
        var items = request.Items ?? [];
        if (items.Any(i => i.OriginNodeId != node.Id)) throw new ValidationException(SyncErrors.InvalidBatch);
        if (items.Count > 1000) throw new ValidationException(SyncErrors.InvalidBatch);
        var ordered = items.OrderBy(i => i.OriginSequence).ToList();
        if (ordered.Select(i => i.OriginSequence).Distinct().Count() != ordered.Count) throw new ValidationException(SyncErrors.InvalidBatch);

        var now = clock.UtcNow;
        var applied = 0;
        var conflicts = 0;
        long appliedThrough = 0;
        ApplyResult? applyResult = null;
        await db.InTransactionAsync(async () =>
        {
            // Lock the node row: pushes of one node are processed one at a time (Inbox position is authoritative).
            var tracked = await db.Set<SyncNode>().FromSqlRaw("SELECT * FROM [sync].[Nodes] WITH (UPDLOCK, ROWLOCK) WHERE [Id] = {0}", node.Id).FirstAsync(ct);
            var fresh = ordered.Where(i => i.OriginSequence > tracked.LastAppliedSequence).Select(i => i.ToIncoming()).ToList();
            var lastApplied = tracked.LastAppliedSequence;
            db.ChangeTracker.Clear();

            if (fresh.Count > 0)
            {
                var result = await engine.ApplyAsync(fresh, new ApplyContext
                {
                    SourceNodeId = node.Id, Mode = ApplyMode.Incremental, RequireLeaseOf = node.Id, FanOut = true,
                }, ct);
                applyResult = result;
                applied = result.Applied + result.Merged + result.Converged;
                conflicts = result.Conflicts;
                foreach (var matchId in result.Matches)
                    realtime.Publish(SyncRealtimeEvents.Applied, new { matchId },
                        RealtimeGroups.MatchObs(matchId), RealtimeGroups.MatchReferees(matchId), RealtimeGroups.Operations);
                lastApplied = Math.Max(lastApplied, fresh.Max(i => i.OriginSequence));
            }

            var row = await db.Set<SyncNode>().FirstAsync(n => n.Id == node.Id, ct);
            row.LastAppliedSequence = lastApplied;
            row.LastPushAt = now;
            row.LastSeenAt = now;
            row.ReportedPendingCount = Math.Max(0, request.PendingCount - fresh.Count);
            row.ReportedVersion = request.AppVersion is { Length: > 64 } v ? v[..64] : request.AppVersion;
            await db.SaveChangesAsync(ct);
            appliedThrough = lastApplied;
        }, ct);

        applyResult?.NotifyObservers(services);
        var pendingConflicts = await db.Set<SyncConflict>().CountAsync(c => c.SourceNodeId == node.Id && c.Status == SyncConflictStatus.Pending, ct);
        return new PushResponse(appliedThrough, applied, conflicts, pendingConflicts, now);
    }

    // ------------------------------------------------------------------ pull (change feed)

    public async Task<PullResponse> PullAsync(SyncNode node, long after, int take, CancellationToken ct)
    {
        take = Math.Clamp(take, 1, 1000);
        var model = models.Get(db);
        var pushOnly = model.Types.Where(t => t.PushOnly).Select(t => t.Name).ToList();
        var scanned = await db.Set<SyncOutboxItem>().AsNoTracking()
            .Where(i => i.Sequence > after).OrderBy(i => i.Sequence).Take(take).ToListAsync(ct);
        var items = scanned.Where(i => i.OriginNodeId != node.Id && !pushOnly.Contains(i.EntityType)).Select(SyncItemDto.From).ToList();
        var high = scanned.Count > 0 ? scanned[^1].Sequence : after;
        await TouchAsync(node.Id, ct);
        return new PullResponse(items, high, scanned.Count == take, await LeasesOfAsync(node.Id, ct), clock.UtcNow);
    }

    // ------------------------------------------------------------------ snapshot (provisioning)

    public async Task<SnapshotWatermark> WatermarkAsync(SyncNode node, CancellationToken ct)
    {
        await TouchAsync(node.Id, ct);
        var model = models.Get(db);
        return new SnapshotWatermark(await SyncSql.CurrentSequenceAsync(db, ct), model.Types.Where(t => !t.PushOnly).Select(t => t.Name).ToList());
    }

    public async Task<SnapshotPage> SnapshotPageAsync(string type, int skip, int take, CancellationToken ct)
    {
        take = Math.Clamp(take, 1, 1000);
        var model = models.Get(db);
        var info = model.Find(type);
        if (info is null || info.PushOnly) throw new ValidationException(SyncErrors.UnknownEntityType);

        var method = typeof(CloudSyncService).GetMethod(nameof(LoadPageAsync), System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance)!
            .MakeGenericMethod(info.EntityType.ClrType);
        var rows = await (Task<List<object>>)method.Invoke(this, [info, skip, take + 1, ct])!;
        var hasMore = rows.Count > take;
        rows = rows.Take(take).ToList();

        var entries = rows.Select(r => db.Entry(r)).ToList();
        var keyed = entries.Select(e => (Key: model.KeyOf(info, e), Payload: model.PayloadOf(info, e))).ToList();
        var versions = await ChangeRecorder.LoadVersionsAsync(db, keyed.Select(k => (info.Name, k.Key)), ct);
        db.ChangeTracker.Clear();
        var dtos = keyed.Select(k =>
        {
            var v = versions.GetValueOrDefault((info.Name, k.Key));
            return new SyncItemDto(0, v?.OriginNodeId ?? Guid.Empty, v?.OriginSequence ?? 0, null, null, info.Name, k.Key, SyncOperation.Upsert, k.Payload, v?.UpdatedAt ?? clock.UtcNow);
        }).ToList();
        return new SnapshotPage(dtos, hasMore);
    }

    private async Task<List<object>> LoadPageAsync<T>(SyncTypeInfo info, int skip, int take, CancellationToken ct) where T : class
    {
        IQueryable<T> query = db.Set<T>();
        var first = true;
        foreach (var p in info.EntityType.FindPrimaryKey()!.Properties)
        {
            var parameter = Expression.Parameter(typeof(T), "e");
            var body = Expression.Call(typeof(EF), nameof(EF.Property), [p.ClrType], parameter, Expression.Constant(p.Name));
            var lambda = Expression.Lambda(body, parameter);
            var name = first ? nameof(Queryable.OrderBy) : nameof(Queryable.ThenBy);
            query = (IQueryable<T>)typeof(Queryable).GetMethods()
                .First(m => m.Name == name && m.GetParameters().Length == 2)
                .MakeGenericMethod(typeof(T), p.ClrType)
                .Invoke(null, [query, lambda])!;
            first = false;
        }
        return (await query.Skip(skip).Take(take).ToListAsync(ct)).Cast<object>().ToList();
    }

    // ------------------------------------------------------------------ leases

    public async Task<LeaseDto> AcquireLeaseAsync(SyncNode node, Guid tournamentId, CancellationToken ct)
    {
        var model = models.Get(db);
        var tournamentInfo = model.FindByClrName("Tournament")!;
        var tournament = await db.FindAsync(tournamentInfo.EntityType.ClrType, [tournamentId], ct)
                         ?? throw new NotFoundException(SyncErrors.TournamentNotFound);
        var name = db.Entry(tournament).Property("Name").CurrentValue as string;
        db.ChangeTracker.Clear();

        var existing = await db.Set<SyncLease>().FirstOrDefaultAsync(l => l.TournamentId == tournamentId, ct);
        if (existing is not null)
        {
            if (existing.OwnerNodeId != node.Id)
                throw new ConflictException(SyncErrors.LeaseHeldByOther, new Dictionary<string, object?> { ["tournamentId"] = tournamentId });
            return await ToDtoAsync(existing, ct);
        }

        var lease = new SyncLease { TournamentId = tournamentId, OwnerNodeId = node.Id, TournamentName = name, AcquiredAt = clock.UtcNow };
        db.Add(lease);
        audit.Log(SyncAuditActions.LeaseAcquired, nameof(SyncLease), tournamentId, newValue: new { nodeId = node.Id, node.Name },
            scope: new AuditScope(tournamentId));
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (ex.IsUniqueViolation())
        {
            throw new ConflictException(SyncErrors.LeaseHeldByOther, new Dictionary<string, object?> { ["tournamentId"] = tournamentId });
        }
        leases.Invalidate();
        return await ToDtoAsync(lease, ct);
    }

    /// <summary>Check-in: allowed only when Cloud already processed every change the node made (no data left behind).</summary>
    public async Task ReleaseLeaseAsync(SyncNode node, Guid tournamentId, long lastSequence, CancellationToken ct)
    {
        var lease = await db.Set<SyncLease>().FirstOrDefaultAsync(l => l.TournamentId == tournamentId && l.OwnerNodeId == node.Id, ct)
                    ?? throw new NotFoundException(SyncErrors.LeaseNotFound);
        var applied = await db.Set<SyncNode>().Where(n => n.Id == node.Id).Select(n => n.LastAppliedSequence).FirstAsync(ct);
        if (applied < lastSequence)
            throw new ConflictException(SyncErrors.PendingChanges, new Dictionary<string, object?> { ["appliedThrough"] = applied, ["lastSequence"] = lastSequence });
        db.Remove(lease);
        audit.Log(SyncAuditActions.LeaseReleased, nameof(SyncLease), tournamentId, oldValue: new { nodeId = node.Id, node.Name },
            scope: new AuditScope(tournamentId));
        await db.SaveChangesAsync(ct);
        leases.Invalidate();
    }

    public async Task<IReadOnlyList<LeaseDto>> LeasesOfAsync(Guid? nodeId, CancellationToken ct)
    {
        var query = db.Set<SyncLease>().AsNoTracking();
        if (nodeId is { } id) query = query.Where(l => l.OwnerNodeId == id);
        var rows = await query.OrderBy(l => l.AcquiredAt).ToListAsync(ct);
        var names = await db.Set<SyncNode>().AsNoTracking().ToDictionaryAsync(n => n.Id, n => n.Name, ct);
        return rows.Select(l => new LeaseDto(l.TournamentId, l.TournamentName, l.OwnerNodeId, names.GetValueOrDefault(l.OwnerNodeId), l.AcquiredAt)).ToList();
    }

    private async Task<LeaseDto> ToDtoAsync(SyncLease lease, CancellationToken ct)
    {
        var name = await db.Set<SyncNode>().AsNoTracking().Where(n => n.Id == lease.OwnerNodeId).Select(n => n.Name).FirstOrDefaultAsync(ct);
        return new LeaseDto(lease.TournamentId, lease.TournamentName, lease.OwnerNodeId, name, lease.AcquiredAt);
    }

    private Task TouchAsync(Guid nodeId, CancellationToken ct)
    {
        var now = clock.UtcNow;
        return db.Set<SyncNode>().Where(n => n.Id == nodeId).ExecuteUpdateAsync(u => u.SetProperty(n => n.LastSeenAt, now), ct);
    }
}
