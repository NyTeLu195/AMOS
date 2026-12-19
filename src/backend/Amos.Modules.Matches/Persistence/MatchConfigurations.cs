using Amos.Modules.Heroes.Domain;
using Amos.Modules.Identity.Domain;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Tournaments.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Amos.Modules.Matches.Persistence;

internal static class Schema
{
    public const string Name = "match";

    public static void OwnsTimer<T>(this EntityTypeBuilder<T> b, System.Linq.Expressions.Expression<Func<T, TimerState?>> nav, string prefix) where T : class =>
        b.OwnsOne(nav, t =>
        {
            t.Property(x => x.StartedAt).HasColumnName($"{prefix}StartedAt");
            t.Property(x => x.DurationSeconds).HasColumnName($"{prefix}DurationSeconds");
            t.Property(x => x.PausedAt).HasColumnName($"{prefix}PausedAt");
            t.Property(x => x.PausedSeconds).HasColumnName($"{prefix}PausedSeconds");
            t.Property(x => x.Status).HasColumnName($"{prefix}Status");
            t.Property(x => x.FinishedAt).HasColumnName($"{prefix}FinishedAt");
            t.Ignore(x => x.ExpiresAt);
            t.Ignore(x => x.IsFinished);
        });
}

internal sealed class MatchConfiguration : IEntityTypeConfiguration<Match>
{
    public void Configure(EntityTypeBuilder<Match> b)
    {
        b.ToTable("Matches", Schema.Name, t =>
        {
            t.HasCheckConstraint("CK_Matches_DistinctTeams", "[TeamAId] <> [TeamBId]");
            t.HasCheckConstraint("CK_Matches_BestOf", "[BestOfOverride] IS NULL OR [BestOfOverride] IN (1,3,5,7)");
            t.HasCheckConstraint("CK_Matches_SidePriority", "([SidePriorityTeam] IS NULL AND [SidePriorityGames] IS NULL) OR ([SidePriorityTeam] IS NOT NULL AND [SidePriorityGames] BETWEEN 1 AND 7)");
            t.HasCheckConstraint("CK_Matches_OperationLock", "[OperationLock] IS NULL OR [OperationLock] = 1");
        });
        b.Property(x => x.Code).HasMaxLength(64);
        b.HasIndex(x => x.Code).IsUnique();
        b.HasOne<Tournament>().WithMany().HasForeignKey(x => x.TournamentId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Season>().WithMany().HasForeignKey(x => x.SeasonId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Stage>().WithMany().HasForeignKey(x => x.StageId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Group>().WithMany().HasForeignKey(x => x.GroupId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Team>().WithMany().HasForeignKey(x => x.TeamAId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Team>().WithMany().HasForeignKey(x => x.TeamBId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Team>().WithMany().HasForeignKey(x => x.WinnerTeamId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<User>().WithMany().HasForeignKey(x => x.AssignedRefereeId).OnDelete(DeleteBehavior.Restrict);
        b.Property(x => x.BracketPosition).HasMaxLength(64);
        b.Property(x => x.Description).HasMaxLength(2000);
        b.Property(x => x.SettingsOverrideJson).HasMaxLength(-1);
        b.Property(x => x.SettingsSnapshotJson).HasMaxLength(-1);
        b.Property(x => x.TeamASnapshotJson).HasMaxLength(2000);
        b.Property(x => x.TeamBSnapshotJson).HasMaxLength(2000);
        b.Property(x => x.ForceStartReason).HasMaxLength(1000);
        b.Property(x => x.PostponeReason).HasMaxLength(1000);
        b.Property(x => x.CancelReason).HasMaxLength(1000);
        // ADR-010: at most one active match, enforced by the database.
        b.HasIndex(x => x.OperationLock).IsUnique().HasFilter("[OperationLock] = 1").HasDatabaseName("UX_Matches_SingleActive");
        b.HasIndex(x => new { x.SeasonId, x.Status });
        b.HasIndex(x => x.ScheduledStartTime);
        b.HasOne<Venue>().WithMany().HasForeignKey(x => x.VenueId).OnDelete(DeleteBehavior.Restrict);
        b.Ignore(x => x.IsActive);
    }
}

internal sealed class GameConfiguration : IEntityTypeConfiguration<Game>
{
    public void Configure(EntityTypeBuilder<Game> b)
    {
        b.ToTable("Games", Schema.Name);
        b.HasOne<Match>().WithMany().HasForeignKey(x => x.MatchId).OnDelete(DeleteBehavior.Restrict);
        b.HasIndex(x => new { x.MatchId, x.GameNumber }).IsUnique();
        b.Property(x => x.SideChooserDecisionReason).HasMaxLength(1000);
        b.Property(x => x.PenaltyDecisionReason).HasMaxLength(1000);
    }
}

internal sealed class GameAttemptConfiguration : IEntityTypeConfiguration<GameAttempt>
{
    public void Configure(EntityTypeBuilder<GameAttempt> b)
    {
        b.ToTable("GameAttempts", Schema.Name);
        b.HasOne<Game>().WithMany().HasForeignKey(x => x.GameId).OnDelete(DeleteBehavior.Restrict);
        b.HasIndex(x => new { x.GameId, x.AttemptNumber }).IsUnique();
        // Only one running attempt per game.
        b.HasIndex(x => x.GameId).IsUnique().HasFilter("[Status] = 'InProgress'").HasDatabaseName("UX_GameAttempts_OneRunning");
        b.Property(x => x.DraftSequenceJson).HasMaxLength(-1);
        b.Property(x => x.CancelReason).HasMaxLength(1000);
        b.OwnsTimer(x => x.HiddenDraftTimer, "HiddenTimer");
        b.Ignore(x => x.IsDraftVisibleToPublic);
    }
}

internal sealed class AttemptLineupConfiguration : IEntityTypeConfiguration<AttemptLineup>
{
    public void Configure(EntityTypeBuilder<AttemptLineup> b)
    {
        b.ToTable("AttemptLineups", Schema.Name);
        b.HasKey(x => new { x.AttemptId, x.TeamId, x.Position });
        b.HasIndex(x => new { x.AttemptId, x.PlayerId }).IsUnique();
        b.HasOne<GameAttempt>().WithMany().HasForeignKey(x => x.AttemptId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Player>().WithMany().HasForeignKey(x => x.PlayerId).OnDelete(DeleteBehavior.Restrict);
        b.Property(x => x.PlayerName).HasMaxLength(64);
    }
}

internal sealed class GameLineupConfiguration : IEntityTypeConfiguration<GameLineup>
{
    public void Configure(EntityTypeBuilder<GameLineup> b)
    {
        b.ToTable("GameLineups", Schema.Name);
        b.HasKey(x => new { x.GameId, x.TeamId, x.Position });
        // No unique (GameId, PlayerId): lineups are updated in place and uniqueness is validated by LineupRules.
        b.HasOne<Game>().WithMany().HasForeignKey(x => x.GameId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Player>().WithMany().HasForeignKey(x => x.PlayerId).OnDelete(DeleteBehavior.Restrict);
        b.Property(x => x.PlayerName).HasMaxLength(64);
    }
}

internal sealed class DraftSlotConfiguration : IEntityTypeConfiguration<DraftSlot>
{
    public void Configure(EntityTypeBuilder<DraftSlot> b)
    {
        b.ToTable("DraftSlots", Schema.Name);
        b.HasIndex(x => new { x.AttemptId, x.ActionOrder }).IsUnique();
        b.HasOne<GameAttempt>().WithMany().HasForeignKey(x => x.AttemptId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Hero>().WithMany().HasForeignKey(x => x.HeroId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Player>().WithMany().HasForeignKey(x => x.PlayerId).OnDelete(DeleteBehavior.Restrict);
    }
}

internal sealed class DraftViolationConfiguration : IEntityTypeConfiguration<DraftViolation>
{
    public void Configure(EntityTypeBuilder<DraftViolation> b)
    {
        b.ToTable("DraftViolations", Schema.Name);
        b.HasOne<GameAttempt>().WithMany().HasForeignKey(x => x.AttemptId).OnDelete(DeleteBehavior.Restrict);
        b.Property(x => x.Code).HasMaxLength(64);
        b.HasIndex(x => x.AttemptId);
    }
}

internal sealed class ConfirmationWindowConfiguration : IEntityTypeConfiguration<ConfirmationWindow>
{
    public void Configure(EntityTypeBuilder<ConfirmationWindow> b)
    {
        b.ToTable("ConfirmationWindows", Schema.Name);
        b.HasOne<Match>().WithMany().HasForeignKey(x => x.MatchId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Game>().WithMany().HasForeignKey(x => x.GameId).OnDelete(DeleteBehavior.Restrict);
        b.HasIndex(x => x.GameId).IsUnique();
        b.OwnsTimer(x => x.Timer, "Timer");
        b.Navigation(x => x.Timer).IsRequired();
    }
}

internal sealed class TeamConfirmationConfiguration : IEntityTypeConfiguration<TeamConfirmation>
{
    public void Configure(EntityTypeBuilder<TeamConfirmation> b)
    {
        b.ToTable("TeamConfirmations", Schema.Name);
        b.HasOne<ConfirmationWindow>().WithMany().HasForeignKey(x => x.WindowId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Team>().WithMany().HasForeignKey(x => x.TeamId).OnDelete(DeleteBehavior.Restrict);
        b.HasIndex(x => new { x.WindowId, x.TeamId }).IsUnique();
        b.Property(x => x.PendingLineupJson).HasMaxLength(2000);
        b.Property(x => x.ConfirmedLineupJson).HasMaxLength(2000);
        b.Property(x => x.RefereeAssistReason).HasMaxLength(1000);
    }
}

internal sealed class CampSignatureConfiguration : IEntityTypeConfiguration<CampSignature>
{
    public void Configure(EntityTypeBuilder<CampSignature> b)
    {
        b.ToTable("CampSignatures", Schema.Name);
        b.HasOne<Match>().WithMany().HasForeignKey(x => x.MatchId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Game>().WithMany().HasForeignKey(x => x.GameId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Team>().WithMany().HasForeignKey(x => x.TeamId).OnDelete(DeleteBehavior.Restrict);
        b.HasIndex(x => new { x.GameId, x.TeamId }).IsUnique();
        b.HasIndex(x => x.MatchId);
        b.Property(x => x.FilePath).HasMaxLength(512).IsRequired();
    }
}

internal sealed class BanScreenCheckConfiguration : IEntityTypeConfiguration<BanScreenCheck>
{
    public void Configure(EntityTypeBuilder<BanScreenCheck> b)
    {
        b.ToTable("BanScreenChecks", Schema.Name);
        b.HasOne<Match>().WithMany().HasForeignKey(x => x.MatchId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Game>().WithMany().HasForeignKey(x => x.GameId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Team>().WithMany().HasForeignKey(x => x.TeamId).OnDelete(DeleteBehavior.Restrict);
        b.HasIndex(x => new { x.MatchId, x.GameId, x.TeamId, x.CheckedAt });
        b.Property(x => x.ExpectedHeroIdsJson).HasMaxLength(-1).IsRequired();
        b.Property(x => x.FoundHeroIdsJson).HasMaxLength(-1).IsRequired();
        b.Property(x => x.MissingHeroIdsJson).HasMaxLength(-1).IsRequired();
        b.Property(x => x.ExtraHeroIdsJson).HasMaxLength(-1).IsRequired();
        b.Property(x => x.ScreenshotPathsJson).HasMaxLength(4000).IsRequired();
        b.Property(x => x.TilesJson).HasMaxLength(-1).IsRequired().HasDefaultValue("[]");
        b.Property(x => x.CheckedByName).HasMaxLength(200);
    }
}

internal sealed class SubstitutionRecordConfiguration : IEntityTypeConfiguration<SubstitutionRecord>
{
    public void Configure(EntityTypeBuilder<SubstitutionRecord> b)
    {
        b.ToTable("Substitutions", Schema.Name);
        b.HasOne<GameAttempt>().WithMany().HasForeignKey(x => x.AttemptId).OnDelete(DeleteBehavior.Restrict);
        b.HasIndex(x => new { x.MatchId, x.TeamId });
        b.HasIndex(x => x.GameId);
    }
}

internal sealed class OverrideRequestConfiguration : IEntityTypeConfiguration<OverrideRequest>
{
    public void Configure(EntityTypeBuilder<OverrideRequest> b)
    {
        b.ToTable("OverrideRequests", Schema.Name);
        b.HasOne<Game>().WithMany().HasForeignKey(x => x.GameId).OnDelete(DeleteBehavior.Restrict);
        b.Property(x => x.PreviousDataJson).HasMaxLength(4000);
        b.Property(x => x.ProposedDataJson).HasMaxLength(4000);
        b.Property(x => x.Reason).HasMaxLength(1000);
        b.Property(x => x.ResponseNote).HasMaxLength(1000);
        b.OwnsTimer(x => x.Timer, "Timer");
        b.Navigation(x => x.Timer).IsRequired();
        b.HasIndex(x => new { x.MatchId, x.Status });
    }
}

internal sealed class MatchRoomPresenceConfiguration : IEntityTypeConfiguration<MatchRoomPresence>
{
    public void Configure(EntityTypeBuilder<MatchRoomPresence> b)
    {
        b.ToTable("MatchRoomPresence", Schema.Name);
        b.HasKey(x => new { x.MatchId, x.SessionId });
    }
}

internal sealed class TeamGameStatisticsConfiguration : IEntityTypeConfiguration<TeamGameStatistics>
{
    public void Configure(EntityTypeBuilder<TeamGameStatistics> b)
    {
        b.ToTable("TeamGameStatistics", Schema.Name);
        b.HasKey(x => new { x.AttemptId, x.TeamId });
        b.HasOne<GameAttempt>().WithMany().HasForeignKey(x => x.AttemptId).OnDelete(DeleteBehavior.Restrict);
    }
}

internal sealed class PlayerGameStatisticsConfiguration : IEntityTypeConfiguration<PlayerGameStatistics>
{
    public void Configure(EntityTypeBuilder<PlayerGameStatistics> b)
    {
        b.ToTable("PlayerGameStatistics", Schema.Name);
        b.HasKey(x => new { x.AttemptId, x.PlayerId });
        b.HasOne<GameAttempt>().WithMany().HasForeignKey(x => x.AttemptId).OnDelete(DeleteBehavior.Restrict);
    }
}

internal sealed class AttemptResultDetailsConfiguration : IEntityTypeConfiguration<AttemptResultDetails>
{
    public void Configure(EntityTypeBuilder<AttemptResultDetails> b)
    {
        b.ToTable("AttemptResultDetails", Schema.Name);
        b.HasKey(x => x.AttemptId);
        b.HasOne<GameAttempt>().WithMany().HasForeignKey(x => x.AttemptId).OnDelete(DeleteBehavior.Restrict);
        b.Property(x => x.ScreenshotPathsJson).HasMaxLength(6000).HasDefaultValue("[]");
        b.Property(x => x.RefereeNotes).HasMaxLength(4000);
        b.Property(x => x.ImportedBattleId).HasMaxLength(Amos.Modules.Matches.Application.GameImport.BattleIdMaxLength);
        b.Property(x => x.ImportedSummaryJson).HasMaxLength(-1);
    }
}

internal sealed class ChangeRequestConfiguration : IEntityTypeConfiguration<ChangeRequest>
{
    public void Configure(EntityTypeBuilder<ChangeRequest> b)
    {
        b.ToTable("ChangeRequests", Schema.Name);
        b.Property(x => x.RelatedEntityType).HasMaxLength(64);
        b.Property(x => x.OriginalDataJson).HasMaxLength(-1);
        b.Property(x => x.ProposedDataJson).HasMaxLength(-1);
        b.Property(x => x.DataVersion).HasMaxLength(128);
        b.Property(x => x.Reason).HasMaxLength(2000);
        b.Property(x => x.EvidencePath).HasMaxLength(512);
        b.Property(x => x.ReviewNotes).HasMaxLength(2000);
        b.Property(x => x.ApplyError).HasMaxLength(1000);
        b.Property(x => x.ImpactJson).HasMaxLength(-1);
        b.HasIndex(x => new { x.Status, x.RequestedAt });
        b.HasIndex(x => x.MatchId);
    }
}

internal sealed class TeamLineupSubmissionConfiguration : IEntityTypeConfiguration<TeamLineupSubmission>
{
    public void Configure(EntityTypeBuilder<TeamLineupSubmission> b)
    {
        b.ToTable("TeamLineupSubmissions", Schema.Name);
        b.HasOne<Match>().WithMany().HasForeignKey(x => x.MatchId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<Team>().WithMany().HasForeignKey(x => x.TeamId).OnDelete(DeleteBehavior.Restrict);
        b.HasIndex(x => new { x.MatchId, x.TeamId }).IsUnique();
        b.Property(x => x.LineupJson).HasMaxLength(2000);
        b.Property(x => x.SubmittedByName).HasMaxLength(200);
    }
}

internal sealed class ItemRequestConfiguration : IEntityTypeConfiguration<ItemRequest>
{
    public void Configure(EntityTypeBuilder<ItemRequest> b)
    {
        b.ToTable("ItemRequests", Schema.Name, t => t.HasCheckConstraint("CK_ItemRequests_Quantity", "[Quantity] BETWEEN 1 AND 999"));
        b.HasOne<Match>().WithMany().HasForeignKey(x => x.MatchId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<Team>().WithMany().HasForeignKey(x => x.TeamId).OnDelete(DeleteBehavior.Restrict);
        b.Property(x => x.Name).HasMaxLength(200);
        b.Property(x => x.Note).HasMaxLength(1000);
        b.Property(x => x.ImagesJson).HasMaxLength(2000);
        b.Property(x => x.AreaIdsJson).HasMaxLength(2000);
        b.Property(x => x.ApprovedAreaIdsJson).HasMaxLength(2000);
        b.Property(x => x.ReviewNote).HasMaxLength(1000);
        b.Property(x => x.ReviewedByName).HasMaxLength(200);
        b.Property(x => x.CreatedByName).HasMaxLength(200);
        b.HasIndex(x => new { x.MatchId, x.TeamId, x.Status });
    }
}

internal sealed class PreMatchHistoryConfiguration : IEntityTypeConfiguration<PreMatchHistory>
{
    public void Configure(EntityTypeBuilder<PreMatchHistory> b)
    {
        b.ToTable("PreMatchHistory", Schema.Name);
        b.HasOne<Match>().WithMany().HasForeignKey(x => x.MatchId).OnDelete(DeleteBehavior.Cascade);
        b.Property(x => x.Action).HasMaxLength(32);
        b.Property(x => x.ActorName).HasMaxLength(200);
        b.Property(x => x.ActorRole).HasMaxLength(32);
        b.Property(x => x.ChangesJson).HasMaxLength(-1);
        b.Property(x => x.Reason).HasMaxLength(1000);
        b.HasIndex(x => new { x.MatchId, x.TeamId, x.ItemId });
    }
}

internal sealed class PreMatchReminderConfiguration : IEntityTypeConfiguration<PreMatchReminder>
{
    public void Configure(EntityTypeBuilder<PreMatchReminder> b)
    {
        b.ToTable("PreMatchReminders", Schema.Name);
        b.HasOne<Match>().WithMany().HasForeignKey(x => x.MatchId).OnDelete(DeleteBehavior.Cascade);
        b.Property(x => x.Kind).HasMaxLength(16);
        b.Property(x => x.DeadlineUtc).HasPrecision(0);
        b.HasIndex(x => new { x.MatchId, x.TeamId, x.Kind, x.DeadlineUtc, x.OffsetMinutes }).IsUnique();
    }
}
