using Amos.BuildingBlocks.Domain;

namespace Amos.Modules.Tournaments.Domain;

public enum TournamentStatus { Draft, Active, Completed, Archived }

public sealed class Tournament : AggregateRoot
{
    public string Code { get; set; } = null!;
    public string Name { get; set; } = null!;
    public string? ShortName { get; set; }
    public string? LogoPath { get; set; }
    public string? Description { get; set; }
    public TournamentStatus Status { get; set; } = TournamentStatus.Draft;
    /// <summary>Header image of the printed match reports (wide banner); null = the tournament logo (ADR-048).</summary>
    public string? ReportLogoPath { get; set; }
    /// <summary>Event title on the reports ("Arena of Valor International Championship 2026"); null = Name.</summary>
    public string? ReportTitle { get; set; }
    /// <summary>Notice under the Replacement Report; null = the default English text.</summary>
    public string? ReplacementNote { get; set; }
}

public enum SeasonStatus { Planned, Active, Completed, Cancelled }

/// <summary>Tournament management mode (§7). Never blocks Match Operations.</summary>
public enum ManagementMode { Manual, Hybrid, Automatic }

public sealed class Season : AggregateRoot
{
    public Guid TournamentId { get; set; }
    public string Code { get; set; } = null!;
    public string Name { get; set; } = null!;
    public DateOnly? StartDate { get; set; }
    public DateOnly? EndDate { get; set; }
    public SeasonStatus Status { get; set; } = SeasonStatus.Planned;
    public ManagementMode ManagementMode { get; set; } = ManagementMode.Manual;
    /// <summary>JSON <see cref="Settings.SettingsOverride"/>; null = inherit everything.</summary>
    public string? SettingsJson { get; set; }
    /// <summary>Default venue of the season's matches (ADR-055); stages, rounds and matches may override it.</summary>
    public Guid? VenueId { get; set; }
}

public sealed class SeasonTeam
{
    public Guid SeasonId { get; set; }
    public Guid TeamId { get; set; }
    public int? Seed { get; set; }
    public DateTime AddedAt { get; set; }
}

public enum StageType
{
    Default, RoundRobin, DoubleRoundRobin, GroupStage, Swiss, SingleElimination, DoubleElimination,
    Playoffs, UpperBracket, LowerBracket, GrandFinal,
}

public sealed class Stage : AggregateRoot
{
    public Guid SeasonId { get; set; }
    public string Name { get; set; } = null!;
    public StageType Type { get; set; }
    public int Order { get; set; }
    /// <summary>Auto-created stage for manual scheduling without Stage input (§6.4).</summary>
    public bool IsDefault { get; set; }
    public string? SettingsJson { get; set; }
    /// <summary>Venue of the stage's matches; null = the season's (ADR-055).</summary>
    public Guid? VenueId { get; set; }
}

public sealed class Group : AggregateRoot
{
    public Guid StageId { get; set; }
    public string Name { get; set; } = null!;
    public int Order { get; set; }
}

public sealed class GroupTeam
{
    public Guid GroupId { get; set; }
    public Guid TeamId { get; set; }
    public int? Seed { get; set; }
}

public enum TeamStatus { Active, Inactive }

public sealed class Team : AggregateRoot
{
    public string Code { get; set; } = null!;
    public string FullName { get; set; } = null!;
    public string ShortName { get; set; } = null!;
    public string? LogoPath { get; set; }
    public string? CountryRegion { get; set; }
    public string? Description { get; set; }
    public TeamStatus Status { get; set; } = TeamStatus.Active;
    /// <summary>The shared Team account (§11). One account per team.</summary>
    public Guid? AccountUserId { get; set; }
}

public enum PlayerPosition { DarkSlayerLane, Jungle, MidLane, DragonLane, Support }

public enum PlayerStatus { Active, Inactive, Retired }

public sealed class Player : AggregateRoot
{
    public string FullName { get; set; } = null!;
    public string InGameName { get; set; } = null!;
    public string? AvatarPath { get; set; }
    public DateOnly? DateOfBirth { get; set; }
    public string? Nationality { get; set; }
    public PlayerPosition? PrimaryPosition { get; set; }
    public PlayerPosition? SecondaryPosition { get; set; }
    public Guid? CurrentTeamId { get; set; }
    public PlayerStatus Status { get; set; } = PlayerStatus.Active;
}

public enum RosterMemberType { Player, Substitute, Coach, AssistantCoach, TeamManager }

/// <summary>
/// Season roster membership (§12.1). Removal is recorded (RemovedAt) instead of deleted so matches that
/// already used the player keep a consistent history.
/// </summary>
public sealed class RosterEntry : AggregateRoot
{
    public Guid SeasonId { get; set; }
    public Guid TeamId { get; set; }
    public Guid PlayerId { get; set; }
    public RosterMemberType? MemberType { get; set; }
    public bool IsEligible { get; set; } = true;
    public string? EligibilityNote { get; set; }
    public DateTime AddedAt { get; set; }
    public Guid? AddedBy { get; set; }
    public DateTime? RemovedAt { get; set; }
    public Guid? RemovedBy { get; set; }
    public string? RemovedReason { get; set; }
}

public enum TransferType { Join, Leave, Transfer, Loan, LoanEnd, FreeAgent }

public sealed class PlayerTransfer : Entity, IAuditable
{
    public Guid PlayerId { get; set; }
    public Guid? PreviousTeamId { get; set; }
    public Guid? NewTeamId { get; set; }
    public TransferType TransferType { get; set; }
    public DateOnly? JoinedDate { get; set; }
    public DateOnly? LeftDate { get; set; }
    public DateOnly? ContractStartDate { get; set; }
    public DateOnly? ContractEndDate { get; set; }
    public DateOnly? LoanStartDate { get; set; }
    public DateOnly? LoanEndDate { get; set; }
    public string? Notes { get; set; }
    public Guid? CreatedBy { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
}

public sealed class RefereeAssignment
{
    public Guid TournamentId { get; set; }
    public Guid UserId { get; set; }
    public DateTime AssignedAt { get; set; }
    public Guid? AssignedBy { get; set; }
}

/// <summary>Hero disabled for one tournament only (§14). Absence of a row = enabled.</summary>
public sealed class TournamentDisabledHero
{
    public Guid TournamentId { get; set; }
    public Guid HeroId { get; set; }
    public string? Reason { get; set; }
    public DateTime DisabledAt { get; set; }
    public Guid? DisabledBy { get; set; }
}

/// <summary>System Default configuration (single row, JSON <see cref="Settings.MatchSettings"/>).</summary>
public sealed class SystemDefaultSettings : IVersioned
{
    public int Id { get; set; } = 1;
    public string SettingsJson { get; set; } = null!;
    public DateTime UpdatedAt { get; set; }
    public Guid? UpdatedBy { get; set; }
    public byte[] RowVersion { get; set; } = Array.Empty<byte>();
}
