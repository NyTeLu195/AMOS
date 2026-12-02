using Amos.Modules.Tournaments.Settings;

namespace Amos.Modules.Competition.Domain.Standings;

/// <summary>Ranking points earned by both teams in one match according to <see cref="RankingSettings"/> (§32).</summary>
public static class RankingPointsCalculator
{
    /// <returns>Points of team A and team B; <c>RuleMissing</c> when Per-Score mode has no rule for this Best Of / score.</returns>
    public static (decimal TeamA, decimal TeamB, bool RuleMissing) ForMatch(MatchRecord match, RankingSettings settings)
    {
        var winner = match.ResolvedWinner;
        switch (settings.Mode)
        {
            case RankingPointsMode.PerGameWin:
                return (match.TeamAScore * settings.PointsPerGameWin, match.TeamBScore * settings.PointsPerGameWin, false);

            case RankingPointsMode.PerScore:
                if (winner is null) return (0, 0, false);
                var winnerGames = winner == match.TeamAId ? match.TeamAScore : match.TeamBScore;
                var loserGames = winner == match.TeamAId ? match.TeamBScore : match.TeamAScore;
                var rule = settings.ScoreRules.FirstOrDefault(r =>
                    r.BestOf == match.BestOf && r.WinnerGames == winnerGames && r.LoserGames == loserGames);
                // No rule configured for this score: nothing is invented, the calculation reports a warning.
                if (rule is null) return (0, 0, true);
                return winner == match.TeamAId ? (rule.WinnerPoints, rule.LoserPoints, false) : (rule.LoserPoints, rule.WinnerPoints, false);

            default:
                if (winner is null) return (0, 0, false);
                return winner == match.TeamAId ? (settings.PointsPerMatchWin, 0m, false) : (0m, settings.PointsPerMatchWin, false);
        }
    }
}
