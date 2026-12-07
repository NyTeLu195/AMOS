using Amos.Modules.Tournaments.Settings;

namespace Amos.Modules.Matches.Domain;

public static class PreMatchErrors
{
    public const string WebMatchAccessDisabled = "TEAM_WEB_MATCH_DISABLED";
    public const string LineupDisabled = "LINEUP_SUBMISSION_DISABLED";
    public const string LineupClosed = "LINEUP_SUBMISSION_CLOSED";
    public const string ItemsDisabled = "ITEM_REQUESTS_DISABLED";
    public const string ItemsClosed = "ITEM_REQUESTS_CLOSED";
    public const string ItemNotFound = "ITEM_NOT_FOUND";
    public const string ItemInvalidState = "ITEM_INVALID_STATE";
    public const string ItemImagesRequired = "ITEM_IMAGES_REQUIRED";
    public const string ItemTooManyImages = "ITEM_TOO_MANY_IMAGES";
    public const string ItemAreasRequired = "ITEM_AREAS_REQUIRED";
    public const string ItemAreaInvalid = "ITEM_AREA_INVALID";
    public const string ItemQuantityInvalid = "ITEM_QUANTITY_INVALID";
    public const string VenueNotSet = "MATCH_VENUE_NOT_SET";
    public const string NotTeamMatch = "MATCH_NOT_OF_TEAM";
}

/// <summary>Whether a pre-match submission is open now (ADR-055).</summary>
/// <param name="Closed">Why it is closed: "disabled", "deadline" or "match" (prepared / started / over).</param>
public sealed record SubmissionWindow(string Mode, bool Enabled, DateTime? DeadlineUtc, bool Open, string? Closed);

public static class PreMatchRules
{
    public const int MaxImages = 3;
    public const int MaxQuantity = 999;

    /// <summary>
    /// Game 1 lineup: open while the match is not prepared yet (the referee owns the lineup once prepared) and the
    /// deadline has not passed.
    /// </summary>
    public static SubmissionWindow LineupWindow(SubmissionDeadline rule, TimeZoneInfo zone, MatchStatus status, DateTime? scheduledStart, DateTime now) =>
        Window(rule, zone, scheduledStart, now, status is MatchStatus.Scheduled or MatchStatus.Postponed);

    /// <summary>Items: open until the deadline, at the latest until the match starts.</summary>
    public static SubmissionWindow ItemWindow(SubmissionDeadline rule, TimeZoneInfo zone, MatchStatus status, DateTime? scheduledStart, DateTime now) =>
        Window(rule, zone, scheduledStart, now,
            status is MatchStatus.Scheduled or MatchStatus.Postponed or MatchStatus.Preparing or MatchStatus.WaitingForTeams);

    private static SubmissionWindow Window(SubmissionDeadline rule, TimeZoneInfo zone, DateTime? scheduledStart, DateTime now, bool matchAllows)
    {
        var mode = rule.Mode.ToString();
        if (!rule.Enabled) return new SubmissionWindow(mode, false, null, false, "disabled");
        var deadline = rule.DeadlineUtc(scheduledStart, zone);
        if (!matchAllows) return new SubmissionWindow(mode, true, deadline, false, "match");
        if (deadline is { } d && now >= d) return new SubmissionWindow(mode, true, deadline, false, "deadline");
        return new SubmissionWindow(mode, true, deadline, true, null);
    }

    /// <summary>The team changes the content of an item only while it is a draft or after a rejection.</summary>
    public static bool TeamCanEdit(ItemRequestStatus s) => s is ItemRequestStatus.Draft or ItemRequestStatus.Rejected;
    public static bool TeamCanSubmit(ItemRequestStatus s) => s is ItemRequestStatus.Draft or ItemRequestStatus.Rejected;
    /// <summary>Drafts are deleted, not cancelled (nobody else saw them).</summary>
    public static bool TeamCanDelete(ItemRequestStatus s) => s is ItemRequestStatus.Draft;
    /// <summary>A submitted or rejected item the team will not bring after all. Allowed after the deadline too.</summary>
    public static bool TeamCanCancel(ItemRequestStatus s) => s is ItemRequestStatus.Pending or ItemRequestStatus.Rejected;
    public static bool CanReview(ItemRequestStatus s) => s is ItemRequestStatus.Pending;
    public static bool CanUnapprove(ItemRequestStatus s) => s is ItemRequestStatus.Approved;

    /// <summary>Approved areas must be a non-empty subset of the requested ones; leaving some out needs a reason.</summary>
    public static bool ValidApproval(IReadOnlyCollection<Guid> requested, IReadOnlyCollection<Guid> approved) =>
        approved.Count > 0 && approved.Distinct().Count() == approved.Count && approved.All(requested.Contains);
}
