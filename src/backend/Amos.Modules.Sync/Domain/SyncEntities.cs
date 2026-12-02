using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Amos.Modules.Sync.Domain;

/// <summary>Deployment role of this server (configuration <c>Sync:Role</c>).</summary>
public enum SyncRole
{
    /// <summary>Single server, no replication (development, or a venue without Cloud).</summary>
    Standalone,
    /// <summary>Central server: receives pushes from Local Servers, serves pulls/snapshots, Remote OBS.</summary>
    Cloud,
    /// <summary>Venue server: source of truth for checked-out tournaments; pushes to and pulls from Cloud.</summary>
    Local,
}

public enum SyncOperation { Upsert, Delete }

/// <summary>
/// Version of a replicated row: the server that made the change and that server's change sequence.
/// Versions of one origin are totally ordered; versions of different origins are compared through the base version.
/// </summary>
public readonly record struct SyncVersion(Guid Origin, long Sequence)
{
    public override string ToString() => $"{Origin:N}:{Sequence}";
}

/// <summary>Single-row counter. Updating it inside each capturing transaction makes sequence order = commit order.</summary>
public sealed class SyncCounter
{
    public int Id { get; set; }
    public long Value { get; set; }
}

/// <summary>
/// Durable, ordered change stream of this server (Outbox, §41.2). On a Local Server: its own changes, pushed to Cloud.
/// On Cloud: Cloud changes and changes applied from Local Servers, served to pulls (Origin tells who made them).
/// </summary>
public sealed class SyncOutboxItem
{
    public long Sequence { get; set; }
    public Guid OriginNodeId { get; set; }
    public long OriginSequence { get; set; }
    public Guid? BaseOriginNodeId { get; set; }
    public long? BaseSequence { get; set; }
    public string EntityType { get; set; } = null!;
    public string EntityKey { get; set; } = null!;
    public SyncOperation Operation { get; set; }
    public string? Payload { get; set; }
    public Guid? TournamentId { get; set; }
    public Guid? MatchId { get; set; }
    public DateTime OccurredAt { get; set; }

    public SyncVersion Version => new(OriginNodeId, OriginSequence);
    public SyncVersion? Base => BaseOriginNodeId is { } o && BaseSequence is { } s ? new SyncVersion(o, s) : null;
}

/// <summary>Current version of each replicated row on this server (absent = never changed since replication started).</summary>
public sealed class SyncEntityVersion
{
    public string EntityType { get; set; } = null!;
    public string EntityKey { get; set; } = null!;
    public Guid OriginNodeId { get; set; }
    public long OriginSequence { get; set; }
    public DateTime UpdatedAt { get; set; }

    public SyncVersion Version => new(OriginNodeId, OriginSequence);
}

/// <summary>A Local Server registered on Cloud (OQ-SYNC-01: node id + secret key issued by Admin).</summary>
public sealed class SyncNode
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Name { get; set; } = null!;
    public string KeyHash { get; set; } = null!;
    public bool IsActive { get; set; } = true;
    public DateTime CreatedAt { get; set; }
    public DateTime? LastSeenAt { get; set; }
    public DateTime? LastPushAt { get; set; }
    /// <summary>Highest origin sequence of this node applied (or recorded as conflict) on Cloud – Inbox position.</summary>
    public long LastAppliedSequence { get; set; }
    public int? ReportedPendingCount { get; set; }
    public string? ReportedVersion { get; set; }
    public byte[] RowVersion { get; set; } = [];
}

/// <summary>
/// Write lease of a tournament (OQ-SYNC-02). While a Local Server holds it, that server alone writes the tournament's
/// data and Cloud keeps it read-only. Cloud holds the authoritative copy; a Local Server mirrors its own leases.
/// </summary>
public sealed class SyncLease
{
    public Guid TournamentId { get; set; }
    public Guid OwnerNodeId { get; set; }
    public string? TournamentName { get; set; }
    public DateTime AcquiredAt { get; set; }
    public Guid? AcquiredByUserId { get; set; }
    public byte[] RowVersion { get; set; } = [];
}

public enum SyncConflictReason
{
    /// <summary>Both servers changed the row since their common version.</summary>
    ConcurrentChange,
    /// <summary>The sending Local Server did not hold the write lease of the tournament.</summary>
    LeaseNotHeld,
    /// <summary>The change could not be written (constraint), e.g. its parent row is missing or in conflict.</summary>
    ApplyFailed,
}

public enum SyncConflictStatus { Pending, AcceptedIncoming, KeptCurrent, Superseded }

/// <summary>An incoming change that was not applied automatically (OQ-SYNC-03: never silently overwritten).</summary>
public sealed class SyncConflict
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public DateTime DetectedAt { get; set; }
    public SyncConflictReason Reason { get; set; }
    public SyncConflictStatus Status { get; set; }
    /// <summary>Server that delivered the change (the pushing node on Cloud, Cloud on a Local Server).</summary>
    public Guid SourceNodeId { get; set; }
    public string EntityType { get; set; } = null!;
    public string EntityKey { get; set; } = null!;
    public Guid? TournamentId { get; set; }
    public Guid? MatchId { get; set; }
    public SyncOperation IncomingOperation { get; set; }
    public string? IncomingPayload { get; set; }
    public Guid IncomingOriginNodeId { get; set; }
    public long IncomingOriginSequence { get; set; }
    public DateTime IncomingOccurredAt { get; set; }
    public string? CurrentPayload { get; set; }
    public Guid? CurrentOriginNodeId { get; set; }
    public long? CurrentOriginSequence { get; set; }
    public string? Error { get; set; }
    public DateTime? ResolvedAt { get; set; }
    public Guid? ResolvedByUserId { get; set; }
    public string? ResolutionReason { get; set; }
    public byte[] RowVersion { get; set; } = [];
}

/// <summary>Replication state of a Local Server (single row).</summary>
public sealed class SyncLocalState
{
    public int Id { get; set; } = 1;
    /// <summary>Last Cloud outbox sequence applied by pull.</summary>
    public long CloudCursor { get; set; }
    /// <summary>Highest own outbox sequence acknowledged by Cloud.</summary>
    public long LastPushedSequence { get; set; }
    public DateTime? SnapshotCompletedAt { get; set; }
    public DateTime? LastPushAt { get; set; }
    public DateTime? LastPullAt { get; set; }
    public DateTime? LastContactAt { get; set; }
    public DateTime? LastErrorAt { get; set; }
    public string? LastError { get; set; }
    public int ConsecutiveFailures { get; set; }
    public int CloudReportedConflicts { get; set; }
}

/// <summary>
/// Replicated record "all sessions of the user were revoked at …" (§41.3). Applying it on the other server revokes
/// that server's sessions of the user created before the revocation.
/// </summary>
public sealed class SessionRevocationNotice
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public DateTime RevokedAt { get; set; }
    public string ReasonKey { get; set; } = null!;
}

internal static class SyncSchema
{
    public const string Name = "sync";
}

internal sealed class SyncCounterConfiguration : IEntityTypeConfiguration<SyncCounter>
{
    public void Configure(EntityTypeBuilder<SyncCounter> b)
    {
        b.ToTable("Counters", SyncSchema.Name);
        b.HasKey(x => x.Id);
        b.Property(x => x.Id).ValueGeneratedNever();
        b.HasData(new SyncCounter { Id = 1, Value = 0 });
    }
}

internal sealed class SyncOutboxItemConfiguration : IEntityTypeConfiguration<SyncOutboxItem>
{
    public void Configure(EntityTypeBuilder<SyncOutboxItem> b)
    {
        b.ToTable("Outbox", SyncSchema.Name);
        b.HasKey(x => x.Sequence);
        b.Property(x => x.Sequence).ValueGeneratedNever();
        b.Property(x => x.EntityType).HasMaxLength(200);
        b.Property(x => x.EntityKey).HasMaxLength(400);
        b.Property(x => x.Payload).HasMaxLength(-1);
        b.Ignore(x => x.Version);
        b.Ignore(x => x.Base);
        b.HasIndex(x => new { x.OriginNodeId, x.OriginSequence });
    }
}

internal sealed class SyncEntityVersionConfiguration : IEntityTypeConfiguration<SyncEntityVersion>
{
    public void Configure(EntityTypeBuilder<SyncEntityVersion> b)
    {
        b.ToTable("EntityVersions", SyncSchema.Name);
        b.HasKey(x => new { x.EntityType, x.EntityKey });
        b.Property(x => x.EntityType).HasMaxLength(200);
        b.Property(x => x.EntityKey).HasMaxLength(400);
        b.Ignore(x => x.Version);
    }
}

internal sealed class SyncNodeConfiguration : IEntityTypeConfiguration<SyncNode>
{
    public void Configure(EntityTypeBuilder<SyncNode> b)
    {
        b.ToTable("Nodes", SyncSchema.Name);
        b.HasKey(x => x.Id);
        b.Property(x => x.Id).ValueGeneratedNever();
        b.Property(x => x.Name).HasMaxLength(100);
        b.HasIndex(x => x.Name).IsUnique();
        b.Property(x => x.KeyHash).HasMaxLength(128);
        b.Property(x => x.ReportedVersion).HasMaxLength(64);
        b.Property(x => x.RowVersion).IsRowVersion();
    }
}

internal sealed class SyncLeaseConfiguration : IEntityTypeConfiguration<SyncLease>
{
    public void Configure(EntityTypeBuilder<SyncLease> b)
    {
        b.ToTable("Leases", SyncSchema.Name);
        b.HasKey(x => x.TournamentId);
        b.Property(x => x.TournamentId).ValueGeneratedNever();
        b.Property(x => x.TournamentName).HasMaxLength(256);
        b.Property(x => x.RowVersion).IsRowVersion();
        b.HasIndex(x => x.OwnerNodeId);
    }
}

internal sealed class SyncConflictConfiguration : IEntityTypeConfiguration<SyncConflict>
{
    public void Configure(EntityTypeBuilder<SyncConflict> b)
    {
        b.ToTable("Conflicts", SyncSchema.Name);
        b.HasKey(x => x.Id);
        b.Property(x => x.Id).ValueGeneratedNever();
        b.Property(x => x.EntityType).HasMaxLength(200);
        b.Property(x => x.EntityKey).HasMaxLength(400);
        b.Property(x => x.IncomingPayload).HasMaxLength(-1);
        b.Property(x => x.CurrentPayload).HasMaxLength(-1);
        b.Property(x => x.Error).HasMaxLength(2000);
        b.Property(x => x.ResolutionReason).HasMaxLength(1000);
        b.Property(x => x.RowVersion).IsRowVersion();
        b.HasIndex(x => new { x.Status, x.DetectedAt });
        b.HasIndex(x => new { x.EntityType, x.EntityKey });
    }
}

internal sealed class SyncLocalStateConfiguration : IEntityTypeConfiguration<SyncLocalState>
{
    public void Configure(EntityTypeBuilder<SyncLocalState> b)
    {
        b.ToTable("LocalState", SyncSchema.Name, t => t.HasCheckConstraint("CK_LocalState_Single", "[Id] = 1"));
        b.HasKey(x => x.Id);
        b.Property(x => x.Id).ValueGeneratedNever();
        b.Property(x => x.LastError).HasMaxLength(2000);
    }
}

internal sealed class SessionRevocationNoticeConfiguration : IEntityTypeConfiguration<SessionRevocationNotice>
{
    public void Configure(EntityTypeBuilder<SessionRevocationNotice> b)
    {
        b.ToTable("SessionRevocationNotices", SyncSchema.Name);
        b.HasKey(x => x.Id);
        b.Property(x => x.Id).ValueGeneratedNever();
        b.Property(x => x.ReasonKey).HasMaxLength(100);
        b.HasIndex(x => x.UserId);
    }
}
