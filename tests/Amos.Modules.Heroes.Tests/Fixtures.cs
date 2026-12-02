using System.Net;
using System.Text;

namespace Amos.Modules.Heroes.Tests;

internal static class FixtureFiles
{
    public static readonly Uri ListUri = new("https://lienquan.garena.vn/hoc-vien/tuong-skin/");

    public static string Read(string name) => File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Fixtures", name), Encoding.UTF8);
}

/// <summary>Minimal valid-looking image payloads (only the magic bytes matter to the pipeline).</summary>
internal static class TestImages
{
    public static byte[] Png(byte seed) => [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, seed, 1, 2, 3];
    public static byte[] Jpeg(byte seed) => [0xFF, 0xD8, 0xFF, 0xE0, seed, 9, 8, 7];
}

/// <summary>Routes requests to canned responses; records every request for assertions.</summary>
internal sealed class FakeHttpHandler : HttpMessageHandler
{
    private readonly Dictionary<string, Func<HttpRequestMessage, HttpResponseMessage>> _routes = new(StringComparer.Ordinal);

    public List<HttpRequestMessage> Requests { get; } = [];

    public FakeHttpHandler Html(string url, string html, HttpStatusCode status = HttpStatusCode.OK)
    {
        _routes[url] = _ => new HttpResponseMessage(status) { Content = new StringContent(html, Encoding.UTF8, "text/html") };
        return this;
    }

    public FakeHttpHandler Bytes(string url, byte[] content, string contentType = "image/jpeg", HttpStatusCode status = HttpStatusCode.OK)
    {
        _routes[url] = _ =>
        {
            var body = new ByteArrayContent(content);
            body.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue(contentType);
            return new HttpResponseMessage(status) { Content = body };
        };
        return this;
    }

    public FakeHttpHandler Route(string url, Func<HttpRequestMessage, HttpResponseMessage> respond)
    {
        _routes[url] = respond;
        return this;
    }

    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        Requests.Add(request);
        var url = request.RequestUri!.AbsoluteUri;
        var response = _routes.TryGetValue(url, out var respond) ? respond(request) : new HttpResponseMessage(HttpStatusCode.NotFound);
        response.RequestMessage ??= request;
        return Task.FromResult(response);
    }
}

internal sealed class FakeHttpClientFactory(HttpMessageHandler handler) : IHttpClientFactory
{
    public HttpClient CreateClient(string name) => new(handler, disposeHandler: false);
}
