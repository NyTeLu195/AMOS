using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Heroes.Application.Sync;
using Amos.Modules.Heroes.Domain;
using Amos.Modules.Heroes.Infrastructure.Storage;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Amos.Modules.Heroes.Application;

public sealed class HeroesOptions
{
    public const string Section = "Heroes";
    /// <summary>Maximum size of an Admin-uploaded hero image (Secure File Upload §44).</summary>
    public long MaxUploadBytes { get; set; } = 10 * 1024 * 1024;
}

/// <summary>Language → name; a null/blank value removes the manual name for that language.</summary>
public sealed record SetHeroNamesRequest(IReadOnlyDictionary<string, string?> Names, string? Reason);
/// <summary>Null <see cref="Name"/> returns the default name to synchronization control (next sync overwrites it).</summary>
public sealed record SetHeroDefaultNameRequest(string? Name, string? Reason);
public sealed record HeroPositionInput(string Position, bool IsPrimary);
public sealed record SetHeroPositionsRequest(IReadOnlyList<HeroPositionInput> Positions, string? Reason);
public sealed record SetHeroStatusRequest(string Status, string Reason);
/// <summary>Game hero id of a hero; null clears it.</summary>
public sealed record HeroGameIdInput(Guid HeroId, int? GameHeroId);
public sealed record SetHeroGameIdsRequest(IReadOnlyList<HeroGameIdInput>? Items, string? Reason);
public sealed record SetHeroGameIdsResult(int Changed, int Moved);

/// <summary>Admin maintenance of hero master data (§14). All changes are audited with old/new values (§42).</summary>
public sealed class HeroService(
    AmosDbContext db,
    HeroReadModel readModel,
    IHeroAssetStorage storage,
    IAuditLogger audit,
    IClock clock,
    IOptions<HeroesOptions> options)
{
    public Task<IReadOnlyList<HeroDto>> ListAsync(HeroStatus? status, CancellationToken ct) => readModel.LoadAsync(null, status, ct);

    public async Task<HeroDto> GetAsync(Guid heroId, CancellationToken ct) =>
        (await readModel.LoadAsync([heroId], null, ct)).FirstOrDefault() ?? throw new NotFoundException(HeroErrors.HeroNotFound);

    public Task<IReadOnlyList<HeroClassDto>> ListClassesAsync(CancellationToken ct) => readModel.LoadClassesAsync(ct);

    public async Task<HeroDto> SetLocalizedNamesAsync(Guid heroId, SetHeroNamesRequest request, CancellationToken ct)
    {
        if (request.Names is null || request.Names.Count == 0)
            throw new ValidationException(ErrorCodes.FieldRequired, new Dictionary<string, object?> { ["field"] = "names" });
        var input = new Dictionary<string, string?>();
        foreach (var (language, name) in request.Names)
        {
            if (!Languages.IsSupported(language)) throw new ValidationException(HeroErrors.LanguageInvalid, new Dictionary<string, object?> { ["language"] = language });
            input[language] = Guard.Optional(name, $"names.{language}", Hero.NameMaxLength);
        }
        var reason = Guard.Optional(request.Reason, "reason", 1000);

        var hero = await LoadHeroAsync(heroId, ct);
        var old = hero.LocalizedNames.ToDictionary(n => n.LanguageCode, n => n.Name);
        foreach (var (language, name) in input)
        {
            var existing = hero.LocalizedNames.FirstOrDefault(n => n.LanguageCode == language);
            if (name is null)
            {
                if (existing is not null) hero.LocalizedNames.Remove(existing);
                continue;
            }
            if (existing is null)
            {
                hero.LocalizedNames.Add(new HeroLocalizedName { HeroId = hero.Id, LanguageCode = language, Name = name, ValueSource = ValueSource.Manual, UpdatedAt = clock.UtcNow });
            }
            else if (existing.Name != name || existing.ValueSource != ValueSource.Manual)
            {
                existing.Name = name;
                existing.ValueSource = ValueSource.Manual;
                existing.UpdatedAt = clock.UtcNow;
            }
        }
        db.Touch(hero);
        audit.Log(AuditActions.HeroModification, nameof(Hero), hero.Id,
            new { Field = "localizedNames", Value = old },
            new { Field = "localizedNames", Value = hero.LocalizedNames.ToDictionary(n => n.LanguageCode, n => n.Name) }, reason);
        await db.SaveChangesAsync(ct);
        return await GetAsync(heroId, ct);
    }

    public async Task<HeroDto> SetDefaultNameAsync(Guid heroId, SetHeroDefaultNameRequest request, CancellationToken ct)
    {
        var name = Guard.Optional(request.Name, "name", Hero.NameMaxLength);
        var reason = Guard.Optional(request.Reason, "reason", 1000);
        var hero = await LoadHeroAsync(heroId, ct);
        var old = new { hero.DefaultName, hero.DefaultNameSource };
        if (name is null)
        {
            hero.DefaultNameSource = ValueSource.Synced;
        }
        else
        {
            hero.DefaultName = name;
            hero.DefaultNameSource = ValueSource.Manual;
        }
        db.Touch(hero);
        audit.Log(AuditActions.HeroModification, nameof(Hero), hero.Id, old, new { hero.DefaultName, hero.DefaultNameSource }, reason);
        await db.SaveChangesAsync(ct);
        return await GetAsync(heroId, ct);
    }

    public async Task<HeroDto> SetPositionsAsync(Guid heroId, SetHeroPositionsRequest request, CancellationToken ct)
    {
        var positions = new List<(HeroLane Lane, bool IsPrimary)>();
        foreach (var input in request.Positions ?? [])
        {
            if (!Enum.TryParse<HeroLane>(input.Position, ignoreCase: false, out var lane) || !Enum.IsDefined(lane))
                throw new ValidationException(HeroErrors.PositionInvalid, new Dictionary<string, object?> { ["position"] = input.Position });
            if (positions.Any(p => p.Lane == lane))
                throw new ValidationException(HeroErrors.PositionDuplicate, new Dictionary<string, object?> { ["position"] = input.Position });
            positions.Add((lane, input.IsPrimary));
        }
        if (positions.Count(p => p.IsPrimary) > 1) throw new ValidationException(HeroErrors.PrimaryPositionMultiple);
        var reason = Guard.Optional(request.Reason, "reason", 1000);

        var hero = await LoadHeroAsync(heroId, ct);
        var old = hero.Positions.Select(p => new { p.Position, p.IsPrimary }).ToList();
        hero.Positions.RemoveAll(p => positions.All(n => n.Lane != p.Position));
        foreach (var (lane, isPrimary) in positions)
        {
            var existing = hero.Positions.FirstOrDefault(p => p.Position == lane);
            if (existing is null)
            {
                hero.Positions.Add(new HeroPosition { HeroId = hero.Id, Position = lane, IsPrimary = isPrimary, ValueSource = ValueSource.Manual });
            }
            else
            {
                existing.IsPrimary = isPrimary;
                existing.ValueSource = ValueSource.Manual;
            }
        }
        db.Touch(hero);
        audit.Log(AuditActions.HeroModification, nameof(Hero), hero.Id,
            new { Field = "positions", Value = old },
            new { Field = "positions", Value = positions.Select(p => new { Position = p.Lane, p.IsPrimary }).ToList() }, reason);
        await db.SaveChangesAsync(ct);
        return await GetAsync(heroId, ct);
    }

    public async Task<HeroDto> SetStatusAsync(Guid heroId, SetHeroStatusRequest request, CancellationToken ct)
    {
        if (!Enum.TryParse<HeroStatus>(request.Status, ignoreCase: false, out var status) || !Enum.IsDefined(status))
            throw new ValidationException(HeroErrors.StatusInvalid, new Dictionary<string, object?> { ["status"] = request.Status });
        var reason = Guard.Reason(request.Reason);
        var hero = await LoadHeroAsync(heroId, ct);
        var old = new { hero.Status, hero.InactiveReason };
        hero.Status = status;
        hero.InactiveReason = status == HeroStatus.Inactive ? reason : null;
        db.Touch(hero);
        audit.Log(AuditActions.HeroModification, nameof(Hero), hero.Id, old, new { hero.Status, hero.InactiveReason }, reason);
        await db.SaveChangesAsync(ct);
        return await GetAsync(heroId, ct);
    }

    /// <summary>
    /// Replaces the current Avatar/Splash Art with an uploaded image (ValueSource Manual, never overwritten by sync).
    /// The type is decided by magic bytes; size is limited by <see cref="HeroesOptions.MaxUploadBytes"/>.
    /// </summary>
    public async Task<HeroDto> UploadAssetAsync(Guid heroId, string assetType, Stream content, long? declaredLength, string? reason, CancellationToken ct)
    {
        var type = ParseHeroAssetType(assetType);
        var reasonText = Guard.Optional(reason, "reason", 1000);
        var maxBytes = options.Value.MaxUploadBytes;
        if (declaredLength is 0) throw new ValidationException(HeroErrors.AssetFileRequired);
        if (declaredLength > maxBytes) throw new ValidationException(HeroErrors.AssetTooLarge, new Dictionary<string, object?> { ["maxBytes"] = maxBytes });
        var bytes = await ReadLimitedAsync(content, maxBytes, ct);

        var code = await db.Set<Hero>().AsNoTracking().Where(h => h.Id == heroId).Select(h => h.Code).FirstOrDefaultAsync(ct)
                   ?? throw new NotFoundException(HeroErrors.HeroNotFound);
        StoredImage stored;
        try
        {
            stored = await storage.SaveAsync(code, type, bytes, ct);
        }
        catch (HeroAssetRejectedException ex)
        {
            throw new ValidationException(ex.Code);
        }

        await db.InTransactionAsync(async token =>
        {
            var hero = await db.Set<Hero>().FirstAsync(h => h.Id == heroId, token);
            var previous = await HeroAssetWriter.Owned(db, heroId, null, type).AsNoTracking().FirstOrDefaultAsync(a => a.IsCurrent, token);
            var asset = await HeroAssetWriter.MakeCurrentAsync(db, heroId, null, type, stored, null, ValueSource.Manual, clock.UtcNow, token);
            db.Touch(hero);
            audit.Log(AuditActions.HeroModification, nameof(Hero), heroId,
                new { Field = type.ToString(), AssetId = previous?.Id, previous?.ContentHash, previous?.ValueSource },
                new { Field = type.ToString(), AssetId = asset.Id, asset.ContentHash, asset.ValueSource }, reasonText);
            await db.SaveChangesAsync(token);
        }, ct);
        return await GetAsync(heroId, ct);
    }

    /// <summary>Makes the most recent synchronized image current again, returning the asset to synchronization control.</summary>
    public async Task<HeroDto> RestoreSyncedAssetAsync(Guid heroId, string assetType, string? reason, CancellationToken ct)
    {
        var type = ParseHeroAssetType(assetType);
        var reasonText = Guard.Optional(reason, "reason", 1000);
        await db.InTransactionAsync(async token =>
        {
            var hero = await db.Set<Hero>().FirstOrDefaultAsync(h => h.Id == heroId, token) ?? throw new NotFoundException(HeroErrors.HeroNotFound);
            var owned = HeroAssetWriter.Owned(db, heroId, null, type);
            var latestSynced = await owned.AsNoTracking().Where(a => a.ValueSource == ValueSource.Synced)
                                   .OrderByDescending(a => a.CreatedAt).FirstOrDefaultAsync(token)
                               ?? throw new NotFoundException(HeroErrors.AssetNotFound);
            var previous = await owned.AsNoTracking().FirstOrDefaultAsync(a => a.IsCurrent, token);
            if (previous?.Id == latestSynced.Id) return;
            // Tracked updates (not ExecuteUpdate) so the change is captured for Cloud synchronization.
            foreach (var current in await owned.Where(a => a.IsCurrent).ToListAsync(token)) current.IsCurrent = false;
            await db.SaveChangesAsync(token);
            (await owned.FirstAsync(a => a.Id == latestSynced.Id, token)).IsCurrent = true;
            db.Touch(hero);
            audit.Log(AuditActions.HeroModification, nameof(Hero), heroId,
                new { Field = type.ToString(), AssetId = previous?.Id, previous?.ValueSource },
                new { Field = type.ToString(), AssetId = latestSynced.Id, latestSynced.ValueSource }, reasonText);
            await db.SaveChangesAsync(token);
        }, ct);
        return await GetAsync(heroId, ct);
    }

    /// <summary>
    /// Sets the game hero ids of several heroes at once (hero list import). An id already held by a hero that is not
    /// in the request moves to the hero named here (that hero loses it). Each change is audited.
    /// </summary>
    public async Task<SetHeroGameIdsResult> SetGameIdsAsync(SetHeroGameIdsRequest request, CancellationToken ct)
    {
        var items = request.Items ?? [];
        if (items.Count == 0)
            throw new ValidationException(ErrorCodes.FieldRequired, new Dictionary<string, object?> { ["field"] = "items" });
        if (items.Any(i => i.GameHeroId is <= 0))
            throw new ValidationException(HeroErrors.GameIdInvalid);
        if (items.Select(i => i.HeroId).Distinct().Count() != items.Count)
            throw new ValidationException(HeroErrors.GameIdDuplicate);
        var duplicate = items.Where(i => i.GameHeroId is not null).GroupBy(i => i.GameHeroId).FirstOrDefault(g => g.Count() > 1);
        if (duplicate is not null)
            throw new ValidationException(HeroErrors.GameIdDuplicate, new Dictionary<string, object?> { ["gameHeroId"] = duplicate.Key });
        var reason = Guard.Optional(request.Reason, "reason", 1000);

        var heroIds = items.Select(i => i.HeroId).ToList();
        var gameIds = items.Where(i => i.GameHeroId is not null).Select(i => i.GameHeroId!.Value).ToList();
        var heroes = await db.Set<Hero>().Where(h => heroIds.Contains(h.Id) || (h.GameHeroId != null && gameIds.Contains(h.GameHeroId.Value))).ToListAsync(ct);
        if (heroIds.Any(id => heroes.All(h => h.Id != id))) throw new NotFoundException(HeroErrors.HeroNotFound);

        Hero HeroOf(HeroGameIdInput i) => heroes.First(h => h.Id == i.HeroId);
        var outsiders = heroes.Where(h => !heroIds.Contains(h.Id)).ToList();
        var changes = items.Where(i => HeroOf(i).GameHeroId != i.GameHeroId).ToList();
        foreach (var other in outsiders)
            audit.Log(AuditActions.HeroModification, nameof(Hero), other.Id,
                new { Field = "gameHeroId", Value = other.GameHeroId }, new { Field = "gameHeroId", Value = (int?)null }, reason);
        foreach (var item in changes)
            audit.Log(AuditActions.HeroModification, nameof(Hero), item.HeroId,
                new { Field = "gameHeroId", Value = HeroOf(item).GameHeroId }, new { Field = "gameHeroId", Value = item.GameHeroId }, reason);

        // Two steps (clear, then assign) so ids can move or swap between heroes without hitting the unique index.
        await db.InTransactionAsync(async () =>
        {
            foreach (var hero in outsiders.Concat(changes.Select(HeroOf)))
            {
                hero.GameHeroId = null;
                db.Touch(hero);
            }
            await db.SaveChangesAsync(ct);
            foreach (var item in changes) HeroOf(item).GameHeroId = item.GameHeroId;
            await db.SaveChangesAsync(ct);
        }, ct);
        var (changed, moved) = (changes.Count, outsiders.Count);
        return new SetHeroGameIdsResult(changed, moved);
    }

    private async Task<Hero> LoadHeroAsync(Guid heroId, CancellationToken ct) =>
        await db.Set<Hero>().Include(h => h.LocalizedNames).Include(h => h.Positions).AsSplitQuery()
            .FirstOrDefaultAsync(h => h.Id == heroId, ct)
        ?? throw new NotFoundException(HeroErrors.HeroNotFound);

    private static HeroAssetType ParseHeroAssetType(string value)
    {
        if (Enum.TryParse<HeroAssetType>(value, ignoreCase: true, out var type) && type is HeroAssetType.Avatar or HeroAssetType.SplashArt)
            return type;
        throw new ValidationException(HeroErrors.AssetTypeInvalid, new Dictionary<string, object?> { ["assetType"] = value });
    }

    private static async Task<byte[]> ReadLimitedAsync(Stream stream, long maxBytes, CancellationToken ct)
    {
        using var buffer = new MemoryStream();
        var chunk = new byte[81920];
        int read;
        while ((read = await stream.ReadAsync(chunk, ct)) > 0)
        {
            if (buffer.Length + read > maxBytes)
                throw new ValidationException(HeroErrors.AssetTooLarge, new Dictionary<string, object?> { ["maxBytes"] = maxBytes });
            buffer.Write(chunk, 0, read);
        }
        if (buffer.Length == 0) throw new ValidationException(HeroErrors.AssetFileRequired);
        return buffer.ToArray();
    }
}

/// <summary>Resolves an asset id to a stored file. Clients never supply a path (no traversal, TC-HERO-SYNC-17).</summary>
public sealed class HeroAssetFileService(AmosDbContext db, IHeroAssetStorage storage)
{
    public sealed record AssetFile(string FullPath, string ContentType, string ContentHash);

    public async Task<AssetFile> GetAsync(Guid assetId, CancellationToken ct)
    {
        var asset = await db.Set<HeroAsset>().AsNoTracking().FirstOrDefaultAsync(a => a.Id == assetId, ct)
                    ?? throw new NotFoundException(HeroErrors.AssetNotFound);
        var path = storage.Resolve(asset.StoragePath) ?? throw new NotFoundException(HeroErrors.AssetNotFound);
        return new AssetFile(path, asset.ContentType, asset.ContentHash);
    }
}
