using AngleSharp.Dom;
using AngleSharp.Html.Parser;
using Amos.Modules.Heroes.Application;
using Amos.Modules.Heroes.Application.Sync;

namespace Amos.Modules.Heroes.Infrastructure.Source;

/// <summary>
/// DOM parser for https://lienquan.garena.vn/hoc-vien/tuong-skin/ (hero-synchronization.md §9.2).
/// Uses AngleSharp (BR-HERO-012) – no regular expressions. Entities are decoded by the HTML parser.
/// </summary>
public static class LienQuanHtmlParser
{
    private const string DetailSegment = "d/";

    public static SourceListing ParseListPage(string html, Uri listUri)
    {
        using var document = new HtmlParser().ParseDocument(html);

        var classes = new List<SourceHeroClass>();
        var seenClassIds = new HashSet<string>(StringComparer.Ordinal);
        foreach (var link in document.QuerySelectorAll("ul.st-heroes__types li a[data-id]"))
        {
            var id = link.GetAttribute("data-id")?.Trim();
            if (string.IsNullOrEmpty(id) || !seenClassIds.Add(id)) continue;
            var name = HeroNameNormalizer.CollapseWhitespace(link.TextContent);
            if (name.Length == 0) continue;
            var icon = Resolve(listUri, link.QuerySelector("img")?.GetAttribute("src"));
            classes.Add(new SourceHeroClass(id, name, icon));
        }

        var container = document.QuerySelector(".st-heroes__list");
        var items = new List<SourceHeroItem>();
        var index = 0;
        foreach (var element in document.QuerySelectorAll("a.st-heroes__item"))
            items.Add(ParseItem(element, index++, listUri));

        return new SourceListing(container is not null, classes, items);
    }

    /// <summary>Splash Art = default skin image <c>#heroSkin-1 picture img</c>; null when absent.</summary>
    public static string? ParseSplashArtUrl(string html, Uri detailUri)
    {
        using var document = new HtmlParser().ParseDocument(html);
        var img = document.QuerySelector("#heroSkin-1 picture img");
        return Resolve(detailUri, img?.GetAttribute("src"));
    }

    /// <summary>
    /// Extracts the external id: the single path segment after "{listPath}/d/".
    /// e.g. https://lienquan.garena.vn/hoc-vien/tuong-skin/d/flowborn-2/ → "flowborn-2".
    /// </summary>
    public static string? ExtractExternalId(Uri detailUri, Uri listUri)
    {
        var listPath = listUri.AbsolutePath.EndsWith('/') ? listUri.AbsolutePath : listUri.AbsolutePath + "/";
        var prefix = listPath + DetailSegment;
        var path = detailUri.AbsolutePath;
        if (!path.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) return null;
        var rest = path[prefix.Length..].Trim('/');
        if (rest.Length == 0 || rest.Contains('/')) return null;
        var id = Uri.UnescapeDataString(rest).Trim();
        return id.Length is 0 or > 128 ? null : id;
    }

    /// <summary>Class ids from data-type, e.g. "[31][30]" → ["31", "30"]. Non-numeric tokens are ignored.</summary>
    public static IReadOnlyList<string> ParseClassTypeIds(string? dataType)
    {
        if (string.IsNullOrWhiteSpace(dataType)) return [];
        return dataType
            .Split(['[', ']', ','], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Where(t => int.TryParse(t, out _))
            .Distinct(StringComparer.Ordinal)
            .ToList();
    }

    private static SourceHeroItem ParseItem(IElement element, int index, Uri listUri)
    {
        var detailUrl = Resolve(listUri, element.GetAttribute("href"));
        string? externalId = null;
        if (detailUrl is not null) externalId = ExtractExternalId(new Uri(detailUrl), listUri);

        var slug = element.GetAttribute("data-keyword") is { } keyword ? HeroNameNormalizer.CollapseWhitespace(keyword) : null;
        var nameElement = element.QuerySelector("h2.st-heroes__item--name") ?? element.QuerySelector("h2");
        var name = nameElement is null ? null : HeroNameNormalizer.CollapseWhitespace(nameElement.TextContent);
        if (name is { Length: > Domain.Hero.NameMaxLength }) name = null;
        var avatar = Resolve(listUri, element.QuerySelector(".st-heroes__item--img img")?.GetAttribute("src"));

        return new SourceHeroItem(
            index,
            externalId,
            string.IsNullOrEmpty(slug) ? null : slug,
            string.IsNullOrEmpty(name) ? null : name,
            ParseClassTypeIds(element.GetAttribute("data-type")),
            avatar,
            externalId is null ? null : detailUrl);
    }

    private static string? Resolve(Uri baseUri, string? href)
    {
        if (string.IsNullOrWhiteSpace(href)) return null;
        if (!Uri.TryCreate(baseUri, href.Trim(), out var uri)) return null;
        return uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps ? uri.AbsoluteUri : null;
    }
}
