using SkiaSharp;

namespace Amos.Modules.Heroes.Application.IconMatching;

/// <summary>Axis-aligned rectangle in pixels of an <see cref="IconImage"/>.</summary>
public readonly record struct PixelRect(int X, int Y, int Width, int Height)
{
    public int Right => X + Width;
    public int Bottom => Y + Height;

    public PixelRect Inset(int by) => new(X + by, Y + by, Math.Max(1, Width - 2 * by), Math.Max(1, Height - 2 * by));
}

/// <summary>Decoded RGB image (3 bytes per pixel, row-major), independent of SkiaSharp for the matching code.</summary>
public sealed class IconImage
{
    /// <summary>Screenshots are scaled down to this long side before analysis (bounded memory and time).</summary>
    public const int MaxSide = 2560;

    public IconImage(int width, int height, byte[] rgb)
    {
        if (rgb.Length != width * height * 3) throw new ArgumentException("Pixel buffer size mismatch", nameof(rgb));
        Width = width;
        Height = height;
        Rgb = rgb;
    }

    public int Width { get; }
    public int Height { get; }
    public byte[] Rgb { get; }

    /// <summary>Decodes PNG / JPEG / WebP bytes; null when the content is not a readable image.</summary>
    public static IconImage? Decode(byte[] bytes, int maxSide = MaxSide)
    {
        using var data = SKData.CreateCopy(bytes);
        using var codec = SKCodec.Create(data);
        if (codec is null) return null;
        using var decoded = SKBitmap.Decode(codec);
        if (decoded is null || decoded.Width < 8 || decoded.Height < 8) return null;
        var scale = Math.Min(1.0, (double)maxSide / Math.Max(decoded.Width, decoded.Height));
        var width = Math.Max(1, (int)Math.Round(decoded.Width * scale));
        var height = Math.Max(1, (int)Math.Round(decoded.Height * scale));
        var info = new SKImageInfo(width, height, SKColorType.Rgba8888, SKAlphaType.Unpremul);
        using var bitmap = new SKBitmap(info);
        using (var canvas = new SKCanvas(bitmap))
        {
            canvas.Clear(SKColors.Black);
            using var image = SKImage.FromBitmap(decoded);
            canvas.DrawImage(image, new SKRect(0, 0, width, height), new SKSamplingOptions(SKFilterMode.Linear, SKMipmapMode.Linear));
        }
        var rgba = bitmap.Bytes;
        var rgb = new byte[width * height * 3];
        for (int i = 0, j = 0; i < rgba.Length; i += 4, j += 3)
        {
            rgb[j] = rgba[i];
            rgb[j + 1] = rgba[i + 1];
            rgb[j + 2] = rgba[i + 2];
        }
        return new IconImage(width, height, rgb);
    }

    /// <summary>PNG of a region, scaled to <paramref name="size"/>×<paramref name="size"/> (tile previews and learned samples).</summary>
    public byte[] EncodePng(PixelRect region, int size)
    {
        var info = new SKImageInfo(size, size, SKColorType.Rgba8888, SKAlphaType.Unpremul);
        using var bitmap = new SKBitmap(info);
        var pixels = new byte[size * size * 4];
        for (var y = 0; y < size; y++)
        for (var x = 0; x < size; x++)
        {
            var (r, g, b) = AreaAverage(region, x, y, size);
            var o = (y * size + x) * 4;
            pixels[o] = (byte)r;
            pixels[o + 1] = (byte)g;
            pixels[o + 2] = (byte)b;
            pixels[o + 3] = 255;
        }
        System.Runtime.InteropServices.Marshal.Copy(pixels, 0, bitmap.GetPixels(), pixels.Length);
        using var image = SKImage.FromBitmap(bitmap);
        using var data = image.Encode(SKEncodedImageFormat.Png, 100);
        return data.ToArray();
    }

    /// <summary>Mean colour of output cell (<paramref name="cx"/>, <paramref name="cy"/>) when the region is scaled to n×n.</summary>
    internal (double R, double G, double B) AreaAverage(PixelRect region, int cx, int cy, int n)
    {
        double x0 = region.X + (double)region.Width * cx / n, x1 = region.X + (double)region.Width * (cx + 1) / n;
        double y0 = region.Y + (double)region.Height * cy / n, y1 = region.Y + (double)region.Height * (cy + 1) / n;
        int ix0 = Math.Clamp((int)Math.Floor(x0), 0, Width - 1), ix1 = Math.Clamp((int)Math.Ceiling(x1) - 1, ix0, Width - 1);
        int iy0 = Math.Clamp((int)Math.Floor(y0), 0, Height - 1), iy1 = Math.Clamp((int)Math.Ceiling(y1) - 1, iy0, Height - 1);
        double r = 0, g = 0, b = 0;
        var count = 0;
        for (var y = iy0; y <= iy1; y++)
        {
            var row = y * Width * 3;
            for (var x = ix0; x <= ix1; x++)
            {
                var o = row + x * 3;
                r += Rgb[o];
                g += Rgb[o + 1];
                b += Rgb[o + 2];
                count++;
            }
        }
        return (r / count, g / count, b / count);
    }
}
