using System.Globalization;
using System.Text.RegularExpressions;

namespace Amos.Modules.Tournaments.Settings;

/// <summary>
/// How a pre-match team submission (Game 1 lineup, item requests) closes (ADR-055).
/// Disabled: teams do not submit at this level. Unlimited: open until the referee prepares the match (lineup) or the
/// match starts (items). FixedTime: at <see cref="SubmissionDeadline.Time"/> of the match day, or
/// <see cref="SubmissionDeadline.DaysBefore"/> days before it, in the event time zone. BeforeStart:
/// <see cref="SubmissionDeadline.MinutesBefore"/> before the scheduled start (follows a rescheduling).
/// </summary>
public enum DeadlineMode { Disabled, Unlimited, FixedTime, BeforeStart }

public sealed record SubmissionDeadline(DeadlineMode Mode, string? Time = null, int DaysBefore = 0, int MinutesBefore = 0)
{
    public const int MaxDaysBefore = 30;
    public const int MaxMinutesBefore = MaxDaysBefore * 24 * 60;
    public static SubmissionDeadline Off { get; } = new(DeadlineMode.Disabled);

    public bool Enabled => Mode != DeadlineMode.Disabled;

    /// <summary>
    /// The deadline in UTC, or null when there is none: Unlimited, or a match without a scheduled start (the rule
    /// cannot be applied yet, so the submission stays open).
    /// </summary>
    public DateTime? DeadlineUtc(DateTime? scheduledStartUtc, TimeZoneInfo zone)
    {
        if (scheduledStartUtc is not { } start) return null;
        start = DateTime.SpecifyKind(start, DateTimeKind.Utc);
        switch (Mode)
        {
            case DeadlineMode.BeforeStart:
                return start.AddMinutes(-MinutesBefore);
            case DeadlineMode.FixedTime:
            {
                if (!TryParseTime(Time, out var time)) return null;
                var localDay = TimeZoneInfo.ConvertTimeFromUtc(start, zone).Date.AddDays(-DaysBefore);
                var local = DateTime.SpecifyKind(localDay.Add(time), DateTimeKind.Unspecified);
                // A local time skipped by a daylight-saving change does not exist: take the hour after.
                if (zone.IsInvalidTime(local)) local = local.AddHours(1);
                return TimeZoneInfo.ConvertTimeToUtc(local, zone);
            }
            default:
                return null;
        }
    }

    /// <summary>Returns the invalid field name, or null.</summary>
    public string? Problem()
    {
        if (!Enum.IsDefined(Mode)) return "mode";
        if (Mode == DeadlineMode.FixedTime && (!TryParseTime(Time, out _) || DaysBefore is < 0 or > MaxDaysBefore)) return "time";
        if (Mode == DeadlineMode.BeforeStart && MinutesBefore is < 0 or > MaxMinutesBefore) return "minutesBefore";
        return null;
    }

    private static readonly Regex TimePattern = new(@"^([01]\d|2[0-3]):[0-5]\d$", RegexOptions.Compiled);

    public static bool TryParseTime(string? value, out TimeSpan time)
    {
        time = default;
        return value is not null && TimePattern.IsMatch(value)
            && TimeSpan.TryParseExact(value, @"hh\:mm", CultureInfo.InvariantCulture, out time);
    }
}

/// <summary>
/// Deadline reminders of the pre-match submissions (ADR-056): sent to the team account (web bell, and its Discord
/// channel when connected) <see cref="MinutesBefore"/> before the lineup / item deadline, or before the scheduled start
/// when the window has no deadline. Only teams that still have something to do are reminded.
/// </summary>
public sealed record SubmissionReminders(bool Lineup, bool Items, IReadOnlyList<int> MinutesBefore)
{
    public const int MaxCount = 6;
    public const int MinMinutes = 5;
    public const int MaxMinutes = SubmissionDeadline.MaxMinutesBefore;
    public static SubmissionReminders Default { get; } = new(true, true, [1440, 60]);

    /// <summary>Returns the invalid field name, or null.</summary>
    public string? Problem() =>
        MinutesBefore is null || MinutesBefore.Count > MaxCount || MinutesBefore.Distinct().Count() != MinutesBefore.Count
        || MinutesBefore.Any(m => m is < MinMinutes or > MaxMinutes) || ((Lineup || Items) && MinutesBefore.Count == 0)
            ? "minutesBefore" : null;
}

/// <summary>Event time zone of fixed-time deadlines (IANA or Windows id, or "UTC+07:00").</summary>
public static class EventTimeZone
{
    public const string Default = "Asia/Ho_Chi_Minh";

    public static bool TryResolve(string? id, out TimeZoneInfo zone)
    {
        id = string.IsNullOrWhiteSpace(id) ? Default : id.Trim();
        try
        {
            zone = TimeZoneInfo.FindSystemTimeZoneById(id);
            return true;
        }
        catch (Exception e) when (e is TimeZoneNotFoundException or InvalidTimeZoneException)
        {
        }
        var m = Regex.Match(id, @"^UTC([+-])(\d{2}):(\d{2})$");
        if (m.Success && int.Parse(m.Groups[2].Value) <= 14 && int.Parse(m.Groups[3].Value) < 60)
        {
            var offset = new TimeSpan(int.Parse(m.Groups[2].Value), int.Parse(m.Groups[3].Value), 0);
            if (m.Groups[1].Value == "-") offset = -offset;
            zone = TimeZoneInfo.CreateCustomTimeZone(id, offset, id, id);
            return true;
        }
        zone = TimeZoneInfo.Utc;
        return false;
    }

    /// <summary>The zone, or UTC+07:00 when the id cannot be resolved on this machine (missing tzdata).</summary>
    public static TimeZoneInfo Resolve(string? id) =>
        TryResolve(id, out var zone) ? zone
        : TryResolve(Default, out var fallback) ? fallback
        : TimeZoneInfo.CreateCustomTimeZone("UTC+07:00", TimeSpan.FromHours(7), "UTC+07:00", "UTC+07:00");
}
