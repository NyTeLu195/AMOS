using Amos.Modules.Discipline.Domain;
using Amos.Modules.Tournaments.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Amos.Modules.Discipline.Persistence;

internal sealed class IncidentConfiguration : IEntityTypeConfiguration<Incident>
{
    public void Configure(EntityTypeBuilder<Incident> b)
    {
        b.ToTable("Incidents", "disc");
        b.HasOne<Season>().WithMany().HasForeignKey(x => x.SeasonId).OnDelete(DeleteBehavior.Restrict);
        b.Property(x => x.Description).HasMaxLength(4000);
        b.Property(x => x.EvidenceJson).HasMaxLength(4000);
        b.Property(x => x.ResolutionNotes).HasMaxLength(4000);
        b.Ignore(x => x.DurationSeconds);
        b.HasIndex(x => x.MatchId);
        b.HasIndex(x => new { x.SeasonId, x.Status });
    }
}

internal sealed class ViolationConfiguration : IEntityTypeConfiguration<Violation>
{
    public void Configure(EntityTypeBuilder<Violation> b)
    {
        b.ToTable("Violations", "disc");
        b.HasOne<Season>().WithMany().HasForeignKey(x => x.SeasonId).OnDelete(DeleteBehavior.Restrict);
        b.Property(x => x.ViolationType).HasMaxLength(128);
        b.Property(x => x.RuleReference).HasMaxLength(256);
        b.Property(x => x.Description).HasMaxLength(4000);
        b.Property(x => x.EvidenceJson).HasMaxLength(4000);
        b.HasIndex(x => x.MatchId);
        b.HasIndex(x => new { x.SeasonId, x.Status });
    }
}

internal sealed class PenaltyConfiguration : IEntityTypeConfiguration<Penalty>
{
    public void Configure(EntityTypeBuilder<Penalty> b)
    {
        b.ToTable("Penalties", "disc");
        b.HasOne<Season>().WithMany().HasForeignKey(x => x.SeasonId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Violation>().WithMany().HasForeignKey(x => x.ViolationId).OnDelete(DeleteBehavior.Restrict);
        b.Property(x => x.Scope).HasMaxLength(32);
        b.Property(x => x.ParametersJson).HasMaxLength(4000);
        b.Property(x => x.Reason).HasMaxLength(2000);
        b.Property(x => x.ReviewNotes).HasMaxLength(2000);
        b.Property(x => x.RevokedReason).HasMaxLength(2000);
        b.HasIndex(x => new { x.SeasonId, x.Status, x.PenaltyType });
        b.HasIndex(x => new { x.TargetId, x.Status });
        b.HasIndex(x => x.MatchId);
    }
}

internal sealed class TournamentPenaltyCatalogConfiguration : IEntityTypeConfiguration<TournamentPenaltyCatalog>
{
    public void Configure(EntityTypeBuilder<TournamentPenaltyCatalog> b)
    {
        b.ToTable("TournamentPenaltyCatalog", "disc");
        b.HasKey(x => new { x.TournamentId, x.PenaltyType });
        b.HasOne<Tournament>().WithMany().HasForeignKey(x => x.TournamentId).OnDelete(DeleteBehavior.Cascade);
        b.Property(x => x.DefaultParametersJson).HasMaxLength(4000);
    }
}
