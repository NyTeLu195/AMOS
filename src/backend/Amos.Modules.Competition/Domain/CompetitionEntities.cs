using Amos.BuildingBlocks.Domain;
using Amos.Modules.Matches.Domain;

namespace Amos.Modules.Competition.Domain;

public enum QualificationStatus { Pending, Qualified, Eliminated }

/// <summary>Who decided the qualification status. Automatic calculation never overwrites a Manual decision (§7.4, §34).</summary>
public enum DecisionSource { Automatic, Manual }

/// <summary>
/// Persisted standings of one scope: Season (StageId null), Stage (GroupId null) or Group (§32–§34).
/// Calculated values are refreshed by recalculation; ManualRank / OfficialRank / manual qualification are
/// only changed by explicit Referee Lead / Admin actions. <see cref="Version"/> increases on every change.
/// </summary>
public sealed class StandingsTable : AggregateRoot
{
    public Guid TournamentId { get; set; }
    public Guid SeasonId { get; set; }
    public Guid? StageId { get; set; }
    public Guid? GroupId { get; set; }
    public int Version { get; set; }
    public DateTime? CalculatedAt { get; set; }
    /// <summary>JSON RankingSettings used by the last calculation (traceability of points / tie-breaker order).</summary>
    public string? RankingSettingsJson { get; set; }
    /// <summary>JSON list of StandingsWarning produced by the last calculation.</summary>
    public string? WarningsJson { get; set; }
    public bool TowerDataComplete { get; set; }
    public bool HasPendingTieBreak { get; set; }
    /// <summary>At least one team's CalculatedRank differs from its Manual / Official rank (§34 warning).</summary>
    public bool HasRankWarning { get; set; }
    /// <summary>All scheduled (non-cancelled) matches of the scope are completed.</summary>
    public bool ScopeCompleted { get; set; }
    public bool IsPublished { get; set; }
    public int PublishedVersion { get; set; }
    public DateTime? PublishedAt { get; set; }
    public Guid? PublishedBy { get; set; }
}

/// <summary>One team row of a <see cref="StandingsTable"/>.</summary>
public sealed class StandingEntry
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TableId { get; set; }
    public Guid TeamId { get; set; }

    public int MatchesPlayed { get; set; }
    public int MatchesWon { get; set; }
    public int MatchesLost { get; set; }
    public int GamesWon { get; set; }
    public int GamesLost { get; set; }
    public int GameDifference { get; set; }
    /// <summary>Points earned from official results only.</summary>
    public decimal BasePoints { get; set; }
    /// <summary>Ranking Point Deduction penalties (positive number, subtracted) – stored separately (§32).</summary>
    public decimal DeductionPoints { get; set; }
    /// <summary>Manual Ranking Point Adjustments (signed) – stored separately (§32, §34).</summary>
    public decimal AdjustmentPoints { get; set; }
    public decimal RankingPoints { get; set; }
    /// <summary>Null when tower statistics are incomplete: missing data is never treated as 0 (§33).</summary>
    public int? TowersDestroyed { get; set; }
    public int? TowersLost { get; set; }
    public int? TowerDifference { get; set; }
    public bool TowerDataComplete { get; set; }
    public bool IsDisqualified { get; set; }

    public int CalculatedRank { get; set; }
    public bool IsPendingTieBreak { get; set; }
    public int? TieGroup { get; set; }
    /// <summary>JSON RankingExplanation: which criterion decided the position (§33.1).</summary>
    public string ExplanationJson { get; set; } = "{}";

    public int? ManualRank { get; set; }
    public string? ManualRankReason { get; set; }
    public DateTime? ManualRankAt { get; set; }
    public Guid? ManualRankBy { get; set; }

    /// <summary>Rank published as official. Only changed by Publish (manual, or automatic publish in Automatic mode when nothing is manual).</summary>
    public int? OfficialRank { get; set; }
    public bool OfficialRankIsManual { get; set; }
    public bool RankWarning { get; set; }

    public QualificationStatus QualificationStatus { get; set; } = QualificationStatus.Pending;
    public DecisionSource QualificationSource { get; set; } = DecisionSource.Automatic;
    public string? QualificationReason { get; set; }
    public DateTime? QualificationDecidedAt { get; set; }
    public Guid? QualificationDecidedBy { get; set; }
}

/// <summary>Immutable snapshot of each official publication (versioning, §46).</summary>
public sealed class StandingsPublication
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TableId { get; set; }
    public int Version { get; set; }
    public DateTime PublishedAt { get; set; }
    public Guid? PublishedBy { get; set; }
    public bool IsAutomatic { get; set; }
    public string? Reason { get; set; }
    /// <summary>JSON list of the published rows.</summary>
    public string SnapshotJson { get; set; } = "[]";
}

/// <summary>
/// Manual Ranking Point Adjustment (§32, §34): stored apart from results and from penalty deductions.
/// Revoked instead of deleted to keep history. StageId null = applies to every table of the season.
/// </summary>
public sealed class RankingPointAdjustment : Entity, IAuditable
{
    public Guid TournamentId { get; set; }
    public Guid SeasonId { get; set; }
    public Guid? StageId { get; set; }
    public Guid TeamId { get; set; }
    public decimal Points { get; set; }
    public string Reason { get; set; } = null!;
    public Guid? CreatedBy { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
    public DateTime? RevokedAt { get; set; }
    public Guid? RevokedBy { get; set; }
    public string? RevokeReason { get; set; }
}

/// <summary>Per-stage competition engine options that do not belong to match settings.</summary>
public sealed class StageCompetitionSettings : IVersioned
{
    public Guid StageId { get; set; }
    /// <summary>Bracket slots are filled automatically after a match completes even when the season is not in Automatic mode.</summary>
    public bool AutoProgression { get; set; }
    /// <summary>Automatic qualification: teams ranked 1..N of each table qualify, the rest are eliminated once the scope is completed. Null = disabled.</summary>
    public int? QualifiedCount { get; set; }
    /// <summary>Swiss: a team with this many match wins advances and is no longer paired (null = no limit).</summary>
    public int? SwissWinsToAdvance { get; set; }
    /// <summary>Swiss: a team with this many match losses is eliminated and no longer paired (null = no limit).</summary>
    public int? SwissLossesToEliminate { get; set; }
    /// <summary>Swiss: Best Of of a pairing that can decide advancement or elimination (a team one win/loss from the limit).</summary>
    public int? SwissDecisiveBestOf { get; set; }
    /// <summary>Elimination brackets: Best Of per round key (<c>UB-R1</c>, <c>LB-R1</c>, <c>GF</c>, <c>R1</c>…), JSON object. Missing rounds use the stage setting.</summary>
    public string? BracketBestOfJson { get; set; }
    public DateTime UpdatedAt { get; set; }
    public Guid? UpdatedBy { get; set; }
    public byte[] RowVersion { get; set; } = Array.Empty<byte>();
}

/// <summary>A team that received a bye in a Swiss round (no match, no points by default).</summary>
public sealed class SwissBye
{
    public Guid StageId { get; set; }
    public Guid? GroupId { get; set; }
    public int Round { get; set; }
    public Guid TeamId { get; set; }
    public DateTime CreatedAt { get; set; }
}

public enum BracketFormat { SingleElimination, DoubleElimination }
public enum BracketSection { Upper, Lower, GrandFinal }
public enum BracketSlot { A, B }

/// <summary>
/// Pending: waiting for feeders. Ready: both teams known, no match yet. Scheduled: match linked.
/// Completed: winner known. Bye: one team advanced without a match. Void: no team will ever arrive.
/// </summary>
public enum BracketNodeState { Pending, Ready, Scheduled, Completed, Bye, Void }

/// <summary>
/// One slot of an elimination bracket. Progression is described by codes (unique per stage):
/// the winner goes to <see cref="WinnerToCode"/> / <see cref="WinnerToSlot"/>, the loser (double elimination)
/// to <see cref="LoserToCode"/> / <see cref="LoserToSlot"/>.
/// </summary>
public sealed class BracketNode : AggregateRoot
{
    public Guid SeasonId { get; set; }
    public Guid StageId { get; set; }
    public BracketFormat Format { get; set; }
    public string Code { get; set; } = null!;
    public BracketSection Section { get; set; }
    public int Round { get; set; }
    public int Position { get; set; }
    /// <summary>Display name of a hand-drawn match (e.g. "Chung kết nhánh thắng"); null = the code.</summary>
    public string? Name { get; set; }
    /// <summary>Best Of of this match; null = the bracket round setting, then the stage / season Best Of.</summary>
    public int? BestOf { get; set; }
    public int? SeedA { get; set; }
    public int? SeedB { get; set; }
    public Guid? TeamAId { get; set; }
    public Guid? TeamBId { get; set; }
    public string? WinnerToCode { get; set; }
    public BracketSlot? WinnerToSlot { get; set; }
    public string? LoserToCode { get; set; }
    public BracketSlot? LoserToSlot { get; set; }
    public BracketNodeState State { get; set; }
    public Guid? MatchId { get; set; }
    /// <summary>Planned start (UTC) set before the teams are known; copied to the match when it is created.</summary>
    public DateTime? ScheduledStartTime { get; set; }
    /// <summary>Side-selection privilege set before the teams are known (slot A = Team A of the match); copied to the match.</summary>
    public MatchTeamSlot? SidePriorityTeam { get; set; }
    public int? SidePriorityGames { get; set; }
    public Guid? WinnerTeamId { get; set; }
    public Guid? LoserTeamId { get; set; }
    /// <summary>Last progression warning code (e.g. downstream match already started).</summary>
    public string? Warning { get; set; }

    public Guid? Team(BracketSlot slot) => slot == BracketSlot.A ? TeamAId : TeamBId;

    public void SetTeam(BracketSlot slot, Guid? teamId)
    {
        if (slot == BracketSlot.A) TeamAId = teamId; else TeamBId = teamId;
    }
}

public enum CompetitionSignalKind { MatchCompleted, OfficialResultChanged }

/// <summary>
/// Queued by <c>IMatchResultObserver</c> inside the End Match transaction and processed afterwards by a
/// background worker, so standings / bracket automation can never block or fail Match Operations (§7.4).
/// </summary>
[Amos.BuildingBlocks.Persistence.NotSynchronized]
public sealed class CompetitionSignal
{
    public long Id { get; set; }
    public Guid MatchId { get; set; }
    public CompetitionSignalKind Kind { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? ProcessedAt { get; set; }
    public int Attempts { get; set; }
    public string? LastError { get; set; }
}
