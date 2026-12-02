using System.Security.Cryptography;
using Amos.BuildingBlocks.Errors;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;

namespace Amos.BuildingBlocks.Files;

public enum FileKind { Jpeg, Png, WebP, Gif, Pdf, Mp4 }

public sealed record StoredFile(string RelativePath, string ContentType, long Size, string Sha256);

public static class FileErrors
{
    public const string FileTooLarge = "FILE_TOO_LARGE";
    public const string FileTypeNotAllowed = "FILE_TYPE_NOT_ALLOWED";
    public const string FileEmpty = "FILE_EMPTY";
    public const string FileNotFound = "FILE_NOT_FOUND";
}

/// <summary>
/// Local-disk file storage (Local Server volume, §41.1). Content type is detected from magic bytes,
/// never from the client-provided name or header (§44 Secure File Upload). Files are content-addressed.
/// </summary>
public interface IFileStore
{
    Task<StoredFile> SaveAsync(string category, Stream content, IReadOnlyCollection<FileKind> allowed, long maxBytes, CancellationToken ct);
    /// <summary>Opens a stored file. The path must be one returned by <see cref="SaveAsync"/>.</summary>
    (Stream Stream, string ContentType)? Open(string relativePath);
}

public sealed class LocalFileStore : IFileStore
{
    private readonly string _root;

    public LocalFileStore(IConfiguration configuration, IHostEnvironment env)
    {
        var configured = configuration["Storage:Root"] ?? "data";
        _root = Path.GetFullPath(Path.IsPathRooted(configured) ? configured : Path.Combine(env.ContentRootPath, configured));
    }

    public async Task<StoredFile> SaveAsync(string category, Stream content, IReadOnlyCollection<FileKind> allowed, long maxBytes, CancellationToken ct)
    {
        if (category.Any(c => !char.IsLetterOrDigit(c) && c != '-')) throw new ArgumentException("Invalid category", nameof(category));
        using var buffer = new MemoryStream();
        var chunk = new byte[81920];
        int read;
        while ((read = await content.ReadAsync(chunk, ct)) > 0)
        {
            buffer.Write(chunk, 0, read);
            if (buffer.Length > maxBytes)
                throw new ValidationException(FileErrors.FileTooLarge, new Dictionary<string, object?> { ["maxBytes"] = maxBytes });
        }
        if (buffer.Length == 0) throw new ValidationException(FileErrors.FileEmpty);

        var bytes = buffer.ToArray();
        var kind = Detect(bytes);
        if (kind is null || !allowed.Contains(kind.Value)) throw new ValidationException(FileErrors.FileTypeNotAllowed);

        var hash = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
        var relative = Path.Combine(category, hash[..2], $"{hash}{Extension(kind.Value)}").Replace('\\', '/');
        var full = Resolve(relative);
        if (!File.Exists(full))
        {
            Directory.CreateDirectory(Path.GetDirectoryName(full)!);
            var temp = full + "." + Guid.NewGuid().ToString("N") + ".tmp";
            await File.WriteAllBytesAsync(temp, bytes, ct);
            File.Move(temp, full, overwrite: true);
        }
        return new StoredFile(relative, ContentType(kind.Value), bytes.Length, hash);
    }

    public (Stream Stream, string ContentType)? Open(string relativePath)
    {
        // Only the forward-slash, content-addressed form produced by SaveAsync is accepted.
        if (string.IsNullOrWhiteSpace(relativePath) || relativePath.Contains('\\') || relativePath.Contains("..") || relativePath.Contains(':') ||
            relativePath.StartsWith('/') || !System.Text.RegularExpressions.Regex.IsMatch(relativePath, @"^[a-z0-9-]+/[0-9a-f]{2}/[0-9a-f]{64}\.[a-z0-9]{2,5}$"))
            return null;
        string full;
        try { full = Resolve(relativePath); }
        catch (ArgumentException) { return null; }
        if (!File.Exists(full)) return null;
        var kind = KindFromExtension(Path.GetExtension(full));
        return (File.OpenRead(full), kind is null ? "application/octet-stream" : ContentType(kind.Value));
    }

    private string Resolve(string relative)
    {
        var full = Path.GetFullPath(Path.Combine(_root, relative));
        if (!full.StartsWith(_root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("Path escapes storage root", nameof(relative));
        return full;
    }

    public static FileKind? Detect(ReadOnlySpan<byte> b)
    {
        if (b.Length >= 3 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF) return FileKind.Jpeg;
        if (b.Length >= 8 && b[..8].SequenceEqual(new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A })) return FileKind.Png;
        if (b.Length >= 12 && b[..4].SequenceEqual("RIFF"u8) && b[8..12].SequenceEqual("WEBP"u8)) return FileKind.WebP;
        if (b.Length >= 6 && (b[..6].SequenceEqual("GIF87a"u8) || b[..6].SequenceEqual("GIF89a"u8))) return FileKind.Gif;
        if (b.Length >= 5 && b[..5].SequenceEqual("%PDF-"u8)) return FileKind.Pdf;
        if (b.Length >= 12 && b[4..8].SequenceEqual("ftyp"u8)) return FileKind.Mp4;
        return null;
    }

    public static readonly IReadOnlyCollection<FileKind> Images = [FileKind.Jpeg, FileKind.Png, FileKind.WebP, FileKind.Gif];
    public static readonly IReadOnlyCollection<FileKind> Evidence = [FileKind.Jpeg, FileKind.Png, FileKind.WebP, FileKind.Gif, FileKind.Pdf, FileKind.Mp4];

    private static string Extension(FileKind k) => k switch
    {
        FileKind.Jpeg => ".jpg", FileKind.Png => ".png", FileKind.WebP => ".webp", FileKind.Gif => ".gif", FileKind.Pdf => ".pdf", _ => ".mp4",
    };

    private static string ContentType(FileKind k) => k switch
    {
        FileKind.Jpeg => "image/jpeg", FileKind.Png => "image/png", FileKind.WebP => "image/webp", FileKind.Gif => "image/gif",
        FileKind.Pdf => "application/pdf", _ => "video/mp4",
    };

    private static FileKind? KindFromExtension(string ext) => ext.ToLowerInvariant() switch
    {
        ".jpg" => FileKind.Jpeg, ".png" => FileKind.Png, ".webp" => FileKind.WebP, ".gif" => FileKind.Gif, ".pdf" => FileKind.Pdf, ".mp4" => FileKind.Mp4, _ => null,
    };
}
