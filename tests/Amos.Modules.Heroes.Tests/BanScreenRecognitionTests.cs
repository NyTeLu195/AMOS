using Amos.Modules.Heroes.Application.IconMatching;
using SkiaSharp;
using Xunit.Abstractions;

namespace Amos.Modules.Heroes.Tests;

/// <summary>Ban screen check on a real in-game "Ban heroes" screenshot (1920×1080, 11 banned heroes: rows of 7 and 4).</summary>
public sealed class BanScreenRecognitionTests(ITestOutputHelper output)
{
    private static byte[] Screenshot() => File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "Fixtures", "ban-screen-en.webp"));

    private static IconFeatures TileFeatures(IconImage image, PixelRect r) =>
        IconFeatures.From(image, r.Inset((int)Math.Round(r.Width * HeroIconIndex.TileInset)));

    /// <summary>Same screenshot as another device would give it: other resolution, JPEG compression.</summary>
    private static byte[] Reencoded(byte[] bytes, double scale, int quality)
    {
        using var source = SKBitmap.Decode(bytes);
        var info = new SKImageInfo((int)(source.Width * scale), (int)(source.Height * scale));
        using var resized = source.Resize(info, new SKSamplingOptions(SKFilterMode.Linear, SKMipmapMode.Linear));
        using var image = SKImage.FromBitmap(resized);
        return image.Encode(SKEncodedImageFormat.Jpeg, quality).ToArray();
    }

    [Fact]
    public void Finds_every_banned_hero_tile_in_grid_order()
    {
        var image = IconImage.Decode(Screenshot())!;
        var tiles = BanTileDetector.Find(image);

        Assert.Equal(11, tiles.Count);
        Assert.Equal(7, tiles.Count(t => Math.Abs(t.Y - tiles[0].Y) < 10));
        Assert.All(tiles, t => Assert.InRange(t.Width, 125, 140));
        Assert.All(tiles, t => Assert.InRange((double)t.Width / t.Height, 0.9, 1.1));
        // Row by row, left to right.
        Assert.True(tiles.Zip(tiles.Skip(1)).All(p => p.Second.Y > p.First.Y + 10 || p.Second.X > p.First.X));
    }

    /// <summary>A deep blue icon (Lorion) tints its frame: the tile is still found, in its place in the row.</summary>
    [Fact]
    public void Finds_a_tile_whose_frame_is_tinted_by_its_icon()
    {
        var image = IconImage.Decode(File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "Fixtures", "ban-screen-row.webp")))!;
        var tiles = BanTileDetector.Find(image);

        Assert.Equal(6, tiles.Count);
        Assert.All(tiles, t => Assert.InRange(t.Y, 410, 430));
        Assert.Contains(tiles, t => Math.Abs(t.X - 934) <= 4);
        Assert.True(tiles.Zip(tiles.Skip(1)).All(p => p.Second.X > p.First.X));
    }

    /// <summary>Screenshot cropped by the user around the ban list (whole list, or one row only).</summary>
    [Theory]
    [InlineData(false, 11)]
    [InlineData(true, 7)]
    public void Finds_the_tiles_in_a_cropped_screenshot(bool firstRowOnly, int expected)
    {
        var full = IconImage.Decode(Screenshot())!;
        var tiles = BanTileDetector.Find(full);
        var area = firstRowOnly ? tiles.Take(7).ToList() : tiles.ToList();
        const int margin = 12;
        int x0 = area.Min(t => t.X) - margin, y0 = area.Min(t => t.Y) - margin;
        int x1 = area.Max(t => t.Right) + margin, y1 = area.Max(t => t.Bottom) + margin;

        using var source = SKBitmap.Decode(Screenshot());
        using var cropped = new SKBitmap(x1 - x0, y1 - y0);
        Assert.True(source.ExtractSubset(cropped, new SKRectI(x0, y0, x1, y1)));
        using var image = SKImage.FromBitmap(cropped);
        using var png = image.Encode(SKEncodedImageFormat.Png, 100);

        Assert.Equal(expected, BanTileDetector.Find(IconImage.Decode(png.ToArray())!).Count);
    }

    [Theory]
    [InlineData(0.75, 80)]
    [InlineData(1.333, 70)]
    [InlineData(0.5, 85)]
    public void Learned_tiles_are_recognised_on_another_device(double scale, int quality)
    {
        var original = IconImage.Decode(Screenshot())!;
        var learned = BanTileDetector.Find(original).Select(r => IconFeatures.From(
            IconImage.Decode(original.EncodePng(r, 96))!, HeroIconIndex.SampleCrops(IconImage.Decode(original.EncodePng(r, 96))!).First())).ToList();

        var other = IconImage.Decode(Reencoded(Screenshot(), scale, quality))!;
        var tiles = BanTileDetector.Find(other);
        Assert.Equal(learned.Count, tiles.Count);

        for (var i = 0; i < tiles.Count; i++)
        {
            var f = TileFeatures(other, tiles[i]);
            var distances = learned.Select(l => f.DistanceTo(l)).ToList();
            var best = distances.IndexOf(distances.Min());
            var second = distances.Where((_, k) => k != best).Min();
            output.WriteLine($"tile {i}: own {distances[i]:F3}, next {second:F3}");
            Assert.Equal(i, best);
            Assert.True(distances[i] < BanScreenThresholds.SampleCertain, $"tile {i}: {distances[i]:F3}");
            Assert.True(second - distances[i] > BanScreenThresholds.CertainMargin, $"tile {i}: margin {second - distances[i]:F3}");
        }
    }

    /// <summary>
    /// Real screenshot (1920×1080): the list scrolled under the bottom of the panel (last row 70 % visible) and the role
    /// menu laid over the top of the first row. All 26 tiles are found; the cut ones with the part still visible.
    /// </summary>
    [Fact]
    public void Finds_tiles_cut_by_the_panel_edge_and_by_an_overlay()
    {
        var image = IconImage.Decode(File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "Fixtures", "ban-screen-cut.png")))!;
        var tiles = BanTileDetector.FindTiles(image);

        Assert.Equal(26, tiles.Count);
        Assert.Equal([7, 7, 7, 5], tiles.GroupBy(t => t.Rect.Y / 50).Select(g => g.Count()).ToArray());
        var cutBottom = tiles.Where(t => t.VisibleBottom < 1).ToList();
        Assert.Equal(5, cutBottom.Count);
        Assert.All(cutBottom, t => Assert.InRange(t.VisibleBottom, 0.62, 0.75));
        // The translucent menu darkens the top of the whole first row.
        var cutTop = tiles.Where(t => t.VisibleTop > 0).ToList();
        Assert.Equal(7, cutTop.Count);
        Assert.All(cutTop, t => Assert.InRange(t.VisibleTop, 0.1, 0.3));
    }

    public static TheoryData<bool, int, double, double> Covers()
    {
        var data = new TheoryData<bool, int, double, double>();
        foreach (var fromTop in new[] { false, true })
        foreach (var alpha in new[] { 255, 190, 120 })
        foreach (var covered in new[] { 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.55, 0.6, 0.65 })
        foreach (var scale in new[] { 1.0, 0.6 })
            // Limits: a small, compressed screenshot (1152×648) up to half covered, by a panel or a dark menu.
            if (scale == 1 || (covered <= 0.5 && alpha >= 190)) data.Add(fromTop, alpha, covered, scale);
        return data;
    }

    /// <summary>
    /// The first row covered from above / the last row from below, by any share up to 65 %, with an opaque panel or a
    /// menu (translucent: <paramref name="alpha"/> &lt; 255), on the full screenshot or a smaller, more compressed one:
    /// every tile is still found and recognised as its own hero (at least Likely, so pre-filled without a review).
    /// </summary>
    [Theory]
    [MemberData(nameof(Covers))]
    public void Recognises_tiles_whatever_share_of_them_is_covered(bool fromTop, int alpha, double covered, double scale)
    {
        var original = IconImage.Decode(Screenshot())!;
        var full = BanTileDetector.Find(original);
        var heroes = full.Select(_ => Guid.NewGuid()).ToList();
        var references = full.Select((r, i) =>
        {
            var sample = IconImage.Decode(original.EncodePng(r, 96))!;
            return new IconReference(heroes[i], true, IconFeatures.From(sample, HeroIconIndex.SampleCrops(sample).First()), "s:" + i);
        }).ToList();

        // Cover everything above the first row's cut line, or below the last row's.
        var tileH = full[0].Height;
        var edgeY = fromTop ? full.Min(x => x.Y) : full.Max(x => x.Y);
        var row = full.Where(t => Math.Abs(t.Y - edgeY) < tileH / 2).ToList();
        var cut = fromTop ? row.Min(t => t.Y) + (int)Math.Round(tileH * covered) : row.Max(t => t.Bottom) - (int)Math.Round(tileH * covered);
        using var bitmap = SKBitmap.Decode(Screenshot());
        using (var canvas = new SKCanvas(bitmap))
        using (var paint = new SKPaint { Color = alpha == 255 ? new SKColor(14, 34, 46) : new SKColor(0, 0, 0, (byte)alpha) })
            canvas.DrawRect(fromTop ? new SKRect(0, 0, bitmap.Width, cut) : new SKRect(0, cut, bitmap.Width, bitmap.Height), paint);
        using var encoded = SKImage.FromBitmap(bitmap).Encode(SKEncodedImageFormat.Png, 100);
        var image = IconImage.Decode(Reencoded(encoded.ToArray(), scale, scale < 1 ? 75 : 90))!;

        var tiles = BanTileDetector.FindTiles(image);
        Assert.Equal(full.Count, tiles.Count);
        // A light translucent menu or a sliver may leave a tile looking whole: it is still recognised below.
        if (alpha == 255 && covered >= 0.2) Assert.Equal(row.Count, tiles.Count(t => t.IsCut));
        for (var i = 0; i < tiles.Count; i++)
        {
            var tile = tiles[i];
            var inner = tile.Rect.Inset((int)Math.Round(tile.Rect.Width * HeroIconIndex.TileInset));
            var features = IconFeatures.From(image, inner);
            var candidates = tile.IsCut
                ? HeroIconRecognizer.Rank(features.Band(HeroIconRecognizer.VisibleBand(tile, tile.Rect, inner).Top, HeroIconRecognizer.VisibleBand(tile, tile.Rect, inner).Bottom),
                    references, HeroIconRecognizer.VisibleBand(tile, tile.Rect, inner).Top, HeroIconRecognizer.VisibleBand(tile, tile.Rect, inner).Bottom)
                : HeroIconRecognizer.Rank(features, references);
            output.WriteLine($"tile {i} {(tile.IsCut ? $"cut {tile.VisibleTop:F2}-{tile.VisibleBottom:F2}" : "full")}: " +
                $"own {candidates[0].Distance:F3}, next {candidates[1].Distance:F3}");
            // Recognised: the right hero first, and sure enough to be pre-filled without a review (Certain or Likely).
            Assert.Equal(heroes[i], candidates[0].HeroId);
            Assert.NotEqual(Amos.Modules.Heroes.Contracts.IconConfidence.Unsure, BanScreenThresholds.Classify(candidates));
        }
    }

    [Fact]
    public void Screenshot_without_a_ban_list_has_no_tiles()
    {
        var info = new SKImageInfo(1280, 720);
        using var surface = SKSurface.Create(info);
        surface.Canvas.Clear(new SKColor(20, 30, 60));
        using var paint = new SKPaint { Color = SKColors.White };
        surface.Canvas.DrawRect(100, 100, 600, 40, paint); // a light bar, not a tile frame
        using var png = surface.Snapshot().Encode(SKEncodedImageFormat.Png, 100);

        Assert.Empty(BanTileDetector.Find(IconImage.Decode(png.ToArray())!));
    }

    [Fact]
    public void Unreadable_bytes_are_rejected() => Assert.Null(IconImage.Decode([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]));
}

public sealed class BanScreenThresholdTests
{
    private static readonly Guid A = Guid.NewGuid(), B = Guid.NewGuid();

    [Fact]
    public void Close_in_game_sample_with_a_clear_lead_is_certain() =>
        Assert.Equal(Amos.Modules.Heroes.Contracts.IconConfidence.Certain,
            BanScreenThresholds.Classify([new(A, 0.05, true), new(B, 1.2, false)]));

    [Fact]
    public void Website_avatar_alone_is_at_most_likely() =>
        Assert.Equal(Amos.Modules.Heroes.Contracts.IconConfidence.Likely,
            BanScreenThresholds.Classify([new(A, 0.05, false), new(B, 1.2, false)]));

    [Fact]
    public void Two_close_heroes_are_unsure() =>
        Assert.Equal(Amos.Modules.Heroes.Contracts.IconConfidence.Unsure,
            BanScreenThresholds.Classify([new(A, 0.30, true), new(B, 0.40, true)]));

    [Fact]
    public void No_candidate_is_unsure() =>
        Assert.Equal(Amos.Modules.Heroes.Contracts.IconConfidence.Unsure, BanScreenThresholds.Classify([]));
}
