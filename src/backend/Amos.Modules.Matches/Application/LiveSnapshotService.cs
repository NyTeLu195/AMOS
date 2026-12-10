using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Realtime;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Identity.Domain;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Tournaments;
using Amos.Modules.Tournaments.Settings;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Matches.Application;

/// <summary>
/// Builds the authoritative match snapshot used on load and after every reconnect (§17.2, §40).
/// Data is filtered on the server by viewer: unrevealed hidden drafts and other teams' unconfirmed
/// selections are never included (§22.1, §25.2, §44).
/// </summary>
public sealed class LiveSnapshotService(
    AmosDbContext db,
    MatchAccess access,
    ScheduleService schedule,
    ITournamentDirectory tournaments,
    ICurrentUser currentUser,
    IClock clock,
    IDataFreshnessProvider freshness,
    Amos.Modules.Tournaments.IMatchSettingsResolver settingsResolver,
    BanScreenCheckService banChecks)
{
    public async Task<object> GetAsync(Guid matchId, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(matchId, ct);
        var viewer = await access.ResolveViewerAsync(match, ct);
        var now = clock.UtcNow;
        var summary = (await schedule.ToDtosAsync([match], ct))[0];
        // Prepared: the settings frozen at preparation. Not prepared yet: the effective configuration that preparation will
        // freeze (Match > Stage > Season > System Default, tournament-disabled heroes merged) – shown as "Planned".
        var settingsSource = match.SettingsSnapshotJson is null ? "Planned" : "Snapshot";
        var settings = match.SettingsSnapshotJson is null
            ? await settingsResolver.ResolveAsync(match.SeasonId, match.StageId, SettingsJson.Deserialize<SettingsOverride>(match.SettingsOverrideJson), ct)
            : MatchAccess.Settings(match);

        var games = await db.Set<Game>().AsNoTracking().Where(g => g.MatchId == matchId).OrderBy(g => g.GameNumber).ToListAsync(ct);
        var gameIds = games.Select(g => g.Id).ToList();
        var attempts = await db.Set<GameAttempt>().AsNoTracking().Where(a => gameIds.Contains(a.GameId)).OrderBy(a => a.AttemptNumber).ToListAsync(ct);
        var attemptIds = attempts.Select(a => a.Id).ToList();
        var slots = await db.Set<DraftSlot>().AsNoTracking().Where(s => attemptIds.Contains(s.AttemptId)).OrderBy(s => s.ActionOrder).ToListAsync(ct);
        var attemptLineups = await db.Set<AttemptLineup>().AsNoTracking().Where(l => attemptIds.Contains(l.AttemptId)).ToListAsync(ct);
        var gameLineups = await db.Set<GameLineup>().AsNoTracking().Where(l => gameIds.Contains(l.GameId)).ToListAsync(ct);
        var teamStats = await db.Set<TeamGameStatistics>().AsNoTracking().Where(x => attemptIds.Contains(x.AttemptId)).ToListAsync(ct);
        var playerStats = await db.Set<PlayerGameStatistics>().AsNoTracking().Where(x => attemptIds.Contains(x.AttemptId)).ToListAsync(ct);
        var details = await db.Set<AttemptResultDetails>().AsNoTracking().Where(x => attemptIds.Contains(x.AttemptId)).ToListAsync(ct);
        var violations = viewer.IsReferee
            ? await db.Set<DraftViolation>().AsNoTracking().Where(v => attemptIds.Contains(v.AttemptId) && !v.Resolved).ToListAsync(ct)
            : [];

        object? DraftOf(GameAttempt a)
        {
            var visible = viewer.IsReferee || a.IsDraftVisibleToPublic;
            return slots.Where(s => s.AttemptId == a.Id).Select(s => new
            {
                s.ActionOrder, s.Phase, side = s.Side.ToString(), s.TeamId, actionType = s.ActionType.ToString(),
                heroId = visible ? s.HeroId : null,
                playerId = visible ? s.PlayerId : null,
                status = visible ? s.Status.ToString() : (s.Status == DraftSlotStatus.Forfeited ? "Forfeited" : "Hidden"),
                warnings = viewer.IsReferee ? violations.Where(v => v.AttemptId == a.Id && v.ActionOrder == s.ActionOrder).Select(v => v.Code).ToList() : null,
            }).ToList();
        }

        // Teams see only the attempts of the current match; cancelled attempts are kept for staff history.
        var gameViews = games.Select(g => new
        {
            g.Id, g.GameNumber, status = g.Status.ToString(), g.IsDecidingGame, g.BlueTeamId, g.RedTeamId, g.SideChooserTeamId,
            g.OfficialWinnerTeamId, officialResultSource = g.OfficialResultSource?.ToString(), g.OfficialAttemptId,
            g.CountsForGlobalBanPick, g.CountsForStatistics,
            plannedLineups = gameLineups.Where(l => l.GameId == g.Id).GroupBy(l => l.TeamId).ToDictionary(x => x.Key,
                x => x.OrderBy(l => l.Position).Select(l => new { position = l.Position.ToString(), l.PlayerId, l.PlayerName }).ToList()),
            attempts = attempts.Where(a => a.GameId == g.Id && (viewer.IsReferee || viewer.Role == MatchViewerRole.Obs || a.Status != AttemptStatus.Cancelled))
                .Select(a => new
                {
                    a.Id, a.AttemptNumber, status = a.Status.ToString(), a.BlueTeamId, a.RedTeamId, a.StartedAt, a.EndedAt, a.ActualWinnerTeamId,
                    draftStatus = a.DraftStatus.ToString(), a.DraftVersion, a.IsHiddenDraft, hiddenDraftRevealed = a.HiddenDraftRevealedAt is not null,
                    hiddenDraftTimer = a.HiddenDraftTimer is null ? null : DraftService.TimerView(a.HiddenDraftTimer, now),
                    a.IgnoreGlobalBanPick, a.AllowMirrorPick, remake = a.CreatedByRemake?.ToString(), a.CancelReason,
                    lineups = attemptLineups.Where(l => l.AttemptId == a.Id).GroupBy(l => l.TeamId).ToDictionary(x => x.Key,
                        x => x.OrderBy(l => l.Position).Select(l => new { position = l.Position.ToString(), l.PlayerId, l.PlayerName }).ToList()),
                    draft = DraftOf(a),
                    // null values = not entered (distinct from 0, §23.1). Screenshot path is staff-only evidence.
                    statistics = a.Status == AttemptStatus.Completed ? new
                    {
                        teams = teamStats.Where(x => x.AttemptId == a.Id).Select(x => new
                        {
                            x.TeamId, x.TowersDestroyed, x.Kills, x.Gold, x.Objectives,
                            x.Deaths, x.Assists, x.DamageDealt, x.DamageTaken, x.Dragons, x.DarkSlayers, x.AncientDragons, x.FirstTower, x.FirstTowerSeconds,
                        }).ToList(),
                        players = playerStats.Where(x => x.AttemptId == a.Id).Select(x => new
                        {
                            x.PlayerId, x.TeamId, x.Kills, x.Deaths, x.Assists,
                            x.Gold, x.DamageDealt, x.DamageTaken, x.Healing, x.LastHits, x.JungleKills, x.Level, x.KillParticipation, x.KdaScore, x.GameHeroId,
                        }).ToList(),
                        // Staff only: battle id of the imported game summary export (the export itself is not sent here).
                        importedBattleId = viewer.IsReferee ? details.FirstOrDefault(x => x.AttemptId == a.Id)?.ImportedBattleId : null,
                        hasImportedSummary = viewer.IsReferee && details.Any(x => x.AttemptId == a.Id && x.ImportedSummaryJson != null),
                        durationSeconds = details.FirstOrDefault(x => x.AttemptId == a.Id)?.DurationSeconds,
                        mvpPlayerId = details.FirstOrDefault(x => x.AttemptId == a.Id)?.MvpPlayerId,
                        screenshotPaths = viewer.IsReferee ? ResultScreenshots.Parse(details.FirstOrDefault(x => x.AttemptId == a.Id)?.ScreenshotPathsJson) : [],
                        refereeNotes = viewer.IsReferee ? details.FirstOrDefault(x => x.AttemptId == a.Id)?.RefereeNotes : null,
                    } : null,
                }).ToList(),
        }).ToList();

        var current = games.LastOrDefault();
        var used = current is null ? new Dictionary<Guid, HashSet<Guid>>() : await access.UsedHeroesAsync(match, current.GameNumber, ct);
        var usedLanes = current is null ? [] : await access.UsedHeroLanesAsync(match, current.GameNumber, ct);
        var currentAttempt = current is null ? null : attempts.LastOrDefault(a => a.GameId == current.Id && a.Status == AttemptStatus.InProgress);
        var currentDraftVisible = currentAttempt is not null && (viewer.IsReferee || currentAttempt.IsDraftVisibleToPublic);
        var currentSlots = currentAttempt is null ? [] : slots.Where(s => s.AttemptId == currentAttempt.Id && s.HeroId != null).ToList();

        var globalBanPick = new
        {
            enabled = settings?.GlobalBanPickEnabled ?? false,
            ignoredInCurrentGame = currentAttempt?.IgnoreGlobalBanPick ?? false,
            previouslyUsed = used.ToDictionary(x => x.Key, x => x.Value.ToList()),
            // Same picks by game, with the lane of the player who picked the hero (null when the player was not entered).
            previousPicks = usedLanes.GroupBy(x => x.TeamId).ToDictionary(x => x.Key,
                x => x.Select(p => new { p.HeroId, p.GameNumber, position = p.Position?.ToString(), p.PlayerName }).ToList()),
            disabledHeroIds = settings?.DisabledHeroIds ?? [],
            availableHeroIds = settings?.AvailableHeroIds,
            currentBanned = currentDraftVisible ? currentSlots.Where(s => s.ActionType == DraftActionType.Ban).Select(s => new { s.TeamId, s.HeroId }).ToList() : null,
            currentPicked = currentDraftVisible ? currentSlots.Where(s => s.ActionType == DraftActionType.Pick).Select(s => new { s.TeamId, s.HeroId }).ToList() : null,
        };

        var confirmation = await ConfirmationViewAsync(match, current, viewer, now, ct);
        var overrides = await db.Set<OverrideRequest>().AsNoTracking().Where(o => o.MatchId == matchId && o.Status == OverrideStatus.Pending).ToListAsync(ct);
        var substitutions = await db.Set<SubstitutionRecord>().AsNoTracking().Where(s => s.MatchId == matchId).ToListAsync(ct);
        var campSignatures = await db.Set<CampSignature>().AsNoTracking().Where(s => s.MatchId == matchId).ToListAsync(ct);
        // Ban screen checks of the latest game (ADR-057): referees and OBS only.
        var banScreenChecks = !viewer.IsTeam && currentUser.HasPermission(Permissions.MatchesCheckBanScreen) ? await banChecks.LatestAsync(match, current, ct) : null;

        // §41.3: on Cloud, data of a tournament operated by a Local Server is a replica – viewers get its freshness.
        var dataFreshness = await freshness.ForTournamentAsync(match.TournamentId, ct);

        return new
        {
            serverTime = now,
            dataFreshness,
            settingsSource,
            viewer = new { role = viewer.Role.ToString(), viewer.TeamId },
            match = summary,
            settings = settings is null ? null : new
            {
                settings.BestOf, settings.GlobalBanPickEnabled, draftValidationMode = settings.DraftValidationMode.ToString(),
                settings.ConfirmationTimeLimitSeconds, settings.MaxSubstitutionsPerGame, settings.MaxSubstitutionsPerMatch, settings.UnlimitedSubstitutions,
                settings.OverridePasswordConfirmation, settings.TeamConfirmationPassword, settings.CampSignatureRequired, decidingGame = settings.DecidingGame, gameStatistics = settings.GameStatistics,
                draftSequence = settings.DraftSequence,
            },
            match.ForceStarted,
            // Game 1 selection locked on the desk (ADR-051).
            match.SelectionConfirmedAt,
            // Panels the referee shows on the team workspace (display only).
            teamView = new { showGlobalBanPick = !match.TeamViewHideGlobalBanPick, showGames = !match.TeamViewHideGames, showDraft = !match.TeamViewHideDraft },
            games = gameViews,
            currentGameId = current?.Id,
            currentAttemptId = currentAttempt?.Id,
            globalBanPick,
            banScreenChecks,
            confirmation,
            pendingOverrides = overrides.Select(o => new
            {
                o.Id, o.GameId, o.TargetTeamId, o.OpponentTeamId, proposed = SettingsJson.Deserialize<OverrideData>(o.ProposedDataJson),
                previous = SettingsJson.Deserialize<OverrideData>(o.PreviousDataJson), o.Reason, timer = DraftService.TimerView(o.Timer, now),
                // The team whose data changes answers (ADR-052); the other team acknowledges once it is applied.
                canRespond = viewer.IsTeam && viewer.TeamId == o.TargetTeamId,
            }).ToList(),
            substitutions = substitutions.GroupBy(s => s.TeamId).ToDictionary(g => g.Key, g => g.Count()),
            // Who signed the camp selection of which game (the image itself: GET /api/games/{id}/camp-signatures/{teamId}).
            campSignatures = campSignatures.Select(s => new { s.GameId, s.TeamId, source = s.Source.ToString(), s.SignedAt }).ToList(),
            connections = viewer.IsReferee ? await ConnectionsAsync(match, ct) : null,
        };
    }

    private async Task<object?> ConfirmationViewAsync(Match match, Game? game, MatchViewer viewer, DateTime now, CancellationToken ct)
    {
        if (game is null) return null;
        var window = await db.Set<ConfirmationWindow>().AsNoTracking().FirstOrDefaultAsync(w => w.GameId == game.Id, ct);
        if (window is null) return null;
        var teams = await db.Set<TeamConfirmation>().AsNoTracking().Where(t => t.WindowId == window.Id).ToListAsync(ct);
        return new
        {
            window.Id, window.GameId, status = window.Status.ToString(), closeReason = window.CloseReason?.ToString(),
            timer = DraftService.TimerView(window.Timer, now),
            teams = teams.Select(t => new
            {
                t.TeamId, t.CanChooseSide, status = t.Status.ToString(), t.ConfirmedAt, t.RefereeAssisted,
                confirmedSide = t.ConfirmedSide?.ToString(),
                confirmedLineup = t.Status == TeamConfirmationStatus.Confirmed ? SettingsJson.Deserialize<List<LineupEntry>>(t.ConfirmedLineupJson) : null,
                // Unconfirmed selections are private to the team that made them.
                pendingSide = viewer.IsTeam && viewer.TeamId == t.TeamId ? t.PendingSide?.ToString() : null,
                pendingLineup = viewer.IsTeam && viewer.TeamId == t.TeamId ? SettingsJson.Deserialize<List<LineupEntry>>(t.PendingLineupJson) : null,
            }).ToList(),
        };
    }

    /// <summary>
    /// Season rosters of the participating teams for lineup/substitution pickers. A Team account sees only its own
    /// roster; referees and OBS see both. Includes eligibility and suspension flags.
    /// </summary>
    public async Task<object> RostersAsync(Guid matchId, IParticipantSuspensionChecker suspensions, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(matchId, ct);
        var viewer = await access.ResolveViewerAsync(match, ct);
        var teamIds = viewer.IsTeam ? new[] { viewer.TeamId!.Value } : new[] { match.TeamAId, match.TeamBId };
        var result = new List<object>();
        foreach (var teamId in teamIds)
        {
            var roster = await tournaments.GetActiveRosterAsync(match.SeasonId, teamId, ct);
            var suspended = await suspensions.GetSuspendedPlayerIdsAsync(match.SeasonId, roster.Select(r => r.PlayerId).ToList(), clock.UtcNow, ct);
            result.Add(new
            {
                teamId,
                players = roster.Select(r => new
                {
                    r.PlayerId, r.InGameName, r.FullName, r.IsEligible, isSuspended = suspended.Contains(r.PlayerId),
                    memberType = r.MemberType?.ToString(), primaryPosition = r.PrimaryPosition?.ToString(),
                }).ToList(),
            });
        }
        return result;
    }

    /// <summary>Team connection status for the Referee (§17.2): joined, online devices, sessions.</summary>
    public async Task<object> ConnectionsAsync(Match match, CancellationToken ct)
    {
        var teams = await tournaments.GetTeamsAsync([match.TeamAId, match.TeamBId], ct);
        var presence = await db.Set<MatchRoomPresence>().AsNoTracking().Where(p => p.MatchId == match.Id).ToListAsync(ct);
        var accounts = teams.Values.Where(t => t.AccountUserId is not null).Select(t => t.AccountUserId!.Value).ToList();
        var now = clock.UtcNow;
        var sessions = await (from s in db.Set<Session>().AsNoTracking()
                              join d in db.Set<Device>().AsNoTracking() on s.DeviceId equals d.Id into ds
                              from d in ds.DefaultIfEmpty()
                              where accounts.Contains(s.UserId) && s.RevokedAt == null && s.ExpiresAt > now
                              select new { s.Id, s.UserId, s.DeviceId, DeviceName = d != null ? d.Name : null, s.ConnectionStatus, s.LastActivityAt }).ToListAsync(ct);
        return teams.Values.Select(t =>
        {
            var teamSessions = sessions.Where(s => s.UserId == t.AccountUserId).ToList();
            var teamPresence = presence.Where(p => p.TeamId == t.Id).ToList();
            return new
            {
                teamId = t.Id,
                joined = teamPresence.Count > 0,
                connected = teamSessions.Any(s => s.ConnectionStatus == ConnectionStatus.Online && teamPresence.Any(p => p.SessionId == s.Id)),
                reconnected = teamPresence.Any(p => p.JoinCount > 1),
                devices = teamSessions.Select(s => new
                {
                    sessionId = s.Id, s.DeviceId, s.DeviceName, status = s.ConnectionStatus.ToString(), s.LastActivityAt,
                    inRoom = teamPresence.Any(p => p.SessionId == s.Id),
                }).ToList(),
            };
        }).ToList();
    }

    /// <summary>
    /// The match the caller should land on (§17.1) and the match being played (holds the single-active lock).
    /// Since ADR-049 matches can be prepared (Preparing) while another is run: the match holding the lock (Waiting for
    /// teams / In progress) comes first, then the prepared match due first (schedule, then preparation time); a team lands
    /// on its own open match.
    /// </summary>
    public async Task<(Guid? Current, Guid? Live)> CurrentMatchAsync(CancellationToken ct)
    {
        var open = await db.Set<Match>().AsNoTracking()
            .Where(m => m.Status == MatchStatus.Preparing || m.Status == MatchStatus.WaitingForTeams || m.Status == MatchStatus.InProgress
                || m.Status == MatchStatus.PendingFinalization)
            .OrderByDescending(m => m.OperationLock == true).ThenBy(m => m.Status == MatchStatus.Preparing)
            .ThenBy(m => m.ScheduledStartTime ?? m.PreparedAt).ThenBy(m => m.PreparedAt)
            .Select(m => new { m.Id, m.TeamAId, m.TeamBId, m.TournamentId, Locked = m.OperationLock == true }).ToListAsync(ct);
        if (open.Count == 0) return (null, null);
        if (currentUser.HasPermission(Permissions.TeamParticipate) && currentUser.IsInRole(Roles.Team))
        {
            var team = await tournaments.GetTeamByAccountAsync(currentUser.RequireUserId(), ct);
            var own = team is null ? null : open.FirstOrDefault(m => m.TeamAId == team.Id || m.TeamBId == team.Id);
            return (own?.Id, own is { Locked: true } ? own.Id : null);
        }
        var staff = currentUser.IsLeadOrAdmin() || currentUser.HasPermission(Permissions.MatchesViewLive) && currentUser.IsInRole(Roles.Obs);
        var visible = new List<(Guid Id, bool Locked)>();
        foreach (var m in open)
        {
            if (staff || currentUser.HasPermission(Permissions.MatchesOperate) && await tournaments.IsRefereeAssignedAsync(currentUser.RequireUserId(), m.TournamentId, ct))
                visible.Add((m.Id, m.Locked));
        }
        if (visible.Count == 0) return (null, null);
        Guid? played = visible.Any(v => v.Locked) ? visible.First(v => v.Locked).Id : null;
        return (visible[0].Id, played);
    }
}

/// <summary>SignalR match group authorization + Match Room presence (§17, §40).</summary>
public sealed class MatchRealtimeAccess(AmosDbContext db, MatchAccess access, IClock clock) : IMatchRealtimeAccess
{
    public async Task<IReadOnlyList<string>> ResolveMatchGroupsAsync(ICurrentUser user, Guid matchId, CancellationToken ct)
    {
        var match = await db.Set<Match>().FirstOrDefaultAsync(m => m.Id == matchId, ct);
        if (match is null) return [];
        MatchViewer viewer;
        try
        {
            viewer = await access.ResolveViewerAsync(match, ct);
        }
        catch (Amos.BuildingBlocks.Errors.AppException)
        {
            return [];
        }

        if (viewer.IsTeam && user.SessionId is { } sid)
        {
            var now = clock.UtcNow;
            var presence = await db.Set<MatchRoomPresence>().FirstOrDefaultAsync(p => p.MatchId == matchId && p.SessionId == sid, ct);
            if (presence is null)
                db.Set<MatchRoomPresence>().Add(new MatchRoomPresence
                {
                    MatchId = matchId, SessionId = sid, UserId = user.RequireUserId(), TeamId = viewer.TeamId, DeviceId = user.DeviceId,
                    FirstJoinedAt = now, LastJoinedAt = now, JoinCount = 1,
                });
            else
            {
                presence.LastJoinedAt = now;
                presence.JoinCount++;
            }
            access.PublishReferees(match, MatchEvents.ConnectionChanged, new { matchId, teamId = viewer.TeamId, sessionId = sid, joined = true });
            await db.SaveChangesAsync(ct);
            return [RealtimeGroups.MatchTeam(matchId, viewer.TeamId!.Value)];
        }

        return viewer.Role switch
        {
            MatchViewerRole.Referee => [RealtimeGroups.MatchReferees(matchId)],
            MatchViewerRole.Obs => [RealtimeGroups.MatchObs(matchId)],
            _ => [],
        };
    }
}
