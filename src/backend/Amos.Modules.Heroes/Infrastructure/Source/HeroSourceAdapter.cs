using System.Net;
using System.Net.Http.Headers;
using System.Text;
using Amos.Modules.Heroes.Application;
using Amos.Modules.Heroes.Application.Sync;
using Amos.Modules.Heroes.Domain;

namespace Amos.Modules.Heroes.Infrastructure.Source;

/// <summary>Reads a hero source (§6.2). One implementation per <see cref="HeroSourceType"/>.</summary>
public interface IHeroSourceAdapter
{
    HeroSourceType SourceType { get; }

    /// <summary>Starts a session for one run; requests inside a session are sequential and throttled (BR-HERO-018).</summary>
    IHeroSourceSession OpenSession(HeroSyncSourceSettings settings);
}

public interface IHeroSourceSession
{
    /// <summary>Reads the list page. Throws <see cref="HeroSourceException"/> on run-level failure.</summary>
    Task<SourceListing> FetchListingAsync(CancellationToken ct);

    /// <summary>Reads the detail page of a hero and returns its Splash Art URL (null when absent).</summary>
    Task<string?> FetchSplashArtUrlAsync(SourceHeroItem item, CancellationToken ct);

    /// <summary>Downloads an image from an allowed host with size limit and bounded retries.</summary>
    Task<DownloadedImage> DownloadImageAsync(string url, CancellationToken ct);
}

/// <summary>Named <see cref="HttpClient"/> used for every request to hero sources (no cookies).</summary>
public static class HeroSourceHttp
{
    public const string ClientName = "Amos.Heroes.Source";
}

/// <summary>Adapter for https://lienquan.garena.vn/hoc-vien/tuong-skin/ (§9).</summary>
public sealed class LienQuanSourceAdapter(IHttpClientFactory httpClientFactory, TimeProvider timeProvider) : IHeroSourceAdapter
{
    public HeroSourceType SourceType => HeroSourceType.LienQuanHtml;

    public IHeroSourceSession OpenSession(HeroSyncSourceSettings settings)
    {
        settings.Validate();
        return new Session(new ThrottledSourceClient(httpClientFactory.CreateClient(HeroSourceHttp.ClientName), settings, timeProvider), settings);
    }

    private sealed class Session(ThrottledSourceClient client, HeroSyncSourceSettings settings) : IHeroSourceSession
    {
        public async Task<SourceListing> FetchListingAsync(CancellationToken ct)
        {
            var html = await client.GetHtmlAsync(settings.ListUri, ct);
            return LienQuanHtmlParser.ParseListPage(html, settings.ListUri);
        }

        public async Task<string?> FetchSplashArtUrlAsync(SourceHeroItem item, CancellationToken ct)
        {
            if (item.DetailUrl is null || !Uri.TryCreate(item.DetailUrl, UriKind.Absolute, out var uri))
                throw new HeroSourceException(HeroErrors.SourceDetailFailed, "detail url missing");
            if (!settings.IsHostAllowed(uri))
                throw new HeroSourceException(HeroErrors.SourceDetailFailed, "detail host not allowed");
            var html = await client.GetHtmlAsync(uri, ct);
            return LienQuanHtmlParser.ParseSplashArtUrl(html, uri);
        }

        public Task<DownloadedImage> DownloadImageAsync(string url, CancellationToken ct) => client.GetImageAsync(url, ct);
    }
}

/// <summary>
/// Sequential HTTP access to a source: minimum delay between requests, per-request timeout, size limits,
/// allowed-host check (including redirect targets), plain User-Agent, no cookies (BR-HERO-018/019).
/// </summary>
internal sealed class ThrottledSourceClient(HttpClient http, HeroSyncSourceSettings settings, TimeProvider timeProvider)
{
    private long? _lastRequestTimestamp;

    public async Task<string> GetHtmlAsync(Uri uri, CancellationToken ct)
    {
        var (bytes, contentType, _) = await SendAsync(uri, settings.MaxPageBytes, HeroErrors.SourceInvalidPayload, HeroErrors.SourceRejected, ct);
        if (contentType?.MediaType is { } media && !media.Contains("html", StringComparison.OrdinalIgnoreCase))
            throw new HeroSourceException(HeroErrors.SourceInvalidPayload, $"unexpected content type {media}");
        var encoding = Encoding.UTF8;
        if (contentType?.CharSet is { Length: > 0 } charset)
        {
            try
            {
                encoding = Encoding.GetEncoding(charset.Trim('"'));
            }
            catch (ArgumentException)
            {
                encoding = Encoding.UTF8; // unknown charset label: the source is documented as UTF-8
            }
        }
        return encoding.GetString(bytes);
    }

    public async Task<DownloadedImage> GetImageAsync(string url, CancellationToken ct)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) || !settings.IsHostAllowed(uri))
            throw new HeroSourceException(HeroErrors.AssetHostNotAllowed, url);

        for (var attempt = 0; ; attempt++)
        {
            try
            {
                var (bytes, _, finalUri) = await SendAsync(uri, settings.MaxImageBytes, HeroErrors.AssetTooLarge, HeroErrors.AssetHostNotAllowed, ct);
                return new DownloadedImage(bytes, finalUri.AbsoluteUri);
            }
            catch (HeroSourceException ex) when (ex.Code == HeroErrors.SourceUnreachable && attempt < settings.ImageRetryCount)
            {
                var backoff = TimeSpan.FromMilliseconds(settings.ImageRetryDelayMs * (attempt + 1));
                if (backoff > TimeSpan.Zero) await Task.Delay(backoff, timeProvider, ct);
            }
        }
    }

    private async Task<(byte[] Bytes, MediaTypeHeaderValue? ContentType, Uri FinalUri)> SendAsync(
        Uri uri, long maxBytes, string tooLargeCode, string hostNotAllowedCode, CancellationToken ct)
    {
        if (!settings.IsHostAllowed(uri)) throw new HeroSourceException(hostNotAllowedCode, uri.Host);
        await ThrottleAsync(ct);

        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(settings.RequestTimeoutSeconds));
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, uri);
            request.Headers.UserAgent.ParseAdd(settings.UserAgent);
            using var response = await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, timeout.Token);
            var finalUri = response.RequestMessage?.RequestUri ?? uri;
            if (!settings.IsHostAllowed(finalUri)) throw new HeroSourceException(hostNotAllowedCode, finalUri.Host);

            var status = (int)response.StatusCode;
            if (status is >= 400 and < 500 && response.StatusCode != HttpStatusCode.RequestTimeout && response.StatusCode != HttpStatusCode.TooManyRequests)
                throw new HeroSourceException(HeroErrors.SourceRejected, $"HTTP {status}");
            if (!response.IsSuccessStatusCode)
                throw new HeroSourceException(HeroErrors.SourceUnreachable, $"HTTP {status}");

            if (response.Content.Headers.ContentLength is { } length && length > maxBytes)
                throw new HeroSourceException(tooLargeCode, $"{length} bytes");

            await using var stream = await response.Content.ReadAsStreamAsync(timeout.Token);
            var bytes = await ReadLimitedAsync(stream, maxBytes, tooLargeCode, timeout.Token);
            return (bytes, response.Content.Headers.ContentType, finalUri);
        }
        catch (HttpRequestException ex)
        {
            throw new HeroSourceException(HeroErrors.SourceUnreachable, ex.HttpRequestError.ToString());
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            throw new HeroSourceException(HeroErrors.SourceUnreachable, "timeout");
        }
    }

    private static async Task<byte[]> ReadLimitedAsync(Stream stream, long maxBytes, string tooLargeCode, CancellationToken ct)
    {
        using var buffer = new MemoryStream();
        var chunk = new byte[81920];
        int read;
        while ((read = await stream.ReadAsync(chunk, ct)) > 0)
        {
            if (buffer.Length + read > maxBytes) throw new HeroSourceException(tooLargeCode, $"> {maxBytes} bytes");
            buffer.Write(chunk, 0, read);
        }
        return buffer.ToArray();
    }

    private async Task ThrottleAsync(CancellationToken ct)
    {
        if (_lastRequestTimestamp is { } last && settings.RequestDelayMs > 0)
        {
            var wait = TimeSpan.FromMilliseconds(settings.RequestDelayMs) - timeProvider.GetElapsedTime(last);
            if (wait > TimeSpan.Zero) await Task.Delay(wait, timeProvider, ct);
        }
        _lastRequestTimestamp = timeProvider.GetTimestamp();
    }
}
