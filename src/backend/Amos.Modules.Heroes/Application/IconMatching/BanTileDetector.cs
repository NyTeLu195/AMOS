namespace Amos.Modules.Heroes.Application.IconMatching;

/// <summary>
/// Finds the hero tiles of the in-game "Ban heroes" list on a screenshot. Each banned hero is a square icon with a thin
/// light frame, laid out on a regular grid. The clearest frames give the tile size and grid pitch; every grid cell
/// whose frame is visible is then a tile (frames blurred by compression are still found through the grid).
/// Independent of resolution and aspect ratio.
/// </summary>
public static class BanTileDetector
{
    /// <summary>Tiles, row by row (top to bottom, left to right). Empty when no ban list is visible.</summary>
    public static IReadOnlyList<PixelRect> Find(IconImage image)
    {
        var w = image.Width;
        var h = image.Height;
        // Frames are 1–2 px lines: scaling and compression dim them, so the brightest threshold that still shows the
        // most closed frames wins.
        (bool[] Mask, List<PixelRect> Strong)? pick = null;
        foreach (var (min, spread) in Thresholds)
        {
            var mask = BrightMask(image, min, spread);
            var tiles = StrongTiles(mask, w, h);
            if (pick is null || tiles.Count > pick.Value.Strong.Count) pick = (mask, tiles);
        }
        var (bright, strong) = pick!.Value;
        if (strong.Count == 0) return [];

        var tileW = Median(strong.Select(r => r.Width));
        var tileH = Median(strong.Select(r => r.Height));
        // Other light square frames (buttons, panels) are not hero tiles: keep the frames of the common tile size.
        strong = strong.Where(r => Math.Abs(r.Width - tileW) <= tileW * 0.2 && Math.Abs(r.Height - tileH) <= tileH * 0.2).ToList();
        var pitchX = Pitch(strong.Select(r => r.X), tileW) ?? (int)Math.Round(tileW * 1.08);
        var pitchY = Pitch(strong.Select(r => r.Y), tileH) ?? (int)Math.Round(pitchX * (double)tileH / tileW);
        var band = Math.Max(2, (int)Math.Round(tileW / 45.0));
        var slack = Math.Max(2, (int)Math.Round(tileW / 40.0));

        var anchor = strong[0];
        var found = new List<(PixelRect Rect, double Score)>();
        for (var j = -(anchor.Y / pitchY) - 1; anchor.Y + j * pitchY < h; j++)
        for (var i = -(anchor.X / pitchX) - 1; anchor.X + i * pitchX < w; i++)
        {
            int x = anchor.X + i * pitchX, y = anchor.Y + j * pitchY;
            (PixelRect Rect, double Score)? best = null;
            for (var dy = -slack; dy <= slack; dy++)
            for (var dx = -slack; dx <= slack; dx++)
            {
                var rect = new PixelRect(x + dx, y + dy, tileW, tileH);
                if (rect.X < 0 || rect.Y < 0 || rect.Right > w || rect.Bottom > h) continue;
                var edges = Edges(bright, w, rect, band);
                var score = edges.Average();
                if (best is null || score > best.Value.Score) best = (rect, score);
            }
            if (best is { Score: > 0.6 } b) found.Add(b);
        }

        // A frame takes on the colour of a strongly coloured icon (deep blue, red): it is then too saturated for the mask
        // above. In the rows of the ban list already found, look again at the empty cells with brightness alone.
        if (found.Count > 0)
        {
            var tinted = TintedFrameMask(image);
            var rowAnchors = new List<int>();
            foreach (var y in found.Select(f => f.Rect.Y).OrderBy(v => v))
                if (rowAnchors.Count == 0 || y - rowAnchors[^1] >= tileH / 2) rowAnchors.Add(y);
            foreach (var y in rowAnchors)
            for (var i = -(anchor.X / pitchX) - 1; anchor.X + i * pitchX < w; i++)
            {
                var x = anchor.X + i * pitchX;
                if (found.Any(f => Math.Abs(f.Rect.X - x) < tileW / 2 && Math.Abs(f.Rect.Y - y) < tileH / 2)) continue;
                (PixelRect Rect, double Score)? best = null;
                for (var dy = -slack; dy <= slack; dy++)
                for (var dx = -slack; dx <= slack; dx++)
                {
                    var rect = new PixelRect(x + dx, y + dy, tileW, tileH);
                    if (rect.X < 0 || rect.Y < 0 || rect.Right > w || rect.Bottom > h) continue;
                    var score = Edges(tinted, w, rect, band).Min();
                    if (best is null || score > best.Value.Score) best = (rect, score);
                }
                if (best is { Score: > 0.75 } b) found.Add(b);
            }
        }

        // Rows: tiles whose top edges are within half a tile of each other.
        var rows = new List<List<PixelRect>>();
        foreach (var rect in found.Select(f => f.Rect).OrderBy(r => r.Y))
        {
            var row = rows.FirstOrDefault(r => Math.Abs(r[0].Y - rect.Y) < tileH / 2);
            if (row is null) rows.Add([rect]);
            else row.Add(rect);
        }
        return rows.SelectMany(r => r.OrderBy(x => x.X)).ToList();
    }

    /// <summary>Frame thresholds tried: darkest channel above <c>Min</c>, channel spread below <c>Spread</c>.</summary>
    private static readonly (int Min, int Spread)[] Thresholds = [(100, 70), (80, 70), (65, 60), (50, 50)];

    /// <summary>Light pixels of any colour: a frame tinted by its icon.</summary>
    private static bool[] TintedFrameMask(IconImage image)
    {
        var rgb = image.Rgb;
        var mask = new bool[image.Width * image.Height];
        for (int p = 0, o = 0; p < mask.Length; p++, o += 3)
        {
            int r = rgb[o], g = rgb[o + 1], b = rgb[o + 2];
            mask[p] = Math.Min(r, Math.Min(g, b)) > 80 && Math.Max(r, Math.Max(g, b)) > 140;
        }
        return mask;
    }

    /// <summary>Light, unsaturated pixels: the tile frames (and white parts of icons).</summary>
    internal static bool[] BrightMask(IconImage image, int minChannel, int maxSpread)
    {
        var rgb = image.Rgb;
        var mask = new bool[image.Width * image.Height];
        for (int p = 0, o = 0; p < mask.Length; p++, o += 3)
        {
            int r = rgb[o], g = rgb[o + 1], b = rgb[o + 2];
            int max = Math.Max(r, Math.Max(g, b)), min = Math.Min(r, Math.Min(g, b));
            mask[p] = min > minChannel && max - min < maxSpread;
        }
        return mask;
    }

    /// <summary>Connected light regions shaped like a closed square frame on all four sides.</summary>
    private static List<PixelRect> StrongTiles(bool[] bright, int w, int h)
    {
        var minSide = Math.Max(16, (int)(h * 0.05));
        // A screenshot cropped to the ban list can be a single row: a tile may then fill most of the height.
        var maxSide = (int)(Math.Min(w, h) * 0.98);
        var band = Math.Max(2, minSide / 15);
        var seen = new bool[bright.Length];
        var stack = new Stack<int>();
        var result = new List<PixelRect>();
        for (var start = 0; start < bright.Length; start++)
        {
            if (!bright[start] || seen[start]) continue;
            int x0 = int.MaxValue, y0 = int.MaxValue, x1 = -1, y1 = -1;
            seen[start] = true;
            stack.Push(start);
            while (stack.Count > 0)
            {
                var p = stack.Pop();
                int px = p % w, py = p / w;
                if (px < x0) x0 = px;
                if (px > x1) x1 = px;
                if (py < y0) y0 = py;
                if (py > y1) y1 = py;
                if (px > 0) Visit(p - 1);
                if (px < w - 1) Visit(p + 1);
                if (py > 0) Visit(p - w);
                if (py < h - 1) Visit(p + w);
            }
            int rw = x1 - x0 + 1, rh = y1 - y0 + 1;
            if (rw < minSide || rh < minSide || rw > maxSide || rh > maxSide) continue;
            var aspect = (double)rw / rh;
            if (aspect is < 0.85 or > 1.18) continue;
            var rect = new PixelRect(x0, y0, rw, rh);
            if (Edges(bright, w, rect, band).Min() > 0.85) result.Add(rect);
        }
        return result.OrderBy(r => r.Y).ThenBy(r => r.X).ToList();

        void Visit(int q)
        {
            if (!bright[q] || seen[q]) return;
            seen[q] = true;
            stack.Push(q);
        }
    }

    /// <summary>Share of each side (top, bottom, left, right) covered by light pixels within <paramref name="band"/> px of the edge.</summary>
    private static double[] Edges(bool[] bright, int w, PixelRect r, int band)
    {
        double top = 0, bottom = 0, left = 0, right = 0;
        for (var x = r.X; x < r.Right; x++)
        {
            if (AnyInColumn(x, r.Y, band)) top++;
            if (AnyInColumn(x, r.Bottom - band, band)) bottom++;
        }
        for (var y = r.Y; y < r.Bottom; y++)
        {
            if (AnyInRow(y, r.X, band)) left++;
            if (AnyInRow(y, r.Right - band, band)) right++;
        }
        return [top / r.Width, bottom / r.Width, left / r.Height, right / r.Height];

        bool AnyInColumn(int x, int y, int n)
        {
            for (var k = 0; k < n; k++) if (bright[(y + k) * w + x]) return true;
            return false;
        }

        bool AnyInRow(int y, int x, int n)
        {
            for (var k = 0; k < n; k++) if (bright[y * w + x + k]) return true;
            return false;
        }
    }

    private static int Median(IEnumerable<int> values)
    {
        var sorted = values.OrderBy(v => v).ToList();
        return sorted[sorted.Count / 2];
    }

    /// <summary>Grid pitch: smallest gap between distinct tile positions that is at least a tile wide (null with one column / row).</summary>
    private static int? Pitch(IEnumerable<int> positions, int size)
    {
        var distinct = new List<int>();
        foreach (var p in positions.OrderBy(v => v))
            if (distinct.Count == 0 || p - distinct[^1] > size / 4) distinct.Add(p);
        var gaps = distinct.Zip(distinct.Skip(1), (a, b) => b - a).Where(d => d > size * 0.9).ToList();
        if (gaps.Count == 0) return null;
        // A gap spanning several cells (missing tile in between) is a multiple of the pitch: keep the smallest.
        var pitch = gaps.Min();
        return pitch <= size * 1.6 ? pitch : null;
    }
}
