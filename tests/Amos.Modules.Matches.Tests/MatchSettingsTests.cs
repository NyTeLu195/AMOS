using System.Text.Json.Nodes;
using Amos.Modules.Tournaments.Settings;

namespace Amos.Modules.Matches.Tests;

public class MatchSettingsTests
{
    [Fact]
    public void Team_confirmation_password_is_on_by_default() =>
        Assert.True(MatchSettings.TechnicalDefault.TeamConfirmationPassword);

    [Fact]
    public void Snapshot_stored_before_the_setting_existed_still_requires_the_password()
    {
        // A snapshot / system default serialized by an older version has no "teamConfirmationPassword" property.
        var json = JsonNode.Parse(SettingsJson.Serialize(MatchSettings.TechnicalDefault))!.AsObject();
        Assert.True(json.Remove("teamConfirmationPassword"));
        var restored = SettingsJson.Deserialize<MatchSettings>(json.ToJsonString())!;
        Assert.True(restored.TeamConfirmationPassword);
    }

    [Fact]
    public void Season_override_turns_the_password_off_and_lower_levels_inherit_it()
    {
        var season = new SettingsOverride { TeamConfirmationPassword = false }.ApplyTo(MatchSettings.TechnicalDefault);
        Assert.False(season.TeamConfirmationPassword);
        var stage = new SettingsOverride { BestOf = 5 }.ApplyTo(season);
        Assert.False(stage.TeamConfirmationPassword);
        Assert.True(new SettingsOverride { TeamConfirmationPassword = true }.ApplyTo(stage).TeamConfirmationPassword);
        // The override-acceptance password is a separate setting.
        Assert.True(season.OverridePasswordConfirmation);
    }

    [Fact]
    public void Setting_round_trips_through_the_snapshot_json()
    {
        var settings = MatchSettings.TechnicalDefault with { TeamConfirmationPassword = false };
        Assert.False(SettingsJson.Deserialize<MatchSettings>(SettingsJson.Serialize(settings))!.TeamConfirmationPassword);
    }
}
