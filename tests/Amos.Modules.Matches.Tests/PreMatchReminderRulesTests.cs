using Amos.Modules.Matches.Domain;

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
}
