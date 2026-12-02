using System.Text.Json;
using Amos.BuildingBlocks.Errors;

namespace Amos.Modules.Heroes.Application.Sync;

/// <summary>
/// Per-source settings stored as JSON in <c>HeroSyncSources.Settings</c> (§5.5, BR-HERO-018/019).
/// No secret is stored here.
/// </summary>
public sealed class HeroSyncSourceSettings
{
    public static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web) { WriteIndented = false };

    /// <summary>Hero list page, e.g. https://lienquan.garena.vn/hoc-vien/tuong-skin/.</summary>
    public string ListUrl { get; set; } = string.Empty;
    /// <summary>Hosts pages and images may be fetched from (BR-HERO-019). Redirect targets are checked too.</summary>
    public List<string> AllowedHosts { get; set; } = [];
    /// <summary>Minimum delay between two consecutive requests to the source (BR-HERO-018).</summary>
    public int RequestDelayMs { get; set; } = 500;
    public int RequestTimeoutSeconds { get; set; } = 30;
    /// <summary>BR-HERO-014: the run fails when fewer heroes are read than this ratio of heroes linked to the source.</summary>
    public double MinHeroRatio { get; set; } = 0.8;
    public long MaxPageBytes { get; set; } = 5 * 1024 * 1024;
    public long MaxImageBytes { get; set; } = 10 * 1024 * 1024;
    /// <summary>Additional attempts for a failed image download (network error, timeout, HTTP 5xx).</summary>
    public int ImageRetryCount { get; set; } = 2;
    public int ImageRetryDelayMs { get; set; } = 1000;
    /// <summary>Plain identifying User-Agent; never impersonates a browser.</summary>
    public string UserAgent { get; set; } = "AMOS-HeroSync/1.0";

    public static HeroSyncSourceSettings Parse(string json)
    {
        HeroSyncSourceSettings? settings;
        try
        {
            settings = JsonSerializer.Deserialize<HeroSyncSourceSettings>(json, JsonOptions);
        }
        catch (JsonException)
        {
            throw new BusinessRuleException(HeroErrors.SyncSourceSettingsInvalid);
        }
        if (settings is null) throw new BusinessRuleException(HeroErrors.SyncSourceSettingsInvalid);
        settings.Validate();
        return settings;
    }

    public string ToJson() => JsonSerializer.Serialize(this, JsonOptions);

    public Uri ListUri => new(ListUrl, UriKind.Absolute);

    public void Validate()
    {
        var valid = Uri.TryCreate(ListUrl, UriKind.Absolute, out var list)
                    && (list.Scheme == Uri.UriSchemeHttps || list.Scheme == Uri.UriSchemeHttp)
                    && AllowedHosts.Count > 0
                    && IsHostAllowed(list)
                    && RequestDelayMs is >= 0 and <= 60_000
                    && RequestTimeoutSeconds is >= 1 and <= 300
                    && MinHeroRatio is >= 0 and <= 1
                    && MaxPageBytes > 0
                    && MaxImageBytes > 0
                    && ImageRetryCount is >= 0 and <= 5
                    && ImageRetryDelayMs is >= 0 and <= 60_000
                    && !string.IsNullOrWhiteSpace(UserAgent);
        if (!valid) throw new BusinessRuleException(HeroErrors.SyncSourceSettingsInvalid);
    }

    /// <summary>Only http/https URLs on a configured host are allowed.</summary>
    public bool IsHostAllowed(Uri? uri) =>
        uri is { IsAbsoluteUri: true }
        && (uri.Scheme == Uri.UriSchemeHttps || uri.Scheme == Uri.UriSchemeHttp)
        && AllowedHosts.Any(h => string.Equals(h, uri.Host, StringComparison.OrdinalIgnoreCase));
}
