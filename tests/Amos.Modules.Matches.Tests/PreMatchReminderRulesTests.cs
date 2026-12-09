using Amos.BuildingBlocks.Errors;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Tournaments.Settings;

namespace Amos.Modules.Matches.Tests;

public class PreMatchReminderRulesTests
{
    private static readonly DateTime Deadline = new(2026, 12, 9, 10, 0, 0, DateTimeKind.Utc);
    private static readonly int[] Offsets = [1440, 60];

    [Fact]
    public void Nothing_before_the_first_offset() =>
        Assert.Null(PreMatchReminderRules.DueOffset(Deadline, Deadline.AddHours(-25), Offsets, new HashSet<int>()));

    [Fact]
    public void Day_before_then_hour_before()
    {
        Assert.Equal(1440, PreMatchReminderRules.DueOffset(Deadline, Deadline.AddHours(-23), Offsets, new HashSet<int>()));
        Assert.Null(PreMatchReminderRules.DueOffset(Deadline, Deadline.AddHours(-2), Offsets, new HashSet<int> { 1440 }));
        Assert.Equal(60, PreMatchReminderRules.DueOffset(Deadline, Deadline.AddMinutes(-30), Offsets, new HashSet<int> { 1440 }));
        Assert.Null(PreMatchReminderRules.DueOffset(Deadline, Deadline.AddMinutes(-10), Offsets, new HashSet<int> { 1440, 60 }));
    }

    [Fact]
    public void Several_offsets_reached_at_once_give_the_nearest_only() =>
        Assert.Equal(60, PreMatchReminderRules.DueOffset(Deadline, Deadline.AddMinutes(-20), Offsets, new HashSet<int>()));

    [Fact]
    public void Nothing_after_the_deadline() =>
        Assert.Null(PreMatchReminderRules.DueOffset(Deadline, Deadline, Offsets, new HashSet<int>()));

    [Theory]
    [InlineData(0, 0, 0, true)]   // nothing registered yet
    [InlineData(2, 1, 0, true)]   // a draft not sent
    [InlineData(2, 0, 1, true)]   // a rejected item not sent again
    [InlineData(3, 0, 0, false)]  // all sent (pending / approved)
    public void Items_reminder(int total, int drafts, int rejected, bool expected) =>
        Assert.Equal(expected, PreMatchReminderRules.ItemsNeedReminder(total, drafts, rejected));

    [Fact]
    public void Deadline_normalized_to_the_second()
    {
        var d = PreMatchReminderRules.Normalize(Deadline.AddTicks(1234567)); // + 0.123 s
        Assert.Equal(Deadline, d);
        Assert.Equal(DateTimeKind.Utc, d.Kind);
    }

    [Fact]
    public void Reminder_settings_default_to_a_day_and_an_hour_before()
    {
        var rule = (MatchSettings.TechnicalDefault with { Reminders = null }).RemindersRule;
        Assert.True(rule.Lineup);
        Assert.True(rule.Items);
        Assert.Equal([1440, 60], rule.MinutesBefore);
    }

    [Fact]
    public void Reminder_settings_are_inherited_unless_overridden()
    {
        var season = new SettingsOverride { Reminders = new SubmissionReminders(true, false, [180]) }.ApplyTo(MatchSettings.TechnicalDefault);
        Assert.Equal(new[] { 180 }, season.RemindersRule.MinutesBefore);
        Assert.False(season.RemindersRule.Items);
        var stage = new SettingsOverride { BestOf = 5 }.ApplyTo(season);
        Assert.Same(season.Reminders, stage.Reminders);
    }

    [Theory]
    [InlineData(new[] { 1440, 60 }, true)]
    [InlineData(new[] { 5 }, true)]
    [InlineData(new[] { 4 }, false)]                         // under 5 minutes
    [InlineData(new[] { 60, 60 }, false)]                    // duplicate
    [InlineData(new[] { 43201 }, false)]                     // over 30 days
    [InlineData(new[] { 10, 20, 30, 40, 50, 60, 70 }, false)] // more than 6
    [InlineData(new int[0], false)]                          // reminders on without a time
    public void Reminder_times_are_validated(int[] minutes, bool valid)
    {
        var settings = MatchSettings.TechnicalDefault with { Reminders = new SubmissionReminders(true, true, minutes) };
        if (valid) settings.Validate();
        else Assert.Throws<ValidationException>(settings.Validate);
    }

    [Fact]
    public void No_reminder_times_are_fine_when_both_kinds_are_off() =>
        (MatchSettings.TechnicalDefault with { Reminders = new SubmissionReminders(false, false, []) }).Validate();
}
