using System.Security.Cryptography;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;

namespace Amos.Modules.Sync.Application;

/// <summary>
/// Transfers content-addressed files (logos, avatars, evidence, hero images) referenced by replicated rows.
/// A file is accepted only under a valid content-addressed path whose hash matches the content, so a transfer can
/// neither escape the storage root nor replace a file with different content.
/// </summary>
public sealed partial class SyncFileStore
{
    public const long MaxFileBytes = 60L * 1024 * 1024;
    private readonly string _root;

    public SyncFileStore(IConfiguration configuration, IHostEnvironment env)
    {
        var configured = configuration["Storage:Root"];
        var root = string.IsNullOrWhiteSpace(configured) ? "data" : configured.Trim();
        _root = Path.GetFullPath(Path.IsPathRooted(root) ? root : Path.Combine(env.ContentRootPath, root));
    }

    [GeneratedRegex(@"^(?:[a-z0-9-]+/[0-9a-f]{2}|hero-assets/[A-Za-z0-9_-]{1,64}/[A-Za-z]{1,32})/(?<hash>[0-9a-f]{64})\.[a-z0-9]{2,5}$")]
    private static partial Regex PathPattern();

    public static bool IsValidPath(string? path) => path is not null && !path.Contains("..") && PathPattern().IsMatch(path);

    public bool Exists(string path) => IsValidPath(path) && File.Exists(FullPath(path));

    public Stream? OpenRead(string path) => Exists(path) ? File.OpenRead(FullPath(path)) : null;

    /// <summary>Stores the file if its content matches the hash in its path. Returns false when rejected.</summary>
    public async Task<bool> SaveAsync(string path, Stream content, CancellationToken ct)
    {
        if (!IsValidPath(path)) return false;
        var expected = PathPattern().Match(path).Groups["hash"].Value;
        using var buffer = new MemoryStream();
        var chunk = new byte[81920];
        int read;
        while ((read = await content.ReadAsync(chunk, ct)) > 0)
        {
            buffer.Write(chunk, 0, read);
            if (buffer.Length > MaxFileBytes) return false;
        }
        var bytes = buffer.ToArray();
        if (Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant() != expected) return false;

        var full = FullPath(path);
        if (File.Exists(full)) return true;
        Directory.CreateDirectory(Path.GetDirectoryName(full)!);
        var temp = full + "." + Guid.NewGuid().ToString("N") + ".tmp";
        await File.WriteAllBytesAsync(temp, bytes, ct);
        try
        {
            File.Move(temp, full, overwrite: false);
        }
        catch (IOException) when (File.Exists(full))
        {
            File.Delete(temp);
        }
        return true;
    }

    private string FullPath(string path)
    {
        var full = Path.GetFullPath(Path.Combine(_root, path.Replace('/', Path.DirectorySeparatorChar)));
        if (!full.StartsWith(_root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("Path escapes storage root", nameof(path));
        return full;
    }
}
