using Amos.Modules.Heroes.Domain;
using Amos.Modules.Identity.Domain;
using Amos.Modules.Tournaments.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Amos.Modules.Tournaments.Persistence;

internal static class Schema
{
    public const string Name = "tour";
}

internal sealed class TournamentConfiguration : IEntityTypeConfiguration<Tournament>
{
    public void Configure(EntityTypeBuilder<Tournament> b)
    {
        b.ToTable("Tournaments", Schema.Name);
        b.Property(x => x.Code).HasMaxLength(32);
        b.HasIndex(x => x.Code).IsUnique();
        b.Property(x => x.Name).HasMaxLength(200);
        b.Property(x => x.ShortName).HasMaxLength(64);
        b.Property(x => x.LogoPath).HasMaxLength(512);
        b.Property(x => x.Description).HasMaxLength(4000);
        b.Property(x => x.ReportLogoPath).HasMaxLength(512);
        b.Property(x => x.ReportTitle).HasMaxLength(200);
        b.Property(x => x.ReplacementNote).HasMaxLength(1000);
    }
}

internal sealed class SeasonConfiguration : IEntityTypeConfiguration<Season>
{
    public void Configure(EntityTypeBuilder<Season> b)
    {
        b.ToTable("Seasons", Schema.Name, t => t.HasCheckConstraint("CK_Seasons_Dates", "[StartDate] IS NULL OR [EndDate] IS NULL OR [StartDate] <= [EndDate]"));
        b.HasOne<Tournament>().WithMany().HasForeignKey(x => x.TournamentId).OnDelete(DeleteBehavior.Restrict);
        b.Property(x => x.Code).HasMaxLength(32);
        b.HasIndex(x => new { x.TournamentId, x.Code }).IsUnique();
        b.Property(x => x.Name).HasMaxLength(200);
        b.Property(x => x.SettingsJson).HasMaxLength(-1);
        b.HasOne<Venue>().WithMany().HasForeignKey(x => x.VenueId).OnDelete(DeleteBehavior.Restrict);
    }
}

internal sealed class SeasonTeamConfiguration : IEntityTypeConfiguration<SeasonTeam>
{
    public void Configure(EntityTypeBuilder<SeasonTeam> b)
    {
        b.ToTable("SeasonTeams", Schema.Name);
        b.HasKey(x => new { x.SeasonId, x.TeamId });
        b.HasOne<Season>().WithMany().HasForeignKey(x => x.SeasonId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<Team>().WithMany().HasForeignKey(x => x.TeamId).OnDelete(DeleteBehavior.Restrict);
    }
}

internal sealed class StageConfiguration : IEntityTypeConfiguration<Stage>
{
    public void Configure(EntityTypeBuilder<Stage> b)
    {
        b.ToTable("Stages", Schema.Name);
        b.HasOne<Season>().WithMany().HasForeignKey(x => x.SeasonId).OnDelete(DeleteBehavior.Restrict);
        b.Property(x => x.Name).HasMaxLength(200);
        b.Property(x => x.SettingsJson).HasMaxLength(-1);
        b.HasOne<Venue>().WithMany().HasForeignKey(x => x.VenueId).OnDelete(DeleteBehavior.Restrict);
        b.HasIndex(x => new { x.SeasonId, x.Order });
        b.HasIndex(x => x.SeasonId).HasFilter("[IsDefault] = 1").IsUnique().HasDatabaseName("UX_Stages_DefaultPerSeason");
    }
}

internal sealed class GroupConfiguration : IEntityTypeConfiguration<Group>
{
    public void Configure(EntityTypeBuilder<Group> b)
    {
        b.ToTable("Groups", Schema.Name);
        b.HasOne<Stage>().WithMany().HasForeignKey(x => x.StageId).OnDelete(DeleteBehavior.Restrict);
        b.Property(x => x.Name).HasMaxLength(100);
        b.HasIndex(x => new { x.StageId, x.Name }).IsUnique();
    }
}

internal sealed class GroupTeamConfiguration : IEntityTypeConfiguration<GroupTeam>
{
    public void Configure(EntityTypeBuilder<GroupTeam> b)
    {
        b.ToTable("GroupTeams", Schema.Name);
        b.HasKey(x => new { x.GroupId, x.TeamId });
        b.HasOne<Group>().WithMany().HasForeignKey(x => x.GroupId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<Team>().WithMany().HasForeignKey(x => x.TeamId).OnDelete(DeleteBehavior.Restrict);
    }
}

internal sealed class TeamConfiguration : IEntityTypeConfiguration<Team>
{
    public void Configure(EntityTypeBuilder<Team> b)
    {
        b.ToTable("Teams", Schema.Name);
        b.Property(x => x.Code).HasMaxLength(32);
        b.HasIndex(x => x.Code).IsUnique();
        b.Property(x => x.FullName).HasMaxLength(200);
        b.Property(x => x.ShortName).HasMaxLength(32);
        b.Property(x => x.LogoPath).HasMaxLength(512);
        b.Property(x => x.CountryRegion).HasMaxLength(64);
        b.Property(x => x.Description).HasMaxLength(4000);
        b.HasOne<User>().WithMany().HasForeignKey(x => x.AccountUserId).OnDelete(DeleteBehavior.Restrict);
        b.HasIndex(x => x.AccountUserId).IsUnique().HasFilter("[AccountUserId] IS NOT NULL");
    }
}

internal sealed class PlayerConfiguration : IEntityTypeConfiguration<Player>
{
    public void Configure(EntityTypeBuilder<Player> b)
    {
        b.ToTable("Players", Schema.Name);
        b.Property(x => x.FullName).HasMaxLength(200);
        b.Property(x => x.InGameName).HasMaxLength(64);
        b.Property(x => x.AvatarPath).HasMaxLength(512);
        b.Property(x => x.Nationality).HasMaxLength(64);
        b.HasOne<Team>().WithMany().HasForeignKey(x => x.CurrentTeamId).OnDelete(DeleteBehavior.Restrict);
        b.HasIndex(x => x.InGameName);
    }
}

internal sealed class RosterEntryConfiguration : IEntityTypeConfiguration<RosterEntry>
{
    public void Configure(EntityTypeBuilder<RosterEntry> b)
    {
        b.ToTable("RosterEntries", Schema.Name);
        b.HasOne<Season>().WithMany().HasForeignKey(x => x.SeasonId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Team>().WithMany().HasForeignKey(x => x.TeamId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Player>().WithMany().HasForeignKey(x => x.PlayerId).OnDelete(DeleteBehavior.Restrict);
        b.Property(x => x.EligibilityNote).HasMaxLength(1000);
        b.Property(x => x.RemovedReason).HasMaxLength(1000);
        // A player can be an active member of only one team per season.
        b.HasIndex(x => new { x.SeasonId, x.PlayerId }).IsUnique().HasFilter("[RemovedAt] IS NULL").HasDatabaseName("UX_Roster_ActivePlayerPerSeason");
        b.HasIndex(x => new { x.SeasonId, x.TeamId });
    }
}

internal sealed class PlayerTransferConfiguration : IEntityTypeConfiguration<PlayerTransfer>
{
    public void Configure(EntityTypeBuilder<PlayerTransfer> b)
    {
        b.ToTable("PlayerTransfers", Schema.Name);
        b.HasOne<Player>().WithMany().HasForeignKey(x => x.PlayerId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Team>().WithMany().HasForeignKey(x => x.PreviousTeamId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Team>().WithMany().HasForeignKey(x => x.NewTeamId).OnDelete(DeleteBehavior.Restrict);
        b.Property(x => x.Notes).HasMaxLength(2000);
        b.HasIndex(x => x.PlayerId);
    }
}

internal sealed class RefereeAssignmentConfiguration : IEntityTypeConfiguration<RefereeAssignment>
{
    public void Configure(EntityTypeBuilder<RefereeAssignment> b)
    {
        b.ToTable("RefereeAssignments", Schema.Name);
        b.HasKey(x => new { x.TournamentId, x.UserId });
        b.HasOne<Tournament>().WithMany().HasForeignKey(x => x.TournamentId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Restrict);
    }
}

internal sealed class TournamentDisabledHeroConfiguration : IEntityTypeConfiguration<TournamentDisabledHero>
{
    public void Configure(EntityTypeBuilder<TournamentDisabledHero> b)
    {
        b.ToTable("TournamentDisabledHeroes", Schema.Name);
        b.HasKey(x => new { x.TournamentId, x.HeroId });
        b.HasOne<Tournament>().WithMany().HasForeignKey(x => x.TournamentId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<Hero>().WithMany().HasForeignKey(x => x.HeroId).OnDelete(DeleteBehavior.Restrict);
        b.Property(x => x.Reason).HasMaxLength(1000);
    }
}

internal sealed class SystemDefaultSettingsConfiguration : IEntityTypeConfiguration<SystemDefaultSettings>
{
    public void Configure(EntityTypeBuilder<SystemDefaultSettings> b)
    {
        b.ToTable("SystemDefaultSettings", Schema.Name, t => t.HasCheckConstraint("CK_SystemDefaultSettings_Single", "[Id] = 1"));
        b.HasKey(x => x.Id);
        b.Property(x => x.Id).ValueGeneratedNever();
        b.Property(x => x.SettingsJson).HasMaxLength(-1);
    }
}

internal sealed class VenueConfiguration : IEntityTypeConfiguration<Venue>
{
    public void Configure(EntityTypeBuilder<Venue> b)
    {
        b.ToTable("Venues", Schema.Name);
        b.Property(x => x.Code).HasMaxLength(32);
        b.HasIndex(x => x.Code).IsUnique();
        b.Property(x => x.Name).HasMaxLength(200);
        b.Property(x => x.NameEn).HasMaxLength(200);
        b.Property(x => x.Address).HasMaxLength(300);
        b.Property(x => x.Note).HasMaxLength(1000);
    }
}

internal sealed class VenueAreaConfiguration : IEntityTypeConfiguration<VenueArea>
{
    public void Configure(EntityTypeBuilder<VenueArea> b)
    {
        b.ToTable("VenueAreas", Schema.Name);
        b.HasOne<Venue>().WithMany().HasForeignKey(x => x.VenueId).OnDelete(DeleteBehavior.Restrict);
        b.Property(x => x.Name).HasMaxLength(100);
        b.Property(x => x.NameEn).HasMaxLength(100);
        b.Property(x => x.Note).HasMaxLength(500);
        b.HasIndex(x => new { x.VenueId, x.Name }).IsUnique();
    }
}

internal sealed class StageRoundVenueConfiguration : IEntityTypeConfiguration<StageRoundVenue>
{
    public void Configure(EntityTypeBuilder<StageRoundVenue> b)
    {
        b.ToTable("StageRoundVenues", Schema.Name);
        b.HasKey(x => new { x.StageId, x.Round });
        b.HasOne<Stage>().WithMany().HasForeignKey(x => x.StageId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<Venue>().WithMany().HasForeignKey(x => x.VenueId).OnDelete(DeleteBehavior.Restrict);
    }
}
