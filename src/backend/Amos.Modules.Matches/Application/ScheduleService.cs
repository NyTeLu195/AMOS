using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Security;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Tournaments;
using Amos.Modules.Tournaments.Settings;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Matches.Application;

public sealed record ScheduleMatchRequest(
    Guid SeasonId, Guid TeamAId, Guid TeamBId, int? BestOf, Guid? StageId, Guid? GroupId, int? Round,
    DateTime? ScheduledStartTime, int? MatchOrder, string? Code, string? BracketPosition, Guid? AssignedRefereeId,
    string? Description, MatchKind Kind, SettingsOverride? Settings, Guid? VenueId = null,
    /// <summary>Team that chooses the side of the first <see cref="SidePriorityGames"/> games (null = normal rules).</summary>
    MatchTeamSlot? SidePriorityTeam = null, int? SidePriorityGames = null);

public sealed record MatchSummaryDto(
    Guid Id, string Code, Guid TournamentId, Guid SeasonId, Guid? StageId, Guid? GroupId, int? Round, int? MatchOrder, string? BracketPosition,
    string Kind, Guid TeamAId, string TeamAName, string? TeamALogo, Guid TeamBId, string TeamBName, string? TeamBLogo, int BestOf,
    DateTime? ScheduledStartTime, DateTime? ActualStartTime, DateTime? ActualEndTime, int TeamAScore, int TeamBScore,
    int ActualTeamAScore, int ActualTeamBScore, Guid? WinnerTeamId, Guid? AssignedRefereeId, string Status, string ResultType,
    string? Description, SettingsOverride? SettingsOverride,
    /// <summary>Venue chosen for the match (null = from the configuration).</summary>
    Guid? VenueId = null,
    /// <summary>Venue the match is played at: <see cref="VenueId"/> or Stage round &gt; Stage &gt; Season (ADR-055).</summary>
    Guid? EffectiveVenueId = null,
    string? VenueName = null,
    string? VenueNameEn = null,
    /// <summary>"TeamA" / "TeamB": chooses the side of games 1 to <see cref="SidePriorityGames"/> (null = normal rules).</summary>
    string? SidePriorityTeam = null,
    int? SidePriorityGames = null);

public sealed record MatchListQuery(Guid? TournamentId, Guid? SeasonId, Guid? StageId, Guid? TeamId, string? Status, DateTime? From, DateTime? To, int Page = 1, int PageSize = 100,
    string? SortBy = null, string? SortDir = null);

/// <summary>Manual scheduling without the Tournament Engine (§9). Started/completed matches follow the state machine.</summary>
public sealed class ScheduleService(
    AmosDbContext db,
    ITournamentDirectory tournaments,
    IMatchSettingsResolver settingsResolver,
    IAuditLogger audit,
    ICurrentUser currentUser,
    MatchAccess access,
    IVenueDirectory venueDirectory,
    MatchVenueResolver venues)
{
    public async Task<PagedResult<MatchSummaryDto>> ListAsync(MatchListQuery q, CancellationToken ct)
    {
        var page = new PageQuery(q.Page, q.PageSize, q.SortBy, q.SortDir);
        var query = db.Set<Match>().AsNoTracking();
        if (currentUser.IsInRole(Roles.Team) && !currentUser.HasPermission(Permissions.MatchesViewSchedule))
            throw new ForbiddenException();
        if (!currentUser.IsLeadOrAdmin() && currentUser.IsInRole(Roles.Referee) && !currentUser.IsInRole(Roles.Obs))
        {
            var assigned = await tournaments.GetAssignedTournamentIdsAsync(currentUser.RequireUserId(), ct);
            query = query.Where(m => assigned.Contains(m.TournamentId));
        }
        if (q.TournamentId is { } tid) query = query.Where(m => m.TournamentId == tid);
        if (q.SeasonId is { } sid) query = query.Where(m => m.SeasonId == sid);
        if (q.StageId is { } stg) query = query.Where(m => m.StageId == stg);
        if (q.TeamId is { } team) query = query.Where(m => m.TeamAId == team || m.TeamBId == team);
        var preparedFirst = false;
        if (!string.IsNullOrWhiteSpace(q.Status))
        {
            // One status or a comma-separated list ("Scheduled,Preparing,WaitingForTeams": upcoming incl. prepared, ADR-049).
            var statuses = q.Status.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .Select(x => Enum.TryParse<MatchStatus>(x, out var st) ? st : (MatchStatus?)null).Where(x => x is not null).Select(x => x!.Value).ToList();
            if (statuses.Count > 0) query = query.Where(m => statuses.Contains(m.Status));
            preparedFirst = statuses.Count > 1 && (statuses.Contains(MatchStatus.Preparing) || statuses.Contains(MatchStatus.WaitingForTeams));
        }
        if (q.From is { } from) query = query.Where(m => m.ScheduledStartTime >= from);
        if (q.To is { } to) query = query.Where(m => m.ScheduledStartTime <= to);

        var total = await query.CountAsync(ct);
        // Upcoming lists: prepared matches first, they are the next to be played.
        var ordered = preparedFirst
            ? query.OrderBy(m => m.Status != MatchStatus.WaitingForTeams).ThenBy(m => m.Status != MatchStatus.Preparing).ThenBy(m => m.ScheduledStartTime == null)
            : query.OrderBy(m => m.ScheduledStartTime == null);
        // A column sort from the list (scheduled time is "time" on the OBS and referee pickers).
        var sort = SortMap.For(query, _ => ordered.ThenBy(m => m.ScheduledStartTime).ThenBy(m => m.MatchOrder).ThenBy(m => m.Code), x => x.ThenBy(m => m.Code))
            .Add("code", m => m.Code).Add("scheduled", m => m.ScheduledStartTime).Add("time", m => m.ScheduledStartTime)
            .Add("status", m => m.Status);
        var matches = await sort.Apply(query, page, db).Skip(page.Skip).Take(page.SafePageSize).ToListAsync(ct);
        return new PagedResult<MatchSummaryDto>(await ToDtosAsync(matches, ct), page.SafePage, page.SafePageSize, total);
    }

    public async Task<MatchSummaryDto> GetAsync(Guid id, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(id, ct);
        await access.ResolveViewerAsync(match, ct);
        return (await ToDtosAsync([match], ct))[0];
    }

    public async Task<MatchSummaryDto> CreateAsync(ScheduleMatchRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(r.Kind == MatchKind.TieBreak ? Permissions.MatchesCreateTieBreak : Permissions.MatchesSchedule);
        var season = await tournaments.GetSeasonAsync(r.SeasonId, ct) ?? throw new NotFoundException(TournamentErrors.SeasonNotFound);
        await ValidateAsync(r, ct);
        var code = Guard.Optional(r.Code, "code", 64)?.ToUpperInvariant() ?? await GenerateCodeAsync(season, ct);
        if (await db.Set<Match>().AnyAsync(m => m.Code == code, ct)) throw new ConflictException(MatchErrors.MatchCodeTaken);

        var match = new Match { Code = code, TournamentId = season.TournamentId, SeasonId = season.Id };
        Apply(match, r);
        db.Set<Match>().Add(match);
        audit.Log(AuditActions.ManualScheduling, nameof(Match), match.Id, newValue: r, scope: new AuditScope(match.TournamentId, match.Id));
        await db.SaveChangesAsync(ct);
        var dto = (await ToDtosAsync([match], ct))[0];
        access.PublishAll(match, MatchEvents.Scheduled, new { matchId = match.Id });
        await db.SaveChangesAsync(ct);
        return dto;
    }

    /// <summary>Only matches not yet started can be edited through scheduling (§9.3).</summary>
    public async Task<MatchSummaryDto> UpdateAsync(Guid id, ScheduleMatchRequest r, string? reason, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.MatchesSchedule);
        var match = await access.GetMatchAsync(id, ct);
        if (match.Status is not (MatchStatus.Scheduled or MatchStatus.Postponed)) throw new BusinessRuleException(MatchErrors.NotEditable);
        if (r.SeasonId != match.SeasonId) throw new BusinessRuleException(MatchErrors.NotEditable);
        await ValidateAsync(r, ct);
        var old = (await ToDtosAsync([match], ct))[0];
        var code = Guard.Optional(r.Code, "code", 64)?.ToUpperInvariant() ?? match.Code;
        if (code != match.Code && await db.Set<Match>().AnyAsync(m => m.Code == code, ct)) throw new ConflictException(MatchErrors.MatchCodeTaken);
        match.Code = code;
        Apply(match, r);
        if (match.Status == MatchStatus.Postponed && r.ScheduledStartTime is not null) match.Status = MatchStatus.Scheduled;
        audit.Log(AuditActions.MatchScheduling, nameof(Match), match.Id, old, r, reason, new AuditScope(match.TournamentId, match.Id));
        access.PublishAll(match, MatchEvents.Updated, new { matchId = match.Id });
        await db.SaveChangesAsync(ct);
        return (await ToDtosAsync([match], ct))[0];
    }

    public async Task PostponeAsync(Guid id, string reason, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.MatchesSchedule);
        reason = Guard.Reason(reason);
        var match = await access.GetMatchAsync(id, ct);
        if (match.Status != MatchStatus.Scheduled) throw new BusinessRuleException(MatchErrors.InvalidState);
        match.Status = MatchStatus.Postponed;
        match.PostponeReason = reason;
        audit.Log(AuditActions.MatchScheduling, nameof(Match), match.Id, new { status = "Scheduled" }, new { status = "Postponed" }, reason, new AuditScope(match.TournamentId, match.Id));
        access.PublishAll(match, MatchEvents.Updated, new { matchId = match.Id });
        await db.SaveChangesAsync(ct);
    }

    public async Task CancelAsync(Guid id, string reason, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.MatchesSchedule);
        reason = Guard.Reason(reason);
        var match = await access.GetMatchAsync(id, ct);
        if (match.Status is not (MatchStatus.Scheduled or MatchStatus.Postponed)) throw new BusinessRuleException(MatchErrors.InvalidState);
        var old = match.Status;
        match.Status = MatchStatus.Cancelled;
        match.CancelReason = reason;
        audit.Log(AuditActions.MatchScheduling, nameof(Match), match.Id, new { status = old.ToString() }, new { status = "Cancelled" }, reason, new AuditScope(match.TournamentId, match.Id));
        access.PublishAll(match, MatchEvents.Updated, new { matchId = match.Id });
        await db.SaveChangesAsync(ct);
    }

    private async Task ValidateAsync(ScheduleMatchRequest r, CancellationToken ct)
    {
        if (r.TeamAId == r.TeamBId) throw new BusinessRuleException(MatchErrors.TeamsMustDiffer);
        if (r.BestOf is { } bo && bo is not (1 or 3 or 5 or 7)) throw new ValidationException(MatchErrors.BestOfInvalid);
        if (r.SidePriorityTeam is not null && (!Enum.IsDefined(r.SidePriorityTeam.Value) || r.SidePriorityGames is not { } games || games < 1 || games > (r.BestOf ?? 7)))
            throw new ValidationException(MatchErrors.SidePriorityInvalid);
        if (!await tournaments.IsTeamInSeasonAsync(r.SeasonId, r.TeamAId, ct) || !await tournaments.IsTeamInSeasonAsync(r.SeasonId, r.TeamBId, ct))
            throw new BusinessRuleException(MatchErrors.TeamNotInSeason);
        await tournaments.ValidateStructureAsync(r.SeasonId, r.StageId, r.GroupId, ct);
        if (r.Settings is not null)
        {
            var merged = await settingsResolver.ResolveAsync(r.SeasonId, r.StageId, r.Settings, ct);
            merged.Validate();
        }
        Guard.Optional(r.Description, "description", 2000);
        Guard.Optional(r.BracketPosition, "bracketPosition", 64);
        if (r.VenueId is { } venueId && !(await venueDirectory.GetVenuesAsync([venueId], ct)).ContainsKey(venueId))
            throw new NotFoundException(TournamentErrors.VenueNotFound);
    }

    private static void Apply(Match match, ScheduleMatchRequest r)
    {
        match.TeamAId = r.TeamAId;
        match.TeamBId = r.TeamBId;
        match.BestOfOverride = r.BestOf;
        match.StageId = r.StageId;
        match.GroupId = r.GroupId;
        match.Round = r.Round;
        match.ScheduledStartTime = r.ScheduledStartTime;
        match.MatchOrder = r.MatchOrder;
        match.BracketPosition = Guard.Optional(r.BracketPosition, "bracketPosition", 64);
        match.AssignedRefereeId = r.AssignedRefereeId;
        match.Description = Guard.Optional(r.Description, "description", 2000);
        match.Kind = r.Kind;
        match.SettingsOverrideJson = r.Settings is null ? null : SettingsJson.Serialize(r.Settings);
        match.VenueId = r.VenueId;
        match.SidePriorityTeam = r.SidePriorityTeam;
        match.SidePriorityGames = r.SidePriorityTeam is null ? null : r.SidePriorityGames;
    }

    private async Task<string> GenerateCodeAsync(SeasonInfo season, CancellationToken ct)
    {
        var count = await db.Set<Match>().CountAsync(m => m.SeasonId == season.Id, ct);
        for (var n = count + 1; ; n++)
        {
            var code = $"{season.Code}-M{n:000}";
            if (!await db.Set<Match>().AnyAsync(m => m.Code == code, ct)) return code;
        }
    }

    public async Task<List<MatchSummaryDto>> ToDtosAsync(IReadOnlyList<Match> matches, CancellationToken ct)
    {
        var teamIds = matches.SelectMany(m => new[] { m.TeamAId, m.TeamBId }).Distinct().ToList();
        var teams = await tournaments.GetTeamsAsync(teamIds, ct);
        var bestOfByScope = new Dictionary<(Guid, Guid?), int>();
        foreach (var scope in matches.Where(m => m.SettingsSnapshotJson is null && m.BestOfOverride is null).Select(m => (m.SeasonId, m.StageId)).Distinct())
            bestOfByScope[scope] = (await settingsResolver.ResolveAsync(scope.SeasonId, scope.StageId, null, ct)).BestOf;
        var venueOf = await venues.ResolveAsync(matches, ct);
        int BestOfOf(Match m) => m.SettingsSnapshotJson is not null ? MatchAccess.Settings(m).BestOf
            : m.BestOfOverride ?? bestOfByScope.GetValueOrDefault((m.SeasonId, m.StageId), 3);
        return matches.Select(m =>
        {
            // Prepared matches show the identity snapshot taken at preparation (§11: history is not rewritten).
            var a = SettingsJson.Deserialize<TeamSnapshot>(m.TeamASnapshotJson);
            var b = SettingsJson.Deserialize<TeamSnapshot>(m.TeamBSnapshotJson);
            var ta = teams.GetValueOrDefault(m.TeamAId);
            var tb = teams.GetValueOrDefault(m.TeamBId);
            return new MatchSummaryDto(m.Id, m.Code, m.TournamentId, m.SeasonId, m.StageId, m.GroupId, m.Round, m.MatchOrder, m.BracketPosition,
                m.Kind.ToString(), m.TeamAId, a?.ShortName ?? ta?.ShortName ?? "?", a?.LogoPath ?? ta?.LogoPath,
                m.TeamBId, b?.ShortName ?? tb?.ShortName ?? "?", b?.LogoPath ?? tb?.LogoPath,
                BestOfOf(m), m.ScheduledStartTime, m.ActualStartTime, m.ActualEndTime, m.TeamAScore, m.TeamBScore,
                m.ActualTeamAScore, m.ActualTeamBScore, m.WinnerTeamId, m.AssignedRefereeId, m.Status.ToString(), m.ResultType.ToString(), m.Description,
                SettingsJson.Deserialize<SettingsOverride>(m.SettingsOverrideJson),
                m.VenueId, venueOf.GetValueOrDefault(m.Id)?.Id, venueOf.GetValueOrDefault(m.Id)?.Name, venueOf.GetValueOrDefault(m.Id)?.NameEn,
                m.SidePriorityTeam?.ToString(), m.SidePriorityGames);
        }).ToList();
    }
}
