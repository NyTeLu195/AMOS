using System.Text.Json;
using Amos.BuildingBlocks.Time;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Amos.BuildingBlocks.Realtime;

/// <summary>
/// Transactional outbox row (ADR-004). Realtime events are stored in the same transaction as the
/// business change and dispatched to SignalR only after commit.
/// </summary>
[Amos.BuildingBlocks.Persistence.NotSynchronized]
public sealed class OutboxMessage
{
    public long Id { get; private set; }
    public required string EventName { get; init; }
    /// <summary>Comma separated SignalR group names.</summary>
    public required string Targets { get; init; }
    public required string Payload { get; init; }
    public DateTime OccurredAt { get; init; }
    public DateTime? DispatchedAt { get; set; }
    public int Attempts { get; set; }
    public string? LastError { get; set; }
}

internal sealed class OutboxMessageConfiguration : IEntityTypeConfiguration<OutboxMessage>
{
    public void Configure(EntityTypeBuilder<OutboxMessage> b)
    {
        b.ToTable("OutboxMessages", "infra");
        b.HasKey(x => x.Id);
        b.Property(x => x.EventName).HasMaxLength(128);
        b.Property(x => x.Targets).HasMaxLength(2000);
        b.Property(x => x.Payload).HasMaxLength(-1);
        b.Property(x => x.LastError).HasMaxLength(2000);
        b.HasIndex(x => x.DispatchedAt).HasFilter("[DispatchedAt] IS NULL");
    }
}

/// <summary>SignalR group naming. The backend alone decides group membership (§40).</summary>
public static class RealtimeGroups
{
    public static string User(Guid userId) => $"user:{userId}";
    public static string Session(Guid sessionId) => $"session:{sessionId}";
    public static string Role(string role) => $"role:{role}";
    /// <summary>Referees, Referee Leads and Admins operating/monitoring a match (may see hidden draft).</summary>
    public static string MatchReferees(Guid matchId) => $"match:{matchId}:referees";
    /// <summary>OBS accounts watching a match (read-only, never receive unrevealed hidden draft).</summary>
    public static string MatchObs(Guid matchId) => $"match:{matchId}:obs";
    /// <summary>Accounts of one participating team inside a match room.</summary>
    public static string MatchTeam(Guid matchId, Guid teamId) => $"match:{matchId}:team:{teamId}";
    public const string Operations = "operations";
}

/// <summary>Events interpreted by the host dispatcher (connection management) in addition to being delivered.</summary>
public static class RealtimeSystemEvents
{
    /// <summary>Payload { userId }: the user's connections leave every match group and must call JoinMatch again (re-authorized).</summary>
    public const string MatchAccessRevoked = "realtime.matchAccessRevoked";
}

/// <summary>Envelope sent to clients. Message key + parameters are translated client-side (§43).</summary>
public sealed record RealtimeEnvelope(string Event, long Sequence, DateTime OccurredAt, object? Data);

public interface IRealtimePublisher
{
    /// <summary>Queues an event in the outbox; it is delivered after SaveChanges commits.</summary>
    void Publish(string eventName, object? data, params string[] targets);
}

public sealed class OutboxRealtimePublisher(Persistence.AmosDbContext db, IClock clock) : IRealtimePublisher
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public void Publish(string eventName, object? data, params string[] targets)
    {
        if (targets.Length == 0) return;
        db.OutboxMessages.Add(new OutboxMessage
        {
            EventName = eventName,
            Targets = string.Join(',', targets.Distinct()),
            Payload = JsonSerializer.Serialize(data, JsonOptions),
            OccurredAt = clock.UtcNow,
        });
    }
}
