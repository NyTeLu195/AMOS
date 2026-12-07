using System.Text.Json.Nodes;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Tournaments.Settings;

namespace Amos.Modules.Matches.Tests;

/// <summary>Pre-match submissions (ADR-055): deadlines, windows and item status transitions.</summary>
public class PreMatchRulesTests
{
    private static readonly TimeZoneInfo Plus7 = TimeZoneInfo.CreateCustomTimeZone("UTC+07:00", TimeSpan.FromHours(7), "UTC+07:00", "UTC+07:00");

    // 2026-12-10 19:00 at UTC+7.
    private static readonly DateTime Start = new(2026, 12, 10, 12, 0, 0, DateTimeKind.Utc);

    [Fact]
    public void Fixed_time_on_the_match_day_is_in_the_event_time_zone()
    {
        var rule = new SubmissionDeadline(DeadlineMode.FixedTime, "12:00");
        Assert.Equal(new DateTime(2026, 12, 10, 5, 0, 0, DateTimeKind.Utc), rule.DeadlineUtc(Start, Plus7));
    }

    [Fact]
    public void Fixed_time_days_before_counts_local_days()
    {
        // 06:30 local on 2026-12-11 is still 2026-12-10 23:30 UTC: the match day is the local one.
        var lateStart = new DateTime(2026, 12, 10, 23, 30, 0, DateTimeKind.Utc);
        var rule = new SubmissionDeadline(DeadlineMode.FixedTime, "18:00", DaysBefore: 1);
        Assert.Equal(new DateTime(2026, 12, 10, 11, 0, 0, DateTimeKind.Utc), rule.DeadlineUtc(lateStart, Plus7));
    }

    [Fact]
    public void Before_start_follows_the_scheduled_time()
    {
        var rule = new SubmissionDeadline(DeadlineMode.BeforeStart, MinutesBefore: 90);
        Assert.Equal(Start.AddMinutes(-90), rule.DeadlineUtc(Start, Plus7));
    }

    [Fact]
    public void No_deadline_without_a_start_or_when_unlimited()
    {
        Assert.Null(new SubmissionDeadline(DeadlineMode.BeforeStart, MinutesBefore: 60).DeadlineUtc(null, Plus7));
        Assert.Null(new SubmissionDeadline(DeadlineMode.Unlimited).DeadlineUtc(Start, Plus7));
    }

    [Theory]
    [InlineData("24:00")]
    [InlineData("7:30")]
    [InlineData(null)]
    public void Invalid_fixed_time_is_reported(string? time) =>
        Assert.Equal("time", new SubmissionDeadline(DeadlineMode.FixedTime, time).Problem());

    [Fact]
    public void Utc_offset_time_zone_ids_resolve()
    {
        Assert.True(EventTimeZone.TryResolve("UTC+07:00", out var zone));
        Assert.Equal(TimeSpan.FromHours(7), zone.BaseUtcOffset);
        Assert.False(EventTimeZone.TryResolve("Not/AZone", out _));
    }

    [Fact]
    public void Lineup_window_closes_at_the_deadline_and_when_the_match_is_prepared()
    {
        var rule = new SubmissionDeadline(DeadlineMode.BeforeStart, MinutesBefore: 60);
        Assert.True(PreMatchRules.LineupWindow(rule, Plus7, MatchStatus.Scheduled, Start, Start.AddMinutes(-61)).Open);
        var late = PreMatchRules.LineupWindow(rule, Plus7, MatchStatus.Scheduled, Start, Start.AddMinutes(-60));
        Assert.False(late.Open);
        Assert.Equal("deadline", late.Closed);
        Assert.Equal("match", PreMatchRules.LineupWindow(rule, Plus7, MatchStatus.Preparing, Start, Start.AddDays(-1)).Closed);
    }

    [Fact]
    public void Item_window_stays_open_while_the_match_is_being_prepared()
    {
        var rule = new SubmissionDeadline(DeadlineMode.Unlimited);
        Assert.True(PreMatchRules.ItemWindow(rule, Plus7, MatchStatus.WaitingForTeams, Start, Start).Open);
        Assert.Equal("match", PreMatchRules.ItemWindow(rule, Plus7, MatchStatus.InProgress, Start, Start).Closed);
    }

    [Fact]
    public void Disabled_rule_closes_the_window()
    {
        var w = PreMatchRules.ItemWindow(SubmissionDeadline.Off, Plus7, MatchStatus.Scheduled, Start, Start.AddDays(-3));
        Assert.False(w.Enabled);
        Assert.Equal("disabled", w.Closed);
    }

    [Theory]
    [InlineData(ItemRequestStatus.Draft, true, true, false)]
    [InlineData(ItemRequestStatus.Pending, false, false, true)]
    [InlineData(ItemRequestStatus.Approved, false, false, false)]
    [InlineData(ItemRequestStatus.Rejected, true, true, true)]
    [InlineData(ItemRequestStatus.Cancelled, false, false, false)]
    public void Team_actions_by_status(ItemRequestStatus status, bool edit, bool submit, bool cancel)
    {
        Assert.Equal(edit, PreMatchRules.TeamCanEdit(status));
        Assert.Equal(submit, PreMatchRules.TeamCanSubmit(status));
        Assert.Equal(cancel, PreMatchRules.TeamCanCancel(status));
    }

    [Fact]
    public void Approved_areas_must_be_a_non_empty_subset_of_the_requested_ones()
    {
        Guid a = Guid.NewGuid(), b = Guid.NewGuid(), c = Guid.NewGuid();
        Assert.True(PreMatchRules.ValidApproval([a, b], [a]));
        Assert.False(PreMatchRules.ValidApproval([a, b], []));
        Assert.False(PreMatchRules.ValidApproval([a, b], [a, c]));
        Assert.False(PreMatchRules.ValidApproval([a, b], [a, a]));
    }

    [Fact]
    public void Settings_stored_before_the_portal_existed_keep_the_web_room_and_no_submissions()
    {
        var json = JsonNode.Parse(SettingsJson.Serialize(MatchSettings.TechnicalDefault))!.AsObject();
        json.Remove("teamWebMatchAccess");
        json.Remove("lineupDeadline");
        json.Remove("itemDeadline");
        json.Remove("eventTimeZone");
        var restored = SettingsJson.Deserialize<MatchSettings>(json.ToJsonString())!;
        Assert.True(restored.TeamWebMatchAccess);
        Assert.False(restored.LineupDeadlineRule.Enabled);
        Assert.False(restored.ItemDeadlineRule.Enabled);
    }

    [Fact]
    public void Stage_override_sets_a_deadline_and_turns_the_web_room_off()
    {
        var stage = new SettingsOverride
        {
            TeamWebMatchAccess = false,
            ItemDeadline = new SubmissionDeadline(DeadlineMode.FixedTime, "20:00", DaysBefore: 1),
        }.ApplyTo(MatchSettings.TechnicalDefault);
        Assert.False(stage.TeamWebMatchAccess);
        Assert.Equal(DeadlineMode.FixedTime, stage.ItemDeadlineRule.Mode);
        Assert.False(stage.LineupDeadlineRule.Enabled);
        var restored = SettingsJson.Deserialize<MatchSettings>(SettingsJson.Serialize(stage))!;
        Assert.Equal("20:00", restored.ItemDeadlineRule.Time);
    }
}
