using System.Text.Json;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Amos.BuildingBlocks.Auditing;

/// <summary>
/// Immutable audit record (§42). Written in the same transaction as the business change.
/// Never contains passwords, tokens or device secrets.
/// </summary>
public sealed class AuditLog
{
    public long Id { get; private set; }
    public Guid? ActorUserId { get; init; }
    public string? ActorRole { get; init; }
    public required string Action { get; init; }
    public required string EntityType { get; init; }
    public string? EntityId { get; init; }
    public Guid? TournamentId { get; init; }
    public Guid? MatchId { get; init; }
    public Guid? GameId { get; init; }
    public string? OldValue { get; init; }
    public string? NewValue { get; init; }
    public string? Reason { get; init; }
    public DateTime Timestamp { get; init; }
    public Guid? SessionId { get; init; }
    public Guid? DeviceId { get; init; }
    public string? IpAddress { get; init; }
    public string? CorrelationId { get; init; }
}

internal sealed class AuditLogConfiguration : IEntityTypeConfiguration<AuditLog>
{
    public void Configure(EntityTypeBuilder<AuditLog> b)
    {
        b.ToTable("AuditLogs", "infra");
        b.HasKey(x => x.Id);
        b.Property(x => x.Action).HasMaxLength(128);
        b.Property(x => x.EntityType).HasMaxLength(128);
        b.Property(x => x.EntityId).HasMaxLength(128);
        b.Property(x => x.OldValue).HasMaxLength(-1);
        b.Property(x => x.NewValue).HasMaxLength(-1);
        b.Property(x => x.Reason).HasMaxLength(1000);
        b.Property(x => x.IpAddress).HasMaxLength(64);
        b.Property(x => x.CorrelationId).HasMaxLength(128);
        b.HasIndex(x => x.Timestamp);
        b.HasIndex(x => new { x.EntityType, x.EntityId });
        b.HasIndex(x => x.MatchId);
        b.HasIndex(x => x.TournamentId);
    }
}

public sealed record AuditScope(Guid? TournamentId = null, Guid? MatchId = null, Guid? GameId = null);

public interface IAuditLogger
{
    /// <summary>Adds an audit entry to the current unit of work; persisted on SaveChanges.</summary>
    void Log(string action, string entityType, object? entityId, object? oldValue = null, object? newValue = null,
        string? reason = null, AuditScope? scope = null);
}

public sealed class AuditLogger(Persistence.AmosDbContext db, ICurrentUser currentUser, IClock clock) : IAuditLogger
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public void Log(string action, string entityType, object? entityId, object? oldValue = null, object? newValue = null,
        string? reason = null, AuditScope? scope = null)
    {
        db.AuditLogs.Add(new AuditLog
        {
            ActorUserId = currentUser.UserId,
            ActorRole = currentUser is SystemUser ? "System" : currentUser.PrimaryRole(),
            Action = action,
            EntityType = entityType,
            EntityId = entityId?.ToString(),
            TournamentId = scope?.TournamentId,
            MatchId = scope?.MatchId,
            GameId = scope?.GameId,
            OldValue = Serialize(oldValue),
            NewValue = Serialize(newValue),
            Reason = reason,
            Timestamp = clock.UtcNow,
            SessionId = currentUser.SessionId,
            DeviceId = currentUser.DeviceId,
            IpAddress = currentUser.IpAddress,
            CorrelationId = currentUser.CorrelationId,
        });
    }

    private static string? Serialize(object? value) => value switch
    {
        null => null,
        string s => s,
        _ => JsonSerializer.Serialize(value, JsonOptions),
    };
}

/// <summary>Audit action names (§42).</summary>
public static class AuditActions
{
    public const string Login = "Authentication.Login";
    public const string LoginFailed = "Authentication.LoginFailed";
    public const string Logout = "Authentication.Logout";
    public const string SessionRevoked = "Session.Revoked";
    public const string DeviceRegistered = "Device.Registered";
    public const string DeviceApproved = "Device.Approved";
    public const string DeviceRejected = "Device.Rejected";
    public const string DeviceRevoked = "Device.Revoked";
    public const string DeviceUpdated = "Device.Updated";
    public const string DeviceAssigned = "Device.Assigned";
    /// <summary>Referee desk command to a strategy-room app (unlock / hide the window).</summary>
    public const string DeviceCommand = "Device.Command";
    public const string DeviceLogin = "Authentication.DeviceLogin";
    public const string UserCreated = "User.Created";
    public const string UserUpdated = "User.Updated";
    public const string PasswordReset = "User.PasswordReset";
    public const string RolePermissionsChanged = "Role.PermissionsChanged";
    public const string TournamentConfiguration = "Tournament.Configuration";
    public const string RosterModification = "Roster.Modification";
    public const string PlayerTransfer = "Player.Transfer";
    public const string MatchScheduling = "Match.Scheduling";
    public const string MatchReset = "Match.Reset";
    public const string ManualScheduling = "Match.ManualScheduling";
    public const string MatchPreparation = "Match.Preparation";
    public const string MatchReadyToStart = "Match.ReadyToStart";
    public const string MatchSelectionConfirmed = "Match.SelectionConfirmed";
    public const string MatchSelectionUnlocked = "Match.SelectionUnlocked";
    public const string CampSignature = "Match.CampSignature";
    public const string BanScreenCheck = "Match.BanScreenCheck";
    public const string MatchStart = "Match.Start";
    public const string ForceStart = "Match.ForceStart";
    public const string TeamView = "Match.TeamView";
    public const string DraftModification = "Draft.Modification";
    public const string DraftConfirmation = "Draft.Save";
    public const string HiddenDraftReveal = "Draft.HiddenReveal";
    public const string SideSelection = "Game.SideSelection";
    public const string Substitution = "Game.Substitution";
    public const string TeamConfirmation = "Team.Confirmation";
    public const string TimerAdjustment = "Timer.Adjustment";
    public const string RefereeOverride = "Referee.Override";
    public const string Approval = "Approval";
    public const string GameResult = "Game.Result";
    public const string GameStatisticsEdit = "Game.StatisticsEdit";
    public const string ResultModification = "Result.Modification";
    public const string Remake = "Game.Remake";
    public const string Incident = "Incident";
    public const string Violation = "Violation";
    public const string Penalty = "Penalty";
    public const string PenaltyRevocation = "Penalty.Revocation";
    public const string MatchCompletion = "Match.Completion";
    public const string RankingConfiguration = "Ranking.Configuration";
    public const string ManualRanking = "Ranking.Manual";
    public const string RankingPointAdjustment = "Ranking.PointAdjustment";
    public const string QualificationOverride = "Qualification.Override";
    public const string DataSynchronization = "Data.Synchronization";
    public const string HeroModification = "Hero.Modification";
    public const string HeroAvailability = "Hero.Availability";
    public const string HeroIconSample = "Hero.IconSample";
    public const string ConfigurationChanged = "Configuration.Changed";
    /// <summary>Venues (khu thi đấu), their areas and their assignment to seasons / stages / rounds (ADR-055).</summary>
    public const string VenueConfiguration = "Venue.Configuration";
    /// <summary>Game 1 lineup submitted by a team before the match (ADR-055).</summary>
    public const string LineupSubmission = "Team.LineupSubmission";
    /// <summary>Item requests: team edits / submissions and Referee Lead decisions (ADR-055).</summary>
    public const string ItemRequest = "Team.ItemRequest";
    /// <summary>Discord channel of a team: link code, connect, tags, language, disconnect (ADR-056).</summary>
    public const string DiscordLink = "Discord.Link";
}
