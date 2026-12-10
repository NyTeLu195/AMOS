namespace Amos.Modules.Heroes.Application.IconMatching;

/// <summary>
/// Compact description of a hero icon: a small colour thumbnail normalised for brightness / contrast (layout and colours)
/// plus a hue / saturation histogram (overall palette, tolerant of small shifts and crops). Distance 0 = identical.
/// </summary>
public sealed class IconFeatures
{
    public const int ThumbSize = 20;
    private const int HistGrid = 48;
    private const int HueBins = 12;
    private const int SatBins = 4;

    private IconFeatures(float[] thumb, float[] hist)
    {
        Thumb = thumb;
        Hist = hist;
    }

    internal float[] Thumb { get; }
    internal float[] Hist { get; }

    public static IconFeatures From(IconImage image, PixelRect region)
    {
        var thumb = new float[ThumbSize * ThumbSize * 3];
        double sumR = 0, sumG = 0, sumB = 0;
        for (var y = 0; y < ThumbSize; y++)
        for (var x = 0; x < ThumbSize; x++)
        {
            var (r, g, b) = image.AreaAverage(region, x, y, ThumbSize);
            var o = (y * ThumbSize + x) * 3;
            thumb[o] = (float)r;
            thumb[o + 1] = (float)g;
            thumb[o + 2] = (float)b;
            sumR += r;
            sumG += g;
            sumB += b;
        }
        // Per-channel mean removed, then one global scale: robust to brightness / tint differences between devices.
        var n = ThumbSize * ThumbSize;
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

        var hist = new float[HueBins * SatBins];
        for (var y = 0; y < HistGrid; y++)
        for (var x = 0; x < HistGrid; x++)
        {
            var (r, g, b) = image.AreaAverage(region, x, y, HistGrid);
            var (h, s) = HueSat(r, g, b);
            var hb = Math.Min(HueBins - 1, (int)(h / 360.0 * HueBins));
            var sb = Math.Min(SatBins - 1, (int)(s * SatBins));
            hist[hb * SatBins + sb] += 1f / (HistGrid * HistGrid);
        }
        return new IconFeatures(thumb, hist);
    }

    /// <summary>Mean squared thumbnail difference + (1 − histogram intersection). Same icon ≈ 0, unrelated icons ≈ 1.5+.</summary>
    public double DistanceTo(IconFeatures other)
    {
        double d = 0;
        var a = Thumb;
        var b = other.Thumb;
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
