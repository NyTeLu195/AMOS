using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Sync.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace Amos.Modules.Sync.Application;

/// <summary>Admin "Synchronization Management" (§45.5): status, Local Server registration, leases, conflicts.</summary>
public sealed class SyncAdminService(
    AmosDbContext db,
    SyncModelAccessor models,
    ScopeResolver resolver,
    SyncCaptureScope captureScope,
    LeaseRegistry leases,
    IAuditLogger audit,
    ICurrentUser currentUser,
    IOptions<SyncOptions> options,
    IServiceProvider services,
    IClock clock)
{
    private SyncOptions O => options.Value;

    public async Task<SyncStatusDto> StatusAsync(CancellationToken ct)
    {
        var now = clock.UtcNow;
        LocalSyncStatusDto? local = null;
        if (O.Role == SyncRole.Local)
        {
            var sync = services.GetRequiredService<LocalSyncService>();
            var agent = services.GetRequiredService<LocalSyncAgent>();
            var state = await sync.StateAsync(ct);
            local = new LocalSyncStatusDto(O.CloudUrl, agent.Online, await sync.PendingCountAsync(ct), state.LastPushedSequence, state.CloudCursor,
                state.SnapshotCompletedAt, state.LastPushAt, state.LastPullAt, state.LastContactAt, state.LastErrorAt, state.LastError,
                state.ConsecutiveFailures, agent.NextAttemptAt, state.CloudReportedConflicts);
        }

        var nodes = O.Role == SyncRole.Cloud ? await NodesAsync(ct) : [];
        var leaseRows = await db.Set<SyncLease>().AsNoTracking().OrderBy(l => l.AcquiredAt).ToListAsync(ct);
        var nodeNames = nodes.ToDictionary(n => n.Id, n => n.Name);
        var leaseDtos = leaseRows.Select(l => new LeaseDto(l.TournamentId, l.TournamentName, l.OwnerNodeId,
            nodeNames.GetValueOrDefault(l.OwnerNodeId) ?? (l.OwnerNodeId == O.NodeId ? "local" : null), l.AcquiredAt)).ToList();
        var pendingConflicts = await db.Set<SyncConflict>().CountAsync(c => c.Status == SyncConflictStatus.Pending, ct);
        var sequence = await db.Set<SyncCounter>().AsNoTracking().Where(c => c.Id == 1).Select(c => c.Value).FirstOrDefaultAsync(ct);
        return new SyncStatusDto(O.Role.ToString(), O.NodeId, now, O.StaleAfterSeconds, local, nodes, leaseDtos, pendingConflicts, sequence);
    }

    // ------------------------------------------------------------------ nodes (Cloud)

    public async Task<IReadOnlyList<SyncNodeDto>> NodesAsync(CancellationToken ct)
    {
        var now = clock.UtcNow;
        var nodes = await db.Set<SyncNode>().AsNoTracking().OrderBy(n => n.Name).ToListAsync(ct);
        var conflicts = await db.Set<SyncConflict>().Where(c => c.Status == SyncConflictStatus.Pending)
            .GroupBy(c => c.SourceNodeId).Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count, ct);
        var leaseCounts = await db.Set<SyncLease>().GroupBy(l => l.OwnerNodeId).Select(g => new { g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.Key, x => x.Count, ct);
        return nodes.Select(n => new SyncNodeDto(n.Id, n.Name, n.IsActive, n.CreatedAt, n.LastSeenAt, n.LastPushAt, n.LastAppliedSequence,
            n.ReportedPendingCount, n.ReportedVersion, IsStale(n.LastPushAt, now), conflicts.GetValueOrDefault(n.Id), leaseCounts.GetValueOrDefault(n.Id))).ToList();
    }

    public bool IsStale(DateTime? lastPushAt, DateTime now) => lastPushAt is null || (now - lastPushAt.Value).TotalSeconds > O.StaleAfterSeconds;

    public async Task<NodeCredentialsDto> CreateNodeAsync(CreateNodeRequest request, CancellationToken ct)
    {
        EnsureCloud();
        var name = Guard.NotBlank(request.Name, "name", 100);
        if (await db.Set<SyncNode>().AnyAsync(n => n.Name == name, ct)) throw new ConflictException(SyncErrors.NodeNameExists);
        var key = NodeKeys.NewKey();
        var node = new SyncNode { Name = name, KeyHash = NodeKeys.Hash(key), CreatedAt = clock.UtcNow };
        db.Add(node);
        audit.Log(SyncAuditActions.NodeCreated, nameof(SyncNode), node.Id, newValue: new { node.Name });
        await db.SaveChangesAsync(ct);
        return new NodeCredentialsDto(node.Id, node.Name, key);
    }

    public async Task<NodeCredentialsDto> RotateKeyAsync(Guid nodeId, CancellationToken ct)
    {
        EnsureCloud();
        var node = await db.Set<SyncNode>().FirstOrDefaultAsync(n => n.Id == nodeId, ct) ?? throw new NotFoundException(SyncErrors.NodeNotFound);
        var key = NodeKeys.NewKey();
        node.KeyHash = NodeKeys.Hash(key);
        audit.Log(SyncAuditActions.NodeKeyRotated, nameof(SyncNode), node.Id, newValue: new { node.Name });
        await db.SaveChangesAsync(ct);
        return new NodeCredentialsDto(node.Id, node.Name, key);
    }

    public async Task SetNodeActiveAsync(Guid nodeId, SetNodeActiveRequest request, CancellationToken ct)
    {
        EnsureCloud();
        var node = await db.Set<SyncNode>().FirstOrDefaultAsync(n => n.Id == nodeId, ct) ?? throw new NotFoundException(SyncErrors.NodeNotFound);
        var reason = request.IsActive ? Guard.Optional(request.Reason, "reason", 1000) : Guard.Reason(request.Reason);
        if (node.IsActive == request.IsActive) return;
        audit.Log(SyncAuditActions.NodeStatusChanged, nameof(SyncNode), node.Id, new { node.IsActive }, new { request.IsActive }, reason);
        node.IsActive = request.IsActive;
        await db.SaveChangesAsync(ct);
    }

    /// <summary>
    /// Cloud Admin takes a tournament back from a Local Server that cannot check in (e.g. the venue server is lost).
    /// Changes that server sends later for this tournament become conflicts (LeaseNotHeld).
    /// </summary>
    public async Task RevokeLeaseAsync(Guid tournamentId, string? reason, CancellationToken ct)
    {
        EnsureCloud();
        var text = Guard.Reason(reason);
        var lease = await db.Set<SyncLease>().FirstOrDefaultAsync(l => l.TournamentId == tournamentId, ct) ?? throw new NotFoundException(SyncErrors.LeaseNotFound);
        db.Remove(lease);
        audit.Log(SyncAuditActions.LeaseRevoked, nameof(SyncLease), tournamentId, oldValue: new { lease.OwnerNodeId, lease.TournamentName }, reason: text,
            scope: new AuditScope(tournamentId));
        await db.SaveChangesAsync(ct);
        leases.Invalidate();
    }

    private void EnsureCloud()
    {
        if (O.Role != SyncRole.Cloud) throw new NotFoundException(SyncErrors.NotAvailable);
    }

    // ------------------------------------------------------------------ conflicts (OQ-SYNC-03)

    public async Task<IReadOnlyList<SyncConflictDto>> ConflictsAsync(string? status, int take, CancellationToken ct)
    {
        var query = db.Set<SyncConflict>().AsNoTracking();
        if (!string.IsNullOrWhiteSpace(status))
        {
            if (!Enum.TryParse<SyncConflictStatus>(status, true, out var s)) throw new ValidationException(ErrorCodes.FieldInvalid, new Dictionary<string, object?> { ["field"] = "status" });
            query = query.Where(c => c.Status == s);
        }
        var rows = await query.OrderByDescending(c => c.DetectedAt).Take(Math.Clamp(take, 1, 500)).ToListAsync(ct);
        var names = await db.Set<SyncNode>().AsNoTracking().ToDictionaryAsync(n => n.Id, n => n.Name, ct);
        return rows.Select(c => new SyncConflictDto(c.Id, c.DetectedAt, c.Reason.ToString(), c.Status.ToString(), c.SourceNodeId,
            names.GetValueOrDefault(c.SourceNodeId) ?? (c.SourceNodeId == Guid.Empty ? "Cloud" : null), c.EntityType, c.EntityKey, c.TournamentId, c.MatchId,
            c.IncomingOperation.ToString(), Redact(c.IncomingPayload), c.IncomingOccurredAt, Redact(c.CurrentPayload), c.Error, c.ResolvedAt, c.ResolvedByUserId,
            c.ResolutionReason)).ToList();
    }

    private static readonly HashSet<string> SecretFields = ["PasswordHash", "SecretHash", "RefreshTokenHash", "KeyHash"];

    /// <summary>Credential hashes never leave the server through the admin API (§44); a change is shown as "changed".</summary>
    internal static string? Redact(string? payload)
    {
        if (payload is null) return null;
        var values = System.Text.Json.JsonSerializer.Deserialize<Dictionary<string, System.Text.Json.JsonElement>>(payload, SyncModel.Json)!;
        var redacted = false;
        foreach (var field in SecretFields.Where(values.ContainsKey).ToList())
        {
            var v = values[field];
            var marker = v.ValueKind == System.Text.Json.JsonValueKind.String && !string.IsNullOrEmpty(v.GetString())
                ? "[redacted:" + Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(v.GetString()!)))[..8] + "]"
                : "[redacted]";
            values[field] = System.Text.Json.JsonSerializer.SerializeToElement(marker);
            redacted = true;
        }
        return redacted ? System.Text.Json.JsonSerializer.Serialize(values, SyncModel.Json) : payload;
    }

    /// <summary>
    /// AcceptIncoming writes the received row (with its version, so the sender is already up to date).
    /// KeepCurrent records the current row as a new local change based on the received version, so the sender
    /// fast-forwards to it on its next synchronization.
    /// </summary>
    public async Task ResolveConflictAsync(Guid id, ResolveConflictRequest request, CancellationToken ct)
    {
        if (!O.Enabled) throw new NotFoundException(SyncErrors.NotAvailable);
        var reason = Guard.Reason(request.Reason);
        var engine = services.GetRequiredService<ApplyEngine>();
        var model = models.Get(db);
        string? changedType = null;
        await db.InTransactionAsync(async () =>
        {
            var conflict = await db.Set<SyncConflict>().FirstOrDefaultAsync(c => c.Id == id, ct) ?? throw new NotFoundException(SyncErrors.ConflictNotFound);
            if (conflict.Status != SyncConflictStatus.Pending) throw new ConflictException(SyncErrors.ConflictAlreadyResolved);
            var info = model.Find(conflict.EntityType) ?? throw new ValidationException(SyncErrors.UnknownEntityType);
            var incoming = new IncomingChange(0, conflict.IncomingOriginNodeId, conflict.IncomingOriginSequence, null, null, conflict.EntityType,
                conflict.EntityKey, conflict.IncomingOperation, conflict.IncomingPayload, conflict.IncomingOccurredAt);
            var conflictId = conflict.Id;
            db.ChangeTracker.Clear();

            using (captureScope.Suppress(db))
            {
                var keyValues = model.ParseKey(info, conflict.EntityKey);
                var row = await engine.FindAsync(info, keyValues, ct);
                var currentPayload = row is null ? null : model.PayloadOf(info, db.Entry(row));
                var (tournament, match) = await resolver.ResolveAsync(db, info, conflict.IncomingPayload ?? currentPayload, ct);
                var versions = await ChangeRecorder.LoadVersionsAsync(db, [(info.Name, conflict.EntityKey)], ct);
                var now = clock.UtcNow;

                if (request.Resolution == ConflictResolution.AcceptIncoming)
                {
                    await engine.WriteAsync(model, info, row, keyValues, incoming, ct);
                    ChangeRecorder.SetVersion(db, versions, info.Name, conflict.EntityKey, incoming.Version, now);
                    if (O.Role == SyncRole.Cloud)
                    {
                        // Re-publish for other servers with the original version (the sender skips its own changes).
                        var seq = await SyncSql.ReserveSequencesAsync(db, 1, ct);
                        db.Add(new SyncOutboxItem
                        {
                            Sequence = seq, OriginNodeId = incoming.OriginNodeId, OriginSequence = incoming.OriginSequence,
                            EntityType = info.Name, EntityKey = conflict.EntityKey, Operation = incoming.Operation, Payload = incoming.Payload,
                            TournamentId = tournament, MatchId = match, OccurredAt = incoming.OccurredAt,
                        });
                    }
                }
                else
                {
                    await ChangeRecorder.RecordAsync(db, [new RecordedChange(info, conflict.EntityKey,
                        row is null ? SyncOperation.Delete : SyncOperation.Upsert, currentPayload, tournament, match,
                        OverrideBase: true, Base: incoming.Version)], O.NodeId, now, null, ct);
                }

                var tracked = await db.Set<SyncConflict>().FirstAsync(c => c.Id == conflictId, ct);
                tracked.Status = request.Resolution == ConflictResolution.AcceptIncoming ? SyncConflictStatus.AcceptedIncoming : SyncConflictStatus.KeptCurrent;
                tracked.ResolvedAt = now;
                tracked.ResolvedByUserId = currentUser.UserId;
                tracked.ResolutionReason = reason;
                foreach (var other in await db.Set<SyncConflict>().Where(c => c.Id != conflictId && c.EntityType == info.Name &&
                             c.EntityKey == conflict.EntityKey && c.Status == SyncConflictStatus.Pending).ToListAsync(ct))
                {
                    other.Status = SyncConflictStatus.Superseded;
                    other.ResolvedAt = now;
                    other.ResolutionReason = "Superseded by the resolution of another conflict on the same row";
                }
                await db.SaveChangesAsync(ct);
            }

            audit.Log(SyncAuditActions.ConflictResolved, nameof(SyncConflict), conflictId,
                newValue: new { request.Resolution, conflict.EntityType, conflict.EntityKey }, reason: reason);
            await db.SaveChangesAsync(ct);
            changedType = info.ClrName;
        }, ct);
        if (changedType is not null)
            foreach (var observer in services.GetServices<IReplicatedChangeObserver>()) observer.OnReplicatedChanges(new HashSet<string> { changedType });
    }
}

/// <summary>Cloud: Stale Data of tournaments operated by a Local Server (§41.3).</summary>
public sealed class SyncDataFreshnessProvider(AmosDbContext db, LeaseRegistry leases, IOptions<SyncOptions> options, IClock clock) : IDataFreshnessProvider
{
    public async Task<DataFreshness?> ForTournamentAsync(Guid tournamentId, CancellationToken ct)
    {
        var o = options.Value;
        if (o.Role != SyncRole.Cloud) return null;
        var owners = await leases.GetAsync(db, ct);
        if (!owners.TryGetValue(tournamentId, out var nodeId)) return null;
        var node = await db.Set<SyncNode>().AsNoTracking().Where(n => n.Id == nodeId).Select(n => new { n.Name, n.LastPushAt }).FirstOrDefaultAsync(ct);
        var now = clock.UtcNow;
        var stale = node?.LastPushAt is not { } at || (now - at).TotalSeconds > o.StaleAfterSeconds;
        return new DataFreshness("Cloud", node?.Name, node?.LastPushAt, stale, o.StaleAfterSeconds);
    }
}

/// <summary>Writes <see cref="SessionRevocationNotice"/> rows (replicated) when all sessions of users are revoked.</summary>
public sealed class SyncSessionRevocationPropagation(AmosDbContext db, IOptions<SyncOptions> options) : ISessionRevocationPropagation
{
    public void Record(IReadOnlyCollection<Guid> userIds, string reasonKey, DateTime revokedAt)
    {
        if (!options.Value.Enabled) return;
        foreach (var userId in userIds.Distinct())
            db.Add(new SessionRevocationNotice { UserId = userId, RevokedAt = revokedAt, ReasonKey = reasonKey });
    }
}
