using Amos.BuildingBlocks.Persistence;
using Amos.Modules.Heroes.Contracts;
using Amos.Modules.Heroes.Domain;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Heroes.Application;

/// <summary><see cref="IHeroCatalog"/> for other modules (Draft, Tournaments). They only store HeroId.</summary>
public sealed class HeroCatalog(AmosDbContext db, HeroReadModel readModel) : IHeroCatalog
{
    public async Task<IReadOnlyList<HeroSummary>> GetAllAsync(CancellationToken ct) =>
        (await readModel.LoadAsync(null, null, ct)).Select(ToSummary).ToList();

    public async Task<IReadOnlyDictionary<Guid, HeroSummary>> GetManyAsync(IReadOnlyCollection<Guid> heroIds, CancellationToken ct)
    {
        if (heroIds.Count == 0) return new Dictionary<Guid, HeroSummary>();
        return (await readModel.LoadAsync(heroIds.Distinct().ToList(), null, ct)).ToDictionary(h => h.Id, ToSummary);
    }

    public async Task<IReadOnlySet<Guid>> GetActiveHeroIdsAsync(CancellationToken ct) =>
        (await db.Set<Hero>().AsNoTracking().Where(h => h.Status == HeroStatus.Active).Select(h => h.Id).ToListAsync(ct)).ToHashSet();

    private static HeroSummary ToSummary(HeroDto h) => new(
        h.Id,
        h.Code,
        h.DefaultName,
        h.LocalizedNames.ToDictionary(n => n.LanguageCode, n => n.Name),
        h.Classes.Select(c => c.Code).ToList(),
        h.Positions.Select(p => p.Position.ToString()).ToList(),
        h.Status == HeroStatus.Active,
        h.AvatarAssetId,
        h.SplashArtAssetId);
}
