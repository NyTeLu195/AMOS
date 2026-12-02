namespace Amos.Modules.Heroes.Application;

public sealed record ImageFormat(string Extension, string ContentType);

/// <summary>
/// Detects the image format from magic bytes only (§6.5). The Content-Type header and the URL/file
/// extension are never trusted.
/// </summary>
public static class ImageFormatDetector
{
    public static readonly ImageFormat Jpeg = new("jpg", "image/jpeg");
    public static readonly ImageFormat Png = new("png", "image/png");
    public static readonly ImageFormat Gif = new("gif", "image/gif");
    public static readonly ImageFormat WebP = new("webp", "image/webp");

    private static readonly byte[] PngSignature = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];

    public static ImageFormat? Detect(ReadOnlySpan<byte> data)
    {
        if (data.Length >= 3 && data[0] == 0xFF && data[1] == 0xD8 && data[2] == 0xFF) return Jpeg;
        if (data.Length >= 8 && data[..8].SequenceEqual(PngSignature)) return Png;
        if (data.Length >= 6 && data[0] == 'G' && data[1] == 'I' && data[2] == 'F' && data[3] == '8' &&
            (data[4] == '7' || data[4] == '9') && data[5] == 'a') return Gif;
        if (data.Length >= 12 && data[0] == 'R' && data[1] == 'I' && data[2] == 'F' && data[3] == 'F' &&
            data[8] == 'W' && data[9] == 'E' && data[10] == 'B' && data[11] == 'P') return WebP;
        return null;
    }

    public static ImageFormat? FromContentType(string? contentType) => contentType switch
    {
        "image/jpeg" => Jpeg,
        "image/png" => Png,
        "image/gif" => Gif,
        "image/webp" => WebP,
        _ => null,
    };
}
