using Amos.BuildingBlocks.Domain;

namespace Amos.Modules.Matches.Domain;

/// <summary>
/// Game 1 lineup a team submits before the match (ADR-055). Saved = submitted: the team edits it until the lineup
/// deadline or until the referee prepares the match; the referee's Prepare form starts from it.
/// </summary>
public sealed class TeamLineupSubmission : AggregateRoot
{
    public Guid MatchId { get; set; }
    public Guid TeamId { get; set; }
    /// <summary>JSON list of <see cref="LineupEntry"/>.</summary>
    public string LineupJson { get; set; } = "[]";
    public Guid? SubmittedBy { get; set; }
    public string SubmittedByName { get; set; } = null!;
    public DateTime SubmittedAt { get; set; }
}

/// <summary>
/// Draft: only the team sees it. Pending: submitted, locked for the team until the Referee Lead decides. Approved
/// (possibly for fewer areas than requested): locked. Rejected: the team edits and resubmits, or cancels. Cancelled: kept
/// for history.
/// </summary>
public enum ItemRequestStatus { Draft, Pending, Approved, Rejected, Cancelled }

/// <summary>Item a team registers to bring into areas of the match venue (ADR-055).</summary>
public sealed class ItemRequest : AggregateRoot
{
    public Guid MatchId { get; set; }
    public Guid TeamId { get; set; }
    public string Name { get; set; } = null!;
    public int Quantity { get; set; } = 1;
    public string? Note { get; set; }
    public ItemRequestStatus Status { get; set; } = ItemRequestStatus.Draft;
    /// <summary>JSON list of stored image paths ("items/ab/…").</summary>
    public string ImagesJson { get; set; } = "[]";
    /// <summary>JSON list of venue area ids the team asks for.</summary>
    public string AreaIdsJson { get; set; } = "[]";
    /// <summary>JSON list of the areas the Referee Lead approved (a subset of the requested ones); null until approved.</summary>
    public string? ApprovedAreaIdsJson { get; set; }
    /// <summary>Reason of a rejection, of the areas left out of an approval, or of an approval withdrawal.</summary>
    public string? ReviewNote { get; set; }
    public Guid? ReviewedBy { get; set; }
    public string? ReviewedByName { get; set; }
    public DateTime? ReviewedAt { get; set; }
    public DateTime? SubmittedAt { get; set; }
    public Guid? CopiedFromItemId { get; set; }
    public Guid? CreatedBy { get; set; }
    public string CreatedByName { get; set; } = null!;
}

/// <summary>
/// One step of the history of a pre-match submission (ADR-055): who did what and which fields changed. ItemId is null for
/// Game 1 lineup entries. Also written to the audit log.
/// </summary>
public sealed class PreMatchHistory : Entity
{
    public Guid MatchId { get; set; }
    public Guid TeamId { get; set; }
    public Guid? ItemId { get; set; }
    public string Action { get; set; } = null!;
    public DateTime At { get; set; }
    public Guid? ActorId { get; set; }
    public string ActorName { get; set; } = null!;
    public string? ActorRole { get; set; }
    /// <summary>JSON list of <see cref="FieldChange"/>.</summary>
    public string? ChangesJson { get; set; }
    public string? Reason { get; set; }
}

/// <summary>A field before → after, in display form (player names, area names, image counts).</summary>
public sealed record FieldChange(string Field, string? Old, string? New);

public static class PreMatchActions
{
    public const string Created = "Created";
    public const string Copied = "Copied";
    public const string Updated = "Updated";
    public const string Submitted = "Submitted";
    public const string Resubmitted = "Resubmitted";
    public const string Approved = "Approved";
    public const string PartiallyApproved = "PartiallyApproved";
    public const string Rejected = "Rejected";
    public const string Unapproved = "Unapproved";
    public const string Cancelled = "Cancelled";
    public const string LineupSubmitted = "LineupSubmitted";
    public const string LineupUpdated = "LineupUpdated";
    /// <summary>The referee prepared the match with a lineup different from the team's submission.</summary>
    public const string LineupAdjusted = "LineupAdjusted";
}
