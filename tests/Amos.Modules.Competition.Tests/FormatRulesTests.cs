using Amos.Modules.Competition.Domain;
using Amos.Modules.Competition.Domain.Engine;
using Amos.Modules.Tournaments.Settings;

namespace Amos.Modules.Competition.Tests;

/// <summary>Swiss "first to 3" with decisive BO5, bracket Best Of per round, deciding-game minimum Best Of.</summary>
public sealed class FormatRulesTests
{
    [Theory]
    [InlineData(3, 0, "Advanced")]
    [InlineData(3, 2, "Advanced")]
    [InlineData(0, 3, "Eliminated")]
    [InlineData(2, 3, "Eliminated")]
    [InlineData(2, 2, "Active")]
    [InlineData(0, 0, "Active")]
    public void Swiss_first_to_three(int wins, int losses, string expected) =>
        Assert.Equal(expected, FormatRules.SwissStatus(wins, losses, 3, 3).ToString());

    [Fact]
    public void Swiss_without_limits_keeps_every_team_active() =>
        Assert.Equal(SwissTeamStatus.Active, FormatRules.SwissStatus(9, 9, null, null));

    [Theory]
    // Round 1-2: nothing can be decided → stage default (BO3).
    [InlineData(0, 0, 0, 0, null)]
    [InlineData(1, 0, 1, 0, null)]
    [InlineData(0, 1, 0, 1, null)]
    [InlineData(1, 1, 1, 1, null)]
    // Round 3: 2-0 vs 2-0 (advancement), 0-2 vs 0-2 (elimination) → BO5.
    [InlineData(2, 0, 2, 0, 5)]
    [InlineData(0, 2, 0, 2, 5)]
    // Round 4: 2-1 and 1-2 pools, round 5: 2-2 → BO5.
    [InlineData(2, 1, 2, 1, 5)]
    [InlineData(1, 2, 1, 2, 5)]
    [InlineData(2, 2, 2, 2, 5)]
    public void Swiss_decisive_pairings_use_the_decisive_best_of(int aw, int al, int bw, int bl, int? expected) =>
        Assert.Equal(expected, FormatRules.SwissPairBestOf((aw, al), (bw, bl), 3, 3, 5));

    [Fact]
    public void Swiss_without_decisive_best_of_suggests_nothing() =>
        Assert.Null(FormatRules.SwissPairBestOf((2, 2), (2, 2), 3, 3, null));

    [Theory]
    [InlineData(BracketFormat.DoubleElimination, BracketSection.Upper, 1, "UB-R1")]
    [InlineData(BracketFormat.DoubleElimination, BracketSection.Lower, 1, "LB-R1")]
    [InlineData(BracketFormat.DoubleElimination, BracketSection.Lower, 4, "LB-R4")]
    [InlineData(BracketFormat.DoubleElimination, BracketSection.GrandFinal, 1, "GF")]
    [InlineData(BracketFormat.SingleElimination, BracketSection.Upper, 2, "R2")]
    public void Bracket_round_keys(BracketFormat format, BracketSection section, int round, string expected) =>
        Assert.Equal(expected, FormatRules.BracketRoundKey(new BracketNode { Format = format, Section = section, Round = round, Code = "x" }));

    [Fact]
    public void Bracket_best_of_map_is_validated_and_parsed()
    {
        var aic = new Dictionary<string, int> { ["UB-R1"] = 5, ["LB-R1"] = 5, ["UB-R2"] = 7, ["GF"] = 7 };
        Assert.True(FormatRules.IsValidBracketBestOf(aic));
        Assert.False(FormatRules.IsValidBracketBestOf(new Dictionary<string, int> { ["UB-R1"] = 4 }));
        Assert.False(FormatRules.IsValidBracketBestOf(new Dictionary<string, int> { ["Final"] = 7 }));
        var parsed = FormatRules.ParseBracketBestOf(System.Text.Json.JsonSerializer.Serialize(aic));
        Assert.Equal(5, parsed["LB-R1"]);
        Assert.Empty(FormatRules.ParseBracketBestOf(null));
    }

    [Theory]
    [InlineData(7, 7, true)]
    [InlineData(5, 7, false)]
    [InlineData(3, 7, false)]
    [InlineData(5, 5, true)]
    [InlineData(3, null, true)]
    public void Deciding_game_rules_respect_minimum_best_of(int bestOf, int? minimum, bool applies)
    {
        var d = MatchSettings.TechnicalDefault;
        var settings = d with { BestOf = bestOf, DecidingGame = d.DecidingGame with { MinimumBestOf = minimum } };
        Assert.Equal(applies, settings.DecidingGameRulesApply);
    }

    [Fact]
    public void Deciding_game_minimum_best_of_is_validated()
    {
        var d = MatchSettings.TechnicalDefault;
        (d with { DecidingGame = d.DecidingGame with { MinimumBestOf = 7 } }).Validate();
        Assert.ThrowsAny<Exception>(() => (d with { DecidingGame = d.DecidingGame with { MinimumBestOf = 4 } }).Validate());
    }
}
