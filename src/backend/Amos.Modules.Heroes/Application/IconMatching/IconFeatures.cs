namespace Amos.Modules.Heroes.Application.IconMatching;

/// <summary>
/// Compact description of a hero icon: a small colour thumbnail normalised for brightness / contrast (layout and colours)
/// plus a hue / saturation histogram (overall palette, tolerant of small shifts and crops). Distance 0 = identical.
/// The raw grids are kept so that a horizontal band of the icon (the visible part of a cut tile) can be compared too.
/// </summary>
public sealed class IconFeatures
{
    public const int ThumbSize = 20;
    private const int HistGrid = 48;
    private const int HueBins = 12;
    private const int SatBins = 4;

    private readonly byte[] _rawThumb;
    private readonly byte[] _bins;

    private IconFeatures(byte[] rawThumb, byte[] bins, int thumbRow0, int thumbRow1, int histRow0, int histRow1)
    {
        _rawThumb = rawThumb;
        _bins = bins;
        Thumb = Normalise(rawThumb, thumbRow0, thumbRow1);
        Hist = Histogram(bins, histRow0, histRow1);
    }

    internal float[] Thumb { get; }
    internal float[] Hist { get; }

    public static IconFeatures From(IconImage image, PixelRect region)
    {
        var raw = new byte[ThumbSize * ThumbSize * 3];
        for (var y = 0; y < ThumbSize; y++)
        for (var x = 0; x < ThumbSize; x++)
        {
            var (r, g, b) = image.AreaAverage(region, x, y, ThumbSize);
            var o = (y * ThumbSize + x) * 3;
            raw[o] = (byte)Math.Round(r);
            raw[o + 1] = (byte)Math.Round(g);
            raw[o + 2] = (byte)Math.Round(b);
        }
        var bins = new byte[HistGrid * HistGrid];
        for (var y = 0; y < HistGrid; y++)
        for (var x = 0; x < HistGrid; x++)
        {
            var (r, g, b) = image.AreaAverage(region, x, y, HistGrid);
            var (h, s) = HueSat(r, g, b);
            var hb = Math.Min(HueBins - 1, (int)(h / 360.0 * HueBins));
            var sb = Math.Min(SatBins - 1, (int)(s * SatBins));
            bins[y * HistGrid + x] = (byte)(hb * SatBins + sb);
        }
        return new IconFeatures(raw, bins, 0, ThumbSize, 0, HistGrid);
    }

    /// <summary>
    /// The band between <paramref name="top"/> and <paramref name="bottom"/> (shares of the height): only grid rows that
    /// lie wholly inside it. Two bands of the same bounds compare like whole icons.
    /// </summary>
    public IconFeatures Band(double top, double bottom)
    {
        if (top <= 0 && bottom >= 1) return this;
        var (t0, t1) = Rows(top, bottom, ThumbSize);
        var (h0, h1) = Rows(top, bottom, HistGrid);
        return new IconFeatures(_rawThumb, _bins, t0, t1, h0, h1);
    }

    private static (int From, int To) Rows(double top, double bottom, int n)
    {
        var from = Math.Clamp((int)Math.Ceiling(top * n - 1e-9), 0, n - 1);
        var to = Math.Clamp((int)Math.Floor(bottom * n + 1e-9), from + 1, n);
        return (from, to);
    }

    /// <summary>Per-channel mean removed, then one global scale: robust to brightness / tint differences between devices.</summary>
    private static float[] Normalise(byte[] raw, int row0, int row1)
    {
        var start = row0 * ThumbSize * 3;
        var thumb = new float[(row1 - row0) * ThumbSize * 3];
        double sumR = 0, sumG = 0, sumB = 0;
        for (var i = 0; i < thumb.Length; i += 3)
        {
            sumR += thumb[i] = raw[start + i];
            sumG += thumb[i + 1] = raw[start + i + 1];
            sumB += thumb[i + 2] = raw[start + i + 2];
        }
        var n = thumb.Length / 3;
        float mr = (float)(sumR / n), mg = (float)(sumG / n), mb = (float)(sumB / n);
        double sq = 0;
        for (var i = 0; i < thumb.Length; i += 3)
        {
            thumb[i] -= mr;
            thumb[i + 1] -= mg;
            thumb[i + 2] -= mb;
            sq += thumb[i] * thumb[i] + thumb[i + 1] * thumb[i + 1] + thumb[i + 2] * thumb[i + 2];
        }
        var std = (float)Math.Sqrt(sq / thumb.Length) + 1e-6f;
        for (var i = 0; i < thumb.Length; i++) thumb[i] /= std;
        return thumb;
    }

    private static float[] Histogram(byte[] bins, int row0, int row1)
    {
        var hist = new float[HueBins * SatBins];
        var cells = (row1 - row0) * HistGrid;
        for (var i = row0 * HistGrid; i < row1 * HistGrid; i++) hist[bins[i]] += 1f / cells;
        return hist;
    }

    /// <summary>Mean squared thumbnail difference + (1 − histogram intersection). Same icon ≈ 0, unrelated icons ≈ 1.5+.</summary>
    public double DistanceTo(IconFeatures other)
    {
        double d = 0;
        var a = Thumb;
        var b = other.Thumb;
        if (a.Length != b.Length) throw new ArgumentException("Features of different bands.", nameof(other));
        for (var i = 0; i < a.Length; i++)
        {
            var diff = a[i] - b[i];
            d += diff * diff;
        }
        double inter = 0;
        for (var i = 0; i < Hist.Length; i++) inter += Math.Min(Hist[i], other.Hist[i]);
        return d / a.Length + (1 - inter);
    }

    private static (double Hue, double Sat) HueSat(double r, double g, double b)
    {
        double max = Math.Max(r, Math.Max(g, b)), min = Math.Min(r, Math.Min(g, b));
        var delta = max - min;
        var sat = max <= 0 ? 0 : delta / max;
        if (delta <= 0) return (0, sat);
        double hue;
        if (max == r) hue = 60 * (((g - b) / delta) % 6);
        else if (max == g) hue = 60 * ((b - r) / delta + 2);
        else hue = 60 * ((r - g) / delta + 4);
        if (hue < 0) hue += 360;
        return (hue, sat);
    }
}
