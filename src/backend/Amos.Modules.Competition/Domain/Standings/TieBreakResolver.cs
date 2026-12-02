using Amos.Modules.Tournaments.Settings;
using static Amos.Modules.Competition.Domain.Standings.StandingsCalculator;

namespace Amos.Modules.Competition.Domain.Standings;

/// <summary>
/// Applies tie-breakers in configured order to groups of tied teams (§33). Each criterion only splits the
/// group it receives; sub-groups continue with the next criterion. Head-to-Head uses Mini Standings that
/// only consider matches among the currently tied teams and restart recursively on every smaller sub-group
/// (§33.1). Statistic criteria are skipped – never computed with 0 – when data is incomplete.
/// </summary>
internal sealed class TieBreakResolver(
    IReadOnlyDictionary<Guid, TeamAccumulator> teams,
    IReadOnlyList<ScoredMatch> regular,
    IReadOnlyList<ScoredMatch> tieBreakMatches,
    IReadOnlyList<string> criteria)
{
    public const string DetailMatchWins = "MatchWins";
    public const string DetailRankingPoints = "RankingPoints";
    public const string DetailGameDifference = "GameDifference";

    private readonly Dictionary<Guid, List<ExplanationStep>> _steps = new();
    private readonly Dictionary<Guid, (string Criterion, string? Detail)> _decided = new();

    public List<List<Guid>> Resolve(List<Guid> group, int criterionIndex)
    {
        if (group.Count <= 1) return [group];
        if (criterionIndex >= criteria.Count) return [group];

        var criterion = criteria[criterionIndex];
        var parts = criterion switch
        {
            TieBreakerCriteria.HeadToHead => HeadToHead(group),
            TieBreakerCriteria.TieBreakMatch => TieBreakMatch(group),
            TieBreakerCriteria.HeadToHeadTowersDestroyed or TieBreakerCriteria.HeadToHeadTowerDifference => HeadToHeadTowers(group, criterion),
            _ => Overall(group, criterion),
        };
        if (parts is null || parts.Count <= 1) return Resolve(group, criterionIndex + 1);

        var result = new List<List<Guid>>();
        foreach (var part in parts)
        {
            if (part.Count == 1) result.Add(part);
            else result.AddRange(Resolve(part, criterionIndex + 1));
        }
        return result;
    }

    public void Step(Guid teamId, string criterion, string? detail, string outcome, int teamsCompared)
    {
        if (!_steps.TryGetValue(teamId, out var list)) _steps[teamId] = list = [];
        list.Add(new ExplanationStep(criterion, detail, outcome, teamsCompared));
    }

    public RankingExplanation Explain(Guid teamId, bool pending)
    {
        var steps = _steps.TryGetValue(teamId, out var list) ? list : [];
        return _decided.TryGetValue(teamId, out var d) && !pending
            ? new RankingExplanation(d.Criterion, d.Detail, false, steps)
            : new RankingExplanation(null, null, pending, steps);
    }

    // ------------------------------------------------------------------ overall criteria
    private List<List<Guid>>? Overall(List<Guid> group, string criterion)
    {
        var values = new Dictionary<Guid, decimal>();
        foreach (var t in group)
        {
            var a = teams[t];
            decimal? v = criterion switch
            {
                TieBreakerCriteria.MatchWins => a.Won,
                TieBreakerCriteria.RankingPoints => a.TotalPoints,
                TieBreakerCriteria.GameDifference => a.GamesWon - a.GamesLost,
                TieBreakerCriteria.GameWins => a.GamesWon,
                TieBreakerCriteria.TotalTowersDestroyed => a.TowersComplete ? a.TowersDestroyed : null,
                // Fewer towers lost is better: negate so that "higher is better" holds for every criterion.
                TieBreakerCriteria.TotalTowersLost => a.TowersComplete ? -a.TowersLost : null,
                TieBreakerCriteria.TowerDifference => a.TowersComplete ? a.TowersDestroyed - a.TowersLost : null,
                _ => null,
            };
            if (v is null)
            {
                var outcome = TieBreakerCriteria.All.Contains(criterion) ? ExplanationOutcomes.SkippedIncompleteData : ExplanationOutcomes.NotAvailable;
                foreach (var x in group) Step(x, criterion, null, outcome, group.Count);
                return null;
            }
            values[t] = v.Value;
        }
        return Partition(group, values, criterion, null);
    }

    // ------------------------------------------------------------------ head-to-head (Mini Standings)
    private List<List<Guid>>? HeadToHead(List<Guid> group)
    {
        if (!AllPairsPlayed(group))
        {
            foreach (var t in group) Step(t, TieBreakerCriteria.HeadToHead, null, ExplanationOutcomes.SkippedIncompleteHeadToHead, group.Count);
            return null;
        }
        return MiniStandings(group);
    }

    /// <summary>
    /// Mini Standings among <paramref name="group"/> only: head-to-head match wins, then head-to-head points,
    /// then head-to-head game difference. As soon as a sub-criterion splits the group, every remaining tied
    /// sub-group restarts the Mini Standings restricted to its own members (recursive).
    /// </summary>
    private List<List<Guid>> MiniStandings(List<Guid> group)
    {
        var matches = regular.Where(m => m.IsBetween(group)).ToList();
        foreach (var detail in new[] { DetailMatchWins, DetailRankingPoints, DetailGameDifference })
        {
            var values = group.ToDictionary(t => t, t => detail switch
            {
                DetailMatchWins => matches.Count(m => m.Winner == t),
                DetailRankingPoints => matches.Where(m => m.Match.Involves(t)).Sum(m => m.PointsOf(t)),
                _ => (decimal)matches.Where(m => m.Match.Involves(t)).Sum(m => m.GamesOf(t) - m.GamesAgainst(t)),
            });
            var parts = Partition(group, values, TieBreakerCriteria.HeadToHead, detail);
            if (parts.Count <= 1) continue;

            var result = new List<List<Guid>>();
            foreach (var part in parts)
            {
                if (part.Count == 1) result.Add(part);
                else result.AddRange(MiniStandings(part));
            }
            return result;
        }
        return [group];
    }

    private List<List<Guid>>? HeadToHeadTowers(List<Guid> group, string criterion)
    {
        if (!AllPairsPlayed(group))
        {
            foreach (var t in group) Step(t, criterion, null, ExplanationOutcomes.SkippedIncompleteHeadToHead, group.Count);
            return null;
        }
        var matches = regular.Where(m => m.IsBetween(group)).ToList();
        if (matches.Any(m => !m.TowersComplete))
        {
            foreach (var t in group) Step(t, criterion, null, ExplanationOutcomes.SkippedIncompleteData, group.Count);
            return null;
        }
        var values = group.ToDictionary(t => t, t =>
        {
            var own = matches.Where(m => m.Match.Involves(t)).Sum(m => m.TowersOf(t));
            var against = matches.Where(m => m.Match.Involves(t)).Sum(m => m.TowersAgainst(t));
            return (decimal)(criterion == TieBreakerCriteria.HeadToHeadTowersDestroyed ? own : own - against);
        });
        return Partition(group, values, criterion, null);
    }

    // ------------------------------------------------------------------ tie-break matches
    private List<List<Guid>>? TieBreakMatch(List<Guid> group)
    {
        if (!tieBreakMatches.Any(m => m.IsBetween(group)))
        {
            foreach (var t in group) Step(t, TieBreakerCriteria.TieBreakMatch, null, ExplanationOutcomes.NotAvailable, group.Count);
            return null;
        }
        return TieBreakMini(group);
    }

    private List<List<Guid>> TieBreakMini(List<Guid> group)
    {
        var matches = tieBreakMatches.Where(m => m.IsBetween(group)).ToList();
        if (matches.Count == 0) return [group];
        var values = group.ToDictionary(t => t, t => (decimal)matches.Count(m => m.Winner == t));
        var parts = Partition(group, values, TieBreakerCriteria.TieBreakMatch, null);
        if (parts.Count <= 1) return [group];
        var result = new List<List<Guid>>();
        foreach (var part in parts)
        {
            if (part.Count == 1) result.Add(part);
            else result.AddRange(TieBreakMini(part));
        }
        return result;
    }

    // ------------------------------------------------------------------ helpers
    private bool AllPairsPlayed(List<Guid> group)
    {
        for (var i = 0; i < group.Count; i++)
            for (var j = i + 1; j < group.Count; j++)
            {
                var a = group[i];
                var b = group[j];
                if (!regular.Any(m => m.Match.Involves(a) && m.Match.Involves(b))) return false;
            }
        return true;
    }

    /// <summary>Splits by value, higher first, and records the explanation of every team.</summary>
    private List<List<Guid>> Partition(List<Guid> group, IReadOnlyDictionary<Guid, decimal> values, string criterion, string? detail)
    {
        var parts = group.GroupBy(t => values[t]).OrderByDescending(g => g.Key).Select(g => g.OrderBy(t => t).ToList()).ToList();
        var split = parts.Count > 1;
        foreach (var part in parts)
            foreach (var t in part)
            {
                Step(t, criterion, detail, split ? ExplanationOutcomes.Separated : ExplanationOutcomes.Equal, group.Count);
                if (split && part.Count == 1) _decided[t] = (criterion, detail);
            }
        return parts;
    }
}
