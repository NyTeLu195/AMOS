using System.Net;
using Amos.Modules.Heroes.Application;
using Amos.Modules.Heroes.Application.Sync;
using Amos.Modules.Heroes.Domain;
using Amos.Modules.Heroes.Infrastructure.Source;
using Amos.Modules.Heroes.Infrastructure.Storage;

namespace Amos.Modules.Heroes.Tests;

public sealed class LienQuanSourceAdapterTests
{
    private const string ListUrl = "https://lienquan.garena.vn/hoc-vien/tuong-skin/";

    private static HeroSyncSourceSettings Settings(int delayMs = 0) => new()
    {
        ListUrl = ListUrl,
        AllowedHosts = ["lienquan.garena.vn"],
        RequestDelayMs = delayMs,
        RequestTimeoutSeconds = 5,
        MaxImageBytes = 64,
        ImageRetryCount = 2,
        ImageRetryDelayMs = 0,
    };

    private static IHeroSourceSession Open(FakeHttpHandler handler, HeroSyncSourceSettings? settings = null) =>
        new LienQuanSourceAdapter(new FakeHttpClientFactory(handler), TimeProvider.System).OpenSession(settings ?? Settings());

    [Fact]
    public async Task Reads_list_and_detail_pages_with_identifying_user_agent_and_no_cookies()
    {
        var handler = new FakeHttpHandler()
            .Html(ListUrl, FixtureFiles.Read("list.html"))
            .Html(ListUrl + "d/valhein/", FixtureFiles.Read("d-valhein.html"));
        var session = Open(handler);

        var listing = await session.FetchListingAsync(CancellationToken.None);
        var valhein = listing.Items.Single(i => i.ExternalId == "valhein");
        var splash = await session.FetchSplashArtUrlAsync(valhein, CancellationToken.None);

        Assert.Equal(130, listing.Items.Count);
        Assert.EndsWith("83d9de6ce9963f9ea406db2edd81707f5ee04e75516431-1.jpg", splash);
        Assert.Equal(2, handler.Requests.Count);
        Assert.All(handler.Requests, r =>
        {
            Assert.Equal("AMOS-HeroSync/1.0", r.Headers.UserAgent.ToString());
            Assert.False(r.Headers.Contains("Cookie"));
        });
    }

    [Fact]
    public async Task Requests_are_spaced_by_the_configured_delay()
    {
        var handler = new FakeHttpHandler().Html(ListUrl, "<div class='st-heroes__list'></div>");
        var session = Open(handler, Settings(delayMs: 150));
        var watch = System.Diagnostics.Stopwatch.StartNew();
        await session.FetchListingAsync(CancellationToken.None);
        await session.FetchListingAsync(CancellationToken.None);
        Assert.True(watch.ElapsedMilliseconds >= 140, $"elapsed {watch.ElapsedMilliseconds} ms");
    }

    [Theory]
    [InlineData(HttpStatusCode.Forbidden, HeroErrors.SourceRejected)]
    [InlineData(HttpStatusCode.NotFound, HeroErrors.SourceRejected)]
    [InlineData(HttpStatusCode.InternalServerError, HeroErrors.SourceUnreachable)]
    [InlineData(HttpStatusCode.ServiceUnavailable, HeroErrors.SourceUnreachable)]
    public async Task Http_errors_map_to_source_error_codes(HttpStatusCode status, string expected)
    {
        var handler = new FakeHttpHandler().Html(ListUrl, "error", status);
        var ex = await Assert.ThrowsAsync<HeroSourceException>(() => Open(handler).FetchListingAsync(CancellationToken.None));
        Assert.Equal(expected, ex.Code);
    }

    [Fact]
    public async Task Network_failure_is_unreachable()
    {
        var handler = new FakeHttpHandler().Route(ListUrl, _ => throw new HttpRequestException("dns", null, null));
        var ex = await Assert.ThrowsAsync<HeroSourceException>(() => Open(handler).FetchListingAsync(CancellationToken.None));
        Assert.Equal(HeroErrors.SourceUnreachable, ex.Code);
    }

    [Fact]
    public async Task Non_html_list_response_is_invalid_payload()
    {
        var handler = new FakeHttpHandler().Bytes(ListUrl, "{}"u8.ToArray(), "application/json");
        var ex = await Assert.ThrowsAsync<HeroSourceException>(() => Open(handler).FetchListingAsync(CancellationToken.None));
        Assert.Equal(HeroErrors.SourceInvalidPayload, ex.Code);
    }

    [Fact]
    public async Task Images_from_other_hosts_are_not_downloaded()
    {
        var handler = new FakeHttpHandler();
        var ex = await Assert.ThrowsAsync<HeroSourceException>(() => Open(handler).DownloadImageAsync("https://evil.example/a.jpg", CancellationToken.None));
        Assert.Equal(HeroErrors.AssetHostNotAllowed, ex.Code);
        Assert.Empty(handler.Requests);
    }

    [Fact]
    public async Task Redirect_to_another_host_is_rejected()
    {
        const string url = "https://lienquan.garena.vn/a.jpg";
        var handler = new FakeHttpHandler().Route(url, _ => new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new ByteArrayContent(TestImages.Jpeg(1)),
            RequestMessage = new HttpRequestMessage(HttpMethod.Get, "https://cdn.other.example/a.jpg"),
        });
        var ex = await Assert.ThrowsAsync<HeroSourceException>(() => Open(handler).DownloadImageAsync(url, CancellationToken.None));
        Assert.Equal(HeroErrors.AssetHostNotAllowed, ex.Code);
    }

    [Fact]
    public async Task Oversized_image_is_rejected()
    {
        const string url = "https://lienquan.garena.vn/big.jpg";
        var handler = new FakeHttpHandler().Bytes(url, new byte[100]);
        var ex = await Assert.ThrowsAsync<HeroSourceException>(() => Open(handler).DownloadImageAsync(url, CancellationToken.None));
        Assert.Equal(HeroErrors.AssetTooLarge, ex.Code);
    }

    [Fact]
    public async Task Image_download_is_retried_on_transient_errors()
    {
        const string url = "https://lienquan.garena.vn/a.jpg";
        var attempts = 0;
        var handler = new FakeHttpHandler().Route(url, _ => ++attempts < 3
            ? new HttpResponseMessage(HttpStatusCode.BadGateway)
            : new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(TestImages.Jpeg(1)) });
        var image = await Open(handler).DownloadImageAsync(url, CancellationToken.None);
        Assert.Equal(3, attempts);
        Assert.Equal(TestImages.Jpeg(1), image.Content);
    }

    [Fact]
    public async Task Image_download_is_not_retried_on_client_errors()
    {
        const string url = "https://lienquan.garena.vn/a.jpg";
        var handler = new FakeHttpHandler().Bytes(url, [], status: HttpStatusCode.NotFound);
        var ex = await Assert.ThrowsAsync<HeroSourceException>(() => Open(handler).DownloadImageAsync(url, CancellationToken.None));
        Assert.Equal(HeroErrors.SourceRejected, ex.Code);
        Assert.Single(handler.Requests);
    }

    [Fact]
    public void Settings_reject_list_url_outside_allowed_hosts()
    {
        var settings = Settings();
        settings.AllowedHosts = ["other.example"];
        Assert.Throws<Amos.BuildingBlocks.Errors.BusinessRuleException>(settings.Validate);
    }

    [Fact]
    public void Default_seeded_settings_round_trip_through_json()
    {
        var json = HeroSyncSourceSeeder.DefaultLienQuanSettings().ToJson();
        var parsed = HeroSyncSourceSettings.Parse(json);
        Assert.Equal(ListUrl, parsed.ListUrl);
        Assert.Equal(500, parsed.RequestDelayMs);
        Assert.Equal(0.8, parsed.MinHeroRatio);
        Assert.Equal(["lienquan.garena.vn"], parsed.AllowedHosts);
    }
}

public sealed class LocalHeroAssetStorageTests : IDisposable
{
    private readonly string _root = Path.Combine(Path.GetTempPath(), "amos-hero-tests", Guid.NewGuid().ToString("N"));

    public void Dispose()
    {
        if (Directory.Exists(_root)) Directory.Delete(_root, recursive: true);
    }

    [Fact]
    public async Task Stores_content_addressed_file_under_hero_code_and_type()
    {
        var storage = new LocalHeroAssetStorage(_root);
        var content = TestImages.Png(7);
        var stored = await storage.SaveAsync("VALHEIN", HeroAssetType.Avatar, content, CancellationToken.None);

        var hash = HeroPayloadHasher.Sha256Hex(content);
        Assert.Equal($"hero-assets/VALHEIN/Avatar/{hash}.png", stored.StoragePath);
        Assert.Equal("image/png", stored.Format.ContentType);
        Assert.Equal(content, await File.ReadAllBytesAsync(storage.Resolve(stored.StoragePath)!));
        Assert.Empty(Directory.GetFiles(Path.GetDirectoryName(storage.Resolve(stored.StoragePath)!)!, "*.tmp"));

        var again = await storage.SaveAsync("VALHEIN", HeroAssetType.Avatar, content, CancellationToken.None);
        Assert.Equal(stored.StoragePath, again.StoragePath);
    }

    [Fact]
    public async Task Rejects_content_that_is_not_an_image()
    {
        var storage = new LocalHeroAssetStorage(_root);
        var ex = await Assert.ThrowsAsync<HeroAssetRejectedException>(() =>
            storage.SaveAsync("VALHEIN", HeroAssetType.SplashArt, "<html>"u8.ToArray(), CancellationToken.None));
        Assert.Equal(HeroErrors.AssetInvalid, ex.Code);
        Assert.False(Directory.Exists(Path.Combine(_root, "hero-assets")));
    }

    [Fact]
    public void Resolve_never_leaves_the_storage_root()
    {
        var storage = new LocalHeroAssetStorage(_root);
        Directory.CreateDirectory(_root);
        File.WriteAllText(Path.Combine(Path.GetDirectoryName(_root)!, "secret.txt"), "x");
        Assert.Null(storage.Resolve("../secret.txt"));
        Assert.Null(storage.Resolve("hero-assets/../../secret.txt"));
        Assert.Null(storage.Resolve("hero-assets/missing.png"));
    }

    [Fact]
    public void Relative_root_is_resolved_against_content_root()
    {
        var contentRoot = Path.Combine(Path.GetTempPath(), "app");
        Assert.Equal(Path.Combine(contentRoot, "data"), LocalHeroAssetStorage.ResolveRoot(null, contentRoot));
        Assert.Equal(Path.Combine(contentRoot, "store"), LocalHeroAssetStorage.ResolveRoot("store", contentRoot));
        var absolute = Path.Combine(Path.GetTempPath(), "abs");
        Assert.Equal(absolute, LocalHeroAssetStorage.ResolveRoot(absolute, contentRoot));
    }
}
