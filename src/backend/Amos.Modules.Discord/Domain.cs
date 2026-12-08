using Amos.BuildingBlocks.Domain;
using Amos.BuildingBlocks.Persistence;
using Amos.Modules.Notifications;
using Amos.Modules.Tournaments.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Amos.Modules.Discord;

// Discord bot of the tournament servers (ADR-056). The bot runs on one server only (where Discord:BotToken is set):
// its tables are operational state of that server and are not replicated between Local Server and Cloud.

/// <summary>One-time code that links a Discord channel to a team of a tournament (only the SHA-256 is stored).</summary>
[NotSynchronized]
public sealed class DiscordLinkCode : Entity
{
    public Guid TournamentId { get; set; }
    public Guid TeamId { get; set; }
    public string CodeHash { get; set; } = null!;
    public DateTime CreatedAt { get; set; }
    public Guid? CreatedBy { get; set; }
    public DateTime ExpiresAt { get; set; }
    public DateTime? UsedAt { get; set; }
}

public enum DiscordLinkStatus { Active, Error }

/// <summary>The channel of a team in the Discord server of a tournament: one per team and tournament.</summary>
[NotSynchronized]
public sealed class DiscordLink : Entity
{
    public Guid TournamentId { get; set; }
    public Guid TeamId { get; set; }
    public ulong GuildId { get; set; }
    public string GuildName { get; set; } = null!;
    public ulong ChannelId { get; set; }
    public string ChannelName { get; set; } = null!;
    /// <summary><c>en</c> or <c>vi</c>.</summary>
    public string Language { get; set; } = "en";
    /// <summary>JSON list of <see cref="DiscordMention"/>: people and roles tagged in every message.</summary>
    public string MentionsJson { get; set; } = "[]";
    /// <summary>Notifications created from this moment on are sent (no backlog on connect).</summary>
    public DateTime ConnectedAt { get; set; }
    public ulong ConnectedByDiscordId { get; set; }
    public string ConnectedByDiscordName { get; set; } = null!;
    public DiscordLinkStatus Status { get; set; }
    public string? LastError { get; set; }
    public DateTime? LastErrorAt { get; set; }
    public DateTime? LastDeliveredAt { get; set; }
}

/// <param name="Kind"><c>user</c> or <c>role</c>.</param>
/// <param name="Id">Discord snowflake (string: JavaScript numbers cannot hold it).</param>
public sealed record DiscordMention(string Kind, string Id, string Name);

public enum DiscordDeliveryStatus { Pending, Sent, Failed }

/// <summary>One message to one channel: a notification, or a test message asked from AMOS.</summary>
[NotSynchronized]
public sealed class DiscordDelivery : Entity
{
    public Guid LinkId { get; set; }
    /// <summary>Null for a test message.</summary>
    public Guid? NotificationId { get; set; }
    public DateTime CreatedAt { get; set; }
    public DiscordDeliveryStatus Status { get; set; }
    public int Attempts { get; set; }
    public DateTime NextAttemptAt { get; set; }
    public DateTime? SentAt { get; set; }
    public string? LastError { get; set; }
}

internal static class DiscordSchema
{
    public const string Name = "discord";
}

internal sealed class DiscordLinkCodeConfiguration : IEntityTypeConfiguration<DiscordLinkCode>
{
    public void Configure(EntityTypeBuilder<DiscordLinkCode> b)
    {
        b.ToTable("LinkCodes", DiscordSchema.Name);
        b.HasOne<Tournament>().WithMany().HasForeignKey(x => x.TournamentId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<Team>().WithMany().HasForeignKey(x => x.TeamId).OnDelete(DeleteBehavior.Cascade);
        b.Property(x => x.CodeHash).HasMaxLength(64).IsFixedLength();
        b.HasIndex(x => x.CodeHash).IsUnique();
    }
}

internal sealed class DiscordLinkConfiguration : IEntityTypeConfiguration<DiscordLink>
{
    public void Configure(EntityTypeBuilder<DiscordLink> b)
    {
        b.ToTable("Links", DiscordSchema.Name);
        b.HasOne<Tournament>().WithMany().HasForeignKey(x => x.TournamentId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<Team>().WithMany().HasForeignKey(x => x.TeamId).OnDelete(DeleteBehavior.Cascade);
        b.Property(x => x.GuildName).HasMaxLength(100);
        b.Property(x => x.ChannelName).HasMaxLength(100);
        b.Property(x => x.Language).HasMaxLength(8);
        b.Property(x => x.MentionsJson).HasMaxLength(4000);
        b.Property(x => x.ConnectedByDiscordName).HasMaxLength(100);
        b.Property(x => x.Status).HasConversion<string>().HasMaxLength(16);
        b.Property(x => x.LastError).HasMaxLength(500);
        b.HasIndex(x => new { x.TournamentId, x.TeamId }).IsUnique();
        b.HasIndex(x => x.ChannelId).IsUnique();
    }
}

internal sealed class DiscordDeliveryConfiguration : IEntityTypeConfiguration<DiscordDelivery>
{
    public void Configure(EntityTypeBuilder<DiscordDelivery> b)
    {
        b.ToTable("Deliveries", DiscordSchema.Name);
        b.HasOne<DiscordLink>().WithMany().HasForeignKey(x => x.LinkId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<Notification>().WithMany().HasForeignKey(x => x.NotificationId).OnDelete(DeleteBehavior.Cascade);
        b.Property(x => x.Status).HasConversion<string>().HasMaxLength(16);
        b.Property(x => x.LastError).HasMaxLength(500);
        b.HasIndex(x => new { x.NotificationId, x.LinkId }).IsUnique().HasFilter("[NotificationId] IS NOT NULL");
        b.HasIndex(x => new { x.Status, x.NextAttemptAt });
    }
}
