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
