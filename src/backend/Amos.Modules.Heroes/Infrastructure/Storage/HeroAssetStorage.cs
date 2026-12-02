using Amos.Modules.Heroes.Application;
using Amos.Modules.Heroes.Application.Sync;
using Amos.Modules.Heroes.Domain;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;

namespace Amos.Modules.Heroes.Infrastructure.Storage;

/// <summary>A file stored in the asset storage, ready to be recorded as a <see cref="HeroAsset"/>.</summary>
public sealed record StoredImage(string StoragePath, string ContentHash, ImageFormat Format, long SizeBytes);

public interface IHeroAssetStorage
{
    /// <summary>
    /// Validates the bytes by magic number and stores them at
    /// <c>hero-assets/{ownerCode}/{assetType}/{sha256}.{ext}</c>. Idempotent: an existing file is not rewritten.
    /// Throws <see cref="HeroAssetRejectedException"/> when the content is not a supported image.
    /// </summary>
    Task<StoredImage> SaveAsync(string ownerCode, HeroAssetType assetType, byte[] content, CancellationToken ct);

    /// <summary>Absolute path of a stored asset, or null when the file does not exist or lies outside the storage root.</summary>
    string? Resolve(string storagePath);
}

public sealed class HeroAssetRejectedException(string code) : Exception(code)
{
    public string Code { get; } = code;
}

/// <summary>
/// Local file system storage (§6.5, offline availability §41.1). Root = configuration <c>Storage:Root</c>;
/// a relative root is resolved against the content root.
/// </summary>
public sealed class LocalHeroAssetStorage : IHeroAssetStorage
{
    public const string AssetFolder = "hero-assets";
    /// <summary>Owner folder for class icons. Hero codes never start with '_'.</summary>
    public const string ClassOwnerPrefix = "_classes/";

    private readonly string _root;

    public LocalHeroAssetStorage(IConfiguration configuration, IHostEnvironment environment)
        : this(ResolveRoot(configuration["Storage:Root"], environment.ContentRootPath))
    {
    }

    public LocalHeroAssetStorage(string root)
    {
        _root = Path.GetFullPath(root);
    }

    public static string ResolveRoot(string? configured, string contentRoot)
    {
        var root = string.IsNullOrWhiteSpace(configured) ? "data" : configured.Trim();
        return Path.IsPathRooted(root) ? root : Path.Combine(contentRoot, root);
    }

    public async Task<StoredImage> SaveAsync(string ownerCode, HeroAssetType assetType, byte[] content, CancellationToken ct)
    {
        if (content.Length == 0) throw new HeroAssetRejectedException(HeroErrors.AssetInvalid);
        var format = ImageFormatDetector.Detect(content) ?? throw new HeroAssetRejectedException(HeroErrors.AssetInvalid);
        var hash = HeroPayloadHasher.Sha256Hex(content);
        var storagePath = BuildPath(ownerCode, assetType, hash, format.Extension);
        var fullPath = Resolve(storagePath, mustExist: false) ?? throw new InvalidOperationException("Asset path escapes the storage root");

        if (!File.Exists(fullPath))
        {
            var directory = Path.GetDirectoryName(fullPath)!;
            Directory.CreateDirectory(directory);
            var tempPath = Path.Combine(directory, $"{hash}.{Guid.NewGuid():N}.tmp");
            try
            {
                await File.WriteAllBytesAsync(tempPath, content, ct);
            }
            catch
            {
                File.Delete(tempPath);
                throw;
            }

            try
            {
                File.Move(tempPath, fullPath, overwrite: false);
            }
            catch (IOException) when (File.Exists(fullPath))
            {
                // A concurrent writer stored the same content-addressed file first; drop our identical copy.
                File.Delete(tempPath);
            }
        }

        return new StoredImage(storagePath, hash, format, content.LongLength);
    }

    public string? Resolve(string storagePath) => Resolve(storagePath, mustExist: true);

    public static string BuildPath(string ownerCode, HeroAssetType assetType, string hash, string extension) =>
        $"{AssetFolder}/{ownerCode}/{assetType}/{hash}.{extension}";

    private string? Resolve(string storagePath, bool mustExist)
    {
        var full = Path.GetFullPath(Path.Combine(_root, storagePath.Replace('/', Path.DirectorySeparatorChar)));
        var rootWithSeparator = _root.EndsWith(Path.DirectorySeparatorChar) ? _root : _root + Path.DirectorySeparatorChar;
        if (!full.StartsWith(rootWithSeparator, StringComparison.OrdinalIgnoreCase)) return null;
        if (mustExist && !File.Exists(full)) return null;
        return full;
    }
}
