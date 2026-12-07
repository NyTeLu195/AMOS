using System.Text.Json;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Realtime;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.BuildingBlocks.Web;
using Amos.Modules.Identity.Application;
using Amos.Modules.Identity.Domain;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Amos.Modules.Notifications;

/// <summary>Event groups of §37.</summary>
public enum NotificationCategory
{
    MatchPreparation, TeamConnection, MatchStart, GameStart, DraftUpdate, DraftSave, HiddenDraftReveal, GameEnd,
    SideSelection, Substitution, TeamConfirmation, ConfirmationTimeout, TimerAdjustment, RefereeOverride, Approval,
    Incident, Remake, Penalty, ResultModification, MatchCompletion, SessionRevocation, ForceLogout, StartingLineup, System,
    /// <summary>Items teams register to bring into the venue areas (ADR-055).</summary>
    ItemRequest,
}

public enum NotificationSeverity { Info, Important, Critical }

public sealed class Notification
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public NotificationCategory Category { get; set; }
    public NotificationSeverity Severity { get; set; }
    /// <summary>Translation key; the client renders it in the recipient's language (§43).</summary>
    public string MessageKey { get; set; } = null!;
    public string? ParametersJson { get; set; }
    public Guid? TournamentId { get; set; }
    public Guid? MatchId { get; set; }
    public bool RequiresAcknowledgement { get; set; }
    public DateTime CreatedAt { get; set; }
    public Guid? CreatedBy { get; set; }
}

/// <summary>
/// Per-account delivery state (§37.2). Acknowledgement is per account: one device is enough.
/// Delivered/Read/Acknowledged are explicit client confirmations, never inferred from SignalR sends.
/// </summary>
public sealed class NotificationRecipient
{
    public Guid NotificationId { get; set; }
    public Guid RecipientUserId { get; set; }
    public DateTime? DeliveredAt { get; set; }
    public DateTime? ReadAt { get; set; }
    public DateTime? AcknowledgedAt { get; set; }
    public Guid? AcknowledgedBy { get; set; }
    public Guid? SessionId { get; set; }
    public Guid? DeviceId { get; set; }
}

internal sealed class NotificationConfiguration : IEntityTypeConfiguration<Notification>
{
    public void Configure(EntityTypeBuilder<Notification> b)
    {
        b.ToTable("Notifications", "notif");
        b.Property(x => x.MessageKey).HasMaxLength(128);
        b.Property(x => x.ParametersJson).HasMaxLength(-1);
        b.HasIndex(x => x.MatchId);
        b.HasIndex(x => x.CreatedAt);
    }
}

internal sealed class NotificationRecipientConfiguration : IEntityTypeConfiguration<NotificationRecipient>
{
    public void Configure(EntityTypeBuilder<NotificationRecipient> b)
    {
        b.ToTable("NotificationRecipients", "notif");
        b.HasKey(x => new { x.NotificationId, x.RecipientUserId });
        b.HasOne<Notification>().WithMany().HasForeignKey(x => x.NotificationId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<User>().WithMany().HasForeignKey(x => x.RecipientUserId).OnDelete(DeleteBehavior.Restrict);
        b.HasIndex(x => new { x.RecipientUserId, x.ReadAt });
    }
}

public sealed record NotificationDraft(
    NotificationCategory Category,
    NotificationSeverity Severity,
    string MessageKey,
    object? Parameters,
    IReadOnlyCollection<Guid> RecipientUserIds,
    Guid? TournamentId = null,
    Guid? MatchId = null,
    bool RequiresAcknowledgement = false);

public interface INotificationService
{
    /// <summary>Adds the notification to the current unit of work; realtime delivery follows the commit.</summary>
    Task<Guid> NotifyAsync(NotificationDraft draft, CancellationToken ct);
    Task<IReadOnlyList<Guid>> ObsAccountsAsync(CancellationToken ct);
}

public sealed record NotificationDto(Guid Id, string Category, string Severity, string MessageKey, JsonElement? Parameters,
    Guid? TournamentId, Guid? MatchId, bool RequiresAcknowledgement, DateTime CreatedAt,
    DateTime? DeliveredAt, DateTime? ReadAt, DateTime? AcknowledgedAt);

public sealed record AcknowledgementStatusDto(Guid NotificationId, string MessageKey, JsonElement? Parameters, DateTime CreatedAt,
    IReadOnlyList<RecipientStatusDto> Recipients, bool AllAcknowledged);

public sealed record RecipientStatusDto(Guid UserId, string UserName, DateTime? DeliveredAt, DateTime? ReadAt, DateTime? AcknowledgedAt, string State);

public static class NotificationErrors
{
    public const string NotFound = "NOTIFICATION_NOT_FOUND";
    public const string AcknowledgementNotRequired = "NOTIFICATION_ACK_NOT_REQUIRED";
}

public sealed class NotificationService(AmosDbContext db, IRealtimePublisher realtime, IUserDirectory users, ICurrentUser currentUser, IClock clock)
    : INotificationService
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public Task<Guid> NotifyAsync(NotificationDraft draft, CancellationToken ct)
    {
        var n = new Notification
        {
            Category = draft.Category,
            Severity = draft.Severity,
            MessageKey = draft.MessageKey,
            ParametersJson = draft.Parameters is null ? null : JsonSerializer.Serialize(draft.Parameters, Json),
            TournamentId = draft.TournamentId,
            MatchId = draft.MatchId,
            RequiresAcknowledgement = draft.RequiresAcknowledgement,
            CreatedAt = clock.UtcNow,
            CreatedBy = currentUser.UserId,
        };
        db.Set<Notification>().Add(n);
        var recipients = draft.RecipientUserIds.Distinct().ToList();
        foreach (var userId in recipients)
            db.Set<NotificationRecipient>().Add(new NotificationRecipient { NotificationId = n.Id, RecipientUserId = userId });

        if (recipients.Count > 0)
            realtime.Publish("notification.created", new
            {
                id = n.Id, category = n.Category.ToString(), severity = n.Severity.ToString(), messageKey = n.MessageKey,
                parameters = draft.Parameters, matchId = n.MatchId, requiresAcknowledgement = n.RequiresAcknowledgement, createdAt = n.CreatedAt,
            }, recipients.Select(RealtimeGroups.User).ToArray());
        return Task.FromResult(n.Id);
    }

    public Task<IReadOnlyList<Guid>> ObsAccountsAsync(CancellationToken ct) => users.UsersInRoleAsync(Roles.Obs, ct);

    public async Task<PagedResult<NotificationDto>> ListMineAsync(bool unreadOnly, PageQuery page, CancellationToken ct)
    {
        var userId = currentUser.RequireUserId();
        var q = from r in db.Set<NotificationRecipient>().AsNoTracking()
                join n in db.Set<Notification>().AsNoTracking() on r.NotificationId equals n.Id
                where r.RecipientUserId == userId
                select new { r, n };
        if (unreadOnly) q = q.Where(x => x.r.ReadAt == null || (x.n.RequiresAcknowledgement && x.r.AcknowledgedAt == null));
        var total = await q.CountAsync(ct);
        var rows = await q.OrderByDescending(x => x.n.CreatedAt).Skip(page.Skip).Take(page.SafePageSize).ToListAsync(ct);
        return new PagedResult<NotificationDto>(rows.Select(x => ToDto(x.n, x.r)).ToList(), page.SafePage, page.SafePageSize, total);
    }

    public async Task<int> UnreadCountAsync(CancellationToken ct)
    {
        var userId = currentUser.RequireUserId();
        return await db.Set<NotificationRecipient>().CountAsync(r => r.RecipientUserId == userId && r.ReadAt == null, ct);
    }

    public async Task MarkDeliveredAsync(IReadOnlyCollection<Guid> ids, CancellationToken ct)
    {
        var userId = currentUser.RequireUserId();
        var now = clock.UtcNow;
        // Tracked update: delivery state is synchronized between Local Server and Cloud (§41.3).
        var rows = await db.Set<NotificationRecipient>()
            .Where(r => r.RecipientUserId == userId && ids.Contains(r.NotificationId) && r.DeliveredAt == null).ToListAsync(ct);
        foreach (var r in rows) r.DeliveredAt = now;
        if (rows.Count > 0) await db.SaveChangesAsync(ct);
    }

    public async Task MarkReadAsync(Guid id, CancellationToken ct)
    {
        var r = await FindMineAsync(id, ct);
        var now = clock.UtcNow;
        r.DeliveredAt ??= now;
        r.ReadAt ??= now;
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Acknowledgement is not a business edit (§36) and does not replace Override Accept/Reject (§37.2).</summary>
    public async Task AcknowledgeAsync(Guid id, CancellationToken ct)
    {
        var r = await FindMineAsync(id, ct);
        var n = await db.Set<Notification>().FirstAsync(x => x.Id == id, ct);
        if (!n.RequiresAcknowledgement) throw new BusinessRuleException(NotificationErrors.AcknowledgementNotRequired);
        if (r.AcknowledgedAt is not null) return; // idempotent: first device wins, others see the state
        var now = clock.UtcNow;
        r.DeliveredAt ??= now;
        r.ReadAt ??= now;
        r.AcknowledgedAt = now;
        r.AcknowledgedBy = currentUser.UserId;
        r.SessionId = currentUser.SessionId;
        r.DeviceId = currentUser.DeviceId;
        realtime.Publish("notification.acknowledged", new { notificationId = id, userId = r.RecipientUserId, acknowledgedAt = now },
            RealtimeGroups.User(r.RecipientUserId), n.MatchId is { } m ? RealtimeGroups.MatchReferees(m) : RealtimeGroups.Operations);
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Referee view of OBS acknowledgement per account (§37.1). Never blocks operations.</summary>
    public async Task<IReadOnlyList<AcknowledgementStatusDto>> AcknowledgementStatusAsync(Guid? matchId, int take, CancellationToken ct)
    {
        var q = db.Set<Notification>().AsNoTracking().Where(n => n.RequiresAcknowledgement);
        if (matchId is { } m) q = q.Where(n => n.MatchId == m);
        var notifications = await q.OrderByDescending(n => n.CreatedAt).Take(Math.Clamp(take, 1, 200)).ToListAsync(ct);
        var ids = notifications.Select(n => n.Id).ToList();
        var recipients = await (from r in db.Set<NotificationRecipient>().AsNoTracking()
                                join u in db.Set<User>().AsNoTracking() on r.RecipientUserId equals u.Id
                                where ids.Contains(r.NotificationId)
                                select new { r, u.UserName }).ToListAsync(ct);
        return notifications.Select(n =>
        {
            var rs = recipients.Where(x => x.r.NotificationId == n.Id).Select(x => new RecipientStatusDto(x.r.RecipientUserId, x.UserName,
                x.r.DeliveredAt, x.r.ReadAt, x.r.AcknowledgedAt,
                x.r.AcknowledgedAt is not null ? "Acknowledged" : x.r.ReadAt is not null ? "Read" : x.r.DeliveredAt is not null ? "Delivered" : "Pending")).ToList();
            return new AcknowledgementStatusDto(n.Id, n.MessageKey, Parse(n.ParametersJson), n.CreatedAt, rs, rs.All(r => r.AcknowledgedAt is not null));
        }).ToList();
    }

    private async Task<NotificationRecipient> FindMineAsync(Guid id, CancellationToken ct)
    {
        var userId = currentUser.RequireUserId();
        return await db.Set<NotificationRecipient>().FirstOrDefaultAsync(r => r.NotificationId == id && r.RecipientUserId == userId, ct)
               ?? throw new NotFoundException(NotificationErrors.NotFound);
    }

    private static JsonElement? Parse(string? json) => json is null ? null : JsonSerializer.Deserialize<JsonElement>(json);

    private static NotificationDto ToDto(Notification n, NotificationRecipient r) => new(n.Id, n.Category.ToString(), n.Severity.ToString(),
        n.MessageKey, Parse(n.ParametersJson), n.TournamentId, n.MatchId, n.RequiresAcknowledgement, n.CreatedAt, r.DeliveredAt, r.ReadAt, r.AcknowledgedAt);
}

public sealed record DeliveredRequest(IReadOnlyList<Guid> Ids);

[Route("api/notifications")]
public sealed class NotificationsController(NotificationService notifications) : AmosControllerBase
{
    [HttpGet]
    public Task<PagedResult<NotificationDto>> Mine([FromQuery] bool unreadOnly = false, [FromQuery] int page = 1, [FromQuery] int pageSize = 50, CancellationToken ct = default) =>
        notifications.ListMineAsync(unreadOnly, new PageQuery(page, pageSize), ct);

    [HttpGet("unread-count")]
    public async Task<object> UnreadCount(CancellationToken ct) => new { count = await notifications.UnreadCountAsync(ct) };

    [HttpPost("delivered")]
    public async Task<IActionResult> Delivered([FromBody] DeliveredRequest r, CancellationToken ct)
    {
        await notifications.MarkDeliveredAsync(r.Ids, ct);
        return NoContent();
    }

    [HttpPost("{id:guid}/read")]
    public async Task<IActionResult> Read(Guid id, CancellationToken ct)
    {
        await notifications.MarkReadAsync(id, ct);
        return NoContent();
    }

    [HttpPost("{id:guid}/acknowledge")]
    [RequirePermission(Permissions.NotificationsAcknowledge)]
    public async Task<IActionResult> Acknowledge(Guid id, CancellationToken ct)
    {
        await notifications.AcknowledgeAsync(id, ct);
        return NoContent();
    }

    [HttpGet("acknowledgements")]
    [RequirePermission(Permissions.NotificationsMonitor)]
    public Task<IReadOnlyList<AcknowledgementStatusDto>> Acknowledgements([FromQuery] Guid? matchId, [FromQuery] int take = 50, CancellationToken ct = default) =>
        notifications.AcknowledgementStatusAsync(matchId, take, ct);
}

public sealed class NotificationsModule : IModule
{
    public string Name => "Notifications";

    public void Register(IServiceCollection services, IConfiguration configuration)
    {
        services.AddScoped<NotificationService>();
        services.AddScoped<INotificationService>(sp => sp.GetRequiredService<NotificationService>());
    }
}
