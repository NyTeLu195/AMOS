using Amos.Modules.Sync.Domain;

namespace Amos.Modules.Sync.Application;

/// <summary>Wire format of one replicated change (Local ↔ Cloud).</summary>
public sealed record SyncItemDto(
    long Sequence, Guid OriginNodeId, long OriginSequence, Guid? BaseOriginNodeId, long? BaseSequence,
    string EntityType, string EntityKey, SyncOperation Operation, string? Payload, DateTime OccurredAt)
{
    public static SyncItemDto From(SyncOutboxItem i) =>
        new(i.Sequence, i.OriginNodeId, i.OriginSequence, i.BaseOriginNodeId, i.BaseSequence, i.EntityType, i.EntityKey, i.Operation, i.Payload, i.OccurredAt);

    public IncomingChange ToIncoming() =>
        new(Sequence, OriginNodeId, OriginSequence, BaseOriginNodeId, BaseSequence, EntityType, EntityKey, Operation, Payload, OccurredAt);
}

public sealed record PushRequest(IReadOnlyList<SyncItemDto> Items, int PendingCount, string? AppVersion);

/// <param name="AppliedThrough">Highest origin sequence of the node processed by Cloud (applied or recorded as conflict).</param>
/// <param name="PendingConflicts">Conflicts from this node still waiting for Cloud Admin review.</param>
public sealed record PushResponse(long AppliedThrough, int Applied, int Conflicts, int PendingConflicts, DateTime ServerTime);

public sealed record PullResponse(IReadOnlyList<SyncItemDto> Items, long HighWatermark, bool HasMore, IReadOnlyList<LeaseDto> Leases, DateTime ServerTime);

public sealed record SnapshotWatermark(long Watermark, IReadOnlyList<string> Types);

public sealed record SnapshotPage(IReadOnlyList<SyncItemDto> Rows, bool HasMore);

public sealed record LeaseDto(Guid TournamentId, string? TournamentName, Guid OwnerNodeId, string? OwnerName, DateTime AcquiredAt);

public sealed record ReleaseLeaseRequest(long LastSequence);

public sealed record MissingFilesRequest(IReadOnlyList<string> Paths);

public sealed record MissingFilesResponse(IReadOnlyList<string> Missing);

// ---------------------------------------------------------------- admin API

public sealed record SyncNodeDto(Guid Id, string Name, bool IsActive, DateTime CreatedAt, DateTime? LastSeenAt, DateTime? LastPushAt,
    long LastAppliedSequence, int? ReportedPendingCount, string? ReportedVersion, bool Stale, int PendingConflicts, int LeaseCount);

public sealed record CreateNodeRequest(string Name);

/// <summary>The key is shown once; Cloud stores only its hash.</summary>
public sealed record NodeCredentialsDto(Guid NodeId, string Name, string Key);

public sealed record SetNodeActiveRequest(bool IsActive, string? Reason);

public sealed record LocalSyncStatusDto(
    string? CloudUrl, bool Online, int PendingCount, long LastPushedSequence, long CloudCursor, DateTime? SnapshotCompletedAt,
    DateTime? LastPushAt, DateTime? LastPullAt, DateTime? LastContactAt, DateTime? LastErrorAt, string? LastError,
    int ConsecutiveFailures, DateTime? NextAttemptAt, int CloudReportedConflicts);

public sealed record SyncStatusDto(
    string Role, Guid NodeId, DateTime ServerTime, int StaleAfterSeconds, LocalSyncStatusDto? Local,
    IReadOnlyList<SyncNodeDto> Nodes, IReadOnlyList<LeaseDto> Leases, int PendingConflicts, long Sequence);

public sealed record SyncConflictDto(
    Guid Id, DateTime DetectedAt, string Reason, string Status, Guid SourceNodeId, string? SourceNodeName, string EntityType, string EntityKey,
    Guid? TournamentId, Guid? MatchId, string IncomingOperation, string? IncomingPayload, DateTime IncomingOccurredAt,
    string? CurrentPayload, string? Error, DateTime? ResolvedAt, Guid? ResolvedByUserId, string? ResolutionReason);

public enum ConflictResolution { AcceptIncoming, KeepCurrent }

public sealed record ResolveConflictRequest(ConflictResolution Resolution, string Reason);

public static class SyncErrors
{
    public const string NotAvailable = "SYNC_NOT_AVAILABLE";
    public const string NodeUnauthorized = "SYNC_NODE_UNAUTHORIZED";
    public const string NodeNotFound = "SYNC_NODE_NOT_FOUND";
    public const string NodeNameExists = "SYNC_NODE_NAME_EXISTS";
    public const string InvalidBatch = "SYNC_INVALID_BATCH";
    public const string UnknownEntityType = "SYNC_UNKNOWN_ENTITY_TYPE";
    public const string TournamentNotFound = "SYNC_TOURNAMENT_NOT_FOUND";
    public const string LeaseHeldByOther = "SYNC_LEASE_HELD_BY_OTHER";
    public const string LeaseNotFound = "SYNC_LEASE_NOT_FOUND";
    public const string PendingChanges = "SYNC_PENDING_CHANGES";
    public const string CloudUnreachable = "SYNC_CLOUD_UNREACHABLE";
    public const string CloudRejected = "SYNC_CLOUD_REJECTED";
    public const string ConflictNotFound = "SYNC_CONFLICT_NOT_FOUND";
    public const string ConflictAlreadyResolved = "SYNC_CONFLICT_ALREADY_RESOLVED";
    public const string FileInvalid = "SYNC_FILE_INVALID";
}

public static class SyncAuditActions
{
    public const string NodeCreated = "Sync.NodeCreated";
    public const string NodeKeyRotated = "Sync.NodeKeyRotated";
    public const string NodeStatusChanged = "Sync.NodeStatusChanged";
    public const string LeaseAcquired = "Sync.LeaseAcquired";
    public const string LeaseReleased = "Sync.LeaseReleased";
    public const string LeaseRevoked = "Sync.LeaseRevoked";
    public const string ConflictResolved = "Sync.ConflictResolved";
    public const string SnapshotLoaded = "Sync.SnapshotLoaded";
}

public static class SyncRealtimeEvents
{
    /// <summary>Cloud applied replicated changes of a match: viewers refresh their snapshot. Payload { matchId }.</summary>
    public const string Applied = "sync.applied";
}
