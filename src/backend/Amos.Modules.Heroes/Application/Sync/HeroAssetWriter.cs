using Amos.BuildingBlocks.Persistence;
using Amos.Modules.Heroes.Domain;
using Amos.Modules.Heroes.Infrastructure.Storage;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Heroes.Application.Sync;

/// <summary>Database side of the image pipeline. Callers run it inside a transaction (see <see cref="HeroDbExtensions"/>).</summary>
internal static class HeroAssetWriter
{
    /// <summary>
    /// Makes the stored image the current asset of its owner. The previous current asset is kept (IsCurrent = false).
    /// An existing row with the same content hash is reused (UNIQUE owner/type/hash).
    /// </summary>
    public static async Task<HeroAsset> MakeCurrentAsync(AmosDbContext db, Guid? heroId, Guid? heroClassId, HeroAssetType type,
        StoredImage stored, string? originalUrl, ValueSource valueSource, DateTime now, CancellationToken ct)
    {
        var owned = Owned(db, heroId, heroClassId, type);
        // Clear the flag first so the filtered unique index (one current asset per owner/type) is never violated.
        // Tracked update (captured for Cloud synchronization), saved before the new current asset is flagged.
        var currentAssets = await owned.Where(a => a.IsCurrent).ToListAsync(ct);
        foreach (var current in currentAssets) current.IsCurrent = false;
        if (currentAssets.Count > 0) await db.SaveChangesAsync(ct);

        var existing = await owned.FirstOrDefaultAsync(a => a.ContentHash == stored.ContentHash, ct);
        if (existing is not null)
        {
            existing.IsCurrent = true;
            if (originalUrl is not null) existing.OriginalUrl = originalUrl;
            return existing;
        }

        var asset = new HeroAsset(heroId, heroClassId, type, stored.StoragePath, originalUrl, stored.ContentHash,
            stored.Format.ContentType, stored.SizeBytes, valueSource, now);
        db.Set<HeroAsset>().Add(asset);
        return asset;
    }

    public static IQueryable<HeroAsset> Owned(AmosDbContext db, Guid? heroId, Guid? heroClassId, HeroAssetType type) =>
        heroId is { } hid
            ? db.Set<HeroAsset>().Where(a => a.HeroId == hid && a.AssetType == type)
            : db.Set<HeroAsset>().Where(a => a.HeroClassId == heroClassId && a.AssetType == type);
}

internal static class HeroDbExtensions
{
    /// <summary>
    /// Runs <paramref name="work"/> in one transaction through the execution strategy (retry-safe: the change
    /// tracker is cleared before each attempt, so the work must load what it modifies).
    /// </summary>
    public static Task InTransactionAsync(this AmosDbContext db, Func<CancellationToken, Task> work, CancellationToken ct)
    {
        var strategy = db.Database.CreateExecutionStrategy();
        return strategy.ExecuteAsync(async () =>
        {
            db.ChangeTracker.Clear();
            await using var transaction = await db.Database.BeginTransactionAsync(ct);
            await work(ct);
            await transaction.CommitAsync(ct);
        });
    }

    /// <summary>Marks an aggregate modified so UpdatedAt/RowVersion change even when only child rows changed.</summary>
    public static void Touch(this AmosDbContext db, Hero hero) =>
        db.Entry(hero).Property(h => h.UpdatedAt).IsModified = true;
}
