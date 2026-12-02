using Amos.Modules.Tournaments.Settings;

namespace Amos.Modules.Competition.Domain.Standings;

/// <summary>Tower statistics of one counted game. Null = not entered (never treated as 0, §33).</summary>
public sealed record GameTowers(int? TeamATowersDestroyed, int? TeamBTowersDestroyed)
{
    public bool IsComplete => TeamATowersDestroyed is not null && TeamBTowersDestroyed is not null;
}

/// <summary>
/// A completed match with its official result. Voided and Friendly matches are never passed in.
/// <see cref="IsTieBreak"/> matches only feed the TieBreakMatch criterion.
/// </summary>
public sealed record MatchRecord(
    Guid MatchId,
    Guid TeamAId,
    Guid TeamBId,
    int TeamAScore,
    int TeamBScore,
    Guid? WinnerTeamId,
    int BestOf,
    bool IsTieBreak,
    IReadOnlyList<GameTowers> Games)
{
    public bool Involves(Guid teamId) => TeamAId == teamId || TeamBId == teamId;

    public Guid? ResolvedWinner =>
        WinnerTeamId is { } w && (w == TeamAId || w == TeamBId) ? w
        : TeamAScore > TeamBScore ? TeamAId
        : TeamBScore > TeamAScore ? TeamBId
        : null;
}

public sealed record StandingsInput(
    IReadOnlyCollection<Guid> TeamIds,
    IReadOnlyList<MatchRecord> Matches,
    RankingSettings Ranking,
    IReadOnlyDictionary<Guid, decimal>? Deductions = null,
    IReadOnlyDictionary<Guid, decimal>? Adjustments = null,
    IReadOnlySet<Guid>? DisqualifiedTeams = null);

public sealed record StandingsWarning(string Code, Guid? MatchId = null, Guid? TeamId = null);

public static class ExplanationOutcomes
{
    /// <summary>The criterion separated the team from (some of) the tied teams.</summary>
    public const string Separated = "Separated";
    /// <summary>The criterion was evaluated but the teams stayed equal.</summary>
    public const string Equal = "Equal";
    public const string SkippedIncompleteData = "SkippedIncompleteData";
    public const string SkippedIncompleteHeadToHead = "SkippedIncompleteHeadToHead";
    public const string NotAvailable = "NotAvailable";
    public const string Unresolved = "Unresolved";
    public const string Disqualified = "Disqualified";
}

/// <summary>One evaluated tie-breaker step for a team (§33.1 Ranking Explanation).</summary>
public sealed record ExplanationStep(string Criterion, string? Detail, string Outcome, int TeamsCompared);

/// <summary>
/// Why a team is at its position: <see cref="DecidedBy"/> is the criterion that finally separated it
/// (null when it was never tied, or when the tie is still pending).
/// </summary>
public sealed record RankingExplanation(string? DecidedBy, string? DecidedByDetail, bool PendingTieBreak, IReadOnlyList<ExplanationStep> Steps);

public sealed record TeamStanding(
    Guid TeamId,
    int MatchesPlayed,
    int MatchesWon,
    int MatchesLost,
    int GamesWon,
    int GamesLost,
    decimal BasePoints,
    decimal DeductionPoints,
    decimal AdjustmentPoints,
    int? TowersDestroyed,
    int? TowersLost,
    bool TowerDataComplete,
    bool IsDisqualified,
    int CalculatedRank,
    bool IsPendingTieBreak,
    int? TieGroup,
    RankingExplanation Explanation)
{
    public int GameDifference => GamesWon - GamesLost;
    public decimal RankingPoints => BasePoints - DeductionPoints + AdjustmentPoints;
    public int? TowerDifference => TowersDestroyed is { } d && TowersLost is { } l ? d - l : null;
}

public sealed record StandingsResult(IReadOnlyList<TeamStanding> Standings, IReadOnlyList<StandingsWarning> Warnings)
{
    public bool TowerDataComplete => Standings.All(s => s.TowerDataComplete);
    public bool HasPendingTieBreak => Standings.Any(s => s.IsPendingTieBreak);
}
