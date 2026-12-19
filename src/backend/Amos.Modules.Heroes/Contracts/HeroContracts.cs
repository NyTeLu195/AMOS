namespace Amos.Modules.Heroes.Contracts;

/// <summary>Hero data exposed to other modules (Draft, Tournaments). Other modules only reference HeroId.</summary>
public sealed record HeroSummary(
    Guid Id,
    string Code,
    string DefaultName,
    IReadOnlyDictionary<string, string> LocalizedNames,
    IReadOnlyList<string> ClassCodes,
    IReadOnlyList<string> Positions,
    bool IsActive,
    Guid? AvatarAssetId,
    Guid? SplashArtAssetId);

public interface IHeroCatalog
{
    /// <summary>All heroes (active and inactive), ordered by default name.</summary>
    Task<IReadOnlyList<HeroSummary>> GetAllAsync(CancellationToken ct);

    Task<IReadOnlyDictionary<Guid, HeroSummary>> GetManyAsync(IReadOnlyCollection<Guid> heroIds, CancellationToken ct);

    /// <summary>Ids of heroes with Status = Active.</summary>
    Task<IReadOnlySet<Guid>> GetActiveHeroIdsAsync(CancellationToken ct);
}

/// <summary>A possible hero for an icon tile; lower distance = closer. <c>FromSample</c>: matched an in-game sample.</summary>
public sealed record IconCandidate(Guid HeroId, double Distance, bool FromSample);

/// <summary>
/// How sure the best candidate is: Certain = matches an in-game sample clearly; Likely = clearly closest but only to the
/// website avatar; Unsure = staff must choose.
/// </summary>
public enum IconConfidence { Certain, Likely, Unsure }

/// <summary>
/// One hero tile found on a screenshot: preview (PNG) and the closest heroes, best first. <c>Cut</c>: part of the tile was
/// covered (only the visible part was compared; its preview is not learned as a sample).
/// </summary>
public sealed record IconScanTile(int ImageIndex, int Index, byte[] CropPng, IReadOnlyList<IconCandidate> Candidates, IconConfidence Confidence, bool Cut = false);

/// <summary>
/// Recognises hero icons on screenshots of the in-game "Ban heroes" list. References are the official avatars plus
/// icons cut from earlier screenshots and confirmed by staff (<see cref="LearnAsync"/>), so recognition improves with use.
/// </summary>
public interface IHeroIconRecognizer
{
    /// <summary>Tiles of every image, in order. Throws a validation error when an image cannot be read.</summary>
    Task<IReadOnlyList<IconScanTile>> ScanAsync(IReadOnlyList<byte[]> images, CancellationToken ct);

    /// <summary>Stores confirmed tile previews as in-game references of their hero; returns how many were new.</summary>
    Task<int> LearnAsync(IReadOnlyList<(Guid HeroId, byte[] Png)> samples, Guid? userId, string? userName, CancellationToken ct);
}
