using System.Text.Json;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Realtime;
using Amos.BuildingBlocks.Security;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Notifications;
using Amos.Modules.Tournaments;
using Amos.Modules.Tournaments.Domain;
using Amos.Modules.Tournaments.Settings;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Matches.Application;

public enum MatchViewerRole { Referee, Obs, Team }

/// <summary>The caller's relation to a match, resolved on the server.</summary>
public sealed record MatchViewer(MatchViewerRole Role, Guid? TeamId)
{
    public bool IsReferee => Role == MatchViewerRole.Referee;
    public bool IsTeam => Role == MatchViewerRole.Team;
}

/// <summary>
/// Loading, authorization (resource-based: tournament assignment, team ownership) and shared helpers
/// for match operations (§39, §40).
/// </summary>
public sealed class MatchAccess(
    AmosDbContext db,
    ICurrentUser currentUser,
    ITournamentDirectory tournaments,
    IRealtimePublisher realtime,
    INotificationService notifications,
    IMatchSettingsResolver settingsResolver)
{
    /// <summary>
    /// Best Of of a match at any state: the settings snapshot once prepared, otherwise the effective configuration
    /// Match &gt; Stage &gt; Season &gt; System Default (a walkover of an unprepared BO7 playoff match is 4–0, not 2–0).
    /// </summary>
    public async Task<int> BestOfAsync(Match match, CancellationToken ct) =>
        match.SettingsSnapshotJson is not null ? Settings(match).BestOf
        : match.BestOfOverride ?? (await settingsResolver.ResolveAsync(match.SeasonId, match.StageId, SettingsJson.Deserialize<SettingsOverride>(match.SettingsOverrideJson), ct)).BestOf;

    public static readonly JsonSerializerOptions Json = SettingsJson.Options;

    public async Task<Match> GetMatchAsync(Guid matchId, CancellationToken ct) =>
        await db.Set<Match>().FirstOrDefaultAsync(m => m.Id == matchId, ct) ?? throw new NotFoundException(MatchErrors.MatchNotFound);

    public async Task<Game> GetGameAsync(Guid gameId, CancellationToken ct) =>
        await db.Set<Game>().FirstOrDefaultAsync(g => g.Id == gameId, ct) ?? throw new NotFoundException(MatchErrors.GameNotFound);

    public async Task<GameAttempt> GetAttemptAsync(Guid attemptId, CancellationToken ct) =>
        await db.Set<GameAttempt>().FirstOrDefaultAsync(a => a.Id == attemptId, ct) ?? throw new NotFoundException(MatchErrors.AttemptNotFound);

    /// <summary>Referee operations: permission + tournament assignment (Lead/Admin unrestricted, §39.3–§39.4).</summary>
    public async Task EnsureCanOperateAsync(Match match, string permission, CancellationToken ct)
    {
        currentUser.RequirePermission(permission);
        if (currentUser is SystemUser || currentUser.IsLeadOrAdmin()) return;
        if (!await tournaments.IsRefereeAssignedAsync(currentUser.RequireUserId(), match.TournamentId, ct))
            throw new ForbiddenException(MatchErrors.RefereeNotAssigned);
    }

    /// <summary>Who is looking at this match. Throws when the caller may not see it at all.</summary>
    public async Task<MatchViewer> ResolveViewerAsync(Match match, CancellationToken ct)
    {
        if (currentUser.HasPermission(Permissions.MatchesOperate))
        {
            if (currentUser.IsLeadOrAdmin() || await tournaments.IsRefereeAssignedAsync(currentUser.RequireUserId(), match.TournamentId, ct))
                return new MatchViewer(MatchViewerRole.Referee, null);
        }
        if (currentUser.HasPermission(Permissions.MatchesViewLive) && currentUser.IsInRole(Roles.Obs))
            return new MatchViewer(MatchViewerRole.Obs, null);
        if (currentUser.HasPermission(Permissions.TeamParticipate))
        {
            var team = await tournaments.GetTeamByAccountAsync(currentUser.RequireUserId(), ct);
            // Teams only see the current active match of their own team (§39.1).
            if (team is not null && (team.Id == match.TeamAId || team.Id == match.TeamBId) && match.IsActive)
            {
                if (!await TeamRoomAllowedAsync(match, ct)) throw new ForbiddenException(PreMatchErrors.WebMatchAccessDisabled);
                return new MatchViewer(MatchViewerRole.Team, team.Id);
            }
        }
        throw new ForbiddenException(MatchErrors.NotParticipant);
    }

    /// <summary>The team represented by the current Team account, and that it plays this match.</summary>
    public async Task<Guid> RequireParticipatingTeamAsync(Match match, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.TeamParticipate);
        var team = await tournaments.GetTeamByAccountAsync(currentUser.RequireUserId(), ct);
        if (team is null || (team.Id != match.TeamAId && team.Id != match.TeamBId) || !match.IsActive)
            throw new ForbiddenException(MatchErrors.NotParticipant);
        if (!await TeamRoomAllowedAsync(match, ct)) throw new ForbiddenException(PreMatchErrors.WebMatchAccessDisabled);
        return team.Id;
    }

    /// <summary>
    /// Whether the current Team session may use the match room (ADR-055): always from the Team Desktop app; from a web
    /// browser only when the match configuration (snapshot taken at Prepare) allows it.
    /// </summary>
    public async Task<bool> TeamRoomAllowedAsync(Match match, CancellationToken ct)
    {
        var settings = match.SettingsSnapshotJson is not null ? Settings(match)
            : await settingsResolver.ResolveAsync(match.SeasonId, match.StageId, SettingsJson.Deserialize<SettingsOverride>(match.SettingsOverrideJson), ct);
        return settings.TeamWebMatchAccess || await IsTeamDesktopSessionAsync(ct);
    }

    /// <summary>The current session was opened by a registered Team Desktop app (device sign-in or password on that machine).</summary>
    public async Task<bool> IsTeamDesktopSessionAsync(CancellationToken ct) =>
        currentUser.DeviceId is { } deviceId
        && await db.Set<Amos.Modules.Identity.Domain.Device>().AsNoTracking().AnyAsync(d => d.Id == deviceId && d.DeviceType == Amos.Modules.Identity.Domain.DeviceType.TeamDesktop, ct);

    public static MatchSettings Settings(Match match) =>
        SettingsJson.Deserialize<MatchSettings>(match.SettingsSnapshotJson) ?? throw new BusinessRuleException(MatchErrors.InvalidState);

    public static Guid Opponent(Match match, Guid teamId) => teamId == match.TeamAId ? match.TeamBId : match.TeamAId;

    // ------------------------------------------------------------------ realtime / notifications helpers

    /// <summary>Publishes to referees, OBS and both teams of the match room (each connection is in exactly one of these groups).</summary>
    public void PublishAll(Match match, string eventName, object data) =>
        realtime.Publish(eventName, data, RealtimeGroups.MatchReferees(match.Id), RealtimeGroups.MatchObs(match.Id),
            RealtimeGroups.MatchTeam(match.Id, match.TeamAId), RealtimeGroups.MatchTeam(match.Id, match.TeamBId));

    /// <summary>Lightweight "something changed" signal for schedule / dashboard pages outside the match room.</summary>
    public void PublishOperations(Match match, string eventName) =>
        realtime.Publish(eventName, new { matchId = match.Id, status = match.Status.ToString() }, RealtimeGroups.Operations);

    public void PublishReferees(Match match, string eventName, object data) =>
        realtime.Publish(eventName, data, RealtimeGroups.MatchReferees(match.Id));

    /// <summary>Referees and OBS of the match room (not the teams).</summary>
    public void PublishStaff(Match match, string eventName, object data) =>
        realtime.Publish(eventName, data, RealtimeGroups.MatchReferees(match.Id), RealtimeGroups.MatchObs(match.Id));

    public void PublishTeam(Match match, Guid teamId, string eventName, object data) =>
        realtime.Publish(eventName, data, RealtimeGroups.MatchTeam(match.Id, teamId));

    /// <summary>
    /// Notifies team accounts directly through their user groups as well, so devices that are not yet in
    /// the match room still get the event (auto-navigation into the room, §17.1).
    /// </summary>
    public async Task PublishToTeamAccountsAsync(Match match, string eventName, object data, CancellationToken ct)
    {
        var teams = await tournaments.GetTeamsAsync([match.TeamAId, match.TeamBId], ct);
        var targets = teams.Values.Where(t => t.AccountUserId is not null).Select(t => RealtimeGroups.User(t.AccountUserId!.Value)).ToArray();
        if (targets.Length > 0) realtime.Publish(eventName, data, targets);
    }

    /// <summary>
    /// Categories OBS accounts are notified of (ADR-044): match start / end, side selection and substitutions. Everything
    /// else (game start / end, timers, overrides, draft, penalties, result edits…) stays visible on the live board only,
    /// so the production team is not flooded with messages.
    /// </summary>
    public static readonly IReadOnlySet<NotificationCategory> ObsCategories = new HashSet<NotificationCategory>
    {
        NotificationCategory.MatchStart, NotificationCategory.MatchCompletion, NotificationCategory.SideSelection, NotificationCategory.Substitution,
    };

    private async Task<IReadOnlyList<Guid>> ObsRecipientsAsync(NotificationCategory category, CancellationToken ct) =>
        ObsCategories.Contains(category) ? await notifications.ObsAccountsAsync(ct) : [];

    /// <summary>
    /// Side notification with the detail OBS needs (ADR-044): who chose — or the referee — and which team plays Blue / Red.
    /// Every side choice — a change or keeping the previous game's side — must be acknowledged by OBS and by the opposing
    /// team when given (<paramref name="acknowledgingTeamId"/>), so both always know which side they play.
    /// </summary>
    public async Task NotifySidesAsync(Match match, Game game, Guid? chooserTeamId, bool changed, bool byReferee, Guid? acknowledgingTeamId, CancellationToken ct)
    {
        var teams = await tournaments.GetTeamsAsync([match.TeamAId, match.TeamBId], ct);
        string? Name(Guid id) => teams.GetValueOrDefault(id)?.ShortName;
        var parameters = new
        {
            gameNumber = game.GameNumber, blueTeamId = game.BlueTeamId, redTeamId = game.RedTeamId,
            blueTeamName = Name(game.BlueTeamId), redTeamName = Name(game.RedTeamId),
            teamId = chooserTeamId, teamName = chooserTeamId is { } c ? Name(c) : null,
            side = chooserTeamId is { } t ? (t == game.BlueTeamId ? nameof(DraftSide.Blue) : nameof(DraftSide.Red)) : null,
        };
        var key = byReferee ? "notifications.sides.refereeChanged" : changed ? "notifications.sides.changed" : "notifications.sides.chosen";
        await NotifyAsync(match, NotificationCategory.SideSelection, NotificationSeverity.Important, key, parameters,
            obsAcknowledgement: true, includeTeams: false, ct, acknowledgingTeamId);
    }

    /// <summary>Substitution notification listing every change: position, player out, player in (ADR-044).</summary>
    public async Task NotifySubstitutionsAsync(Match match, Game game, Guid teamId, IReadOnlyList<LineupEntry> before, IReadOnlyList<LineupEntry> after,
        IReadOnlyDictionary<Guid, string> names, bool byReferee, Guid? acknowledgingTeamId, CancellationToken ct)
    {
        var changes = LineupRules.Substitutions(before, after)
            .Select(c => new { position = c.Position.ToString(), playerOut = names.GetValueOrDefault(c.Out), playerIn = names.GetValueOrDefault(c.In) }).ToList();
        if (changes.Count == 0) return;
        await NotifyAsync(match, NotificationCategory.Substitution, NotificationSeverity.Important, "notifications.lineup.substituted",
            new { gameNumber = game.GameNumber, teamId, teamName = await TeamShortNameAsync(teamId, ct), changes, byReferee },
            obsAcknowledgement: true, includeTeams: false, ct, acknowledgingTeamId);
    }

    public async Task NotifyAsync(Match match, NotificationCategory category, NotificationSeverity severity, string messageKey, object? parameters,
        bool obsAcknowledgement, bool includeTeams, CancellationToken ct, Guid? acknowledgingTeamId = null)
    {
        if (acknowledgingTeamId is { } ackTeam)
        {
            // The opposing team must confirm it received the change (side / lineup), together with OBS.
            var team = (await tournaments.GetTeamsAsync([ackTeam], ct)).GetValueOrDefault(ackTeam);
            var ackRecipients = new List<Guid>(await ObsRecipientsAsync(category, ct));
            if (team?.AccountUserId is { } account) ackRecipients.Add(account);
            if (ackRecipients.Count > 0)
                await notifications.NotifyAsync(new NotificationDraft(category, severity, messageKey, parameters, ackRecipients.Distinct().ToList(),
                    match.TournamentId, match.Id, true), ct);
            return;
        }
        var recipients = new List<Guid>(await ObsRecipientsAsync(category, ct));
        if (includeTeams)
        {
            var teams = await tournaments.GetTeamsAsync([match.TeamAId, match.TeamBId], ct);
            recipients.AddRange(teams.Values.Where(t => t.AccountUserId is not null).Select(t => t.AccountUserId!.Value));
        }
        if (recipients.Count == 0) return;
        if (obsAcknowledgement && includeTeams)
        {
            // Acknowledgement is required from OBS accounts only; teams get the same message as information.
            var obs = await ObsRecipientsAsync(category, ct);
            if (obs.Count > 0)
                await notifications.NotifyAsync(new NotificationDraft(category, severity, messageKey, parameters, obs, match.TournamentId, match.Id, true), ct);
            var teamOnly = recipients.Except(obs).ToList();
            if (teamOnly.Count > 0)
                await notifications.NotifyAsync(new NotificationDraft(category, severity, messageKey, parameters, teamOnly, match.TournamentId, match.Id), ct);
            return;
        }
        await notifications.NotifyAsync(new NotificationDraft(category, severity, messageKey, parameters, recipients, match.TournamentId, match.Id, obsAcknowledgement), ct);
    }

    // ------------------------------------------------------------------ shared data helpers

    public async Task<string?> TeamShortNameAsync(Guid teamId, CancellationToken ct) => (await tournaments.GetTeamAsync(teamId, ct))?.ShortName;

    public async Task<List<LineupEntry>> GameLineupAsync(Guid gameId, Guid teamId, CancellationToken ct) =>
        await db.Set<GameLineup>().Where(l => l.GameId == gameId && l.TeamId == teamId)
            .OrderBy(l => l.Position).Select(l => new LineupEntry(l.Position, l.PlayerId)).ToListAsync(ct);

    public async Task<List<LineupEntry>> AttemptLineupAsync(Guid attemptId, Guid teamId, CancellationToken ct) =>
        await db.Set<AttemptLineup>().Where(l => l.AttemptId == attemptId && l.TeamId == teamId)
            .OrderBy(l => l.Position).Select(l => new LineupEntry(l.Position, l.PlayerId)).ToListAsync(ct);

    /// <summary>Validates a lineup against the season roster, eligibility and Discipline suspensions.</summary>
    public async Task<Dictionary<Guid, string>> ValidateLineupAsync(Match match, Guid teamId, IReadOnlyList<LineupEntry> lineup,
        IParticipantSuspensionChecker suspensions, DateTime now, CancellationToken ct)
    {
        var roster = await tournaments.GetActiveRosterAsync(match.SeasonId, teamId, ct);
        var eligibility = roster.ToDictionary(r => r.PlayerId, r => r.IsEligible);
        var suspended = await suspensions.GetSuspendedPlayerIdsAsync(match.SeasonId, lineup.Select(l => l.PlayerId).ToList(), now, ct);
        var error = LineupRules.Validate(lineup, eligibility, suspended);
        if (error is not null) throw new BusinessRuleException(error, new Dictionary<string, object?> { ["teamId"] = teamId });
        return roster.ToDictionary(r => r.PlayerId, r => r.InGameName);
    }

    /// <summary>
    /// Replaces the official planned lineup of a team for a game. Rows are updated in place per position so the
    /// whole change commits in the caller's single transaction.
    /// </summary>
    public async Task SetGameLineupAsync(Guid gameId, Guid teamId, IReadOnlyList<LineupEntry> lineup, IReadOnlyDictionary<Guid, string> names, CancellationToken ct)
    {
        var existing = await db.Set<GameLineup>().Where(l => l.GameId == gameId && l.TeamId == teamId).ToListAsync(ct);
        foreach (var e in lineup)
        {
            var row = existing.FirstOrDefault(x => x.Position == e.Position);
            if (row is null)
                db.Set<GameLineup>().Add(row = new GameLineup { GameId = gameId, TeamId = teamId, Position = e.Position });
            row.PlayerId = e.PlayerId;
            row.PlayerName = names.GetValueOrDefault(e.PlayerId, "?");
        }
        db.Set<GameLineup>().RemoveRange(existing.Where(x => lineup.All(e => e.Position != x.Position)));
    }

    /// <summary>The last game before <paramref name="gameNumber"/> that was actually played (has an official attempt).</summary>
    public async Task<(Game Game, Guid AttemptId)?> PreviousPlayedGameAsync(Guid matchId, int gameNumber, CancellationToken ct)
    {
        var game = await db.Set<Game>().Where(g => g.MatchId == matchId && g.GameNumber < gameNumber && g.OfficialAttemptId != null)
            .OrderByDescending(g => g.GameNumber).FirstOrDefaultAsync(ct);
        return game is null ? null : (game, game.OfficialAttemptId!.Value);
    }

    /// <summary>Heroes picked by each team in counted previous games of the match (Global Ban/Pick, §21).</summary>
    public async Task<Dictionary<Guid, HashSet<Guid>>> UsedHeroesAsync(Match match, int beforeGameNumber, CancellationToken ct)
    {
        var rows = await (from g in db.Set<Game>()
                          join s in db.Set<DraftSlot>() on g.OfficialAttemptId equals s.AttemptId
                          where g.MatchId == match.Id && g.GameNumber < beforeGameNumber && g.Status == GameStatus.Completed
                                && g.CountsForGlobalBanPick && s.ActionType == DraftActionType.Pick && s.HeroId != null
                          select new { s.TeamId, HeroId = s.HeroId!.Value }).ToListAsync(ct);
        return new Dictionary<Guid, HashSet<Guid>>
        {
            [match.TeamAId] = rows.Where(r => r.TeamId == match.TeamAId).Select(r => r.HeroId).ToHashSet(),
            [match.TeamBId] = rows.Where(r => r.TeamId == match.TeamBId).Select(r => r.HeroId).ToHashSet(),
        };
    }

    /// <summary>
    /// Heroes picked in the counted previous games (same rows as <see cref="UsedHeroesAsync"/>) with the game number and,
    /// when the pick was entered with its player, the player's lane in that game's lineup.
    /// </summary>
    public async Task<List<UsedHeroLane>> UsedHeroLanesAsync(Match match, int beforeGameNumber, CancellationToken ct) =>
        await (from g in db.Set<Game>()
               join s in db.Set<DraftSlot>() on g.OfficialAttemptId equals s.AttemptId
               join l in db.Set<AttemptLineup>() on new { s.AttemptId, s.TeamId, PlayerId = s.PlayerId ?? Guid.Empty }
                   equals new { l.AttemptId, l.TeamId, l.PlayerId } into lineup
               from l in lineup.DefaultIfEmpty()
               where g.MatchId == match.Id && g.GameNumber < beforeGameNumber && g.Status == GameStatus.Completed
                     && g.CountsForGlobalBanPick && s.ActionType == DraftActionType.Pick && s.HeroId != null
               orderby g.GameNumber, s.ActionOrder
               select new UsedHeroLane(s.TeamId, s.HeroId!.Value, g.GameNumber, l == null ? null : l.Position, l == null ? null : l.PlayerName))
            .ToListAsync(ct);

    /// <summary>Recomputes official and actual scores from games (penalties only affect official, §15).</summary>
    public async Task RecomputeScoresAsync(Match match, CancellationToken ct)
    {
        var games = await db.Set<Game>().Where(g => g.MatchId == match.Id).ToListAsync(ct);
        var attemptIds = games.Where(g => g.OfficialAttemptId != null).Select(g => g.OfficialAttemptId!.Value).ToList();
        var actualWinners = await db.Set<GameAttempt>().Where(a => attemptIds.Contains(a.Id) && a.Status == AttemptStatus.Completed)
            .Select(a => a.ActualWinnerTeamId).ToListAsync(ct);
        match.ActualTeamAScore = actualWinners.Count(w => w == match.TeamAId);
        match.ActualTeamBScore = actualWinners.Count(w => w == match.TeamBId);

        if (match.ResultType == MatchResultType.Normal)
        {
            match.TeamAScore = games.Count(g => g.Status == GameStatus.Completed && g.OfficialWinnerTeamId == match.TeamAId);
            match.TeamBScore = games.Count(g => g.Status == GameStatus.Completed && g.OfficialWinnerTeamId == match.TeamBId);
            var bestOf = await BestOfAsync(match, ct);
            match.WinnerTeamId = SeriesRules.IsFinished(match.TeamAScore, match.TeamBScore, bestOf)
                ? (match.TeamAScore > match.TeamBScore ? match.TeamAId : match.TeamBId)
                : null;
        }
    }

}

/// <summary>A hero picked in a previous game, with the lane of the player who picked it (null when not entered).</summary>
public sealed record UsedHeroLane(Guid TeamId, Guid HeroId, int GameNumber, PlayerPosition? Position, string? PlayerName);
