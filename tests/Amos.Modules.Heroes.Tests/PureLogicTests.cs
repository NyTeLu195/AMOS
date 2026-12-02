using Amos.Modules.Heroes.Application;
using Amos.Modules.Heroes.Application.Sync;
using Amos.Modules.Heroes.Domain;

namespace Amos.Modules.Heroes.Tests;

public sealed class HeroNameNormalizerTests
{
    [Theory]
    [InlineData("  Valhein ", "valhein")]
    [InlineData("Eland’orr", "eland'orr")]
    [InlineData("Eland'orr", "eland'orr")]
    [InlineData("ELAND‘ORR", "eland'orr")]
    [InlineData("Ngộ   Không", "ngo khong")]
    [InlineData("Điêu Thuyền", "dieu thuyen")]
    [InlineData("Lữ Bố", "lu bo")]
    [InlineData("", "")]
    [InlineData(null, "")]
    public void Normalizes_case_whitespace_diacritics_and_apostrophes(string? input, string expected)
    {
        Assert.Equal(expected, HeroNameNormalizer.Normalize(input));
    }

    [Fact]
    public void Different_names_stay_different()
    {
        Assert.NotEqual(HeroNameNormalizer.Normalize("Arthur"), HeroNameNormalizer.Normalize("Arduin"));
        Assert.NotEqual(HeroNameNormalizer.Normalize("Lu Bo"), HeroNameNormalizer.Normalize("Lu Bo 2"));
    }
}

public sealed class ImageFormatDetectorTests
{
    [Fact]
    public void Detects_supported_formats_by_magic_bytes()
    {
        Assert.Equal(ImageFormatDetector.Jpeg, ImageFormatDetector.Detect([0xFF, 0xD8, 0xFF, 0xDB, 0x00]));
        Assert.Equal(ImageFormatDetector.Png, ImageFormatDetector.Detect([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00]));
        Assert.Equal(ImageFormatDetector.Gif, ImageFormatDetector.Detect("GIF89a..."u8));
        Assert.Equal(ImageFormatDetector.Gif, ImageFormatDetector.Detect("GIF87a..."u8));
        Assert.Equal(ImageFormatDetector.WebP, ImageFormatDetector.Detect("RIFF\u0001\u0002\u0003\u0004WEBPVP8 "u8));
    }

    [Fact]
    public void Rejects_non_images_and_truncated_headers()
    {
        Assert.Null(ImageFormatDetector.Detect("<html><body>403</body></html>"u8));
        Assert.Null(ImageFormatDetector.Detect([0xFF, 0xD8]));
        Assert.Null(ImageFormatDetector.Detect("RIFF\u0001\u0002\u0003\u0004WAVE"u8));
        Assert.Null(ImageFormatDetector.Detect([]));
        Assert.Null(ImageFormatDetector.Detect("%PDF-1.7"u8));
    }
}

public sealed class HeroPayloadHasherTests
{
    private static SourceHeroRecord Record(string name = "Valhein", string? splash = "https://h/s.jpg", params string[] classes) =>
        new("valhein", "valhein", name, classes.Length == 0 ? ["33"] : classes, "https://h/a.jpg", splash);

    [Fact]
    public void Same_payload_gives_same_hash_regardless_of_class_order()
    {
        Assert.Equal(HeroPayloadHasher.Compute(Record(classes: ["31", "30"])), HeroPayloadHasher.Compute(Record(classes: ["30", "31"])));
        Assert.Equal(64, HeroPayloadHasher.Compute(Record()).Length);
    }

    [Fact]
    public void Any_field_change_changes_the_hash()
    {
        var baseline = HeroPayloadHasher.Compute(Record());
        Assert.NotEqual(baseline, HeroPayloadHasher.Compute(Record(name: "Valhein 2")));
        Assert.NotEqual(baseline, HeroPayloadHasher.Compute(Record(splash: "https://h/s2.jpg")));
        Assert.NotEqual(baseline, HeroPayloadHasher.Compute(Record(splash: null)));
        Assert.NotEqual(baseline, HeroPayloadHasher.Compute(Record(classes: ["28"])));
    }
}

public sealed class HeroChangeDetectorTests
{
    private static readonly IReadOnlySet<string> Known = new HashSet<string> { "28", "29", "30", "31", "32", "33" };

    private static SourceHeroRecord Incoming(string name, params string[] classes) =>
        new("x", "x-slug", name, classes, "https://h/a.jpg", null);

    [Fact]
    public void Unchanged_hero_has_no_changes()
    {
        var current = new HeroSyncSnapshot("Valhein", ValueSource.Synced, ["33"], "x-slug");
        Assert.Empty(HeroChangeDetector.Compare(current, Incoming("Valhein", "33"), Known));
    }

    [Fact]
    public void Rename_and_class_change_are_detected()
    {
        var current = new HeroSyncSnapshot("Valhein", ValueSource.Synced, ["33"], "x-slug");
        var changes = HeroChangeDetector.Compare(current, Incoming("Valhein Mới", "31", "30"), Known);
        Assert.Equal(["defaultName", "classes"], changes.Select(c => c.Field));
        Assert.Equal("Valhein Mới", changes[0].New);
    }

    [Fact]
    public void Manual_default_name_is_never_overwritten()
    {
        var current = new HeroSyncSnapshot("Flowborn (Pháp sư)", ValueSource.Manual, ["29"], "x-slug");
        Assert.Empty(HeroChangeDetector.Compare(current, Incoming("Flowborn", "29"), Known));
    }

    [Fact]
    public void Missing_or_unknown_source_classes_keep_current_classes()
    {
        var current = new HeroSyncSnapshot("Valhein", ValueSource.Synced, ["33"], "x-slug");
        Assert.Empty(HeroChangeDetector.Compare(current, Incoming("Valhein"), Known));
        Assert.Empty(HeroChangeDetector.Compare(current, Incoming("Valhein", "99"), Known));
    }
}

public sealed class PayloadGuardTests
{
    private static SourceListing Listing(int valid, int invalid = 0, bool container = true) =>
        new(container, [],
            Enumerable.Range(0, valid).Select(i => Item(i, $"h{i}"))
                .Concat(Enumerable.Range(valid, invalid).Select(i => new SourceHeroItem(i, $"h{i}", null, null, [], null, null)))
                .ToList());

    internal static SourceHeroItem Item(int index, string id, string? name = null) =>
        new(index, id, id, name ?? id, ["28"], $"https://h/{id}.jpg", $"https://h/d/{id}/");

    [Fact]
    public void Empty_payload_fails_with_source_empty() =>
        Assert.Equal(HeroErrors.SourceEmpty, PayloadGuard.Evaluate(Listing(0), 130, 0.8));

    [Fact]
    public void Missing_container_fails_with_structure_changed() =>
        Assert.Equal(HeroErrors.SourceStructureChanged, PayloadGuard.Evaluate(Listing(0, container: false), 0, 0.8));

    [Fact]
    public void Only_invalid_items_fail_with_structure_changed() =>
        Assert.Equal(HeroErrors.SourceStructureChanged, PayloadGuard.Evaluate(Listing(0, invalid: 5), 0, 0.8));

    [Theory]
    [InlineData(103, 130, HeroErrors.SourceStructureChanged)]
    [InlineData(104, 130, null)]
    [InlineData(130, 130, null)]
    [InlineData(5, 0, null)]
    public void Shrunk_payload_below_ratio_fails(int valid, int linked, string? expected) =>
        Assert.Equal(expected, PayloadGuard.Evaluate(Listing(valid), linked, 0.8));

    [Fact]
    public void Invalid_items_do_not_count_towards_the_ratio() =>
        Assert.Equal(HeroErrors.SourceStructureChanged, PayloadGuard.Evaluate(Listing(70, invalid: 60), 130, 0.8));
}

public sealed class HeroCodeGeneratorTests
{
    [Fact]
    public void Codes_are_ascii_upper_and_unique()
    {
        var existing = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        Assert.Equal("FLOWBORN", HeroCodeGenerator.Generate("Flowborn", existing));
        Assert.Equal("FLOWBORN-2", HeroCodeGenerator.Generate("Flowborn", existing));
        Assert.Equal("FLOWBORN-3", HeroCodeGenerator.Generate("flowborn", existing));
        Assert.Equal("ELANDORR", HeroCodeGenerator.Generate("Eland’orr", existing));
        Assert.Equal("NGO-KHONG", HeroCodeGenerator.Generate("Ngộ Không", existing));
        Assert.Equal("HERO", HeroCodeGenerator.Generate("貂蝉", existing));
    }
}
