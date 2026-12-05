using Amos.BuildingBlocks.Persistence;
using Amos.Modules.Heroes.Domain;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Heroes.Application;

public sealed record HeroLocalizedNameDto(string LanguageCode, string Name, ValueSource ValueSource);
public sealed record HeroClassRefDto(Guid Id, string Code, string Name);
public sealed record HeroPositionDto(HeroLane Position, bool IsPrimary, ValueSource ValueSource);
public sealed record HeroAssetRefDto(Guid AssetId, string Url, string ContentHash, ValueSource ValueSource);

public sealed record HeroDto(
    Guid Id,
    string Code,
    string DefaultName,
    ValueSource DefaultNameSource,
    IReadOnlyList<HeroLocalizedNameDto> LocalizedNames,
    IReadOnlyList<HeroClassRefDto> Classes,
    IReadOnlyList<HeroPositionDto> Positions,
    HeroStatus Status,
    string? InactiveReason,
    Guid? AvatarAssetId,
    string? AvatarUrl,
    Guid? SplashArtAssetId,
    string? SplashArtUrl,
    HeroAssetRefDto? Avatar,
    HeroAssetRefDto? SplashArt,
    DateTime UpdatedAt,
    int? GameHeroId);

public sealed record HeroClassDto(Guid Id, string Code, string SourceTypeId, string Name, Guid? IconAssetId, string? IconUrl);

/// <summary>Builds hero read models shared by the API and <see cref="Contracts.IHeroCatalog"/>.</summary>
public sealed class HeroReadModel(AmosDbContext db)
{
    public static string AssetUrl(Guid assetId) => $"/api/hero-assets/{assetId}";

    public async Task<IReadOnlyList<HeroDto>> LoadAsync(IReadOnlyCollection<Guid>? heroIds, HeroStatus? status, CancellationToken ct)
    {
        var query = db.Set<Hero>().AsNoTracking().AsSplitQuery()
            .Include(h => h.LocalizedNames).Include(h => h.Positions).Include(h => h.Classes)
            .AsQueryable();
        if (heroIds is not null) query = query.Where(h => heroIds.Contains(h.Id));
        if (status is { } s) query = query.Where(h => h.Status == s);
        var heroes = await query.OrderBy(h => h.DefaultName).ThenBy(h => h.Code).ToListAsync(ct);
        if (heroes.Count == 0) return [];

        var ids = heroes.Select(h => h.Id).ToList();
        var assetQuery = db.Set<HeroAsset>().AsNoTracking().Where(a => a.HeroId != null && a.IsCurrent);
        if (heroIds is not null) assetQuery = assetQuery.Where(a => ids.Contains(a.HeroId!.Value));
        var assets = (await assetQuery.ToListAsync(ct)).ToLookup(a => a.HeroId!.Value);
        var classes = await db.Set<HeroClass>().AsNoTracking().ToDictionaryAsync(c => c.Id, ct);

        return heroes.Select(h =>
        {
            var avatar = assets[h.Id].FirstOrDefault(a => a.AssetType == HeroAssetType.Avatar);
            var splash = assets[h.Id].FirstOrDefault(a => a.AssetType == HeroAssetType.SplashArt);
            return new HeroDto(
                h.Id, h.Code, h.DefaultName, h.DefaultNameSource,
                h.LocalizedNames.OrderBy(n => Amos.BuildingBlocks.Modules.Languages.All.ToList().IndexOf(n.LanguageCode))
                    .Select(n => new HeroLocalizedNameDto(n.LanguageCode, n.Name, n.ValueSource)).ToList(),
                h.Classes.Where(c => classes.ContainsKey(c.HeroClassId)).Select(c => classes[c.HeroClassId])
                    .OrderBy(c => c.Code).Select(c => new HeroClassRefDto(c.Id, c.Code, c.Name)).ToList(),
                h.Positions.OrderByDescending(p => p.IsPrimary).ThenBy(p => p.Position)
                    .Select(p => new HeroPositionDto(p.Position, p.IsPrimary, p.ValueSource)).ToList(),
                h.Status, h.InactiveReason,
                avatar?.Id, avatar is null ? null : AssetUrl(avatar.Id),
                splash?.Id, splash is null ? null : AssetUrl(splash.Id),
                ToRef(avatar), ToRef(splash),
                h.UpdatedAt,
                h.GameHeroId);
        }).ToList();
    }

    public async Task<IReadOnlyList<HeroClassDto>> LoadClassesAsync(CancellationToken ct)
    {
        var classes = await db.Set<HeroClass>().AsNoTracking().OrderBy(c => c.Code).ToListAsync(ct);
        var icons = (await db.Set<HeroAsset>().AsNoTracking().Where(a => a.HeroClassId != null && a.IsCurrent).ToListAsync(ct))
            .ToDictionary(a => a.HeroClassId!.Value);
        return classes.Select(c =>
        {
            var icon = icons.GetValueOrDefault(c.Id);
            return new HeroClassDto(c.Id, c.Code, c.SourceTypeId, c.Name, icon?.Id, icon is null ? null : AssetUrl(icon.Id));
        }).ToList();
    }

    private static HeroAssetRefDto? ToRef(HeroAsset? asset) =>
        asset is null ? null : new HeroAssetRefDto(asset.Id, AssetUrl(asset.Id), asset.ContentHash, asset.ValueSource);
}
