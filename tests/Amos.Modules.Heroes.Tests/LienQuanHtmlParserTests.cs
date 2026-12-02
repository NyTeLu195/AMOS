using Amos.Modules.Heroes.Infrastructure.Source;

namespace Amos.Modules.Heroes.Tests;

/// <summary>Parser tests against trimmed copies of the real source pages (downloaded 2026-12-02).</summary>
public sealed class LienQuanHtmlParserTests
{
    private static readonly Lazy<Application.Sync.SourceListing> Listing =
        new(() => LienQuanHtmlParser.ParseListPage(FixtureFiles.Read("list.html"), FixtureFiles.ListUri));

    [Fact]
    public void List_page_contains_130_valid_heroes_with_unique_external_ids()
    {
        var listing = Listing.Value;
        Assert.True(listing.ListContainerFound);
        Assert.Equal(130, listing.Items.Count);
        Assert.All(listing.Items, i => Assert.True(i.IsValid, $"item {i.Index} invalid: {string.Join(",", i.MissingFields())}"));
        Assert.Equal(130, listing.Items.Select(i => i.ExternalId).Distinct(StringComparer.Ordinal).Count());
    }

    [Fact]
    public void Class_list_is_read_with_id_label_and_icon()
    {
        var classes = Listing.Value.Classes;
        Assert.Equal(6, classes.Count);
        Assert.Equal(["28", "31", "29", "32", "30", "33"], classes.Select(c => c.SourceTypeId));
        var warrior = classes.Single(c => c.SourceTypeId == "28");
        Assert.Equal("Đấu sĩ", warrior.Name);
        Assert.Equal("https://lienquan.garena.vn/wp-content/uploads/2024/05/dau-si.png", warrior.IconUrl);
        Assert.Equal("Xạ thủ", classes.Single(c => c.SourceTypeId == "33").Name);
    }

    [Fact]
    public void Flowborn_appears_twice_as_two_separate_heroes()
    {
        var flowborns = Listing.Value.Items.Where(i => i.Name == "Flowborn").ToList();
        Assert.Equal(2, flowborns.Count);
        Assert.Equal(["flowborn", "flowborn-2"], flowborns.Select(f => f.ExternalId).OrderBy(x => x));
        Assert.All(flowborns, f => Assert.Equal("flowborn", f.ExternalSlug));
        Assert.Equal(["29"], flowborns.Single(f => f.ExternalId == "flowborn-2").ClassTypeIds);
        Assert.Equal(["33"], flowborns.Single(f => f.ExternalId == "flowborn").ClassTypeIds);
        Assert.NotEqual(flowborns[0].AvatarUrl, flowborns[1].AvatarUrl);
    }

    [Fact]
    public void Numeric_path_id_is_the_external_id_and_keyword_is_the_slug()
    {
        var edras = Listing.Value.Items.Single(i => i.ExternalId == "11596");
        Assert.Equal("edras", edras.ExternalSlug);
        Assert.Equal("Edras", edras.Name);
        Assert.Equal("https://lienquan.garena.vn/hoc-vien/tuong-skin/d/11596/", edras.DetailUrl);
    }

    [Fact]
    public void Html_entities_are_decoded_in_name_and_keyword()
    {
        var item = Listing.Value.Items.Single(i => i.ExternalId == "elandorr");
        Assert.Equal("Eland’orr", item.Name);
        Assert.Equal("eland’orr", item.ExternalSlug);
        Assert.Equal(["33"], item.ClassTypeIds);
        Assert.Equal("https://lienquan.garena.vn/wp-content/uploads/2024/05/060f8e35db2f7fb1be51d7e5bdd1724a5db174d49d9de1.jpg", item.AvatarUrl);
    }

    [Fact]
    public void Heroes_with_two_classes_keep_both_class_ids()
    {
        var multi = Listing.Value.Items.Where(i => i.ClassTypeIds.Count == 2).ToList();
        Assert.Equal(2, multi.Count);
        Assert.Contains(multi, i => i.ClassTypeIds.SequenceEqual(["31", "30"]));
        Assert.Contains(multi, i => i.ClassTypeIds.SequenceEqual(["29", "30"]));
        Assert.Equal(["grakk", "gildur"], multi.Select(i => i.ExternalSlug));
    }

    [Fact]
    public void Names_are_trimmed()
    {
        Assert.All(Listing.Value.Items, i => Assert.Equal(i.Name!.Trim(), i.Name));
        Assert.Contains(Listing.Value.Items, i => i.ExternalId == "valhein" && i.Name == "Valhein");
    }

    [Theory]
    [InlineData("d-valhein.html", "https://lienquan.garena.vn/hoc-vien/tuong-skin/d/valhein/",
        "https://lienquan.garena.vn/wp-content/uploads/2024/05/83d9de6ce9963f9ea406db2edd81707f5ee04e75516431-1.jpg")]
    [InlineData("d-11596.html", "https://lienquan.garena.vn/hoc-vien/tuong-skin/d/11596/",
        "https://lienquan.garena.vn/wp-content/uploads/2025/10/59500.jpg")]
    public void Detail_page_default_skin_is_the_splash_art(string fixture, string detailUrl, string expected)
    {
        Assert.Equal(expected, LienQuanHtmlParser.ParseSplashArtUrl(FixtureFiles.Read(fixture), new Uri(detailUrl)));
    }

    [Fact]
    public void Detail_page_without_default_skin_returns_null()
    {
        Assert.Null(LienQuanHtmlParser.ParseSplashArtUrl("<html><body><section class='hero__skins'></section></body></html>",
            new Uri("https://lienquan.garena.vn/hoc-vien/tuong-skin/d/x/")));
    }

    [Fact]
    public void Missing_list_container_is_reported_as_structure_change()
    {
        var listing = LienQuanHtmlParser.ParseListPage("<html><body><div class='other'></div></body></html>", FixtureFiles.ListUri);
        Assert.False(listing.ListContainerFound);
        Assert.Empty(listing.Items);
    }

    [Fact]
    public void Item_without_name_or_avatar_is_invalid_but_keeps_its_external_id()
    {
        const string html = """
            <div class="st-heroes__list">
              <a href="https://lienquan.garena.vn/hoc-vien/tuong-skin/d/abc/" class="st-heroes__item" data-keyword="abc" data-type="[28]">
                <div class="st-heroes__item--img"></div>
                <h2 class="st-heroes__item--name">  </h2>
              </a>
              <a href="https://example.com/other/" class="st-heroes__item" data-keyword="x" data-type="[28]">
                <div class="st-heroes__item--img"><img src="/a.jpg"></div>
                <h2 class="st-heroes__item--name">X</h2>
              </a>
            </div>
            """;
        var items = LienQuanHtmlParser.ParseListPage(html, FixtureFiles.ListUri).Items;
        Assert.Equal("abc", items[0].ExternalId);
        Assert.False(items[0].IsValid);
        Assert.Equal(["name", "avatar"], items[0].MissingFields());
        Assert.Null(items[1].ExternalId);
        Assert.False(items[1].IsValid);
        Assert.Equal("https://lienquan.garena.vn/a.jpg", items[1].AvatarUrl);
    }

    [Theory]
    [InlineData("https://lienquan.garena.vn/hoc-vien/tuong-skin/d/flowborn-2/", "flowborn-2")]
    [InlineData("https://lienquan.garena.vn/hoc-vien/tuong-skin/d/11596", "11596")]
    [InlineData("https://lienquan.garena.vn/hoc-vien/tuong-skin/d/", null)]
    [InlineData("https://lienquan.garena.vn/hoc-vien/tuong-skin/d/a/b/", null)]
    [InlineData("https://lienquan.garena.vn/other/d/valhein/", null)]
    public void External_id_is_the_single_segment_after_d(string url, string? expected)
    {
        Assert.Equal(expected, LienQuanHtmlParser.ExtractExternalId(new Uri(url), FixtureFiles.ListUri));
    }

    [Theory]
    [InlineData("[31][30]", new[] { "31", "30" })]
    [InlineData("[29]", new[] { "29" })]
    [InlineData("", new string[0])]
    [InlineData("[x][28][28]", new[] { "28" })]
    public void Class_type_ids_are_parsed_from_data_type(string value, string[] expected)
    {
        Assert.Equal(expected, LienQuanHtmlParser.ParseClassTypeIds(value));
    }
}
