using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Files;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Identity.Application;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Notifications;
using Amos.Modules.Tournaments;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Matches.Application;

public sealed record TeamPortalOverviewDto(Guid TeamId, string TeamName, string? TeamLogo, Guid? CurrentMatchId, bool RoomAllowed,
    IReadOnlyList<PreMatchCardDto> Upcoming, IReadOnlyList<PreMatchCardDto> Past);

public sealed record TeamPortalMatchDto(PreMatchCardDto Match, Guid TeamId, IReadOnlyList<RosterPlayerDto> Roster,
    IReadOnlyList<LineupEntry>? SubmittedLineup, IReadOnlyList<LineupEntry>? PreparedLineup, IReadOnlyList<HistoryDto> LineupHistory,
    IReadOnlyList<ItemDto> Items);

public sealed record LineupSubmissionRequest(IReadOnlyList<LineupEntry> Lineup);
public sealed record ItemRequestBody(string Name, int Quantity, string? Note, IReadOnlyList<string>? Images, IReadOnlyList<Guid>? AreaIds, bool Submit);
public sealed record ItemIdsRequest(IReadOnlyList<Guid> ItemIds);
public sealed record CopyItemsRequest(Guid SourceMatchId, IReadOnlyList<Guid> ItemIds);
public sealed record DroppedAreasDto(string Item, IReadOnlyList<string> Areas);
public sealed record CopyItemsResultDto(int Copied, IReadOnlyList<string> Skipped, IReadOnlyList<DroppedAreasDto> DroppedAreas);
public sealed record CopySourceDto(Guid MatchId, string Code, DateTime? ScheduledStartTime, string OpponentName, string? VenueName, string? VenueNameEn, IReadOnlyList<ItemDto> Items);

/// <summary>
/// The team's own pages on the web (ADR-055): schedule, Game 1 lineup submission and item requests. Works without an
/// active match (teams prepare days before), unlike the match room.
/// </summary>
public sealed class TeamPortalService(
    AmosDbContext db,
    PreMatchSupport support,
    MatchAccess access,
    ITournamentDirectory tournaments,
    IParticipantSuspensionChecker suspensions,
    MatchVenueResolver venues,
    IFileStore files,
    IUserDirectory users,
    INotificationService notifications,
    ICurrentUser currentUser,
    IClock clock)
{
    private static readonly MatchStatus[] Open =
        [MatchStatus.Scheduled, MatchStatus.Postponed, MatchStatus.Preparing, MatchStatus.WaitingForTeams, MatchStatus.InProgress, MatchStatus.PendingFinalization];

    public async Task<TeamPortalOverviewDto> OverviewAsync(CancellationToken ct)
    {
        var team = await support.RequireTeamAsync(ct);
        var now = clock.UtcNow;
        var mine = db.Set<Match>().AsNoTracking().Where(m => m.TeamAId == team.Id || m.TeamBId == team.Id);
        var upcoming = await mine.Where(m => Open.Contains(m.Status)).OrderBy(m => m.ScheduledStartTime == null).ThenBy(m => m.ScheduledStartTime).ToListAsync(ct);
        var past = await mine.Where(m => m.Status == MatchStatus.Completed).OrderByDescending(m => m.ActualEndTime ?? m.ScheduledStartTime).Take(20).ToListAsync(ct);
        var current = upcoming.FirstOrDefault(m => m.IsActive);
        var roomAllowed = current is null || await access.TeamRoomAllowedAsync(current, ct);
        return new TeamPortalOverviewDto(team.Id, team.ShortName, team.LogoPath, current?.Id, roomAllowed,
            await support.CardsAsync(upcoming, team.Id, now, ct), await support.CardsAsync(past, team.Id, now, ct));
    }

    public async Task<TeamPortalMatchDto> MatchAsync(Guid matchId, CancellationToken ct)
    {
        var team = await support.RequireTeamAsync(ct);
        var match = await support.RequireTeamMatchAsync(matchId, team.Id, ct);
        var now = clock.UtcNow;
        var card = (await support.CardsAsync([match], team.Id, now, ct))[0];
        var roster = await tournaments.GetActiveRosterAsync(match.SeasonId, team.Id, ct);
        var suspended = await suspensions.GetSuspendedPlayerIdsAsync(match.SeasonId, roster.Select(r => r.PlayerId).ToList(), now, ct);
        var submission = await db.Set<TeamLineupSubmission>().AsNoTracking().FirstOrDefaultAsync(s => s.MatchId == match.Id && s.TeamId == team.Id, ct);
        List<LineupEntry>? prepared = null;
        if (match.Status != MatchStatus.Scheduled && match.Status != MatchStatus.Postponed
            && await db.Set<Game>().AsNoTracking().FirstOrDefaultAsync(g => g.MatchId == match.Id && g.GameNumber == 1, ct) is { } game1)
            prepared = await access.GameLineupAsync(game1.Id, team.Id, ct);
        var items = await db.Set<ItemRequest>().AsNoTracking().Where(i => i.MatchId == match.Id && i.TeamId == team.Id)
            .OrderBy(i => i.CreatedAt).ToListAsync(ct);
        return new TeamPortalMatchDto(card, team.Id,
            roster.Select(r => new RosterPlayerDto(r.PlayerId, r.InGameName, r.FullName, r.IsEligible, suspended.Contains(r.PlayerId),
                r.MemberType?.ToString(), r.PrimaryPosition?.ToString())).ToList(),
            submission is null ? null : Lineup(submission), prepared?.Count > 0 ? prepared : null,
            await support.HistoryAsync(match.Id, team.Id, lineupOnly: true, ct), await support.ItemDtosAsync(items, ct));
    }

    // ------------------------------------------------------------------ Game 1 lineup

    public async Task SubmitLineupAsync(Guid matchId, LineupSubmissionRequest r, CancellationToken ct)
    {
        var team = await support.RequireTeamAsync(ct);
        var match = await support.RequireTeamMatchAsync(matchId, team.Id, ct);
        var now = clock.UtcNow;
        var window = PreMatchSupport.LineupWindow(await support.SettingsAsync(match, ct), match, now);
        if (!window.Enabled) throw new BusinessRuleException(PreMatchErrors.LineupDisabled);
        if (!window.Open) throw new BusinessRuleException(PreMatchErrors.LineupClosed, new Dictionary<string, object?> { ["reason"] = window.Closed });
        var lineup = (r.Lineup ?? []).OrderBy(e => e.Position).ToList();
        var names = await access.ValidateLineupAsync(match, team.Id, lineup, suspensions, now, ct);

        var existing = await db.Set<TeamLineupSubmission>().FirstOrDefaultAsync(s => s.MatchId == match.Id && s.TeamId == team.Id, ct);
        var before = existing is null ? [] : Lineup(existing);
        if (existing is not null && LineupRules.SameLineup(before, lineup)) return;
        var changes = LineupChanges(before, lineup, names);
        var actor = await support.ActorAsync(ct);
        if (existing is null)
            db.Set<TeamLineupSubmission>().Add(existing = new TeamLineupSubmission { MatchId = match.Id, TeamId = team.Id });
        existing.LineupJson = PreMatchSupport.Json(lineup);
        existing.SubmittedBy = currentUser.UserId;
        existing.SubmittedByName = actor.Name;
        existing.SubmittedAt = now;
        support.AddHistory(match, team.Id, null, before.Count == 0 ? PreMatchActions.LineupSubmitted : PreMatchActions.LineupUpdated, actor, now, changes);
        await support.PublishChangedAsync(match, team.Id, "lineup", ct);
        await db.SaveChangesAsync(ct);
    }

    public static List<LineupEntry> Lineup(TeamLineupSubmission s) =>
        System.Text.Json.JsonSerializer.Deserialize<List<LineupEntry>>(s.LineupJson, MatchAccess.Json) ?? [];

    public static List<FieldChange> LineupChanges(IReadOnlyList<LineupEntry> before, IReadOnlyList<LineupEntry> after, IReadOnlyDictionary<Guid, string> names)
    {
        var changes = new List<FieldChange>();
        foreach (var position in after.Select(e => e.Position).Union(before.Select(e => e.Position)).Distinct().OrderBy(p => p))
        {
            var o = before.FirstOrDefault(e => e.Position == position)?.PlayerId;
            var n = after.FirstOrDefault(e => e.Position == position)?.PlayerId;
            if (o == n) continue;
            changes.Add(new FieldChange(position.ToString(), o is { } oid ? names.GetValueOrDefault(oid, "?") : null, n is { } nid ? names.GetValueOrDefault(nid, "?") : null));
        }
        return changes;
    }

    // ------------------------------------------------------------------ items (team side)

    public async Task<ItemDto> CreateItemAsync(Guid matchId, ItemRequestBody r, CancellationToken ct)
    {
        var (team, match, now) = await OpenItemsAsync(matchId, ct);
        var venue = await venues.ResolveAsync(match, ct) ?? throw new BusinessRuleException(PreMatchErrors.VenueNotSet);
        var actor = await support.ActorAsync(ct);
        var item = new ItemRequest { MatchId = match.Id, TeamId = team.Id, CreatedBy = currentUser.UserId, CreatedByName = actor.Name };
        Apply(item, r, venue);
        db.Set<ItemRequest>().Add(item);
        support.AddHistory(match, team.Id, item.Id, PreMatchActions.Created, actor, now);
        if (r.Submit) Submit(match, item, venue, actor, now);
        await support.PublishChangedAsync(match, team.Id, "items", ct);
        if (r.Submit) await NotifyReviewersAsync(match, team, 1, ct);
        await db.SaveChangesAsync(ct);
        return (await support.ItemDtosAsync([item], ct))[0];
    }

    public async Task<ItemDto> UpdateItemAsync(Guid itemId, ItemRequestBody r, CancellationToken ct)
    {
        var (team, item) = await TeamItemAsync(itemId, ct);
        var (_, match, now) = await OpenItemsAsync(item.MatchId, ct);
        if (!PreMatchRules.TeamCanEdit(item.Status)) throw new BusinessRuleException(PreMatchErrors.ItemInvalidState, new Dictionary<string, object?> { ["status"] = item.Status.ToString() });
        var venue = await venues.ResolveAsync(match, ct) ?? throw new BusinessRuleException(PreMatchErrors.VenueNotSet);
        var actor = await support.ActorAsync(ct);
        var changes = await ChangesAsync(item, r, ct);
        Apply(item, r, venue);
        if (changes.Count > 0) support.AddHistory(match, team.Id, item.Id, PreMatchActions.Updated, actor, now, changes);
        if (r.Submit) Submit(match, item, venue, actor, now);
        else if (item.Status == ItemRequestStatus.Rejected) item.Status = ItemRequestStatus.Draft;
        await support.PublishChangedAsync(match, team.Id, "items", ct);
        if (r.Submit) await NotifyReviewersAsync(match, team, 1, ct);
        await db.SaveChangesAsync(ct);
        return (await support.ItemDtosAsync([item], ct))[0];
    }

    public async Task SubmitItemsAsync(Guid matchId, ItemIdsRequest r, CancellationToken ct)
    {
        var (team, match, now) = await OpenItemsAsync(matchId, ct);
        var ids = (r.ItemIds ?? []).Distinct().ToList();
        if (ids.Count == 0) throw new ValidationException(ErrorCodes.FieldRequired, new Dictionary<string, object?> { ["field"] = "itemIds" });
        var items = await db.Set<ItemRequest>().Where(i => ids.Contains(i.Id) && i.MatchId == match.Id && i.TeamId == team.Id).ToListAsync(ct);
        if (items.Count != ids.Count) throw new NotFoundException(PreMatchErrors.ItemNotFound);
        var venue = await venues.ResolveAsync(match, ct) ?? throw new BusinessRuleException(PreMatchErrors.VenueNotSet);
        var actor = await support.ActorAsync(ct);
        foreach (var item in items) Submit(match, item, venue, actor, now);
        await support.PublishChangedAsync(match, team.Id, "items", ct);
        await NotifyReviewersAsync(match, team, items.Count, ct);
        await db.SaveChangesAsync(ct);
    }

    /// <summary>A submitted or rejected item the team will not bring. Allowed after the deadline (until the match is over).</summary>
    public async Task CancelItemAsync(Guid itemId, string? reason, CancellationToken ct)
    {
        var (team, item) = await TeamItemAsync(itemId, ct);
        var match = await access.GetMatchAsync(item.MatchId, ct);
        if (match.Status is MatchStatus.Completed or MatchStatus.Cancelled) throw new BusinessRuleException(PreMatchErrors.ItemsClosed, new Dictionary<string, object?> { ["reason"] = "match" });
        if (!PreMatchRules.TeamCanCancel(item.Status)) throw new BusinessRuleException(PreMatchErrors.ItemInvalidState, new Dictionary<string, object?> { ["status"] = item.Status.ToString() });
        item.Status = ItemRequestStatus.Cancelled;
        support.AddHistory(match, team.Id, item.Id, PreMatchActions.Cancelled, await support.ActorAsync(ct), clock.UtcNow, reason: Guard.Optional(reason, "reason", 1000));
        await support.PublishChangedAsync(match, team.Id, "items", ct);
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Drafts were never seen by the referees: deleting one removes it with its history.</summary>
    public async Task DeleteDraftAsync(Guid itemId, CancellationToken ct)
    {
        var (team, item) = await TeamItemAsync(itemId, ct);
        if (!PreMatchRules.TeamCanDelete(item.Status)) throw new BusinessRuleException(PreMatchErrors.ItemInvalidState, new Dictionary<string, object?> { ["status"] = item.Status.ToString() });
        var match = await access.GetMatchAsync(item.MatchId, ct);
        db.Set<PreMatchHistory>().RemoveRange(await db.Set<PreMatchHistory>().Where(h => h.ItemId == item.Id).ToListAsync(ct));
        db.Set<ItemRequest>().Remove(item);
        await support.PublishChangedAsync(match, team.Id, "items", ct);
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Earlier matches of the team with items to copy (most recent first).</summary>
    public async Task<IReadOnlyList<CopySourceDto>> CopySourcesAsync(Guid matchId, CancellationToken ct)
    {
        var team = await support.RequireTeamAsync(ct);
        await support.RequireTeamMatchAsync(matchId, team.Id, ct);
        var sourceIds = await db.Set<ItemRequest>().AsNoTracking()
            .Where(i => i.TeamId == team.Id && i.MatchId != matchId && i.Status != ItemRequestStatus.Cancelled)
            .Select(i => i.MatchId).Distinct().ToListAsync(ct);
        var matches = await db.Set<Match>().AsNoTracking().Where(m => sourceIds.Contains(m.Id))
            .OrderByDescending(m => m.ScheduledStartTime).Take(10).ToListAsync(ct);
        var venueOf = await venues.ResolveAsync(matches, ct);
        var teams = await tournaments.GetTeamsAsync(matches.Select(m => MatchAccess.Opponent(m, team.Id)).Distinct().ToList(), ct);
        var items = await db.Set<ItemRequest>().AsNoTracking()
            .Where(i => i.TeamId == team.Id && sourceIds.Contains(i.MatchId) && i.Status != ItemRequestStatus.Cancelled).OrderBy(i => i.CreatedAt).ToListAsync(ct);
        var dtos = await support.ItemDtosAsync(items, ct);
        return matches.Select(m => new CopySourceDto(m.Id, m.Code, m.ScheduledStartTime,
            teams.GetValueOrDefault(MatchAccess.Opponent(m, team.Id))?.ShortName ?? "?", venueOf.GetValueOrDefault(m.Id)?.Name, venueOf.GetValueOrDefault(m.Id)?.NameEn,
            dtos.Where(d => d.MatchId == m.Id).Select(d => d with { History = [] }).ToList())).ToList();
    }

    /// <summary>
    /// Copies items of an earlier match as drafts. Areas are matched by name with the areas of this match's venue; the
    /// ones that do not exist here are dropped and reported. Items already present here (same name) are skipped.
    /// </summary>
    public async Task<CopyItemsResultDto> CopyItemsAsync(Guid matchId, CopyItemsRequest r, CancellationToken ct)
    {
        var (team, match, now) = await OpenItemsAsync(matchId, ct);
        if (r.SourceMatchId == match.Id) throw new BusinessRuleException(PreMatchErrors.ItemInvalidState);
        await support.RequireTeamMatchAsync(r.SourceMatchId, team.Id, ct);
        var venue = await venues.ResolveAsync(match, ct) ?? throw new BusinessRuleException(PreMatchErrors.VenueNotSet);
        var ids = (r.ItemIds ?? []).Distinct().ToList();
        var sources = await db.Set<ItemRequest>().AsNoTracking()
            .Where(i => ids.Contains(i.Id) && i.MatchId == r.SourceMatchId && i.TeamId == team.Id && i.Status != ItemRequestStatus.Cancelled)
            .OrderBy(i => i.CreatedAt).ToListAsync(ct);
        if (sources.Count != ids.Count) throw new NotFoundException(PreMatchErrors.ItemNotFound);
        var present = await db.Set<ItemRequest>().AsNoTracking()
            .Where(i => i.MatchId == match.Id && i.TeamId == team.Id && i.Status != ItemRequestStatus.Cancelled).Select(i => i.Name).ToListAsync(ct);
        var sourceAreaIds = sources.SelectMany(PreMatchSupport.AreaIds).Distinct().ToList();
        var sourceAreas = await db.Set<Tournaments.Domain.VenueArea>().AsNoTracking().Where(a => sourceAreaIds.Contains(a.Id)).ToListAsync(ct);
        var sourceCode = (await access.GetMatchAsync(r.SourceMatchId, ct)).Code;
        var targetAreas = venue.Areas.Where(a => a.IsActive).ToList();
        var actor = await support.ActorAsync(ct);
        var skipped = new List<string>();
        var dropped = new List<DroppedAreasDto>();
        var copied = 0;
        foreach (var s in sources)
        {
            if (present.Any(n => string.Equals(n, s.Name, StringComparison.OrdinalIgnoreCase))) { skipped.Add(s.Name); continue; }
            // Same area = same Vietnamese or same English name (venues may name an area differently in one language).
            var areasOfItem = PreMatchSupport.AreaIds(s).Select(id => sourceAreas.FirstOrDefault(a => a.Id == id)).Where(a => a is not null).Select(a => a!).ToList();
            var mapped = areasOfItem.Select(src => targetAreas.FirstOrDefault(a => Tournaments.VenueNames.Same(a.Name, src.Name))
                ?? targetAreas.FirstOrDefault(a => Tournaments.VenueNames.Same(a.NameEn, src.NameEn))).ToList();
            var missing = areasOfItem.Where((_, i) => mapped[i] is null).Select(a => Tournaments.VenueNames.Label(a.Name, a.NameEn)).ToList();
            if (missing.Count > 0) dropped.Add(new DroppedAreasDto(s.Name, missing));
            var item = new ItemRequest
            {
                MatchId = match.Id, TeamId = team.Id, Name = s.Name, Quantity = s.Quantity, Note = s.Note, ImagesJson = s.ImagesJson,
                AreaIdsJson = PreMatchSupport.Json(mapped.Where(a => a is not null).Select(a => a!.Id).Distinct().ToList()),
                CopiedFromItemId = s.Id, CreatedBy = currentUser.UserId, CreatedByName = actor.Name,
            };
            db.Set<ItemRequest>().Add(item);
            support.AddHistory(match, team.Id, item.Id, PreMatchActions.Copied, actor, now, [new FieldChange("source", null, sourceCode)]);
            present.Add(s.Name);
            copied++;
        }
        await support.PublishChangedAsync(match, team.Id, "items", ct);
        await db.SaveChangesAsync(ct);
        return new CopyItemsResultDto(copied, skipped, dropped);
    }

    /// <summary>Item photo, before it is attached to an item (content-addressed, images only).</summary>
    public async Task<string> UploadImageAsync(Stream content, CancellationToken ct)
    {
        await support.RequireTeamAsync(ct);
        var saved = await files.SaveAsync(ItemImages.Category, content, LocalFileStore.Images, ItemImages.MaxBytes, ct);
        return saved.RelativePath;
    }

    /// <summary>
    /// An item photo: for staff who see items (Referee Lead, referees) when an item references it, for a team only when
    /// one of its own items does, or when no item references it yet (the photo it just uploaded in the item form: the path is
    /// the SHA-256 of the content, so only someone holding the bytes can name it). Staff: unreferenced uploads for the
    /// Referee Lead / Admin only.
    /// </summary>
    public async Task<(Stream Stream, string ContentType)> OpenImageAsync(string path, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(path) || !path.StartsWith(ItemImages.Category + "/", StringComparison.Ordinal)) throw new NotFoundException(FileErrors.FileNotFound);
        var quoted = "\"" + path + "\"";
        var owners = await db.Set<ItemRequest>().AsNoTracking().Where(i => i.ImagesJson.Contains(quoted)).Select(i => i.TeamId).Distinct().ToListAsync(ct);
        bool allowed;
        if (currentUser.HasPermission(Permissions.ItemsReview) || currentUser.HasPermission(Permissions.MatchesOperate))
            allowed = owners.Count > 0 || currentUser.IsLeadOrAdmin();
        else
        {
            var team = await support.RequireTeamAsync(ct);
            allowed = owners.Count == 0 || owners.Contains(team.Id);
        }
        if (!allowed || files.Open(path) is not { } file) throw new NotFoundException(FileErrors.FileNotFound);
        return file;
    }

    // ------------------------------------------------------------------ helpers

    private async Task<(TeamInfo Team, Match Match, DateTime Now)> OpenItemsAsync(Guid matchId, CancellationToken ct)
    {
        var team = await support.RequireTeamAsync(ct);
        var match = await support.RequireTeamMatchAsync(matchId, team.Id, ct);
        var now = clock.UtcNow;
        var window = PreMatchSupport.ItemWindow(await support.SettingsAsync(match, ct), match, now);
        if (!window.Enabled) throw new BusinessRuleException(PreMatchErrors.ItemsDisabled);
        if (!window.Open) throw new BusinessRuleException(PreMatchErrors.ItemsClosed, new Dictionary<string, object?> { ["reason"] = window.Closed });
        return (team, match, now);
    }

    private async Task<(TeamInfo Team, ItemRequest Item)> TeamItemAsync(Guid itemId, CancellationToken ct)
    {
        var team = await support.RequireTeamAsync(ct);
        var item = await db.Set<ItemRequest>().FirstOrDefaultAsync(i => i.Id == itemId, ct);
        if (item is null || item.TeamId != team.Id) throw new NotFoundException(PreMatchErrors.ItemNotFound);
        return (team, item);
    }

    /// <summary>Content of a draft may be incomplete; completeness is checked when it is submitted.</summary>
    private void Apply(ItemRequest item, ItemRequestBody r, Tournaments.VenueInfo venue)
    {
        item.Name = Guard.NotBlank(r.Name, "name", 200);
        if (r.Quantity is < 1 or > PreMatchRules.MaxQuantity) throw new ValidationException(PreMatchErrors.ItemQuantityInvalid);
        item.Quantity = r.Quantity;
        item.Note = Guard.Optional(r.Note, "note", 1000);
        var images = (r.Images ?? []).Distinct().ToList();
        if (images.Count > PreMatchRules.MaxImages) throw new ValidationException(PreMatchErrors.ItemTooManyImages, new Dictionary<string, object?> { ["max"] = PreMatchRules.MaxImages });
        foreach (var path in images)
        {
            if (!path.StartsWith(ItemImages.Category + "/", StringComparison.Ordinal) || files.Open(path) is not { } f) throw new NotFoundException(FileErrors.FileNotFound);
            f.Stream.Dispose();
        }
        item.ImagesJson = PreMatchSupport.Json(images);
        var areaIds = (r.AreaIds ?? []).Distinct().ToList();
        var current = PreMatchSupport.AreaIds(item);
        // An area deactivated after it was chosen may stay; new choices must be active areas of this venue.
        if (areaIds.Any(id => venue.Areas.FirstOrDefault(a => a.Id == id) is not { } a || (!a.IsActive && !current.Contains(id))))
            throw new BusinessRuleException(PreMatchErrors.ItemAreaInvalid);
        item.AreaIdsJson = PreMatchSupport.Json(venue.Areas.Where(a => areaIds.Contains(a.Id)).Select(a => a.Id).ToList());
    }

    private void Submit(Match match, ItemRequest item, Tournaments.VenueInfo venue, (string Name, string? Role) actor, DateTime now)
    {
        if (!PreMatchRules.TeamCanSubmit(item.Status)) throw new BusinessRuleException(PreMatchErrors.ItemInvalidState, new Dictionary<string, object?> { ["status"] = item.Status.ToString(), ["item"] = item.Name });
        if (PreMatchSupport.Images(item).Count == 0) throw new BusinessRuleException(PreMatchErrors.ItemImagesRequired, new Dictionary<string, object?> { ["item"] = item.Name });
        var areas = PreMatchSupport.AreaIds(item);
        if (areas.Count == 0) throw new BusinessRuleException(PreMatchErrors.ItemAreasRequired, new Dictionary<string, object?> { ["item"] = item.Name });
        if (areas.Any(id => venue.Areas.All(a => a.Id != id))) throw new BusinessRuleException(PreMatchErrors.ItemAreaInvalid, new Dictionary<string, object?> { ["item"] = item.Name });
        var resubmit = item.Status == ItemRequestStatus.Rejected || item.ReviewedAt is not null;
        item.Status = ItemRequestStatus.Pending;
        item.SubmittedAt = now;
        item.ApprovedAreaIdsJson = null;
        support.AddHistory(match, item.TeamId, item.Id, resubmit ? PreMatchActions.Resubmitted : PreMatchActions.Submitted, actor, now);
    }

    private async Task<List<FieldChange>> ChangesAsync(ItemRequest item, ItemRequestBody r, CancellationToken ct)
    {
        var changes = new List<FieldChange>();
        var name = r.Name?.Trim();
        if (name != item.Name) changes.Add(new FieldChange("name", item.Name, name));
        if (r.Quantity != item.Quantity) changes.Add(new FieldChange("quantity", item.Quantity.ToString(), r.Quantity.ToString()));
        var note = string.IsNullOrWhiteSpace(r.Note) ? null : r.Note.Trim();
        if (note != item.Note) changes.Add(new FieldChange("note", item.Note, note));
        var oldImages = PreMatchSupport.Images(item);
        var newImages = (r.Images ?? []).Distinct().ToList();
        if (!oldImages.ToHashSet().SetEquals(newImages))
            changes.Add(new FieldChange("images", oldImages.Count.ToString(), newImages.Count.ToString()));
        var oldAreas = PreMatchSupport.AreaIds(item);
        var newAreas = (r.AreaIds ?? []).Distinct().ToList();
        if (oldAreas.Count != newAreas.Count || oldAreas.Except(newAreas).Any())
        {
            var all = oldAreas.Concat(newAreas).Distinct().ToList();
            var names = await db.Set<Tournaments.Domain.VenueArea>().AsNoTracking().Where(a => all.Contains(a.Id)).ToDictionaryAsync(a => a.Id, a => Tournaments.VenueNames.Label(a.Name, a.NameEn), ct);
            string Join(IEnumerable<Guid> ids) => string.Join(", ", ids.Select(id => names.GetValueOrDefault(id, "?")));
            changes.Add(new FieldChange("areas", Join(oldAreas), Join(newAreas)));
        }
        return changes;
    }

    private async Task NotifyReviewersAsync(Match match, TeamInfo team, int count, CancellationToken ct)
    {
        var reviewers = (await users.UsersInRoleAsync(Roles.RefereeLead, ct)).Concat(await users.UsersInRoleAsync(Roles.Admin, ct)).Distinct().ToList();
        if (reviewers.Count == 0) return;
        await notifications.NotifyAsync(new NotificationDraft(NotificationCategory.ItemRequest, NotificationSeverity.Info, "notifications.items.submitted",
            new { matchCode = match.Code, teamName = team.ShortName, count }, reviewers, match.TournamentId, match.Id), ct);
    }
}

public static class ItemImages
{
    public const string Category = "items";
    public const long MaxBytes = 5 * 1024 * 1024;
}
