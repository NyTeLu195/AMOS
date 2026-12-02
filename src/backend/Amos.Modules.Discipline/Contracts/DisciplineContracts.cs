namespace Amos.Modules.Discipline.Contracts;

/// <summary>An effective Ranking Point Deduction penalty (§31.3, §32): stored separately, never changes results.</summary>
public sealed record RankingPointDeduction(Guid PenaltyId, Guid TeamId, Guid SeasonId, Guid? StageId, decimal Points, string Reason, DateTime EffectiveAt);

/// <summary>Read access for the Competition module.</summary>
public interface IRankingPenaltySource
{
    /// <summary>Active (not revoked) ranking point deductions for a season, optionally limited to a stage (stage-less deductions apply to all stages).</summary>
    Task<IReadOnlyList<RankingPointDeduction>> GetPointDeductionsAsync(Guid seasonId, Guid? stageId, CancellationToken ct);

    /// <summary>Teams disqualified in the season (Disqualification penalty in force).</summary>
    Task<IReadOnlySet<Guid>> GetDisqualifiedTeamsAsync(Guid seasonId, CancellationToken ct);
}
