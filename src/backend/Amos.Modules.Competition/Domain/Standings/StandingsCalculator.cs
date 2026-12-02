using Amos.Modules.Tournaments.Settings;

namespace Amos.Modules.Competition.Domain.Standings;

/// <summary>
/// Pure standings calculation (§32, §33): metrics from official results, ranking points by configured mode,
/// separately stored deductions / adjustments, then tie-breakers in the configured order with recursive
/// Mini Standings for Head-to-Head. Unresolved ties are reported as Pending Tie-break – never decided
/// arbitrarily and never by creating a tie-break match.
/// </summary>
public static class StandingsCalculator
{
    public static StandingsResult Calculate(StandingsInput input)
    {
        var warnings = new List<StandingsWarning>();
        var teams = new Dictionary<Guid, TeamAccumulator>();
        foreach (var t in input.TeamIds) teams.TryAdd(t, new TeamAccumulator(t));

        var regular = new List<ScoredMatch>();
        var tieBreakMatches = new List<ScoredMatch>();
        foreach (var m in input.Matches)
        {
            if (m.TeamAId == m.TeamBId) continue;
            teams.TryAdd(m.TeamAId, new TeamAccumulator(m.TeamAId));
            teams.TryAdd(m.TeamBId, new TeamAccumulator(m.TeamBId));
            if (m.ResolvedWinner is not { } winner)
            {
                warnings.Add(new StandingsWarning(CompetitionWarnings.MatchWithoutWinner, m.MatchId));
                continue;
            }

            if (m.IsTieBreak)
            {
                tieBreakMatches.Add(new ScoredMatch(m, winner, 0, 0));
                continue;
            }

            var (pa, pb, ruleMissing) = RankingPointsCalculator.ForMatch(m, input.Ranking);
            if (ruleMissing) warnings.Add(new StandingsWarning(CompetitionWarnings.ScoreRuleMissing, m.MatchId));
            var scored = new ScoredMatch(m, winner, pa, pb);
            regular.Add(scored);
            teams[m.TeamAId].Add(scored);
            teams[m.TeamBId].Add(scored);
        }

        var disqualified = input.DisqualifiedTeams ?? new HashSet<Guid>();
        foreach (var acc in teams.Values)
        {
            acc.Deduction = input.Deductions?.GetValueOrDefault(acc.TeamId) ?? 0;
            acc.Adjustment = input.Adjustments?.GetValueOrDefault(acc.TeamId) ?? 0;
            if (!acc.TowersComplete) warnings.Add(new StandingsWarning(CompetitionWarnings.TowerDataIncomplete, TeamId: acc.TeamId));
        }

        var criteria = input.Ranking.TieBreakers.Count > 0 ? input.Ranking.TieBreakers : TieBreakerCriteria.Default;
        var resolver = new TieBreakResolver(teams, regular, tieBreakMatches, criteria);

        var active = teams.Keys.Where(t => !disqualified.Contains(t)).OrderBy(t => t).ToList();
        var excluded = teams.Keys.Where(disqualified.Contains).OrderBy(t => t).ToList();
        var ordered = new List<(List<Guid> Part, bool Disqualified)>();
        ordered.AddRange(resolver.Resolve(active, 0).Select(p => (p, false)));
        foreach (var t in excluded) resolver.Step(t, ExplanationOutcomes.Disqualified, null, ExplanationOutcomes.Disqualified, excluded.Count);
        ordered.AddRange(resolver.Resolve(excluded, 0).Select(p => (p, true)));

        var standings = new List<TeamStanding>();
        var position = 1;
        var tieGroup = 0;
        foreach (var (part, isDq) in ordered)
        {
            var pending = part.Count > 1 && !isDq;
            int? group = pending ? ++tieGroup : null;
            foreach (var teamId in part.OrderBy(t => t))
            {
                var a = teams[teamId];
                if (pending) resolver.Step(teamId, ExplanationOutcomes.Unresolved, null, ExplanationOutcomes.Unresolved, part.Count);
                standings.Add(new TeamStanding(
                    teamId, a.Played, a.Won, a.Lost, a.GamesWon, a.GamesLost, a.BasePoints, Math.Abs(a.Deduction), a.Adjustment,
                    a.TowersComplete ? a.TowersDestroyed : null, a.TowersComplete ? a.TowersLost : null, a.TowersComplete,
                    isDq, position, pending, group, resolver.Explain(teamId, pending)));
            }
            position += part.Count;
        }

        if (tieGroup > 0) warnings.Add(new StandingsWarning(CompetitionWarnings.PendingTieBreak));
        return new StandingsResult(standings, warnings);
    }

    internal sealed record ScoredMatch(MatchRecord Match, Guid Winner, decimal TeamAPoints, decimal TeamBPoints)
    {
        public Guid TeamA => Match.TeamAId;
        public Guid TeamB => Match.TeamBId;
        public bool IsBetween(IReadOnlyCollection<Guid> group) => group.Contains(TeamA) && group.Contains(TeamB);
        public int GamesOf(Guid team) => team == TeamA ? Match.TeamAScore : Match.TeamBScore;
        public int GamesAgainst(Guid team) => team == TeamA ? Match.TeamBScore : Match.TeamAScore;
        public decimal PointsOf(Guid team) => team == TeamA ? TeamAPoints : TeamBPoints;
        public bool TowersComplete => Match.Games.All(g => g.IsComplete);
        public int TowersOf(Guid team) => Match.Games.Sum(g => (team == TeamA ? g.TeamATowersDestroyed : g.TeamBTowersDestroyed) ?? 0);
        public int TowersAgainst(Guid team) => Match.Games.Sum(g => (team == TeamA ? g.TeamBTowersDestroyed : g.TeamATowersDestroyed) ?? 0);
    }

    internal sealed class TeamAccumulator(Guid teamId)
    {
        public Guid TeamId { get; } = teamId;
        public int Played { get; private set; }
        public int Won { get; private set; }
        public int Lost { get; private set; }
        public int GamesWon { get; private set; }
        public int GamesLost { get; private set; }
        public decimal BasePoints { get; private set; }
        public decimal Deduction { get; set; }
        public decimal Adjustment { get; set; }
        public int TowersDestroyed { get; private set; }
        public int TowersLost { get; private set; }
        public bool TowersComplete { get; private set; } = true;
        public decimal TotalPoints => BasePoints - Math.Abs(Deduction) + Adjustment;

        public void Add(ScoredMatch m)
        {
            Played++;
            if (m.Winner == TeamId) Won++; else Lost++;
            GamesWon += m.GamesOf(TeamId);
            GamesLost += m.GamesAgainst(TeamId);
            BasePoints += m.PointsOf(TeamId);
            // Missing tower values make the total incomplete; they are never counted as 0 (§33).
            if (!m.TowersComplete) TowersComplete = false;
            else
            {
                TowersDestroyed += m.TowersOf(TeamId);
                TowersLost += m.TowersAgainst(TeamId);
            }
        }
    }
}
