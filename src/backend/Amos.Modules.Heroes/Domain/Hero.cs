using Amos.BuildingBlocks.Domain;

namespace Amos.Modules.Heroes.Domain;

public enum HeroStatus { Active, Inactive }

/// <summary>Where a value came from. <see cref="Manual"/> values are never overwritten by synchronization (BR-HERO-005).</summary>
public enum ValueSource { Synced, Manual }

/// <summary>
/// Hero master data (§14). Identified by <see cref="Entity.Id"/> / <see cref="Code"/>; never deleted
/// (historical drafts reference it). Names are not unique (two "Flowborn" heroes, OQ-HERO-08).
/// </summary>
public sealed class Hero : AggregateRoot
{
    public const int CodeMaxLength = 64;
    public const int NameMaxLength = 100;

    private Hero() { }

    public Hero(string code, string defaultName)
    {
        Code = code;
        DefaultName = defaultName;
        Status = HeroStatus.Active;
        DefaultNameSource = ValueSource.Synced;
    }

    /// <summary>Stable internal code, generated once, never changes on rename.</summary>
    public string Code { get; private set; } = null!;
    public string DefaultName { get; set; } = null!;
    public HeroStatus Status { get; set; }

    /// <summary>Manual when an Admin set the default name; synchronization then leaves it untouched.</summary>
    public ValueSource DefaultNameSource { get; set; }

    /// <summary>Reason recorded when an Admin set the hero Inactive.</summary>
    public string? InactiveReason { get; set; }

    /// <summary>
    /// Hero id used by the game server (e.g. 105 = Toro) in its exports (game summary HeroID / BanList / PickList).
    /// Unique when set; maintained by an Admin (hero list import), never by synchronization.
    /// </summary>
    public int? GameHeroId { get; set; }

    public List<HeroLocalizedName> LocalizedNames { get; private set; } = [];
    public List<HeroPosition> Positions { get; private set; } = [];
    public List<HeroClassAssignment> Classes { get; private set; } = [];
}

/// <summary>Display name of a hero in one supported language (§43). Fallback: user language → DefaultName.</summary>
public sealed class HeroLocalizedName
{
    public Guid HeroId { get; set; }
    public string LanguageCode { get; set; } = null!;
    public string Name { get; set; } = null!;
    public ValueSource ValueSource { get; set; }
    public DateTime UpdatedAt { get; set; }
}

/// <summary>Competitive lane. Not derived from the hero class (OQ-HERO-05); maintained manually.</summary>
public enum HeroLane { DarkSlayerLane, Jungle, MidLane, DragonLane, Support }

public sealed class HeroPosition
{
    public Guid HeroId { get; set; }
    public HeroLane Position { get; set; }
    public bool IsPrimary { get; set; }
    public ValueSource ValueSource { get; set; }
}

/// <summary>Hero classification as published by a source (e.g. "Đấu sĩ", data-id 28) – OQ-HERO-05.</summary>
public sealed class HeroClass : AggregateRoot
{
    private HeroClass() { }

    public HeroClass(Guid sourceId, string sourceTypeId, string code, string name)
    {
        SourceId = sourceId;
        SourceTypeId = sourceTypeId;
        Code = code;
        Name = name;
    }

    public Guid SourceId { get; private set; }
    /// <summary>Identifier of the class on the source (lienquan.garena.vn: data-id).</summary>
    public string SourceTypeId { get; private set; } = null!;
    /// <summary>Stable code exposed to other modules: "{SourceCode}-{SourceTypeId}".</summary>
    public string Code { get; private set; } = null!;
    /// <summary>Label from the source (Vietnamese for LIENQUAN_VN).</summary>
    public string Name { get; set; } = null!;
}

/// <summary>Many-to-many Hero – HeroClass (a hero can have two classes, e.g. data-type="[31][30]").</summary>
public sealed class HeroClassAssignment
{
    public Guid HeroId { get; set; }
    public Guid HeroClassId { get; set; }
}

public enum HeroAssetType { Avatar, SplashArt, ClassIcon }

/// <summary>
/// Immutable, content-addressed image (§6.5). Old assets are kept when a new one becomes current.
/// Belongs to a hero (Avatar, SplashArt) or to a hero class (ClassIcon).
/// </summary>
public sealed class HeroAsset : Entity
{
    private HeroAsset() { }

    public HeroAsset(Guid? heroId, Guid? heroClassId, HeroAssetType assetType, string storagePath, string? originalUrl,
        string contentHash, string contentType, long fileSizeBytes, ValueSource valueSource, DateTime createdAt)
    {
        HeroId = heroId;
        HeroClassId = heroClassId;
        AssetType = assetType;
        StoragePath = storagePath;
        OriginalUrl = originalUrl;
        ContentHash = contentHash;
        ContentType = contentType;
        FileSizeBytes = fileSizeBytes;
        ValueSource = valueSource;
        CreatedAt = createdAt;
        IsCurrent = true;
    }

    public Guid? HeroId { get; private set; }
    public Guid? HeroClassId { get; private set; }
    public HeroAssetType AssetType { get; private set; }
    /// <summary>Relative path inside the storage root; never supplied by a client.</summary>
    public string StoragePath { get; private set; } = null!;
    /// <summary>Source URL, for traceability only. Never used for display.</summary>
    public string? OriginalUrl { get; set; }
    /// <summary>SHA-256 hex of the file content.</summary>
    public string ContentHash { get; private set; } = null!;
    public string ContentType { get; private set; } = null!;
    public long FileSizeBytes { get; private set; }
    public bool IsCurrent { get; set; }
    public ValueSource ValueSource { get; private set; }
    public DateTime CreatedAt { get; private set; }
}

/// <summary>
/// Hero icon as it appears in the game client, cut from a "Ban heroes" screenshot and confirmed by staff. Used as a
/// reference by the ban screen check, next to the official avatar (in-game art often differs from the website).
/// Kept per server: the image file lives in the local file store.
/// </summary>
[Amos.BuildingBlocks.Persistence.NotSynchronized]
public sealed class HeroIconSample : Entity
{
    private HeroIconSample() { }

    public HeroIconSample(Guid heroId, string storagePath, string contentHash, Guid? createdByUserId, string? createdByName, DateTime createdAt)
    {
        HeroId = heroId;
        StoragePath = storagePath;
        ContentHash = contentHash;
        CreatedByUserId = createdByUserId;
        CreatedByName = createdByName;
        CreatedAt = createdAt;
    }

    /// <summary>Corrects a wrongly confirmed hero (sample management, ADR-057).</summary>
    public void Relabel(Guid heroId) => HeroId = heroId;

    public Guid HeroId { get; private set; }
    /// <summary>Path in the file store (PNG).</summary>
    public string StoragePath { get; private set; } = null!;
    public string ContentHash { get; private set; } = null!;
    public Guid? CreatedByUserId { get; private set; }
    public string? CreatedByName { get; private set; }
    public DateTime CreatedAt { get; private set; }
}
