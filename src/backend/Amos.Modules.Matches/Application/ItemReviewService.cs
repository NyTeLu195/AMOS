using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Notifications;
using Amos.Modules.Tournaments;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Matches.Application;

public sealed record ReviewMatchDto(PreMatchCardDto Match, int Pending);
public sealed record MatchItemsDto(PreMatchCardDto Match, IReadOnlyList<ItemDto> Items, bool CanReview);
public sealed record ApproveItemRequest(IReadOnlyList<Guid>? AreaIds, string? Reason);
public sealed record ApproveAllRequest(Guid TeamId);
public sealed record SubmittedLineupDto(Guid TeamId, IReadOnlyList<LineupEntry> Lineup, DateTime SubmittedAt, string SubmittedBy);
/// <param name="Enabled">Whether the teams submit a Game 1 lineup for this match (setting LineupDeadline).</param>
public sealed record SubmittedLineupsDto(bool Enabled, IReadOnlyList<SubmittedLineupDto> Lineups);

/// <summary>
/// Staff side of the pre-match submissions (ADR-055): the Referee Lead approves / rejects items per match (approving
/// fewer areas than asked needs a reason); referees see them and the submitted Game 1 lineups.
/// </summary>
public sealed class ItemReviewService(
    AmosDbContext db,
    PreMatchSupport support,
    MatchAccess access,
    ICurrentUser currentUser,
    ITournamentDirectory tournaments,
    INotificationService notifications,
    IClock clock)
{
    /// <summary>Matches not over yet with submitted items (or all of them with <paramref name="includeAll"/>).</summary>
    public async Task<IReadOnlyList<ReviewMatchDto>> MatchesAsync(bool includeAll, CancellationToken ct)
    {
        EnsureCanView();
        var withItems = db.Set<ItemRequest>().Where(i => i.Status != ItemRequestStatus.Draft).Select(i => i.MatchId);
        var q = db.Set<Match>().AsNoTracking().Where(m => m.Status != MatchStatus.Completed && m.Status != MatchStatus.Cancelled);
        if (!includeAll) q = q.Where(m => withItems.Contains(m.Id));
        if (!currentUser.IsLeadOrAdmin())
        {
            var assigned = await tournaments.GetAssignedTournamentIdsAsync(currentUser.RequireUserId(), ct);
            q = q.Where(m => assigned.Contains(m.TournamentId));
        }
        var matches = await q.OrderBy(m => m.ScheduledStartTime == null).ThenBy(m => m.ScheduledStartTime).Take(200).ToListAsync(ct);
        var cards = await support.CardsAsync(matches, null, clock.UtcNow, ct);
        return cards.Select(c => new ReviewMatchDto(c, c.Items?.Pending ?? 0)).ToList();
    }

    public async Task<MatchItemsDto> MatchItemsAsync(Guid matchId, CancellationToken ct)
    {
        EnsureCanView();
        var match = await access.GetMatchAsync(matchId, ct);
        await EnsureTournamentAsync(match, ct);
        var items = await db.Set<ItemRequest>().AsNoTracking().Where(i => i.MatchId == matchId && i.Status != ItemRequestStatus.Draft)
            .OrderBy(i => i.SubmittedAt ?? i.CreatedAt).ToListAsync(ct);
        var card = (await support.CardsAsync([match], null, clock.UtcNow, ct))[0];
        return new MatchItemsDto(card, await support.ItemDtosAsync(items, ct), currentUser.HasPermission(Permissions.ItemsReview));
    }

    public async Task ApproveAsync(Guid itemId, ApproveItemRequest r, CancellationToken ct)
    {
        var (match, item) = await ReviewableAsync(itemId, ct);
        if (!PreMatchRules.CanReview(item.Status)) throw InvalidState(item);
        var requested = PreMatchSupport.AreaIds(item);
        var approved = (r.AreaIds ?? requested).Distinct().ToList();
        if (!PreMatchRules.ValidApproval(requested, approved)) throw new BusinessRuleException(PreMatchErrors.ItemAreaInvalid);
        var partial = approved.Count < requested.Count;
        var reason = partial ? Guard.Reason(r.Reason) : Guard.Optional(r.Reason, "reason", 1000);
        var actor = await support.ActorAsync(ct);
        var now = clock.UtcNow;
        item.Status = ItemRequestStatus.Approved;
        item.ApprovedAreaIdsJson = PreMatchSupport.Json(requested.Where(approved.Contains).ToList());
        Review(item, reason, actor.Name, now);
        List<FieldChange>? changes = null;
        if (partial)
        {
            var names = await AreaNamesAsync(requested, ct);
            changes = [new FieldChange("areas", string.Join(", ", requested.Select(a => names.GetValueOrDefault(a, "?"))),
                string.Join(", ", approved.Select(a => names.GetValueOrDefault(a, "?"))))];
        }
        support.AddHistory(match, item.TeamId, item.Id, partial ? PreMatchActions.PartiallyApproved : PreMatchActions.Approved, actor, now, changes, reason);
        await NotifyTeamAsync(match, item.TeamId, partial ? "notifications.items.partiallyApproved" : "notifications.items.approved", item.Name, reason, ct);
        await support.PublishChangedAsync(match, item.TeamId, "items", ct);
        await db.SaveChangesAsync(ct);
    }

    public async Task RejectAsync(Guid itemId, string? reason, CancellationToken ct)
    {
        var (match, item) = await ReviewableAsync(itemId, ct);
        if (!PreMatchRules.CanReview(item.Status)) throw InvalidState(item);
        var why = Guard.Reason(reason);
        var actor = await support.ActorAsync(ct);
        var now = clock.UtcNow;
        item.Status = ItemRequestStatus.Rejected;
        item.ApprovedAreaIdsJson = null;
        Review(item, why, actor.Name, now);
        support.AddHistory(match, item.TeamId, item.Id, PreMatchActions.Rejected, actor, now, reason: why);
        await NotifyTeamAsync(match, item.TeamId, "notifications.items.rejected", item.Name, why, ct);
        await support.PublishChangedAsync(match, item.TeamId, "items", ct);
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Withdraws an approval (with a reason): the item is pending again and can be approved or rejected anew.</summary>
    public async Task UnapproveAsync(Guid itemId, string? reason, CancellationToken ct)
    {
        var (match, item) = await ReviewableAsync(itemId, ct);
        if (!PreMatchRules.CanUnapprove(item.Status)) throw InvalidState(item);
        var why = Guard.Reason(reason);
        var actor = await support.ActorAsync(ct);
        var now = clock.UtcNow;
        item.Status = ItemRequestStatus.Pending;
        item.ApprovedAreaIdsJson = null;
        Review(item, why, actor.Name, now);
        support.AddHistory(match, item.TeamId, item.Id, PreMatchActions.Unapproved, actor, now, reason: why);
        await NotifyTeamAsync(match, item.TeamId, "notifications.items.unapproved", item.Name, why, ct);
        await support.PublishChangedAsync(match, item.TeamId, "items", ct);
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Approves every pending item of a team in this match for all the areas asked.</summary>
    public async Task ApproveAllAsync(Guid matchId, Guid teamId, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(matchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.ItemsReview, ct);
        var items = await db.Set<ItemRequest>().Where(i => i.MatchId == matchId && i.TeamId == teamId && i.Status == ItemRequestStatus.Pending).ToListAsync(ct);
        if (items.Count == 0) return;
        var actor = await support.ActorAsync(ct);
        var now = clock.UtcNow;
        foreach (var item in items)
        {
            item.Status = ItemRequestStatus.Approved;
            item.ApprovedAreaIdsJson = item.AreaIdsJson;
            Review(item, null, actor.Name, now);
            support.AddHistory(match, teamId, item.Id, PreMatchActions.Approved, actor, now);
        }
        await NotifyTeamAsync(match, teamId, "notifications.items.approvedAll", null, null, ct, items.Count);
        await support.PublishChangedAsync(match, teamId, "items", ct);
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Game 1 lineups the teams submitted (referee Prepare form starts from them).</summary>
    public async Task<SubmittedLineupsDto> SubmittedLineupsAsync(Guid matchId, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(matchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesOperate, ct);
        var rows = await db.Set<TeamLineupSubmission>().AsNoTracking().Where(s => s.MatchId == matchId).ToListAsync(ct);
        var enabled = (await support.SettingsAsync(match, ct)).LineupDeadlineRule.Enabled;
        return new SubmittedLineupsDto(enabled, rows.Select(s => new SubmittedLineupDto(s.TeamId, TeamPortalService.Lineup(s), s.SubmittedAt, s.SubmittedByName)).ToList());
    }

    // ------------------------------------------------------------------ helpers

    private void EnsureCanView()
    {
        if (!currentUser.HasPermission(Permissions.ItemsReview) && !currentUser.HasPermission(Permissions.MatchesOperate)) throw new ForbiddenException();
    }

    private async Task EnsureTournamentAsync(Match match, CancellationToken ct)
    {
        if (currentUser.IsLeadOrAdmin()) return;
        if (!await tournaments.IsRefereeAssignedAsync(currentUser.RequireUserId(), match.TournamentId, ct)) throw new ForbiddenException(MatchErrors.RefereeNotAssigned);
    }

    private async Task<(Match Match, ItemRequest Item)> ReviewableAsync(Guid itemId, CancellationToken ct)
    {
        var item = await db.Set<ItemRequest>().FirstOrDefaultAsync(i => i.Id == itemId, ct) ?? throw new NotFoundException(PreMatchErrors.ItemNotFound);
        var match = await access.GetMatchAsync(item.MatchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.ItemsReview, ct);
        if (match.Status is MatchStatus.Completed or MatchStatus.Cancelled) throw new BusinessRuleException(MatchErrors.InvalidState, new Dictionary<string, object?> { ["status"] = match.Status.ToString() });
        return (match, item);
    }

    private void Review(ItemRequest item, string? note, string reviewer, DateTime now)
    {
        item.ReviewNote = note;
        item.ReviewedBy = currentUser.UserId;
        item.ReviewedByName = reviewer;
        item.ReviewedAt = now;
    }

    private static BusinessRuleException InvalidState(ItemRequest item) =>
        new(PreMatchErrors.ItemInvalidState, new Dictionary<string, object?> { ["status"] = item.Status.ToString() });

    private async Task<Dictionary<Guid, string>> AreaNamesAsync(IReadOnlyCollection<Guid> ids, CancellationToken ct) =>
        await db.Set<Tournaments.Domain.VenueArea>().AsNoTracking().Where(a => ids.Contains(a.Id)).ToDictionaryAsync(a => a.Id, a => Tournaments.VenueNames.Label(a.Name, a.NameEn), ct);

    private async Task NotifyTeamAsync(Match match, Guid teamId, string key, string? item, string? reason, CancellationToken ct, int count = 1)
    {
        var team = await tournaments.GetTeamAsync(teamId, ct);
        if (team?.AccountUserId is not { } account) return;
        await notifications.NotifyAsync(new NotificationDraft(NotificationCategory.ItemRequest,
            key.EndsWith("rejected") || key.EndsWith("unapproved") ? NotificationSeverity.Important : NotificationSeverity.Info, key,
            new { matchCode = match.Code, item, reason, count }, [account], match.TournamentId, match.Id), ct);
    }
}
