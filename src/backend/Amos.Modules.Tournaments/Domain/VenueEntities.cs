using Amos.BuildingBlocks.Domain;

namespace Amos.Modules.Tournaments.Domain;

/// <summary>
/// Venue (khu thi đấu) where matches are played, e.g. "Studio Cát Lái" (ADR-055). A match's venue is resolved
/// Match &gt; Stage round &gt; Stage &gt; Season. Venues are deactivated, never deleted (matches keep their history).
/// </summary>
public sealed class Venue : AggregateRoot
{
    public string Code { get; set; } = null!;
    public string Name { get; set; } = null!;
    /// <summary>English name shown to international teams (UI languages other than Vietnamese); null = <see cref="Name"/>.</summary>
    public string? NameEn { get; set; }
    public string? Address { get; set; }
    public string? Note { get; set; }
    public bool IsActive { get; set; } = true;
}

/// <summary>
/// Area inside a venue (khu vực: waiting room, strategy room, make-up room, match stage…). Teams choose the areas each
/// item may be brought into. Area names are unique per venue: copying items between venues matches areas by name.
/// </summary>
public sealed class VenueArea : AggregateRoot
{
    public Guid VenueId { get; set; }
    public string Name { get; set; } = null!;
    /// <summary>English name shown to international teams (UI languages other than Vietnamese); null = <see cref="Name"/>.</summary>
    public string? NameEn { get; set; }
    public string? Note { get; set; }
    public int Order { get; set; }
    public bool IsActive { get; set; } = true;
}

/// <summary>Venue of one round of a stage (e.g. the semi-finals round of the playoffs), overriding the stage's venue.</summary>
public sealed class StageRoundVenue
{
    public Guid StageId { get; set; }
    public int Round { get; set; }
    public Guid VenueId { get; set; }
}
