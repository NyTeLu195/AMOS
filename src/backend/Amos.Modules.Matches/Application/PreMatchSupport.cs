using System.Text.Json;
using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Realtime;
using Amos.BuildingBlocks.Security;
using Amos.Modules.Identity.Application;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Tournaments;
using Amos.Modules.Tournaments.Domain;
using Amos.Modules.Tournaments.Settings;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Matches.Application;

// ---------------------------------------------------------------------- DTOs (ADR-055)

public sealed record WindowDto(string Mode, bool Enabled, DateTime? Deadline, bool Open, string? Closed)
{
    public static WindowDto From(SubmissionWindow w) => new(w.Mode, w.Enabled, w.DeadlineUtc, w.Open, w.Closed);
}

public sealed record AreaRefDto(Guid Id, string Name, string? NameEn, string? Note, bool IsActive)
{
    public static AreaRefDto From(VenueAreaInfo a) => new(a.Id, a.Name, a.NameEn, a.Note, a.IsActive);
}
public sealed record VenueRefDto(Guid Id, string Code, string Name, string? NameEn, string? Address, string? Note, IReadOnlyList<AreaRefDto> Areas);
public sealed record LineupStatusDto(bool Submitted, DateTime? SubmittedAt, string? SubmittedBy);
public sealed record ItemCountsDto(int Draft, int Pending, int Approved, int Rejected, int Cancelled);

public sealed record PreMatchCardDto(
    Guid Id, string Code, string Status, DateTime? ScheduledStartTime, int BestOf, string? StageName, string? GroupName, int? Round,
    Guid TeamAId, string TeamAName, string? TeamALogo, Guid TeamBId, string TeamBName, string? TeamBLogo,
    int TeamAScore, int TeamBScore, Guid? WinnerTeamId, VenueRefDto? Venue,
    WindowDto LineupWindow, WindowDto ItemWindow, LineupStatusDto? Lineup, ItemCountsDto? Items);

public sealed record HistoryDto(string Action, DateTime At, string ActorName, string? ActorRole, IReadOnlyList<FieldChange>? Changes, string? Reason);

public sealed record ItemDto(
    Guid Id, Guid MatchId, Guid TeamId, string Name, int Quantity, string? Note, string Status, IReadOnlyList<string> Images,
    IReadOnlyList<AreaRefDto> Areas, IReadOnlyList<Guid>? ApprovedAreaIds, string? ReviewNote, string? ReviewedByName, DateTime? ReviewedAt,
    DateTime? SubmittedAt, string CreatedByName, DateTime CreatedAt, DateTime UpdatedAt, Guid? CopiedFromItemId, IReadOnlyList<HistoryDto> History);

public sealed record RosterPlayerDto(Guid PlayerId, string InGameName, string FullName, bool IsEligible, bool IsSuspended, string? MemberType, string? PrimaryPosition);

/// <summary>
/// Shared plumbing of the pre-match submissions (ADR-055): effective settings of not-yet-prepared matches, the team of the
/// current account, history entries, DTOs and change notifications.
/// </summary>
public sealed class PreMatchSupport(
    AmosDbContext db,
    ICurrentUser currentUser,
    ITournamentDirectory tournaments,
    IMatchSettingsResolver settingsResolver,
    IUserDirectory users,
    IRealtimePublisher realtime,
    IAuditLogger audit,
    MatchVenueResolver venues,
    Notifications.INotificationService notifications)
{
    public const string ChangedEvent = "prematch.changed";

    /// <summary>Snapshot once prepared, otherwise Match &gt; Stage &gt; Season &gt; System Default as configured now.</summary>
    public async Task<MatchSettings> SettingsAsync(Match match, CancellationToken ct, Dictionary<(Guid, Guid?, string?), MatchSettings>? cache = null)
    {
        if (match.SettingsSnapshotJson is not null) return MatchAccess.Settings(match);
        var key = (match.SeasonId, match.StageId, match.SettingsOverrideJson);
        if (cache is not null && cache.TryGetValue(key, out var cached)) return Apply(cached);
        var resolved = await settingsResolver.ResolveAsync(match.SeasonId, match.StageId, SettingsJson.Deserialize<SettingsOverride>(match.SettingsOverrideJson), ct);
        if (cache is not null) cache[key] = resolved;
        return Apply(resolved);
        MatchSettings Apply(MatchSettings s) => match.BestOfOverride is { } bo ? s with { BestOf = bo } : s;
    }

    public static SubmissionWindow LineupWindow(MatchSettings s, Match m, DateTime now) =>
        PreMatchRules.LineupWindow(s.LineupDeadlineRule, s.EventZone, m.Status, m.ScheduledStartTime, now);

    public static SubmissionWindow ItemWindow(MatchSettings s, Match m, DateTime now) =>
        PreMatchRules.ItemWindow(s.ItemDeadlineRule, s.EventZone, m.Status, m.ScheduledStartTime, now);

    /// <summary>The team of the signed-in Team account.</summary>
    public async Task<TeamInfo> RequireTeamAsync(CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.TeamParticipate);
        return await tournaments.GetTeamByAccountAsync(currentUser.RequireUserId(), ct)
               ?? throw new BuildingBlocks.Errors.ForbiddenException(MatchErrors.NotParticipant);
    }

    public async Task<Match> RequireTeamMatchAsync(Guid matchId, Guid teamId, CancellationToken ct)
    {
        var match = await db.Set<Match>().FirstOrDefaultAsync(m => m.Id == matchId, ct)
                    ?? throw new BuildingBlocks.Errors.NotFoundException(MatchErrors.MatchNotFound);
        if (match.TeamAId != teamId && match.TeamBId != teamId) throw new BuildingBlocks.Errors.ForbiddenException(PreMatchErrors.NotTeamMatch);
        return match;
    }

    public async Task<(string Name, string? Role)> ActorAsync(CancellationToken ct)
    {
        var role = currentUser.PrimaryRole();
        if (currentUser.UserId is { } id && await users.FindAsync(id, ct) is { } u)
            return (string.IsNullOrWhiteSpace(u.DisplayName) ? u.UserName : u.DisplayName, role);
        return (currentUser.UserName ?? "system", role);
    }

    /// <summary>Last history time handed out in this request (scoped service).</summary>
    private DateTime lastHistoryAt = DateTime.MinValue;

    public void AddHistory(Match match, Guid teamId, Guid? itemId, string action, (string Name, string? Role) actor, DateTime at,
        IReadOnlyList<FieldChange>? changes = null, string? reason = null)
    {
        // Entries of one action (Created + Submitted, Updated + Resubmitted) share the clock reading; At is stored to the
        // millisecond and the history is read newest first, so each later entry gets at least 1 ms more to keep the order.
        at = new DateTime(at.Ticks - at.Ticks % TimeSpan.TicksPerMillisecond, at.Kind);
        if (at <= lastHistoryAt) at = lastHistoryAt.AddMilliseconds(1);
        lastHistoryAt = at;
        db.Set<PreMatchHistory>().Add(new PreMatchHistory
        {
            MatchId = match.Id, TeamId = teamId, ItemId = itemId, Action = action, At = at, ActorId = currentUser.UserId,
            ActorName = actor.Name, ActorRole = actor.Role, ChangesJson = changes is { Count: > 0 } ? JsonSerializer.Serialize(changes, MatchAccess.Json) : null,
            Reason = reason,
        });
        audit.Log(itemId is null ? AuditActions.LineupSubmission : AuditActions.ItemRequest, itemId is null ? nameof(TeamLineupSubmission) : nameof(ItemRequest),
            itemId ?? match.Id, null, new { action, teamId, changes }, reason, new AuditScope(match.TournamentId, match.Id));
    }

    /// <summary>Refreshes the team's portal and the staff pages (schedule, item review, referee desk).</summary>
    public async Task PublishChangedAsync(Match match, Guid teamId, string kind, CancellationToken ct)
    {
        var payload = new { matchId = match.Id, teamId, kind };
        var team = await tournaments.GetTeamAsync(teamId, ct);
        var groups = new List<string> { RealtimeGroups.Operations, RealtimeGroups.MatchReferees(match.Id) };
        if (team?.AccountUserId is { } account) groups.Add(RealtimeGroups.User(account));
        realtime.Publish(ChangedEvent, payload, groups.ToArray());
    }

    /// <summary>
    /// The referee set a team's Game 1 lineup (ADR-055). At Prepare (<paramref name="before"/> null) it is compared with the
    /// lineup the team submitted; when the referee edits it before the lock, with the previous one. A difference is added
    /// to the team's lineup history and the team is told.
    /// </summary>
    public async Task RecordRefereeLineupAsync(Match match, Guid teamId, IReadOnlyList<LineupEntry>? before, IReadOnlyList<LineupEntry> lineup,
        IReadOnlyDictionary<Guid, string> names, DateTime now, CancellationToken ct)
    {
        var reference = before;
        if (reference is null)
        {
            var submission = await db.Set<TeamLineupSubmission>().AsNoTracking().FirstOrDefaultAsync(s => s.MatchId == match.Id && s.TeamId == teamId, ct);
            if (submission is null) return;
            reference = TeamPortalService.Lineup(submission);
        }
        if (LineupRules.SameLineup(reference, lineup)) return;
        var changes = TeamPortalService.LineupChanges(reference, lineup, names);
        AddHistory(match, teamId, null, PreMatchActions.LineupAdjusted, await ActorAsync(ct), now, changes);
        var team = await tournaments.GetTeamAsync(teamId, ct);
        if (team?.AccountUserId is { } account)
            await notifications.NotifyAsync(new Notifications.NotificationDraft(Notifications.NotificationCategory.StartingLineup,
                Notifications.NotificationSeverity.Important, "notifications.lineup.adjusted",
                new { matchCode = match.Code, changes = changes.Select(c => new { position = c.Field, playerOut = c.Old, playerIn = c.New }).ToList() },
                [account], match.TournamentId, match.Id), ct);
    }

    // ------------------------------------------------------------------ DTO building

    public async Task<List<PreMatchCardDto>> CardsAsync(IReadOnlyList<Match> matches, Guid? forTeamId, DateTime now, CancellationToken ct)
    {
        if (matches.Count == 0) return [];
        var ids = matches.Select(m => m.Id).ToList();
        var teams = await tournaments.GetTeamsAsync(matches.SelectMany(m => new[] { m.TeamAId, m.TeamBId }).Distinct().ToList(), ct);
        var stageIds = matches.Where(m => m.StageId is not null).Select(m => m.StageId!.Value).Distinct().ToList();
        var groupIds = matches.Where(m => m.GroupId is not null).Select(m => m.GroupId!.Value).Distinct().ToList();
        var stages = await db.Set<Stage>().AsNoTracking().Where(s => stageIds.Contains(s.Id)).ToDictionaryAsync(s => s.Id, ct);
        var groups = await db.Set<Group>().AsNoTracking().Where(g => groupIds.Contains(g.Id)).ToDictionaryAsync(g => g.Id, g => g.Name, ct);
        var venueOf = await venues.ResolveAsync(matches, ct);
        var lineups = forTeamId is { } tid
            ? await db.Set<TeamLineupSubmission>().AsNoTracking().Where(l => ids.Contains(l.MatchId) && l.TeamId == tid).ToListAsync(ct)
            : [];
        var counts = await db.Set<ItemRequest>().AsNoTracking()
            .Where(i => ids.Contains(i.MatchId) && (forTeamId == null || i.TeamId == forTeamId) && (forTeamId != null || i.Status != ItemRequestStatus.Draft))
            .GroupBy(i => new { i.MatchId, i.Status }).Select(g => new { g.Key.MatchId, g.Key.Status, Count = g.Count() }).ToListAsync(ct);
        var cache = new Dictionary<(Guid, Guid?, string?), MatchSettings>();
        var result = new List<PreMatchCardDto>();
        foreach (var m in matches)
        {
            var settings = await SettingsAsync(m, ct, cache);
            var a = SettingsJson.Deserialize<TeamSnapshot>(m.TeamASnapshotJson);
            var b = SettingsJson.Deserialize<TeamSnapshot>(m.TeamBSnapshotJson);
            var ta = teams.GetValueOrDefault(m.TeamAId);
            var tb = teams.GetValueOrDefault(m.TeamBId);
            var stage = m.StageId is { } sid ? stages.GetValueOrDefault(sid) : null;
            LineupStatusDto? lineup = forTeamId is null ? null : lineups.FirstOrDefault(l => l.MatchId == m.Id) is { } l
                ? new LineupStatusDto(true, l.SubmittedAt, l.SubmittedByName) : new LineupStatusDto(false, null, null);
            int C(ItemRequestStatus s) => counts.FirstOrDefault(c => c.MatchId == m.Id && c.Status == s)?.Count ?? 0;
            result.Add(new PreMatchCardDto(m.Id, m.Code, m.Status.ToString(), m.ScheduledStartTime, settings.BestOf,
                stage is { IsDefault: false } ? stage.Name : null, m.GroupId is { } gid ? groups.GetValueOrDefault(gid) : null, m.Round,
                m.TeamAId, a?.ShortName ?? ta?.ShortName ?? "?", a?.LogoPath ?? ta?.LogoPath,
                m.TeamBId, b?.ShortName ?? tb?.ShortName ?? "?", b?.LogoPath ?? tb?.LogoPath,
                m.TeamAScore, m.TeamBScore, m.WinnerTeamId, VenueDto(venueOf.GetValueOrDefault(m.Id)),
                WindowDto.From(LineupWindow(settings, m, now)), WindowDto.From(ItemWindow(settings, m, now)), lineup,
                new ItemCountsDto(C(ItemRequestStatus.Draft), C(ItemRequestStatus.Pending), C(ItemRequestStatus.Approved), C(ItemRequestStatus.Rejected), C(ItemRequestStatus.Cancelled))));
        }
        return result;
    }

    public static VenueRefDto? VenueDto(VenueInfo? v) => v is null ? null
        : new VenueRefDto(v.Id, v.Code, v.Name, v.NameEn, v.Address, v.Note, v.Areas.Select(AreaRefDto.From).ToList());

    public async Task<List<HistoryDto>> HistoryAsync(Guid matchId, Guid? teamId, bool lineupOnly, CancellationToken ct, IReadOnlyCollection<Guid>? itemIds = null)
    {
        var q = db.Set<PreMatchHistory>().AsNoTracking().Where(h => h.MatchId == matchId);
        if (teamId is { } t) q = q.Where(h => h.TeamId == t);
        q = lineupOnly ? q.Where(h => h.ItemId == null) : q.Where(h => h.ItemId != null);
        if (itemIds is not null) q = q.Where(h => itemIds.Contains(h.ItemId!.Value));
        var rows = await q.OrderByDescending(h => h.At).ToListAsync(ct);
        return rows.Select(ToDto).ToList();
    }

    public async Task<List<ItemDto>> ItemDtosAsync(IReadOnlyList<ItemRequest> items, CancellationToken ct)
    {
        if (items.Count == 0) return [];
        var ids = items.Select(i => i.Id).ToList();
        var history = await db.Set<PreMatchHistory>().AsNoTracking().Where(h => h.ItemId != null && ids.Contains(h.ItemId.Value))
            .OrderByDescending(h => h.At).ToListAsync(ct);
        var areaIds = items.SelectMany(AreaIds).Distinct().ToList();
        var areas = areaIds.Count == 0 ? new Dictionary<Guid, VenueAreaInfo>() : (await venueDirectoryAreas(areaIds, ct));
        return items.Select(i => new ItemDto(i.Id, i.MatchId, i.TeamId, i.Name, i.Quantity, i.Note, i.Status.ToString(), Images(i),
            AreaIds(i).Select(a => areas.GetValueOrDefault(a) is { } x ? AreaRefDto.From(x) : new AreaRefDto(a, "?", null, null, false)).ToList(),
            ApprovedAreaIds(i), i.ReviewNote, i.ReviewedByName, i.ReviewedAt, i.SubmittedAt, i.CreatedByName, i.CreatedAt, i.UpdatedAt, i.CopiedFromItemId,
            history.Where(h => h.ItemId == i.Id).Select(ToDto).ToList())).ToList();
    }

    private async Task<IReadOnlyDictionary<Guid, VenueAreaInfo>> venueDirectoryAreas(IReadOnlyCollection<Guid> ids, CancellationToken ct) =>
        await db.Set<VenueArea>().AsNoTracking().Where(a => ids.Contains(a.Id))
            .ToDictionaryAsync(a => a.Id, a => new VenueAreaInfo(a.Id, a.VenueId, a.Name, a.NameEn, a.Note, a.Order, a.IsActive), ct);

    private static HistoryDto ToDto(PreMatchHistory h) => new(h.Action, h.At, h.ActorName, h.ActorRole,
        h.ChangesJson is null ? null : JsonSerializer.Deserialize<List<FieldChange>>(h.ChangesJson, MatchAccess.Json), h.Reason);

    public static List<string> Images(ItemRequest i) => JsonSerializer.Deserialize<List<string>>(i.ImagesJson, MatchAccess.Json) ?? [];
    public static List<Guid> AreaIds(ItemRequest i) => JsonSerializer.Deserialize<List<Guid>>(i.AreaIdsJson, MatchAccess.Json) ?? [];
    public static List<Guid>? ApprovedAreaIds(ItemRequest i) =>
        i.ApprovedAreaIdsJson is null ? null : JsonSerializer.Deserialize<List<Guid>>(i.ApprovedAreaIdsJson, MatchAccess.Json);
    public static string Json<T>(T value) => JsonSerializer.Serialize(value, MatchAccess.Json);
}
