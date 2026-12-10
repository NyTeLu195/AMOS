using Amos.BuildingBlocks.Modules;
using Amos.Modules.Heroes.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Amos.Modules.Heroes.Persistence;

internal static class Schema
{
    public const string Name = "hero";

    /// <summary>CHECK constraint body "[Column] IN ('A','B')" built from an enum or a value list.</summary>
    public static string In(string column, IEnumerable<string> values) =>
        $"[{column}] IN ({string.Join(",", values.Select(v => $"'{v}'"))})";

    public static string InEnum<TEnum>(string column) where TEnum : struct, Enum => In(column, Enum.GetNames<TEnum>());
}

internal sealed class HeroConfiguration : IEntityTypeConfiguration<Hero>
{
    public void Configure(EntityTypeBuilder<Hero> b)
    {
        b.ToTable("Heroes", Schema.Name, t =>
        {
            t.HasCheckConstraint("CK_Heroes_Status", Schema.InEnum<HeroStatus>("Status"));
            t.HasCheckConstraint("CK_Heroes_DefaultNameSource", Schema.InEnum<ValueSource>("DefaultNameSource"));
        });
        b.HasKey(x => x.Id);
        b.Property(x => x.Code).HasMaxLength(Hero.CodeMaxLength);
        b.HasIndex(x => x.Code).IsUnique();
        b.Property(x => x.DefaultName).HasMaxLength(Hero.NameMaxLength);
        b.HasIndex(x => x.DefaultName);
        b.Property(x => x.Status).HasMaxLength(16);
        b.Property(x => x.DefaultNameSource).HasMaxLength(16);
        b.Property(x => x.InactiveReason).HasMaxLength(1000);
        b.HasIndex(x => x.GameHeroId).IsUnique().HasFilter("[GameHeroId] IS NOT NULL");
        b.HasMany(x => x.LocalizedNames).WithOne().HasForeignKey(x => x.HeroId).OnDelete(DeleteBehavior.Cascade);
        b.HasMany(x => x.Positions).WithOne().HasForeignKey(x => x.HeroId).OnDelete(DeleteBehavior.Cascade);
        b.HasMany(x => x.Classes).WithOne().HasForeignKey(x => x.HeroId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class HeroLocalizedNameConfiguration : IEntityTypeConfiguration<HeroLocalizedName>
{
    public void Configure(EntityTypeBuilder<HeroLocalizedName> b)
    {
        b.ToTable("HeroLocalizedNames", Schema.Name, t =>
        {
            t.HasCheckConstraint("CK_HeroLocalizedNames_LanguageCode", Schema.In("LanguageCode", Languages.All));
            t.HasCheckConstraint("CK_HeroLocalizedNames_ValueSource", Schema.InEnum<ValueSource>("ValueSource"));
        });
        b.HasKey(x => new { x.HeroId, x.LanguageCode });
        b.Property(x => x.LanguageCode).HasMaxLength(16);
        b.Property(x => x.Name).HasMaxLength(Hero.NameMaxLength);
        b.Property(x => x.ValueSource).HasMaxLength(16);
    }
}

internal sealed class HeroPositionConfiguration : IEntityTypeConfiguration<HeroPosition>
{
    public void Configure(EntityTypeBuilder<HeroPosition> b)
    {
        b.ToTable("HeroPositions", Schema.Name, t =>
        {
            t.HasCheckConstraint("CK_HeroPositions_Position", Schema.InEnum<HeroLane>("Position"));
            t.HasCheckConstraint("CK_HeroPositions_ValueSource", Schema.InEnum<ValueSource>("ValueSource"));
        });
        b.HasKey(x => new { x.HeroId, x.Position });
        b.Property(x => x.Position).HasMaxLength(32);
        b.Property(x => x.ValueSource).HasMaxLength(16);
    }
}

internal sealed class HeroClassConfiguration : IEntityTypeConfiguration<HeroClass>
{
    public void Configure(EntityTypeBuilder<HeroClass> b)
    {
        b.ToTable("HeroClasses", Schema.Name);
        b.HasKey(x => x.Id);
        b.Property(x => x.SourceTypeId).HasMaxLength(64);
        b.Property(x => x.Code).HasMaxLength(Hero.CodeMaxLength + 64 + 1);
        b.Property(x => x.Name).HasMaxLength(Hero.NameMaxLength);
        b.HasIndex(x => x.Code).IsUnique();
        b.HasIndex(x => new { x.SourceId, x.SourceTypeId }).IsUnique();
        b.HasOne<HeroSyncSource>().WithMany().HasForeignKey(x => x.SourceId).OnDelete(DeleteBehavior.Restrict);
    }
}

internal sealed class HeroClassAssignmentConfiguration : IEntityTypeConfiguration<HeroClassAssignment>
{
    public void Configure(EntityTypeBuilder<HeroClassAssignment> b)
    {
        b.ToTable("HeroClassAssignments", Schema.Name);
        b.HasKey(x => new { x.HeroId, x.HeroClassId });
        b.HasOne<HeroClass>().WithMany().HasForeignKey(x => x.HeroClassId).OnDelete(DeleteBehavior.Restrict);
        b.HasIndex(x => x.HeroClassId);
    }
}

internal sealed class HeroAssetConfiguration : IEntityTypeConfiguration<HeroAsset>
{
    public void Configure(EntityTypeBuilder<HeroAsset> b)
    {
        b.ToTable("HeroAssets", Schema.Name, t =>
        {
            t.HasCheckConstraint("CK_HeroAssets_AssetType", Schema.InEnum<HeroAssetType>("AssetType"));
            t.HasCheckConstraint("CK_HeroAssets_ValueSource", Schema.InEnum<ValueSource>("ValueSource"));
            // A hero asset (Avatar/SplashArt) belongs to a hero, a ClassIcon to a hero class – never both.
            t.HasCheckConstraint("CK_HeroAssets_Owner",
                "([HeroId] IS NOT NULL AND [HeroClassId] IS NULL AND [AssetType] IN ('Avatar','SplashArt')) OR " +
                "([HeroId] IS NULL AND [HeroClassId] IS NOT NULL AND [AssetType] = 'ClassIcon')");
        });
        b.HasKey(x => x.Id);
        b.Property(x => x.AssetType).HasMaxLength(16);
        b.Property(x => x.ValueSource).HasMaxLength(16);
        b.Property(x => x.StoragePath).HasMaxLength(400);
        b.Property(x => x.OriginalUrl).HasMaxLength(2000);
        b.Property(x => x.ContentHash).HasMaxLength(64).IsFixedLength();
        b.Property(x => x.ContentType).HasMaxLength(64);
        b.HasOne<Hero>().WithMany().HasForeignKey(x => x.HeroId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<HeroClass>().WithMany().HasForeignKey(x => x.HeroClassId).OnDelete(DeleteBehavior.Restrict);

        b.HasIndex(x => new { x.HeroId, x.AssetType, x.ContentHash }).IsUnique()
            .HasDatabaseName("UX_HeroAssets_Hero_Type_Hash").HasFilter("[HeroId] IS NOT NULL");
        b.HasIndex(x => new { x.HeroId, x.AssetType }).IsUnique()
            .HasDatabaseName("UX_HeroAssets_Hero_Type_Current").HasFilter("[IsCurrent] = 1 AND [HeroId] IS NOT NULL");
        b.HasIndex(x => new { x.HeroClassId, x.ContentHash }).IsUnique()
            .HasDatabaseName("UX_HeroAssets_Class_Hash").HasFilter("[HeroClassId] IS NOT NULL");
        b.HasIndex(x => x.HeroClassId).IsUnique()
            .HasDatabaseName("UX_HeroAssets_Class_Current").HasFilter("[IsCurrent] = 1 AND [HeroClassId] IS NOT NULL");
    }
}

internal sealed class HeroIconSampleConfiguration : IEntityTypeConfiguration<HeroIconSample>
{
    public void Configure(EntityTypeBuilder<HeroIconSample> b)
    {
        b.ToTable("HeroIconSamples", Schema.Name);
        b.HasKey(x => x.Id);
        b.Property(x => x.StoragePath).HasMaxLength(400);
        b.Property(x => x.ContentHash).HasMaxLength(64).IsFixedLength();
        b.Property(x => x.CreatedByName).HasMaxLength(200);
        b.HasOne<Hero>().WithMany().HasForeignKey(x => x.HeroId).OnDelete(DeleteBehavior.Cascade);
        b.HasIndex(x => new { x.HeroId, x.ContentHash }).IsUnique();
    }
}

internal sealed class HeroSyncSourceConfiguration : IEntityTypeConfiguration<HeroSyncSource>
{
    public void Configure(EntityTypeBuilder<HeroSyncSource> b)
    {
        b.ToTable("HeroSyncSources", Schema.Name, t =>
            t.HasCheckConstraint("CK_HeroSyncSources_SourceType", Schema.InEnum<HeroSourceType>("SourceType")));
        b.HasKey(x => x.Id);
        b.Property(x => x.Code).HasMaxLength(64);
        b.HasIndex(x => x.Code).IsUnique();
        b.Property(x => x.Name).HasMaxLength(128);
        b.Property(x => x.SourceType).HasMaxLength(32);
        b.Property(x => x.Settings).HasMaxLength(-1);
    }
}

internal sealed class HeroSourceReferenceConfiguration : IEntityTypeConfiguration<HeroSourceReference>
{
    public void Configure(EntityTypeBuilder<HeroSourceReference> b)
    {
        b.ToTable("HeroSourceReferences", Schema.Name);
        b.HasKey(x => new { x.SourceId, x.ExternalId });
        b.Property(x => x.ExternalId).HasMaxLength(128);
        b.Property(x => x.ExternalSlug).HasMaxLength(128);
        b.Property(x => x.LastSourceName).HasMaxLength(Hero.NameMaxLength);
        b.Property(x => x.LastPayloadHash).HasMaxLength(64).IsFixedLength();
        b.HasIndex(x => new { x.SourceId, x.HeroId }).IsUnique().HasDatabaseName("UX_HeroSourceReferences_Source_Hero");
        b.HasIndex(x => x.HeroId);
        b.HasOne<HeroSyncSource>().WithMany().HasForeignKey(x => x.SourceId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Hero>().WithMany().HasForeignKey(x => x.HeroId).OnDelete(DeleteBehavior.Restrict);
    }
}

internal sealed class HeroSyncRunConfiguration : IEntityTypeConfiguration<HeroSyncRun>
{
    public const string RunningIndexName = "UX_HeroSyncRuns_Source_Running";

    public void Configure(EntityTypeBuilder<HeroSyncRun> b)
    {
        b.ToTable("HeroSyncRuns", Schema.Name, t =>
            t.HasCheckConstraint("CK_HeroSyncRuns_Status", Schema.InEnum<HeroSyncRunStatus>("Status")));
        b.HasKey(x => x.Id);
        b.Property(x => x.Status).HasMaxLength(32);
        b.Property(x => x.CorrelationId).HasMaxLength(128);
        b.Property(x => x.FailureCode).HasMaxLength(64);
        b.Property(x => x.FailureMessage).HasMaxLength(1000);
        b.HasOne<HeroSyncSource>().WithMany().HasForeignKey(x => x.SourceId).OnDelete(DeleteBehavior.Restrict);
        // BR-HERO-010: at most one Running run per source, enforced by the database.
        b.HasIndex(x => x.SourceId).IsUnique().HasDatabaseName(RunningIndexName).HasFilter("[Status] = 'Running'");
        b.HasIndex(x => x.StartedAt);
    }
}

internal sealed class HeroSyncRunItemConfiguration : IEntityTypeConfiguration<HeroSyncRunItem>
{
    public void Configure(EntityTypeBuilder<HeroSyncRunItem> b)
    {
        b.ToTable("HeroSyncRunItems", Schema.Name, t =>
            t.HasCheckConstraint("CK_HeroSyncRunItems_Result", Schema.InEnum<HeroSyncItemResult>("Result")));
        b.HasKey(x => x.Id);
        b.Property(x => x.ExternalId).HasMaxLength(128);
        b.Property(x => x.Result).HasMaxLength(32);
        b.Property(x => x.ChangedFields).HasMaxLength(-1);
        b.Property(x => x.ErrorCode).HasMaxLength(64);
        b.Property(x => x.ErrorMessage).HasMaxLength(1000);
        b.HasOne<HeroSyncRun>().WithMany().HasForeignKey(x => x.RunId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<Hero>().WithMany().HasForeignKey(x => x.HeroId).OnDelete(DeleteBehavior.Restrict);
        b.HasIndex(x => new { x.RunId, x.Result });
    }
}
