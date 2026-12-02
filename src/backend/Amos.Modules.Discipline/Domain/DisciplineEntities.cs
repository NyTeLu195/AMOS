using Amos.BuildingBlocks.Domain;

namespace Amos.Modules.Discipline.Domain;

public enum IncidentType { TechnicalIssue, NetworkIssue, DeviceIssue, GameClientIssue, ServerIssue, PlayerHealthIssue, GamePause, RuleViolation, Other }
public enum IncidentSeverity { Low, Medium, High, Critical }
public enum IncidentStatus { Open, Investigating, InProgress, Resolved, Closed, Cancelled }

/// <summary>Incident before/during/after a match (§30). Recording only — the game client is never controlled.</summary>
public sealed class Incident : AggregateRoot
{
    public Guid TournamentId { get; set; }
    public Guid SeasonId { get; set; }
    public Guid? MatchId { get; set; }
    public Guid? GameId { get; set; }
    public Guid? AttemptId { get; set; }
    public Guid? RelatedTeamId { get; set; }
    public Guid? RelatedPlayerId { get; set; }
    public IncidentType IncidentType { get; set; }
    public IncidentSeverity Severity { get; set; }
    public string Description { get; set; } = null!;
    public DateTime StartedAt { get; set; }
    public DateTime? ResolvedAt { get; set; }
    /// <summary>JSON array of private evidence file paths.</summary>
    public string EvidenceJson { get; set; } = "[]";
    public Guid ReportedBy { get; set; }
    public Guid? ResolvedBy { get; set; }
    public string? ResolutionNotes { get; set; }
    public IncidentStatus Status { get; set; }

    public double? DurationSeconds => ResolvedAt is { } r ? (r - StartedAt).TotalSeconds : null;
}

public enum ViolationStatus { Open, UnderReview, PenaltyIssued, Dismissed, Closed }

public sealed class Violation : AggregateRoot
{
    public Guid TournamentId { get; set; }
    public Guid SeasonId { get; set; }
    public Guid? StageId { get; set; }
    public Guid? MatchId { get; set; }
    public Guid? GameId { get; set; }
    public Guid? TeamId { get; set; }
    public Guid? PlayerId { get; set; }
    public string ViolationType { get; set; } = null!;
    public string? RuleReference { get; set; }
    public string Description { get; set; } = null!;
    public IncidentSeverity Severity { get; set; }
    public string EvidenceJson { get; set; } = "[]";
    public Guid ReportedBy { get; set; }
    public DateTime ReportedAt { get; set; }
    public ViolationStatus Status { get; set; }
}

/// <summary>Supported penalties (§31.3).</summary>
public enum PenaltyType
{
    Warning, FormalWarning, Fine, BanSlotDeduction, SideSelectionLoss, SubstitutionRestriction, GameLoss, MatchLoss, Forfeit,
    Walkover, PlayerSuspension, TeamSuspension, RankingPointDeduction, PrizeDeduction, Disqualification,
}

public enum PenaltyTargetType { Team, Player }

/// <summary>Requested = Penalty Request awaiting Referee Lead/Admin decision (§31.4).</summary>
public enum PenaltyStatus { Requested, Active, Rejected, Revoked, Expired }

public sealed class Penalty : AggregateRoot
{
    public Guid TournamentId { get; set; }
    public Guid SeasonId { get; set; }
    public Guid? ViolationId { get; set; }
    public PenaltyType PenaltyType { get; set; }
    public PenaltyTargetType TargetType { get; set; }
    public Guid TargetId { get; set; }
    /// <summary>Game, Match, Stage, Season or Tournament.</summary>
    public string Scope { get; set; } = null!;
    /// <summary>Type-specific parameters (see <see cref="PenaltyParameters"/>).</summary>
    public string ParametersJson { get; set; } = "{}";
    public string Reason { get; set; } = null!;
    public DateTime EffectiveAt { get; set; }
    public DateTime? ExpiredAt { get; set; }
    public Guid RequestedBy { get; set; }
    public DateTime RequestedAt { get; set; }
    public Guid? IssuedBy { get; set; }
    public Guid? ApprovedBy { get; set; }
    public DateTime? DecidedAt { get; set; }
    public string? ReviewNotes { get; set; }
    public PenaltyStatus Status { get; set; }
    public Guid? RevokedBy { get; set; }
    public DateTime? RevokedAt { get; set; }
    public string? RevokedReason { get; set; }
    /// <summary>True when the penalty changed an official result (needs RevertPenalty on revocation).</summary>
    public bool ResultEffectApplied { get; set; }
    public Guid? MatchId { get; set; }
    public Guid? GameId { get; set; }

    public bool IsInForce(DateTime at) => Status == PenaltyStatus.Active && EffectiveAt <= at && (ExpiredAt is null || ExpiredAt > at);
}

/// <summary>Parameters by penalty type. Unused fields stay null.</summary>
public sealed record PenaltyParameters
{
    public Guid? MatchId { get; init; }
    public Guid? GameId { get; init; }
    public int? GameNumber { get; init; }
    /// <summary>BanSlotDeduction: number of ban slots removed.</summary>
    public int? BanSlots { get; init; }
    /// <summary>SubstitutionRestriction: max substitutions for the rest of the match (0 = none).</summary>
    public int? MaxSubstitutions { get; init; }
    /// <summary>RankingPointDeduction.</summary>
    public decimal? Points { get; init; }
    public Guid? StageId { get; init; }
    /// <summary>Fine / PrizeDeduction: administrative amount (no payment integration, §31.8).</summary>
    public decimal? Amount { get; init; }
    public string? Currency { get; init; }
    /// <summary>GameLoss of a drafted & played game: Referee decisions (§21, §23.1, §31.5).</summary>
    public bool? CountGlobalBanPick { get; init; }
    public bool? CountStatistics { get; init; }
    /// <summary>Disqualification policy (§31.7).</summary>
    public DisqualificationPolicy? DisqualificationPolicy { get; init; }
}

public enum DisqualificationPolicy { KeepPlayedForfeitRemaining, VoidPlayedCancelRemaining, ForfeitAll, DecideIndividually }

/// <summary>Per-tournament penalty catalog configuration (§31.3).</summary>
public sealed class TournamentPenaltyCatalog
{
    public Guid TournamentId { get; set; }
    public PenaltyType PenaltyType { get; set; }
    public bool IsEnabled { get; set; } = true;
    public string? DefaultParametersJson { get; set; }
    public int? DefaultDurationDays { get; set; }
}
