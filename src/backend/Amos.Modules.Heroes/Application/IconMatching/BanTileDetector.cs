namespace Amos.Modules.Heroes.Application.IconMatching;

/// <summary>A tile found on a screenshot: its full-size rectangle and the visible share of its height (0–1, from the top).</summary>
public readonly record struct DetectedTile(PixelRect Rect, double VisibleTop, double VisibleBottom)
{
    public bool IsCut => VisibleTop > 0 || VisibleBottom < 1;
}

/// <summary>
/// Finds the hero tiles of the in-game "Ban heroes" list on a screenshot. Each banned hero is a square icon with a thin
/// light frame, laid out on a regular grid. The clearest frames give the tile size and grid pitch; every grid cell
/// whose frame is visible is then a tile (frames blurred by compression are still found through the grid).
/// Independent of resolution and aspect ratio. Tiles cut at the top or bottom (list scrolled under the panel edge, a
/// menu laid over it) are kept with the share of their height still visible.
/// </summary>
public static class BanTileDetector
{
    /// <summary>Tile rectangles (full size, also for cut tiles), row by row.</summary>
    public static IReadOnlyList<PixelRect> Find(IconImage image) => FindTiles(image).Select(t => t.Rect).ToList();

    /// <summary>Tiles, row by row (top to bottom, left to right). Empty when no ban list is visible.</summary>
    public static IReadOnlyList<DetectedTile> FindTiles(IconImage image)
    {
        var w = image.Width;
        var h = image.Height;
        // Frames are 1–2 px lines: scaling and compression dim them, so the brightest threshold that still shows the
        // most closed frames wins.
        (bool[] Mask, List<PixelRect> Strong)? pick = null;
        // Then, when no frame is closed on all four sides (small, blurred screenshot whose other rows are covered),
        // square frames closed on three.
        foreach (var relaxed in new[] { false, true })
        {
            foreach (var (min, spread) in Thresholds)
            {
                var mask = BrightMask(image, min, spread);
                var tiles = StrongTiles(mask, w, h, relaxed);
                if (pick is null || tiles.Count > pick.Value.Strong.Count) pick = (mask, tiles);
            }
            if (pick!.Value.Strong.Count > 0) break;
        }
        var (bright, strong) = pick!.Value;
        if (strong.Count == 0) return [];
        var visible = new Dictionary<PixelRect, (int Top, int Bottom)>();

        // Whole tiles are (nearly) square: a frame closed over a cut tile (a light edge where it is covered) is shorter and
        // must not set the grid. Fall back on all frames when none is square.
        var square = strong.Where(r => r.Height >= r.Width * 0.96 && r.Height <= r.Width * 1.08).ToList();
        if (square.Count > 0) strong = square;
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

        // Tiles cut at the top or bottom: one closed side plus both side frames over part of the height. Looked for in
        // the columns of the list, in its rows and the row just above / below.
        if (found.Count > 0)
        {
            // Plain light frames and frames tinted by their icon (a cut tile has fewer sides to go by).
            var tinted = TintedFrameMask(image);
            for (var p = 0; p < tinted.Length; p++) tinted[p] |= bright[p];
            // Faint frames too, for the side frames alone (only looked for in the columns of the list).
            var faint = BrightMask(image, 50, 50);
            for (var p = 0; p < faint.Length; p++) faint[p] |= tinted[p];
            var minX = found.Min(f => f.Rect.X) - tileW / 2;
            var maxX = found.Max(f => f.Rect.X) + tileW / 2;
            var sidesOnly = new HashSet<PixelRect>();
            var rowYs = new List<int>();
            foreach (var y in found.Select(f => f.Rect.Y).OrderBy(v => v))
                if (rowYs.Count == 0 || y - rowYs[^1] >= tileH / 2) rowYs.Add(y);
            rowYs.Insert(0, rowYs[0] - pitchY);
            rowYs.Add(rowYs[^1] + pitchY);
            // Within the columns of the tiles found, then spreading to the cells next to a tile of the same row (a cut row
            // can be longer than the whole ones).
            for (var added = true; added;)
            {
            added = false;
            foreach (var y in rowYs)
            for (var i = -(anchor.X / pitchX) - 1; anchor.X + i * pitchX < w; i++)
            {
                var x = anchor.X + i * pitchX;
                var inRow = found.Where(f => Math.Abs(f.Rect.Y - y) < tileH / 2).ToList();
                if ((x < minX || x > maxX) && !inRow.Any(f => Math.Abs(Math.Abs(f.Rect.X - x) - pitchX) < tileW / 4)) continue;
                if (found.Any(f => Math.Abs(f.Rect.X - x) < tileW / 2 && Math.Abs(f.Rect.Y - y) < tileH / 2)) continue;
                (PixelRect Rect, int Top, int Bottom, double Score)? best = null;
                var bySides = false;
                // The row above / below is placed by a guessed pitch when the list shows a single whole row.
                var slackY = Math.Max(slack, tileH / 8);
                for (var dy = -slackY; dy <= slackY; dy++)
                for (var dx = -slack; dx <= slack; dx++)
                {
                    var rect = new PixelRect(x + dx, y + dy, tileW, tileH);
                    if (rect.X < 0 || rect.Right > w) continue;
                    if (CutTile(tinted, w, h, rect, band, pitchX - tileW) is { } cut && (best is null || cut.Score > best.Value.Score))
                        best = (rect, cut.Top, cut.Bottom, cut.Score);
                }
                // A small, blurred screenshot can lose the remaining top / bottom side too: both side frames of a
                // column of the list are then enough. The tile ends where they end, on the side away from the cover.
                if (best is null)
                    for (var dx = -slack; dx <= slack; dx++)
                    {
                        // Not into the tiles already found above / below in this column.
                        var column = found.Where(f => Math.Abs(f.Rect.X - x) < tileW / 2).Select(f => f.Rect).ToList();
                        var areaTop = column.Where(f => f.Y < y).Select(f => f.Bottom + 1).DefaultIfEmpty(y - slackY).Max();
                        var areaBottom = column.Where(f => f.Y > y).Select(f => f.Y - 1).DefaultIfEmpty(y + tileH + slackY).Min();
                        areaTop = Math.Max(areaTop, y - slackY);
                        areaBottom = Math.Min(areaBottom, y + tileH + slackY);
                        if (areaBottom - areaTop < tileH * MinVisible) continue;
                        var area = new PixelRect(x + dx, areaTop, tileW, areaBottom - areaTop);
                        if (area.X < 0 || area.Right > w) continue;
                        if (SideRun(faint, w, h, area, band, pitchX - tileW) is not { } run || run.Bottom - run.Top > tileH + band) continue;
                        var fromBelow = area.Bottom - run.Bottom < run.Top - area.Y;
                        var rect = new PixelRect(x + dx, fromBelow ? run.Bottom - tileH : run.Top, tileW, tileH);
                        var score = run.Score * 0.9;
                        if (run.Bottom - run.Top < tileH * MinVisible || (best is not null && score <= best.Value.Score)) continue;
                        best = (rect, run.Top, run.Bottom, score);
                        bySides = true;
                    }
                if (best is { } b)
                {
                    found.Add((b.Rect, b.Score));
                    visible[b.Rect] = (b.Top, b.Bottom);
                    if (bySides) sidesOnly.Add(b.Rect);
                    added = true;
                }
            }
            }
            // Side frames alone are trusted only for a row of the list: a lone pair of light lines is not a tile.
            foreach (var lone in sidesOnly.Where(r => found.Count(f => Math.Abs(f.Rect.Y - r.Y) < tileH / 2) < 2).ToList())
            {
                found.RemoveAll(f => f.Rect == lone);
                visible.Remove(lone);
            }
        }

        // A tile found whole but with its top or bottom side gone (covered by a little, or darkened by a translucent
        // menu): only its visible part is compared.
        if (found.Count > 0)
        {
            var frames = TintedFrameMask(image);
            for (var p = 0; p < frames.Length; p++) frames[p] |= bright[p];
            foreach (var (rect, _) in found)
            {
                if (visible.ContainsKey(rect)) continue;
                var edges = Edges(frames, w, rect, band);
                // A dark translucent menu can leave a light part of the art where the side was: any side not fully lit
                // is checked by following the side frames from the other one.
                if (edges[0] >= 0.9 && edges[1] >= 0.9) continue;
                if (CutTile(frames, w, h, rect, band, pitchX - tileW, 0.1) is { } cut && (cut.Top > rect.Y + band || cut.Bottom < rect.Bottom - band))
                    visible[rect] = (cut.Top, cut.Bottom);
            }
            // A translucent menu leaves the frame visible but dim: the side frames are much darker where it lies. A menu
            // or panel spans the whole list, so a row is dimmed when most of its tiles are, all by the same share.
            var dims = found.Select(f => (f.Rect, Dim: DimmedEnds(image, f.Rect, band))).ToList();
            var minDim = (int)Math.Ceiling(tileH * 0.05);
            foreach (var row in dims.GroupBy(d => rowYsOf(d.Rect.Y)))
            {
                var tiles = row.ToList();
                var tops = tiles.Select(t => t.Dim.Top).Where(v => v >= minDim).OrderBy(v => v).ToList();
                var bottoms = tiles.Select(t => t.Dim.Bottom).Where(v => v >= minDim).OrderBy(v => v).ToList();
                var top = tops.Count * 2 > tiles.Count ? tops[tops.Count / 2] : 0;
                var bottom = bottoms.Count * 2 > tiles.Count ? bottoms[bottoms.Count / 2] : 0;
                if (top == 0 && bottom == 0) continue;
                if (tileH - top - bottom < tileH * MinVisible) continue;
                foreach (var (rect, _) in tiles)
                {
                    var dim = (Top: rect.Y + top, Bottom: rect.Bottom - bottom);
                    visible[rect] = visible.TryGetValue(rect, out var v) ? (Math.Max(v.Top, dim.Top), Math.Min(v.Bottom, dim.Bottom)) : dim;
                }
            }

            int rowYsOf(int y) => found.Select(f => f.Rect.Y).Where(v => Math.Abs(v - y) < tileH / 2).Min();
        }

        // Rows: tiles whose top edges are within half a tile of each other.
        var rows = new List<List<PixelRect>>();
        foreach (var rect in found.Select(f => f.Rect).OrderBy(r => r.Y))
        {
            var row = rows.FirstOrDefault(r => Math.Abs(r[0].Y - rect.Y) < tileH / 2);
            if (row is null) rows.Add([rect]);
            else row.Add(rect);
        }
        return rows.SelectMany(r => r.OrderBy(x => x.X)).Select(r =>
            visible.TryGetValue(r, out var v) ? new DetectedTile(r, (double)(v.Top - r.Y) / r.Height, (double)(v.Bottom - r.Y) / r.Height)
                : new DetectedTile(r, 0, 1)).ToList();
    }

    /// <summary>
    /// Number of rows at the top and at the bottom of a tile where both side frames are much darker than at the other
    /// end (a translucent menu over it).
    /// </summary>
    private static (int Top, int Bottom) DimmedEnds(IconImage image, PixelRect r, int band)
    {
        var rgb = image.Rgb;
        var w = image.Width;
        var rows = new double[r.Height];
        for (var k = 0; k < r.Height; k++)
        {
            var y = r.Y + k;
            if (y < 0 || y >= image.Height) { rows[k] = 0; continue; }
            rows[k] = Math.Min(Lightest(y, r.X), Lightest(y, r.Right - band));
        }
        double Ref(int from, int to) => rows.Skip(from).Take(to - from).OrderBy(v => v).ElementAt((to - from) / 2);
        var third = r.Height / 3;
        var reference = Math.Max(Ref(0, third), Ref(r.Height - third, r.Height));
        if (reference < 60) return (0, 0);
        var limit = reference * 0.6;
        var gap = Math.Max(2, r.Height / 30);
        return (Run(0, 1), Run(r.Height - 1, -1));

        // Rows dimmed from one end (short brighter gaps allowed: light art next to the frame).
        int Run(int start, int step)
        {
            int length = 0, misses = 0;
            for (int k = start, n = 0; n < r.Height; k += step, n++)
            {
                if (rows[k] < limit) { length = n + 1; misses = 0; }
                else if (++misses > gap) break;
            }
            return length;
        }

        double Lightest(int y, int x0)
        {
            double best = 0;
            for (var x = Math.Max(0, x0); x < Math.Min(w, x0 + band); x++)
            {
                var o = (y * w + x) * 3;
                best = Math.Max(best, (rgb[o] + rgb[o + 1] + rgb[o + 2]) / 3.0);
            }
            return best;
        }
    }

    /// <summary>Longest run of rows where both side frames of <paramref name="r"/> show (short gaps allowed), if nearly solid.</summary>
    private static (int Top, int Bottom, double Score)? SideRun(bool[] mask, int w, int h, PixelRect r, int band, int gapX)
    {
        var gap = Math.Max(3, r.Height / 15);
        (int Top, int Bottom, int Hits)? best = null;
        int start = -1, last = -1, hits = 0;
        for (var y = Math.Max(0, r.Y); y <= Math.Min(h, r.Bottom); y++)
        {
            var lit = y < Math.Min(h, r.Bottom) && Side(y, r.X) && Side(y, r.Right - band);
            if (lit)
            {
                if (start < 0) { start = y; hits = 0; }
                last = y;
                hits++;
            }
            else if (start >= 0 && y - last > gap)
            {
                if (best is null || last - start > best.Value.Bottom - best.Value.Top) best = (start, last + 1, hits);
                start = -1;
            }
        }
        if (start >= 0 && (best is null || last - start > best.Value.Bottom - best.Value.Top)) best = (start, last + 1, hits);
        if (best is not { } b) return null;
        var fill = (double)b.Hits / (b.Bottom - b.Top);
        if (fill < 0.9) return null;
        return Outside(mask, w, r, gapX, b.Top, b.Bottom) > 0.3 ? null : (b.Top, b.Bottom, fill);

        bool Side(int y, int x)
        {
            for (var k = 0; k < band; k++) if (mask[y * w + x + k]) return true;
            return false;
        }
    }

    /// <summary>
    /// Share of the rows <paramref name="top"/>–<paramref name="bottom"/> lit just outside either side frame. Tiles stand
    /// apart, with a dark gap between them; the edges of a larger picture behind the list do not.
    /// </summary>
    private static double Outside(bool[] mask, int w, PixelRect r, int gapX, int top, int bottom)
    {
        if (bottom <= top) return 1;
        // The middle of the gap between two columns (clear of both frames, even on a small screenshot).
        int left = r.X - Math.Max(1, (gapX + 1) / 2), right = r.Right - 1 + Math.Max(1, (gapX + 1) / 2);
        var lit = 0;
        for (var y = top; y < bottom; y++)
            if ((left >= 0 && mask[y * w + left]) || (right < w && mask[y * w + right])) lit++;
        return (double)lit / (bottom - top);
    }

    /// <summary>Least share of the height a cut tile must show to be compared.</summary>
    public const double MinVisible = 0.3;

    /// <summary>
    /// A tile cut at the bottom (closed top side) or at the top (closed bottom side): the rows where both side frames
    /// still show, from the closed side on. Null when neither, or less than <see cref="MinVisible"/> is left.
    /// </summary>
    private static (int Top, int Bottom, double Score)? CutTile(bool[] mask, int w, int h, PixelRect r, int band, int gapX, double minVisible = MinVisible)
    {
        var gap = Math.Max(3, r.Height / 12);
        (int Top, int Bottom, double Score)? best = null;
        foreach (var fromTop in new[] { true, false })
        {
            var edgeY = fromTop ? r.Y : r.Bottom - band;
            if (edgeY < 0 || edgeY + band > h) continue;
            var edge = 0;
            for (var x = r.X; x < r.Right; x++)
                for (var k = 0; k < band; k++)
                    if (mask[(edgeY + k) * w + x]) { edge++; break; }
            var edgeScore = (double)edge / r.Width;
            if (edgeScore < 0.85) continue;

            // Walk away from the closed side while both side frames show (short gaps allowed: icon art, compression).
            int last = fromTop ? r.Y : r.Bottom - 1, misses = 0, hits = 0, rows = 0;
            for (var step = 0; step < r.Height; step++)
            {
                var y = fromTop ? r.Y + step : r.Bottom - 1 - step;
                if (y < 0 || y >= h) break;
                rows++;
                if (Side(y, r.X) && Side(y, r.Right - band))
                {
                    hits++;
                    last = y;
                    misses = 0;
                }
                else if (++misses > gap) break;
            }
            int top = fromTop ? r.Y : last, bottom = fromTop ? last + 1 : r.Bottom;
            var span = bottom - top;
            if (span < r.Height * minVisible) continue;
            // Both sides along (nearly) all of the visible part: a frame, not two light strokes of the art.
            var sides = hits / (double)span;
            if (sides < 0.85 || Outside(mask, w, r, gapX, top, bottom) > 0.3) continue;
            var score = (edgeScore + sides) / 2;
            if (best is null || score > best.Value.Score) best = (top, bottom, score);
        }
        return best;

        bool Side(int y, int x)
        {
            for (var k = 0; k < band; k++) if (mask[y * w + x + k]) return true;
            return false;
        }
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
    private static List<PixelRect> StrongTiles(bool[] bright, int w, int h, bool relaxed = false)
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
            var edges = Edges(bright, w, rect, band).OrderBy(e => e).ToArray();
            if (edges[0] > 0.85 || (relaxed && edges[1] > 0.85 && rh >= rw * 0.96 && rh <= rw * 1.08)) result.Add(rect);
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
