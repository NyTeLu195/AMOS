using Amos.Modules.Competition.Domain.Standings;
using Amos.Modules.Tournaments.Settings;

namespace Amos.Modules.Competition.Tests;

internal static class TestData
{
    /// <summary>Deterministic, ordered team ids (A &lt; B &lt; C ... by Guid comparison).</summary>
    public static Guid Team(int n) => new($"00000000-0000-0000-0000-{n:000000000000}");

    public static readonly Guid A = Team(1), B = Team(2), C = Team(3), D = Team(4), E = Team(5), F = Team(6);

    public static RankingSettings Ranking(params string[] tieBreakers) =>
        new(RankingPointsMode.PerMatchWin, 1, 0, [], tieBreakers.Length == 0 ? TieBreakerCriteria.Default : tieBreakers);

    /// <summary>A completed match; the winner is derived from the score.</summary>
    public static MatchRecord Match(Guid a, Guid b, int scoreA, int scoreB, int bestOf = 3, bool tieBreak = false, IReadOnlyList<GameTowers>? games = null) =>
        new(Guid.NewGuid(), a, b, scoreA, scoreB, null, bestOf, tieBreak, games ?? []);

    public static TeamStanding Row(this StandingsResult r, Guid team) => r.Standings.Single(s => s.TeamId == team);

    public static StandingsResult Calculate(IReadOnlyCollection<Guid> teams, IReadOnlyList<MatchRecord> matches, RankingSettings? ranking = null,
        Dictionary<Guid, decimal>? deductions = null, Dictionary<Guid, decimal>? adjustments = null, HashSet<Guid>? disqualified = null) =>
        StandingsCalculator.Calculate(new StandingsInput(teams, matches, ranking ?? Ranking(), deductions, adjustments, disqualified));
}
