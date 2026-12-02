namespace Amos.Modules.Heroes.Application.Sync;

/// <summary>A class entry of the source (lienquan.garena.vn: <c>ul.st-heroes__types li a[data-id]</c>).</summary>
public sealed record SourceHeroClass(string SourceTypeId, string Name, string? IconUrl);

/// <summary>
/// One hero element read from the source list page. Fields are null when missing; validity is decided by
/// <see cref="IsValid"/> (BR-HERO-013).
/// </summary>
public sealed record SourceHeroItem(
    int Index,
    string? ExternalId,
    string? ExternalSlug,
    string? Name,
    IReadOnlyList<string> ClassTypeIds,
    string? AvatarUrl,
    string? DetailUrl)
{
    public bool IsValid =>
        !string.IsNullOrWhiteSpace(ExternalId) && !string.IsNullOrWhiteSpace(Name) &&
        !string.IsNullOrWhiteSpace(AvatarUrl) && !string.IsNullOrWhiteSpace(DetailUrl);

    /// <summary>Names of the missing mandatory fields (for the run item message).</summary>
    public IReadOnlyList<string> MissingFields()
    {
        var missing = new List<string>();
        if (string.IsNullOrWhiteSpace(ExternalId)) missing.Add("externalId");
        if (string.IsNullOrWhiteSpace(Name)) missing.Add("name");
        if (string.IsNullOrWhiteSpace(AvatarUrl)) missing.Add("avatar");
        if (string.IsNullOrWhiteSpace(DetailUrl)) missing.Add("detailUrl");
        return missing;
    }
}

/// <summary>Result of reading the list page.</summary>
/// <param name="ListContainerFound">False when the expected list container is absent (page structure changed).</param>
public sealed record SourceListing(bool ListContainerFound, IReadOnlyList<SourceHeroClass> Classes, IReadOnlyList<SourceHeroItem> Items);

/// <summary>Normalized hero record (§6.2) after the detail page was read.</summary>
public sealed record SourceHeroRecord(
    string ExternalId,
    string? ExternalSlug,
    string Name,
    IReadOnlyList<string> ClassTypeIds,
    string? AvatarUrl,
    string? SplashArtUrl);

/// <summary>Source access failure carrying a message key (<see cref="Code"/>) and a technical detail (no secret).</summary>
public sealed class HeroSourceException(string code, string? detail = null) : Exception(detail ?? code)
{
    public string Code { get; } = code;
    public string? Detail { get; } = detail;
}

/// <summary>Image bytes downloaded from the source, already checked against size limit.</summary>
public sealed record DownloadedImage(byte[] Content, string FinalUrl);
