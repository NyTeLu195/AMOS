using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Files;
using Amos.BuildingBlocks.Persistence;
using Amos.Modules.Heroes.Contracts;
using Amos.Modules.Heroes.Domain;
using Amos.Modules.Heroes.Infrastructure.Storage;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace Amos.Modules.Heroes.Application.IconMatching;

/// <summary>Reference icon of a hero: an official avatar crop or an in-game sample.</summary>
/// <summary><c>Source</c>: what it was computed from ("a:" avatar path, "s:" sample id).</summary>
internal sealed record IconReference(Guid HeroId, bool FromSample, IconFeatures Features, string Source);

/// <summary>
/// In-memory references for every active hero, rebuilt when avatars or samples change (cheap signature query per scan).
/// Avatars are framed differently from in-game icons, so each one contributes several crops (zoom × position).
/// </summary>
public sealed class HeroIconIndex(IServiceScopeFactory scopes, IHeroAssetStorage assets, IFileStore files, ILogger<HeroIconIndex> logger)
{
    private static readonly double[] AvatarZooms = [1.0, 0.9, 0.8, 0.7, 0.6];
    private static readonly double[] SampleZooms = [1.0, 0.94];
    private readonly SemaphoreSlim _gate = new(1, 1);
    private sealed record Built(string Signature, IReadOnlyList<IconReference> References);
    private volatile Built? _current;
    /// <summary>Features per stored image, kept between rebuilds (only used under <see cref="_gate"/>).</summary>
    private readonly Dictionary<string, IReadOnlyList<IconFeatures>> _features = new(StringComparer.Ordinal);

    /// <summary>Forces a rebuild on the next scan (a sample was relabelled: counts and dates do not change).</summary>
    public void Invalidate() => _current = null;

    /// <summary>Share of the tile side cut from each edge before comparing (the light frame and its shadow).</summary>
    public const double TileInset = 0.03;

    internal async Task<IReadOnlyList<IconReference>> GetAsync(CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AmosDbContext>();
        var signature = await SignatureAsync(db, ct);
        if (_current is { } c && c.Signature == signature) return c.References;
        await _gate.WaitAsync(ct);
        try
        {
            if (_current is { } again && again.Signature == signature) return again.References;
            var references = await BuildAsync(db, ct);
            _current = new Built(signature, references);
            logger.LogInformation("Hero icon index built: {Count} references", references.Count);
            return references;
        }
        finally
        {
            _gate.Release();
        }
    }

    private static async Task<string> SignatureAsync(AmosDbContext db, CancellationToken ct)
    {
        var avatars = db.Set<HeroAsset>().Where(a => a.IsCurrent && a.AssetType == HeroAssetType.Avatar && a.HeroId != null);
        var samples = db.Set<HeroIconSample>();
        var active = await db.Set<Hero>().CountAsync(h => h.Status == HeroStatus.Active, ct);
        var avatarCount = await avatars.CountAsync(ct);
        var avatarLast = await avatars.MaxAsync(a => (DateTime?)a.CreatedAt, ct);
        var sampleCount = await samples.CountAsync(ct);
        var sampleLast = await samples.MaxAsync(s => (DateTime?)s.CreatedAt, ct);
        return $"{active}|{avatarCount}|{avatarLast:O}|{sampleCount}|{sampleLast:O}";
    }

    private async Task<IReadOnlyList<IconReference>> BuildAsync(AmosDbContext db, CancellationToken ct)
    {
        var active = (await db.Set<Hero>().Where(h => h.Status == HeroStatus.Active).Select(h => h.Id).ToListAsync(ct)).ToHashSet();
        var avatars = await db.Set<HeroAsset>().AsNoTracking()
            .Where(a => a.IsCurrent && a.AssetType == HeroAssetType.Avatar && a.HeroId != null)
            .Select(a => new { HeroId = a.HeroId!.Value, a.StoragePath }).ToListAsync(ct);
        var samples = await db.Set<HeroIconSample>().AsNoTracking().Select(s => new { s.Id, s.HeroId, s.StoragePath }).ToListAsync(ct);

        var references = new List<IconReference>();
        var used = new HashSet<string>();
        foreach (var a in avatars.Where(a => active.Contains(a.HeroId)))
        {
            var key = "a:" + a.StoragePath;
            used.Add(key);
            var features = await FeaturesAsync(key, async () =>
            {
                var path = assets.Resolve(a.StoragePath);
                return path is null ? null : await File.ReadAllBytesAsync(path, ct);
            }, AvatarCrops);
            references.AddRange(features.Select(f => new IconReference(a.HeroId, false, f, key)));
        }
        foreach (var s in samples.Where(s => active.Contains(s.HeroId)))
        {
            var key = "s:" + s.StoragePath;
            used.Add(key);
            var features = await FeaturesAsync(key, async () =>
            {
                if (files.Open(s.StoragePath) is not { } opened) return null;
                await using var stream = opened.Stream;
                using var buffer = new MemoryStream();
                await stream.CopyToAsync(buffer, ct);
                return buffer.ToArray();
            }, SampleCrops);
            // Per sample (the same file can be learned for two heroes by mistake: sample management shows that).
            references.AddRange(features.Select(f => new IconReference(s.HeroId, true, f, "s:" + s.Id)));
        }
        // Files no longer referenced (avatar replaced, hero removed) leave the cache.
        foreach (var stale in _features.Keys.Where(k => !used.Contains(k)).ToList()) _features.Remove(stale);
        return references;
    }

    /// <summary>Features of one stored image (files are content-addressed, so a path never changes content).</summary>
    private async Task<IReadOnlyList<IconFeatures>> FeaturesAsync(string key, Func<Task<byte[]?>> read, Func<IconImage, IEnumerable<PixelRect>> crops)
    {
        if (_features.TryGetValue(key, out var cached)) return cached;
        var bytes = await read();
        var image = bytes is null ? null : IconImage.Decode(bytes, 512);
        IReadOnlyList<IconFeatures> features = image is null ? [] : crops(image).Select(r => IconFeatures.From(image, r)).ToList();
        _features[key] = features;
        return features;
    }

    /// <summary>Square crops of an avatar at several zoom levels and positions.</summary>
    internal static IEnumerable<PixelRect> AvatarCrops(IconImage image)
    {
        var side = Math.Min(image.Width, image.Height);
        foreach (var zoom in AvatarZooms)
        {
            var s = Math.Max(8, (int)Math.Round(side * zoom));
            var positions = zoom >= 1 ? [0.5] : new[] { 0.0, 0.5, 1.0 };
            foreach (var fy in positions)
            foreach (var fx in positions)
                yield return new PixelRect((int)Math.Round((image.Width - s) * fx), (int)Math.Round((image.Height - s) * fy), s, s);
        }
    }

    /// <summary>A sample is a full tile: compared like a tile (inset frame), plus a slightly tighter crop.</summary>
    internal static IEnumerable<PixelRect> SampleCrops(IconImage image)
    {
        foreach (var zoom in SampleZooms)
        {
            var inset = (int)Math.Round(image.Width * (TileInset + (1 - zoom) / 2));
            yield return new PixelRect(0, 0, image.Width, image.Height).Inset(inset);
        }
    }
}

/// <summary>Distance thresholds, calibrated on real screenshots (BanScreenRecognitionTests).</summary>
public static class BanScreenThresholds
{
    /// <summary>The same in-game icon from another device / compression stays below this.</summary>
    public const double SampleCertain = 0.35;
    /// <summary>Required lead over the next hero for Certain.</summary>
    public const double CertainMargin = 0.15;
    /// <summary>Website avatars differ from in-game art: clearly closest is only Likely.</summary>
    public const double AvatarLikely = 1.0;
    public const double LikelyMargin = 0.2;

    public static IconConfidence Classify(IReadOnlyList<IconCandidate> candidates)
    {
        if (candidates.Count == 0) return IconConfidence.Unsure;
        var best = candidates[0];
        var margin = candidates.Count > 1 ? candidates[1].Distance - best.Distance : double.MaxValue;
        if (best.FromSample && best.Distance <= SampleCertain && margin >= CertainMargin) return IconConfidence.Certain;
        if (best.Distance <= AvatarLikely && margin >= LikelyMargin) return IconConfidence.Likely;
        return IconConfidence.Unsure;
    }
}

public sealed class HeroIconRecognizer(AmosDbContext db, HeroIconIndex index, IFileStore files, TimeProvider time) : IHeroIconRecognizer
{
    /// <summary>Size of the tile previews returned and stored as samples.</summary>
    public const int PreviewSize = 96;
    public const int CandidateCount = 8;
    /// <summary>Learned samples kept per hero (different devices / compression).</summary>
    public const int MaxSamplesPerHero = 20;
    /// <summary>A new sample this close to an existing one of the same hero adds nothing.</summary>
    private const double DuplicateDistance = 0.05;

    public async Task<IReadOnlyList<IconScanTile>> ScanAsync(IReadOnlyList<byte[]> images, CancellationToken ct)
    {
        var decoded = images.Select(b => IconImage.Decode(b)).ToList();
        if (decoded.Any(i => i is null)) throw new ValidationException(HeroErrors.IconImageInvalid);
        var references = await index.GetAsync(ct);
        var tiles = new List<IconScanTile>();
        for (var i = 0; i < decoded.Count; i++)
        {
            var image = decoded[i]!;
            foreach (var tile in BanTileDetector.FindTiles(image))
            {
                var rect = tile.Rect;
                var inner = rect.Inset((int)Math.Round(rect.Width * HeroIconIndex.TileInset));
                var features = IconFeatures.From(image, inner);
                IReadOnlyList<IconCandidate> candidates;
                if (tile.IsCut)
                {
                    // Only the visible band is compared, against the same band of every reference (a little kept back
                    // from the cut: the edge of whatever covers the tile is blurred).
                    var (top, bottom) = VisibleBand(tile, rect, inner);
                    candidates = Rank(features.Band(top, bottom), references, top, bottom);
                }
                else candidates = Rank(features, references);
                tiles.Add(new IconScanTile(i, tiles.Count, image.EncodePng(rect, PreviewSize), candidates, BanScreenThresholds.Classify(candidates), tile.IsCut));
            }
        }
        return tiles;
    }

    /// <summary>Visible band of a cut tile as shares of its inset (compared) region, kept back from the cut.</summary>
    internal static (double Top, double Bottom) VisibleBand(DetectedTile tile, PixelRect rect, PixelRect inner)
    {
        const double keepBack = 0.03;
        double top = (rect.Y + tile.VisibleTop * rect.Height - inner.Y) / inner.Height;
        double bottom = (rect.Y + tile.VisibleBottom * rect.Height - inner.Y) / inner.Height;
        top = tile.VisibleTop > 0 ? top + keepBack : 0;
        bottom = tile.VisibleBottom < 1 ? bottom - keepBack : 1;
        return (Math.Clamp(top, 0, 1), Math.Clamp(bottom, 0, 1));
    }

    internal static IReadOnlyList<IconCandidate> Rank(IconFeatures features, IReadOnlyList<IconReference> references, double top = 0, double bottom = 1)
    {
        var best = new Dictionary<Guid, IconCandidate>();
        foreach (var r in references)
        {
            var d = features.DistanceTo(r.Features.Band(top, bottom));
            if (!best.TryGetValue(r.HeroId, out var current) || d < current.Distance) best[r.HeroId] = new IconCandidate(r.HeroId, d, r.FromSample);
        }
        return best.Values.OrderBy(c => c.Distance).Take(CandidateCount).ToList();
    }

    public async Task<int> LearnAsync(IReadOnlyList<(Guid HeroId, byte[] Png)> samples, Guid? userId, string? userName, CancellationToken ct)
    {
        if (samples.Count == 0) return 0;
        var heroIds = samples.Select(s => s.HeroId).Distinct().ToList();
        var active = (await db.Set<Hero>().Where(h => heroIds.Contains(h.Id) && h.Status == HeroStatus.Active).Select(h => h.Id).ToListAsync(ct)).ToHashSet();
        var counts = await db.Set<HeroIconSample>().Where(s => heroIds.Contains(s.HeroId)).GroupBy(s => s.HeroId)
            .Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count, ct);
        var references = await index.GetAsync(ct);
        var added = new List<(Guid HeroId, IconFeatures Features)>();
        var learned = 0;
        foreach (var (heroId, png) in samples)
        {
            if (!active.Contains(heroId) || counts.GetValueOrDefault(heroId) >= MaxSamplesPerHero) continue;
            var image = IconImage.Decode(png, 512);
            if (image is null) continue;
            var features = IconFeatures.From(image, HeroIconIndex.SampleCrops(image).First());
            var known = references.Where(r => r.FromSample && r.HeroId == heroId).Select(r => r.Features)
                .Concat(added.Where(a => a.HeroId == heroId).Select(a => a.Features));
            if (known.Any(k => features.DistanceTo(k) < DuplicateDistance)) continue;

            var stored = await files.SaveAsync("hero-icons", new MemoryStream(png), [FileKind.Png], 1024 * 1024, ct);
            if (await db.Set<HeroIconSample>().AnyAsync(s => s.HeroId == heroId && s.ContentHash == stored.Sha256, ct)) continue;
            db.Set<HeroIconSample>().Add(new HeroIconSample(heroId, stored.RelativePath, stored.Sha256, userId, userName, time.GetUtcNow().UtcDateTime));
            added.Add((heroId, features));
            counts[heroId] = counts.GetValueOrDefault(heroId) + 1;
            learned++;
        }
        if (learned > 0) await db.SaveChangesAsync(ct);
        return learned;
    }
}
