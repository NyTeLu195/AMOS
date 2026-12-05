using Amos.Modules.Matches.Application;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Tournaments.Settings;

namespace Amos.Modules.Matches.Tests;

public class GameStatisticsRulesTests
{
    private static readonly Guid TeamA = Guid.NewGuid();
    private static readonly Guid TeamB = Guid.NewGuid();
    private static readonly Guid[] Lineup = Enumerable.Range(0, 10).Select(_ => Guid.NewGuid()).ToArray();

    private static Dictionary<string, StatisticRequirement> Settings(StatisticRequirement all = StatisticRequirement.Optional, params (string Field, StatisticRequirement Req)[] overrides)
    {
        var s = StatisticFields.All.ToDictionary(f => f, _ => all);
        foreach (var (field, req) in overrides) s[field] = req;
        return s;
    }

    private static GameStatisticsData Data(IReadOnlyList<PlayerStatisticsInput>? players = null, IReadOnlyList<TeamStatisticsInput>? teams = null,
        int? duration = null, Guid? mvp = null, IReadOnlyList<string>? shots = null) => new(duration, teams, players, mvp, shots, null);

    private static List<PlayerStatisticsInput> FullKda() => Lineup.Select(p => new PlayerStatisticsInput(p, 1, 2, 3)).ToList();

    private static GameStatisticsProblem? Validate(Dictionary<string, StatisticRequirement> settings, GameStatisticsData data) =>
        GameStatisticsRules.Validate(settings, TeamA, TeamB, Lineup, data);

    [Fact]
    public void Nothing_entered_passes_when_all_optional() => Assert.Null(Validate(Settings(), Data()));

    [Fact]
    public void Partial_kda_passes_when_optional() =>
        Assert.Null(Validate(Settings(), Data([new PlayerStatisticsInput(Lineup[0], 5, null, 2)])));

    [Fact]
    public void Required_kda_needs_every_lineup_player()
    {
        var settings = Settings(StatisticRequirement.Optional, (StatisticFields.PlayerKda, StatisticRequirement.Required));
        Assert.Null(Validate(settings, Data(FullKda())));
        var missing = FullKda().Skip(1).ToList();
        Assert.Equal(new GameStatisticsProblem(MatchErrors.StatisticRequired, StatisticFields.PlayerKda), Validate(settings, Data(missing)));
        var incomplete = FullKda();
        incomplete[3] = incomplete[3] with { Deaths = null };
        Assert.Equal(MatchErrors.StatisticRequired, Validate(settings, Data(incomplete))?.Code);
    }

    [Fact]
    public void Disabled_field_rejected_when_entered()
    {
        var settings = Settings(StatisticRequirement.Optional, (StatisticFields.Duration, StatisticRequirement.Disabled));
        Assert.Equal(new GameStatisticsProblem(MatchErrors.StatisticDisabled, StatisticFields.Duration), Validate(settings, Data(duration: 900)));
    }

    [Fact]
    public void Negative_values_rejected() =>
        Assert.Equal(MatchErrors.StatisticInvalid, Validate(Settings(), Data([new PlayerStatisticsInput(Lineup[0], -1, 0, 0)]))?.Code);

    [Fact]
    public void Player_outside_lineup_rejected() =>
        Assert.Equal(MatchErrors.StatisticInvalid, Validate(Settings(), Data([new PlayerStatisticsInput(Guid.NewGuid(), 1, 1, 1)]))?.Code);

    [Fact]
    public void Mvp_outside_lineup_rejected() =>
        Assert.Equal(MatchErrors.StatisticInvalid, Validate(Settings(), Data(mvp: Guid.NewGuid()))?.Code);

    [Fact]
    public void Duplicate_player_rejected() =>
        Assert.Equal(MatchErrors.StatisticInvalid,
            Validate(Settings(), Data([new PlayerStatisticsInput(Lineup[0], 1, 1, 1), new PlayerStatisticsInput(Lineup[0], 2, 2, 2)]))?.Code);

    [Fact]
    public void Foreign_or_duplicate_team_rejected()
    {
        var row = new TeamStatisticsInput(TeamA, 3, 10, null, null);
        Assert.Equal(MatchErrors.StatisticInvalid, Validate(Settings(), Data(teams: [row with { TeamId = Guid.NewGuid() }]))?.Code);
        Assert.Equal(MatchErrors.StatisticInvalid, Validate(Settings(), Data(teams: [row, row]))?.Code);
    }

    [Fact]
    public void Required_team_statistic_needs_both_teams()
    {
        var settings = Settings(StatisticRequirement.Optional, (StatisticFields.TowersDestroyed, StatisticRequirement.Required));
        Assert.Equal(new GameStatisticsProblem(MatchErrors.StatisticRequired, StatisticFields.TowersDestroyed),
            Validate(settings, Data(teams: [new TeamStatisticsInput(TeamA, 7, null, null, null)])));
        Assert.Null(Validate(settings, Data(teams: [new TeamStatisticsInput(TeamA, 7, null, null, null), new TeamStatisticsInput(TeamB, 2, null, null, null)])));
    }

    [Fact]
    public void Several_screenshots_satisfy_a_required_screenshot()
    {
        var settings = Settings(overrides: (StatisticFields.ResultScreenshot, StatisticRequirement.Required));
        Assert.Equal(new GameStatisticsProblem(MatchErrors.StatisticRequired, StatisticFields.ResultScreenshot), Validate(settings, Data(shots: ["", " "])));
        Assert.Null(Validate(settings, Data(shots: ["evidence/a1/one.png", "evidence/b2/two.png"])));
    }

    [Fact]
    public void Screenshots_must_be_evidence_paths_and_at_most_ten()
    {
        Assert.Equal(MatchErrors.StatisticInvalid, Validate(Settings(), Data(shots: ["logos/x.png"]))?.Code);
        var eleven = Enumerable.Range(0, ResultScreenshots.Max + 1).Select(i => $"evidence/aa/{i}.png").ToList();
        Assert.Equal(MatchErrors.StatisticInvalid, Validate(Settings(), Data(shots: eleven))?.Code);
        Assert.Null(Validate(Settings(), Data(shots: eleven.Take(ResultScreenshots.Max).ToList())));
    }

    [Fact]
    public void Screenshot_paths_round_trip_as_json_without_duplicates()
    {
        var json = ResultScreenshots.Serialize(["evidence/a1/one.png", " evidence/a1/one.png ", "evidence/b2/two.png", ""]);
        Assert.Equal("[\"evidence/a1/one.png\",\"evidence/b2/two.png\"]", json);
        Assert.Equal(["evidence/a1/one.png", "evidence/b2/two.png"], ResultScreenshots.Parse(json));
        Assert.Empty(ResultScreenshots.Parse("not json"));
    }
}
