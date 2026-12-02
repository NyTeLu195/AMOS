using Amos.Modules.Competition.Domain;
using Amos.Modules.Competition.Domain.Standings;
using Amos.Modules.Tournaments.Settings;
using static Amos.Modules.Competition.Tests.TestData;

namespace Amos.Modules.Competition.Tests;

public sealed class StandingsMetricsTests
{
    [Fact]
    public void Computes_matches_games_and_difference_from_official_results()
    {
        var r = Calculate([A, B, C], [Match(A, B, 2, 0), Match(A, C, 2, 1), Match(B, C, 1, 2)]);

        var a = r.Row(A);
        Assert.Equal((2, 2, 0, 4, 1, 3), (a.MatchesPlayed, a.MatchesWon, a.MatchesLost, a.GamesWon, a.GamesLost, a.GameDifference));
        var c = r.Row(C);
        Assert.Equal((2, 1, 1, 3, 3, 0), (c.MatchesPlayed, c.MatchesWon, c.MatchesLost, c.GamesWon, c.GamesLost, c.GameDifference));
        Assert.Equal([A, C, B], r.Standings.OrderBy(s => s.CalculatedRank).Select(s => s.TeamId));
    }

    [Fact]
    public void Team_without_matches_is_listed_with_zero_played()
    {
        var r = Calculate([A, B, C], [Match(A, B, 2, 0)]);
        Assert.Equal(0, r.Row(C).MatchesPlayed);
        Assert.Equal(3, r.Standings.Count);
    }

    [Fact]
    public void Forfeit_official_result_counts_even_without_games()
    {
        // Match loss BO5 (§31.6): official 0-3 although the team led 2-1 in actual result.
        var r = Calculate([A, B], [Match(A, B, 0, 3, bestOf: 5)]);
        Assert.Equal(1, r.Row(B).MatchesWon);
        Assert.Equal(3, r.Row(B).GamesWon);
        Assert.Equal(-3, r.Row(A).GameDifference);
    }

    [Fact]
    public void Tie_break_matches_do_not_change_regular_metrics()
    {
        var r = Calculate([A, B], [Match(A, B, 2, 1), Match(B, A, 2, 0, tieBreak: true)]);
        Assert.Equal(1, r.Row(A).MatchesPlayed);
        Assert.Equal(0, r.Row(B).MatchesWon);
    }

    [Fact]
    public void Match_without_winner_is_ignored_with_warning()
    {
        var m = Match(A, B, 1, 1);
        var r = Calculate([A, B], [m]);
        Assert.Equal(0, r.Row(A).MatchesPlayed);
        Assert.Contains(r.Warnings, w => w.Code == CompetitionWarnings.MatchWithoutWinner && w.MatchId == m.MatchId);
    }
}

public sealed class RankingPointsTests
{
    [Fact]
    public void Per_match_win_uses_configured_points()
    {
        var ranking = new RankingSettings(RankingPointsMode.PerMatchWin, 3, 0, [], TieBreakerCriteria.Default);
        var r = Calculate([A, B], [Match(A, B, 2, 1)], ranking);
        Assert.Equal(3, r.Row(A).RankingPoints);
        Assert.Equal(0, r.Row(B).RankingPoints);
    }

    [Fact]
    public void Per_game_win_gives_points_to_both_teams()
    {
        var ranking = new RankingSettings(RankingPointsMode.PerGameWin, 0, 1, [], TieBreakerCriteria.Default);
        var r = Calculate([A, B], [Match(A, B, 3, 2, bestOf: 5)], ranking);
        Assert.Equal(3, r.Row(A).RankingPoints);
        Assert.Equal(2, r.Row(B).RankingPoints);
    }

    [Fact]
    public void Per_score_uses_rule_of_the_match_best_of()
    {
        ScorePointsRule[] rules = [new(5, 3, 0, 3, 0), new(5, 3, 1, 3, 0), new(5, 3, 2, 2, 1), new(3, 2, 1, 5, 4)];
        var ranking = new RankingSettings(RankingPointsMode.PerScore, 0, 0, rules, TieBreakerCriteria.Default);
        var r = Calculate([A, B, C], [Match(A, B, 3, 2, bestOf: 5), Match(C, A, 3, 0, bestOf: 5), Match(B, C, 2, 1, bestOf: 3)], ranking);
        Assert.Equal(2 + 0, r.Row(A).BasePoints);
        Assert.Equal(1 + 5, r.Row(B).BasePoints);
        Assert.Equal(3 + 4, r.Row(C).BasePoints);
        Assert.DoesNotContain(r.Warnings, w => w.Code == CompetitionWarnings.ScoreRuleMissing);
    }

    [Fact]
    public void Per_score_without_rule_gives_no_points_and_warns()
    {
        var ranking = new RankingSettings(RankingPointsMode.PerScore, 0, 0, [new(5, 3, 0, 3, 0)], TieBreakerCriteria.Default);
        var m = Match(A, B, 3, 2, bestOf: 5);
        var r = Calculate([A, B], [m], ranking);
        Assert.Equal(0, r.Row(A).BasePoints);
        Assert.Contains(r.Warnings, w => w.Code == CompetitionWarnings.ScoreRuleMissing && w.MatchId == m.MatchId);
    }

    [Fact]
    public void Deductions_and_adjustments_are_kept_separately_and_change_the_ranking()
    {
        var r = Calculate([A, B, C], [Match(A, C, 2, 0), Match(B, C, 2, 0), Match(A, B, 2, 1)],
            Ranking(TieBreakerCriteria.RankingPoints, TieBreakerCriteria.GameDifference),
            deductions: new() { [A] = 2m }, adjustments: new() { [C] = 0.5m });

        var a = r.Row(A);
        Assert.Equal(2, a.BasePoints);
        Assert.Equal(2, a.DeductionPoints);
        Assert.Equal(0, a.RankingPoints);
        Assert.Equal(2, a.MatchesWon); // results are untouched
        Assert.Equal(0.5m, r.Row(C).RankingPoints);
        Assert.Equal([B, C, A], r.Standings.OrderBy(s => s.CalculatedRank).Select(s => s.TeamId));
    }

    [Fact]
    public void Negative_deduction_values_are_still_subtracted()
    {
        var r = Calculate([A, B], [Match(A, B, 2, 0)], deductions: new() { [A] = -1m });
        Assert.Equal(1, r.Row(A).DeductionPoints);
        Assert.Equal(0, r.Row(A).RankingPoints);
    }
}

public sealed class TieBreakerTests
{
    [Fact]
    public void Tie_breakers_are_applied_in_configured_order()
    {
        // BO5. A: 2 wins, GD -1. B: 1 win, GD +1. With MatchWins first A is above B; with GameDifference first B is above A.
        MatchRecord[] matches =
        [
            Match(A, C, 3, 2, 5), Match(A, D, 3, 2, 5), Match(B, A, 3, 0, 5), Match(C, B, 3, 2, 5), Match(D, B, 3, 2, 5), Match(C, D, 3, 0, 5),
        ];

        var winsFirst = Calculate([A, B, C, D], matches, Ranking(TieBreakerCriteria.MatchWins, TieBreakerCriteria.GameDifference));
        var gdFirst = Calculate([A, B, C, D], matches, Ranking(TieBreakerCriteria.GameDifference, TieBreakerCriteria.MatchWins));

        Assert.Equal([C, A, B, D], winsFirst.Standings.OrderBy(s => s.CalculatedRank).Select(s => s.TeamId));
        Assert.Equal([C, B, A, D], gdFirst.Standings.OrderBy(s => s.CalculatedRank).Select(s => s.TeamId));
        Assert.Equal(TieBreakerCriteria.GameDifference, gdFirst.Row(B).Explanation.DecidedBy);
        Assert.Equal(TieBreakerCriteria.GameDifference, winsFirst.Row(B).Explanation.DecidedBy);
        Assert.Equal(TieBreakerCriteria.GameDifference, winsFirst.Row(A).Explanation.DecidedBy);
    }

    [Fact]
    public void Head_to_head_decides_two_tied_teams()
    {
        // A and B both 2-1 overall with equal game difference; B beat A.
        MatchRecord[] matches = [Match(B, A, 2, 1), Match(A, C, 2, 1), Match(A, D, 2, 1), Match(C, B, 2, 1), Match(B, D, 2, 1)];
        var r = Calculate([A, B, C, D], matches);
        Assert.Equal(r.Row(A).MatchesWon, r.Row(B).MatchesWon);
        Assert.Equal(r.Row(A).GameDifference, r.Row(B).GameDifference);
        Assert.Equal(1, r.Row(B).CalculatedRank);
        Assert.Equal(2, r.Row(A).CalculatedRank);
        Assert.Equal(TieBreakerCriteria.HeadToHead, r.Row(B).Explanation.DecidedBy);
        Assert.False(r.HasPendingTieBreak);
    }

    [Fact]
    public void Mini_standings_with_three_tied_teams_uses_only_their_matches()
    {
        // A > B > C > A cycle, all beat D. Overall everything equal except D. Head-to-head game difference:
        // A +1 (2-0, 1-2), C 0 (2-1, 1-2), B -1 (0-2, 2-1).
        MatchRecord[] matches =
        [
            Match(A, B, 2, 0), Match(B, C, 2, 1), Match(C, A, 2, 1),
            Match(A, D, 2, 1), Match(B, D, 2, 0), Match(C, D, 2, 0),
        ];
        var r = Calculate([A, B, C, D], matches, Ranking(TieBreakerCriteria.MatchWins, TieBreakerCriteria.RankingPoints, TieBreakerCriteria.HeadToHead));

        Assert.Equal([A, C, B, D], r.Standings.OrderBy(s => s.CalculatedRank).Select(s => s.TeamId));
        Assert.Equal(TieBreakerCriteria.HeadToHead, r.Row(A).Explanation.DecidedBy);
        Assert.Equal("GameDifference", r.Row(A).Explanation.DecidedByDetail);
        Assert.Contains(r.Row(A).Explanation.Steps, s => s.Criterion == TieBreakerCriteria.HeadToHead && s.Detail == "MatchWins" && s.Outcome == ExplanationOutcomes.Equal && s.TeamsCompared == 3);
    }

    [Fact]
    public void Mini_standings_restart_recursively_on_the_remaining_tied_teams()
    {
        // {A,B,C,D} all have 3 wins. Head-to-head among the four: A 3 wins, B/C/D 1 win each (cycle).
        // Among {B,C,D} only: GD B +1, D 0, C -1 → B, D, C. Including A's matches would tie B and D instead.
        MatchRecord[] matches =
        [
            Match(A, B, 2, 0), Match(A, C, 2, 1), Match(A, D, 2, 1),
            Match(B, C, 2, 0), Match(C, D, 2, 1), Match(D, B, 2, 1),
            Match(E, A, 2, 0), Match(F, A, 2, 0),
            Match(B, E, 2, 0), Match(B, F, 2, 0), Match(C, E, 2, 0), Match(C, F, 2, 0), Match(D, E, 2, 0), Match(D, F, 2, 0),
            Match(E, F, 2, 0),
        ];
        var r = Calculate([A, B, C, D, E, F], matches, Ranking(TieBreakerCriteria.MatchWins, TieBreakerCriteria.HeadToHead));

        Assert.All(new[] { A, B, C, D }, t => Assert.Equal(3, r.Row(t).MatchesWon));
        Assert.Equal([A, B, D, C], r.Standings.Where(s => s.MatchesWon == 3).OrderBy(s => s.CalculatedRank).Select(s => s.TeamId));
        Assert.Contains(r.Row(B).Explanation.Steps, s => s.Criterion == TieBreakerCriteria.HeadToHead && s.Detail == "GameDifference" && s.TeamsCompared == 3);
        Assert.False(r.HasPendingTieBreak);
    }

    [Fact]
    public void Unresolved_tie_is_pending_with_shared_rank()
    {
        // Perfect three-way cycle with identical scores.
        MatchRecord[] matches = [Match(A, B, 2, 1), Match(B, C, 2, 1), Match(C, A, 2, 1)];
        var r = Calculate([A, B, C], matches);

        Assert.True(r.HasPendingTieBreak);
        Assert.All(r.Standings, s =>
        {
            Assert.True(s.IsPendingTieBreak);
            Assert.Equal(1, s.CalculatedRank);
            Assert.Equal(1, s.TieGroup);
            Assert.True(s.Explanation.PendingTieBreak);
            Assert.Null(s.Explanation.DecidedBy);
        });
        Assert.Contains(r.Warnings, w => w.Code == CompetitionWarnings.PendingTieBreak);
        Assert.Contains(r.Row(A).Explanation.Steps, s => s.Criterion == TieBreakerCriteria.TieBreakMatch && s.Outcome == ExplanationOutcomes.NotAvailable);
    }

    [Fact]
    public void Completed_tie_break_match_resolves_the_tie()
    {
        MatchRecord[] matches = [Match(A, B, 2, 1), Match(B, A, 2, 1), Match(B, A, 1, 0, bestOf: 1, tieBreak: true)];
        var r = Calculate([A, B], matches);
        Assert.False(r.HasPendingTieBreak);
        Assert.Equal(1, r.Row(B).CalculatedRank);
        Assert.Equal(TieBreakerCriteria.TieBreakMatch, r.Row(B).Explanation.DecidedBy);
    }

    [Fact]
    public void Head_to_head_is_skipped_when_tied_teams_did_not_all_meet()
    {
        // A and C tied overall, never played each other.
        MatchRecord[] matches = [Match(A, B, 2, 0), Match(C, D, 2, 0)];
        var r = Calculate([A, B, C, D], matches, Ranking(TieBreakerCriteria.MatchWins, TieBreakerCriteria.HeadToHead));
        Assert.True(r.Row(A).IsPendingTieBreak);
        Assert.Contains(r.Row(A).Explanation.Steps, s => s.Criterion == TieBreakerCriteria.HeadToHead && s.Outcome == ExplanationOutcomes.SkippedIncompleteHeadToHead);
    }

    [Fact]
    public void Incomplete_tower_statistics_are_never_treated_as_zero()
    {
        // A has 5 towers in its counted game, B has a game without tower data. Treating null as 0 would rank A first.
        var m1 = Match(A, C, 2, 0, games: [new GameTowers(5, 1)]);
        var m2 = Match(B, D, 2, 0, games: [new GameTowers(null, 2)]);
        var r = Calculate([A, B, C, D], [m1, m2], Ranking(TieBreakerCriteria.MatchWins, TieBreakerCriteria.TotalTowersDestroyed));

        Assert.Null(r.Row(B).TowersDestroyed);
        Assert.Null(r.Row(B).TowerDifference);
        Assert.False(r.Row(B).TowerDataComplete);
        Assert.Equal(5, r.Row(A).TowersDestroyed);
        Assert.True(r.Row(A).IsPendingTieBreak);
        Assert.True(r.Row(B).IsPendingTieBreak);
        Assert.Contains(r.Row(A).Explanation.Steps, s => s.Criterion == TieBreakerCriteria.TotalTowersDestroyed && s.Outcome == ExplanationOutcomes.SkippedIncompleteData);
        Assert.Contains(r.Warnings, w => w.Code == CompetitionWarnings.TowerDataIncomplete && w.TeamId == B);
        Assert.False(r.TowerDataComplete);
    }

    [Fact]
    public void Complete_tower_statistics_decide_when_enabled()
    {
        var m1 = Match(A, C, 2, 0, games: [new GameTowers(5, 1), new GameTowers(6, 2)]);
        var m2 = Match(B, D, 2, 0, games: [new GameTowers(7, 0), new GameTowers(9, 3)]);
        var r = Calculate([A, B, C, D], [m1, m2], Ranking(TieBreakerCriteria.MatchWins, TieBreakerCriteria.TotalTowersDestroyed));
        Assert.Equal(1, r.Row(B).CalculatedRank);
        Assert.Equal(16, r.Row(B).TowersDestroyed);
        Assert.Equal(3, r.Row(B).TowersLost);
        Assert.Equal(13, r.Row(B).TowerDifference);
        Assert.Equal(TieBreakerCriteria.TotalTowersDestroyed, r.Row(B).Explanation.DecidedBy);
    }

    [Fact]
    public void Fewer_towers_lost_ranks_higher()
    {
        var m1 = Match(A, C, 2, 0, games: [new GameTowers(5, 4)]);
        var m2 = Match(B, D, 2, 0, games: [new GameTowers(5, 1)]);
        var r = Calculate([A, B, C, D], [m1, m2], Ranking(TieBreakerCriteria.MatchWins, TieBreakerCriteria.TotalTowersLost));
        Assert.Equal(1, r.Row(B).CalculatedRank);
        Assert.Equal(2, r.Row(A).CalculatedRank);
    }

    [Fact]
    public void Head_to_head_tower_difference_uses_only_matches_between_tied_teams()
    {
        // A and B tied 1-1 head-to-head with equal games; towers between them: A destroyed 9 and lost 6 (+3), B the opposite (-3).
        var ab = Match(A, B, 2, 1, games: [new GameTowers(5, 3), new GameTowers(0, 0), new GameTowers(4, 3)]);
        var ba = Match(B, A, 2, 1, games: [new GameTowers(0, 0), new GameTowers(0, 0), new GameTowers(0, 0)]);
        var r = Calculate([A, B], [ab, ba], Ranking(TieBreakerCriteria.MatchWins, TieBreakerCriteria.HeadToHead, TieBreakerCriteria.HeadToHeadTowerDifference));
        Assert.Equal(1, r.Row(A).CalculatedRank);
        Assert.Equal(TieBreakerCriteria.HeadToHeadTowerDifference, r.Row(A).Explanation.DecidedBy);
    }

    [Fact]
    public void Disqualified_teams_are_ranked_after_all_others_and_never_pending()
    {
        MatchRecord[] matches = [Match(A, B, 2, 0), Match(A, C, 2, 0)];
        var r = Calculate([A, B, C], matches, disqualified: [A]);
        Assert.Equal(3, r.Row(A).CalculatedRank);
        Assert.True(r.Row(A).IsDisqualified);
        Assert.False(r.Row(A).IsPendingTieBreak);
        Assert.Contains(r.Row(A).Explanation.Steps, s => s.Outcome == ExplanationOutcomes.Disqualified);
    }

    [Fact]
    public void Empty_tie_breaker_list_falls_back_to_default_order()
    {
        var r = Calculate([A, B], [Match(B, A, 2, 0)], new RankingSettings(RankingPointsMode.PerMatchWin, 1, 0, [], []));
        Assert.Equal(1, r.Row(B).CalculatedRank);
        Assert.Equal(TieBreakerCriteria.MatchWins, r.Row(B).Explanation.DecidedBy);
    }
}
