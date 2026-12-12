using Amos.Modules.Competition.Domain;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Tournaments.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Amos.Modules.Competition.Persistence;

internal static class Schema
{
    public const string Name = "comp";
}

internal sealed class StandingsTableConfiguration : IEntityTypeConfiguration<StandingsTable>
{
    public void Configure(EntityTypeBuilder<StandingsTable> b)
    {
        b.ToTable("StandingsTables", Schema.Name, t => t.HasCheckConstraint("CK_StandingsTables_GroupNeedsStage", "[GroupId] IS NULL OR [StageId] IS NOT NULL"));
        b.HasOne<Tournament>().WithMany().HasForeignKey(x => x.TournamentId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Season>().WithMany().HasForeignKey(x => x.SeasonId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Stage>().WithMany().HasForeignKey(x => x.StageId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Group>().WithMany().HasForeignKey(x => x.GroupId).OnDelete(DeleteBehavior.Restrict);
        // One table per scope (SQL Server unique indexes treat NULLs as equal, which is the intended semantics here).
        // No filter: EF would otherwise add "IS NOT NULL" filters and allow duplicate season / stage tables.
        b.HasIndex(x => new { x.SeasonId, x.StageId, x.GroupId }).IsUnique().HasFilter(null).HasDatabaseName("UX_StandingsTables_Scope");
        b.Property(x => x.RankingSettingsJson).HasMaxLength(-1);
        b.Property(x => x.WarningsJson).HasMaxLength(-1);
    }
}

internal sealed class StandingEntryConfiguration : IEntityTypeConfiguration<StandingEntry>
{
    public void Configure(EntityTypeBuilder<StandingEntry> b)
    {
        b.ToTable("StandingEntries", Schema.Name, t =>
        {
            t.HasCheckConstraint("CK_StandingEntries_ManualRank", "[ManualRank] IS NULL OR [ManualRank] >= 1");
            t.HasCheckConstraint("CK_StandingEntries_OfficialRank", "[OfficialRank] IS NULL OR [OfficialRank] >= 1");
        });
        b.HasKey(x => x.Id);
        b.HasOne<StandingsTable>().WithMany().HasForeignKey(x => x.TableId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<Team>().WithMany().HasForeignKey(x => x.TeamId).OnDelete(DeleteBehavior.Restrict);
        b.HasIndex(x => new { x.TableId, x.TeamId }).IsUnique();
        b.Property(x => x.ExplanationJson).HasMaxLength(-1);
        b.Property(x => x.ManualRankReason).HasMaxLength(1000);
        b.Property(x => x.QualificationReason).HasMaxLength(1000);
    }
}

internal sealed class StandingsPublicationConfiguration : IEntityTypeConfiguration<StandingsPublication>
{
    public void Configure(EntityTypeBuilder<StandingsPublication> b)
    {
        b.ToTable("StandingsPublications", Schema.Name);
        b.HasKey(x => x.Id);
        b.HasOne<StandingsTable>().WithMany().HasForeignKey(x => x.TableId).OnDelete(DeleteBehavior.Cascade);
        b.HasIndex(x => new { x.TableId, x.Version }).IsUnique();
        b.Property(x => x.Reason).HasMaxLength(1000);
        b.Property(x => x.SnapshotJson).HasMaxLength(-1);
    }
}

internal sealed class RankingPointAdjustmentConfiguration : IEntityTypeConfiguration<RankingPointAdjustment>
{
    public void Configure(EntityTypeBuilder<RankingPointAdjustment> b)
    {
        b.ToTable("RankingPointAdjustments", Schema.Name, t => t.HasCheckConstraint("CK_RankingPointAdjustments_NonZero", "[Points] <> 0"));
        b.HasKey(x => x.Id);
        b.HasOne<Season>().WithMany().HasForeignKey(x => x.SeasonId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Stage>().WithMany().HasForeignKey(x => x.StageId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Team>().WithMany().HasForeignKey(x => x.TeamId).OnDelete(DeleteBehavior.Restrict);
        b.Property(x => x.Reason).HasMaxLength(1000);
        b.Property(x => x.RevokeReason).HasMaxLength(1000);
        b.HasIndex(x => new { x.SeasonId, x.StageId, x.TeamId });
    }
}

internal sealed class StageCompetitionSettingsConfiguration : IEntityTypeConfiguration<StageCompetitionSettings>
{
    public void Configure(EntityTypeBuilder<StageCompetitionSettings> b)
    {
        b.ToTable("StageSettings", Schema.Name, t => t.HasCheckConstraint("CK_StageSettings_QualifiedCount", "[QualifiedCount] IS NULL OR [QualifiedCount] >= 0"));
        b.HasKey(x => x.StageId);
        b.HasOne<Stage>().WithMany().HasForeignKey(x => x.StageId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class SwissByeConfiguration : IEntityTypeConfiguration<SwissBye>
{
    public void Configure(EntityTypeBuilder<SwissBye> b)
    {
        b.ToTable("SwissByes", Schema.Name);
        b.HasKey(x => new { x.StageId, x.Round, x.TeamId });
        b.HasOne<Stage>().WithMany().HasForeignKey(x => x.StageId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<Team>().WithMany().HasForeignKey(x => x.TeamId).OnDelete(DeleteBehavior.Restrict);
    }
}

internal sealed class BracketNodeConfiguration : IEntityTypeConfiguration<BracketNode>
{
    public void Configure(EntityTypeBuilder<BracketNode> b)
    {
        b.ToTable("BracketNodes", Schema.Name);
        b.HasOne<Season>().WithMany().HasForeignKey(x => x.SeasonId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Stage>().WithMany().HasForeignKey(x => x.StageId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Match>().WithMany().HasForeignKey(x => x.MatchId).OnDelete(DeleteBehavior.Restrict);
        b.Property(x => x.Code).HasMaxLength(32);
        b.Property(x => x.WinnerToCode).HasMaxLength(32);
        b.Property(x => x.LoserToCode).HasMaxLength(32);
        b.Property(x => x.Warning).HasMaxLength(128);
        b.Property(x => x.Name).HasMaxLength(64);
        b.HasIndex(x => new { x.StageId, x.Code }).IsUnique();
        b.HasIndex(x => x.MatchId).IsUnique().HasFilter("[MatchId] IS NOT NULL");
    }
}

internal sealed class CompetitionSignalConfiguration : IEntityTypeConfiguration<CompetitionSignal>
{
    public void Configure(EntityTypeBuilder<CompetitionSignal> b)
    {
        b.ToTable("Signals", Schema.Name);
        b.HasKey(x => x.Id);
        b.Property(x => x.LastError).HasMaxLength(2000);
        b.HasIndex(x => x.ProcessedAt).HasFilter("[ProcessedAt] IS NULL");
    }
}
