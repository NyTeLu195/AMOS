using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Identity.Application;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Notifications;
using Amos.Modules.Tournaments;
using Amos.Modules.Tournaments.Settings;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Matches.Application;

public sealed record PrepareMatchRequest(DraftSide TeamASide, IReadOnlyList<LineupEntry> TeamALineup, IReadOnlyList<LineupEntry> TeamBLineup);
public sealed record StartMatchRequest(bool Force, string? Reason);

public sealed record TeamStatisticsInput(Guid TeamId, int? TowersDestroyed, int? Kills, int? Gold, int? Objectives);
public sealed record PlayerStatisticsInput(Guid PlayerId, int? Kills, int? Deaths, int? Assists);
public sealed record EndGameRequest(Guid WinnerTeamId, int? DurationSeconds, IReadOnlyList<TeamStatisticsInput>? Teams,
    IReadOnlyList<PlayerStatisticsInput>? Players, Guid? MvpPlayerId, string? ScreenshotPath, string? RefereeNotes);

public sealed record RemakeRequest(RemakeType Type, string Reason, DraftSide? TeamASide, IReadOnlyList<LineupEntry>? TeamALineup, IReadOnlyList<LineupEntry>? TeamBLineup);

/// <summary>Referee decision on the next game's side selection after a penalty Game Loss (§24, §31.5).</summary>
public sealed record SideDecisionRequest(Guid? SideChooserTeamId, DraftSide? TeamASide, string Reason);

/// <summary>Match lifecycle (§16–§19, §23, §29, §35).</summary>
public sealed class MatchOperationsService(
    AmosDbContext db,
    MatchAccess access,
    ITournamentDirectory tournaments,
    IMatchSettingsResolver settingsResolver,
    IParticipantSuspensionChecker suspensions,
    IMatchPenaltyEffects penalties,
    DraftService drafts,
    IEnumerable<IMatchResultObserver> observers,
    ISessionRevoker sessionRevoker,
    IAuditLogger audit,
    ICurrentUser currentUser,
    IClock clock)
{
    // ------------------------------------------------------------------ Prepare (§16)
    public async Task PrepareAsync(Guid matchId, PrepareMatchRequest r, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(matchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesOperate, ct);
        if (match.Status != MatchStatus.Scheduled) throw new BusinessRuleException(MatchErrors.InvalidState, new Dictionary<string, object?> { ["status"] = match.Status.ToString() });
        if (match.TeamAId == match.TeamBId) throw new BusinessRuleException(MatchErrors.TeamsMustDiffer);
        if (!await tournaments.IsTeamInSeasonAsync(match.SeasonId, match.TeamAId, ct) || !await tournaments.IsTeamInSeasonAsync(match.SeasonId, match.TeamBId, ct))
            throw new BusinessRuleException(MatchErrors.TeamNotInSeason);
        var now = clock.UtcNow;
        foreach (var teamId in new[] { match.TeamAId, match.TeamBId })
            if (await suspensions.IsTeamSuspendedAsync(match.SeasonId, teamId, now, ct))
                throw new BusinessRuleException(MatchErrors.TeamSuspended, new Dictionary<string, object?> { ["teamId"] = teamId });

        var namesA = await access.ValidateLineupAsync(match, match.TeamAId, r.TeamALineup, suspensions, now, ct);
        var namesB = await access.ValidateLineupAsync(match, match.TeamBId, r.TeamBLineup, suspensions, now, ct);
        if (r.TeamALineup.Select(l => l.PlayerId).Intersect(r.TeamBLineup.Select(l => l.PlayerId)).Any())
            throw new BusinessRuleException(MatchErrors.LineupDuplicatePlayer);

        // Configuration snapshot: later Season/Stage changes never affect this match (§10).
        var overrides = SettingsJson.Deserialize<SettingsOverride>(match.SettingsOverrideJson);
        var settings = await settingsResolver.ResolveAsync(match.SeasonId, match.StageId, overrides, ct);
        if (match.BestOfOverride is { } bo) settings = settings with { BestOf = bo };
        settings.Validate();
        match.SettingsSnapshotJson = SettingsJson.Serialize(settings);

        var teams = await tournaments.GetTeamsAsync([match.TeamAId, match.TeamBId], ct);
        match.TeamASnapshotJson = SettingsJson.Serialize(Snapshot(teams[match.TeamAId]));
        match.TeamBSnapshotJson = SettingsJson.Serialize(Snapshot(teams[match.TeamBId]));

        match.Status = MatchStatus.WaitingForTeams;
        match.OperationLock = true;
        match.PreparedAt = now;
        match.PreparedBy = currentUser.UserId;

        var (blue, red) = r.TeamASide == DraftSide.Blue ? (match.TeamAId, match.TeamBId) : (match.TeamBId, match.TeamAId);
        var game = new Game
        {
            MatchId = match.Id, GameNumber = 1, Status = GameStatus.Ready, BlueTeamId = blue, RedTeamId = red,
            IsDecidingGame = SeriesRules.IsDecidingGame(0, 0, settings.BestOf),
        };
        db.Set<Game>().Add(game);
        await access.SetGameLineupAsync(game.Id, match.TeamAId, r.TeamALineup, namesA, ct);
        await access.SetGameLineupAsync(game.Id, match.TeamBId, r.TeamBLineup, namesB, ct);

        audit.Log(AuditActions.MatchPreparation, nameof(Match), match.Id, null,
            new { r.TeamASide, r.TeamALineup, r.TeamBLineup, settings.BestOf }, scope: new AuditScope(match.TournamentId, match.Id, game.Id));
        var payload = new { matchId = match.Id, status = match.Status.ToString() };
        access.PublishAll(match, MatchEvents.Prepared, payload);
        await access.PublishToTeamAccountsAsync(match, MatchEvents.Prepared, payload, ct);
        await access.NotifyAsync(match, NotificationCategory.StartingLineup, NotificationSeverity.Important, "notifications.match.prepared",
            new { matchCode = match.Code }, obsAcknowledgement: true, includeTeams: true, ct);

        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (ex.IsUniqueViolation("UX_Matches_SingleActive"))
        {
            // Two referees preparing different matches at the same time: the database lets only one win (§15, §52).
            throw new ConflictException(MatchErrors.AnotherMatchActive);
        }
    }

    // ------------------------------------------------------------------ Start (§17.3)
    public async Task StartAsync(Guid matchId, StartMatchRequest r, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(matchId, ct);
        await access.EnsureCanOperateAsync(match, r.Force ? Permissions.MatchesForceStart : Permissions.MatchesOperate, ct);
        if (match.Status != MatchStatus.WaitingForTeams) throw new BusinessRuleException(MatchErrors.InvalidState);

        var joinedTeams = await db.Set<MatchRoomPresence>().Where(p => p.MatchId == matchId && p.TeamId != null)
            .Select(p => p.TeamId!.Value).Distinct().ToListAsync(ct);
        var bothJoined = joinedTeams.Contains(match.TeamAId) && joinedTeams.Contains(match.TeamBId);
        if (!bothJoined && !r.Force) throw new BusinessRuleException(MatchErrors.TeamsNotJoined);
        if (r.Force)
        {
            match.ForceStarted = true;
            match.ForceStartReason = Guard.NotBlank(r.Reason, "reason", 1000);
            audit.Log(AuditActions.ForceStart, nameof(Match), match.Id, new { joinedTeams }, null, match.ForceStartReason, new AuditScope(match.TournamentId, match.Id));
        }

        var game = await db.Set<Game>().FirstAsync(g => g.MatchId == matchId && g.GameNumber == 1, ct);
        match.Status = MatchStatus.InProgress;
        match.ActualStartTime = clock.UtcNow;
        var attempt = await CreateAttemptAsync(match, game, null, ct);

        audit.Log(AuditActions.MatchStart, nameof(Match), match.Id, scope: new AuditScope(match.TournamentId, match.Id, game.Id));
        access.PublishAll(match, MatchEvents.Started, new { matchId = match.Id, gameId = game.Id, attemptId = attempt.Id });
        await access.NotifyAsync(match, NotificationCategory.MatchStart, NotificationSeverity.Info, "notifications.match.started",
            new { matchCode = match.Code }, obsAcknowledgement: false, includeTeams: true, ct);
        await db.SaveChangesAsync(ct);
    }

    // ------------------------------------------------------------------ End Game (§23)
    public async Task EndGameAsync(Guid gameId, EndGameRequest r, CancellationToken ct)
    {
        var game = await access.GetGameAsync(gameId, ct);
        var match = await access.GetMatchAsync(game.MatchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesOperate, ct);
        if (match.Status != MatchStatus.InProgress || game.Status != GameStatus.InProgress) throw new BusinessRuleException(MatchErrors.GameInvalidState);
        if (r.WinnerTeamId != match.TeamAId && r.WinnerTeamId != match.TeamBId) throw new BusinessRuleException(MatchErrors.WinnerInvalid);
        await db.InTransactionAsync(() => EndGameCoreAsync(match, game, r, ct), ct);
    }

    private async Task EndGameCoreAsync(Match match, Game game, EndGameRequest r, CancellationToken ct)
    {
        var gameId = game.Id;
        var attempt = await db.Set<GameAttempt>().FirstAsync(a => a.GameId == gameId && a.Status == AttemptStatus.InProgress, ct);
        if (attempt.DraftStatus != DraftStatus.Saved) throw new BusinessRuleException(MatchErrors.DraftNotSaved);
        var settings = MatchAccess.Settings(match);
        await SaveStatisticsAsync(match, attempt, r, settings, ct);

        var now = clock.UtcNow;
        attempt.Status = AttemptStatus.Completed;
        attempt.EndedAt = now;
        attempt.ActualWinnerTeamId = r.WinnerTeamId;
        await drafts.RevealFinishedAttemptAsync(match, attempt, ct);
        game.Status = GameStatus.Completed;
        game.OfficialAttemptId = attempt.Id;
        game.OfficialWinnerTeamId = r.WinnerTeamId;
        game.OfficialLoserTeamId = MatchAccess.Opponent(match, r.WinnerTeamId);
        game.OfficialResultSource = GameResultSource.Played;
        await db.SaveChangesAsync(ct);

        await access.RecomputeScoresAsync(match, ct);
        audit.Log(AuditActions.GameResult, nameof(Game), game.Id, null, new { r.WinnerTeamId, match.TeamAScore, match.TeamBScore },
            scope: new AuditScope(match.TournamentId, match.Id, game.Id));
        access.PublishAll(match, MatchEvents.GameEnded, new
        {
            matchId = match.Id, gameId = game.Id, gameNumber = game.GameNumber, winnerTeamId = r.WinnerTeamId,
            teamAScore = match.TeamAScore, teamBScore = match.TeamBScore,
        });
        await access.NotifyAsync(match, NotificationCategory.GameEnd, NotificationSeverity.Info, "notifications.game.ended",
            new { gameNumber = game.GameNumber, teamAScore = match.TeamAScore, teamBScore = match.TeamBScore }, false, true, ct);

        await AdvanceAfterGameAsync(match, game, sideChooserOverride: null, ct);
        await db.SaveChangesAsync(ct);
    }

    /// <summary>
    /// After a game result: either PendingFinalization (enough wins, §23.2) or the next game with inherited
    /// sides/lineups and a Confirmation Window.
    /// </summary>
    internal async Task AdvanceAfterGameAsync(Match match, Game finished, Guid? sideChooserOverride, CancellationToken ct)
    {
        var settings = MatchAccess.Settings(match);
        if (SeriesRules.IsFinished(match.TeamAScore, match.TeamBScore, settings.BestOf))
        {
            match.Status = MatchStatus.PendingFinalization;
            access.PublishAll(match, MatchEvents.PendingFinalization, new { matchId = match.Id, winnerTeamId = match.WinnerTeamId });
            return;
        }

        var nextNumber = finished.GameNumber + 1;
        var loser = finished.OfficialLoserTeamId;
        Guid? chooser = sideChooserOverride ?? loser;
        // Penalty game: the Referee decides the side selection right (§24, §31.5).
        if (finished.OfficialResultSource != GameResultSource.Played) chooser = sideChooserOverride;
        if (chooser is { } c && await penalties.HasSideSelectionLossAsync(match.Id, nextNumber, c, ct)) chooser = null;

        // Reuse an unplayed placeholder with the same number (after a remake of a completed game) so the official
        // game numbering never skips (§29.4).
        var next = await db.Set<Game>().FirstOrDefaultAsync(g => g.MatchId == match.Id && g.GameNumber == nextNumber, ct);
        if (next is not null && await db.Set<GameAttempt>().AnyAsync(a => a.GameId == next.Id, ct))
            throw new BusinessRuleException(MatchErrors.GameInvalidState);
        if (next is null)
        {
            next = new Game { MatchId = match.Id, GameNumber = nextNumber };
            db.Set<Game>().Add(next);
        }
        next.Status = GameStatus.AwaitingConfirmation;
        next.BlueTeamId = finished.BlueTeamId;
        next.RedTeamId = finished.RedTeamId;
        next.SideChooserTeamId = chooser;
        next.IsDecidingGame = SeriesRules.IsDecidingGame(match.TeamAScore, match.TeamBScore, settings.BestOf);
        next.OfficialWinnerTeamId = null;
        next.OfficialLoserTeamId = null;
        next.OfficialResultSource = null;

        // Inherit lineups from the last game: its official attempt, or its planned lineup if it was never played.
        foreach (var teamId in new[] { match.TeamAId, match.TeamBId })
        {
            var lineup = finished.OfficialAttemptId is { } aid
                ? await db.Set<AttemptLineup>().Where(l => l.AttemptId == aid && l.TeamId == teamId).Select(l => new { l.Position, l.PlayerId, l.PlayerName }).ToListAsync(ct)
                : await db.Set<GameLineup>().Where(l => l.GameId == finished.Id && l.TeamId == teamId).Select(l => new { l.Position, l.PlayerId, l.PlayerName }).ToListAsync(ct);
            await access.SetGameLineupAsync(next.Id, teamId, lineup.Select(l => new LineupEntry(l.Position, l.PlayerId)).ToList(),
                lineup.ToDictionary(l => l.PlayerId, l => l.PlayerName), ct);
        }

        var window = await db.Set<ConfirmationWindow>().FirstOrDefaultAsync(w => w.GameId == next.Id, ct);
        if (window is null)
        {
            window = new ConfirmationWindow { MatchId = match.Id, GameId = next.Id };
            db.Set<ConfirmationWindow>().Add(window);
        }
        window.Status = ConfirmationWindowStatus.Open;
        window.CloseReason = null;
        window.ClosedAt = null;
        window.Timer = TimerState.Start(clock.UtcNow, settings.ConfirmationTimeLimitSeconds);
        var existingConfirmations = await db.Set<TeamConfirmation>().Where(t => t.WindowId == window.Id).ToListAsync(ct);
        foreach (var teamId in new[] { match.TeamAId, match.TeamBId })
        {
            var tc = existingConfirmations.FirstOrDefault(t => t.TeamId == teamId);
            if (tc is null) db.Set<TeamConfirmation>().Add(tc = new TeamConfirmation { WindowId = window.Id, TeamId = teamId });
            tc.CanChooseSide = chooser == teamId;
            tc.Status = TeamConfirmationStatus.Pending;
            tc.PendingSide = null;
            tc.PendingLineupJson = null;
            tc.ConfirmedSide = null;
            tc.ConfirmedLineupJson = null;
            tc.ConfirmedAt = null;
            tc.RefereeAssisted = false;
            tc.RefereeAssistReason = null;
        }

        access.PublishAll(match, MatchEvents.ConfirmationOpened, new
        {
            matchId = match.Id, gameId = next.Id, gameNumber = next.GameNumber, windowId = window.Id,
            expiresAt = window.Timer.ExpiresAt, sideChooserTeamId = chooser,
        });
    }

    // ------------------------------------------------------------------ Start Next Game (§19)
    public async Task<Guid> StartNextGameAsync(Guid matchId, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(matchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesOperate, ct);
        if (match.Status != MatchStatus.InProgress) throw new BusinessRuleException(MatchErrors.InvalidState);
        var game = await db.Set<Game>().Where(g => g.MatchId == matchId).OrderByDescending(g => g.GameNumber).FirstAsync(ct);
        if (game.Status == GameStatus.AwaitingConfirmation)
        {
            var window = await db.Set<ConfirmationWindow>().FirstOrDefaultAsync(w => w.GameId == game.Id, ct);
            if (window is { Status: ConfirmationWindowStatus.Open }) throw new BusinessRuleException(MatchErrors.ConfirmationStillOpen);
            game.Status = GameStatus.Ready;
        }
        if (game.Status != GameStatus.Ready) throw new BusinessRuleException(MatchErrors.GameInvalidState);
        if (await db.Set<OverrideRequest>().AnyAsync(o => o.GameId == game.Id && o.Status == OverrideStatus.Pending, ct))
            throw new BusinessRuleException(MatchErrors.OverridePending);

        var attempt = await CreateAttemptAsync(match, game, null, ct);
        await db.SaveChangesAsync(ct);
        return attempt.Id;
    }

    /// <summary>Creates a running attempt from the game's official planned sides/lineups (§15.3, §22, §24.1).</summary>
    internal async Task<GameAttempt> CreateAttemptAsync(Match match, Game game, RemakeType? remake, CancellationToken ct)
    {
        var settings = MatchAccess.Settings(match);
        var now = clock.UtcNow;
        var number = await db.Set<GameAttempt>().Where(a => a.GameId == game.Id).Select(a => (int?)a.AttemptNumber).MaxAsync(ct) ?? 0;
        var deciding = game.IsDecidingGame && settings.DecidingGameRulesApply;
        var sequence = deciding && settings.DecidingGame.DraftSequence is { } ds ? ds : settings.DraftSequence;
        var attempt = new GameAttempt
        {
            MatchId = match.Id,
            GameId = game.Id,
            AttemptNumber = number + 1,
            BlueTeamId = game.BlueTeamId,
            RedTeamId = game.RedTeamId,
            Status = AttemptStatus.InProgress,
            StartedAt = now,
            IsHiddenDraft = deciding && settings.DecidingGame.HiddenDraft,
            IgnoreGlobalBanPick = deciding && settings.DecidingGame.IgnoreGlobalBanPick,
            AllowMirrorPick = deciding && settings.DecidingGame.AllowMirrorPick,
            DraftSequenceJson = SettingsJson.Serialize(sequence),
            CreatedByRemake = remake,
        };
        if (attempt.IsHiddenDraft)
            attempt.HiddenDraftTimer = TimerState.Start(now, deciding ? settings.DecidingGame.HiddenDraftDurationSeconds : settings.HiddenDraftDurationSeconds);
        db.Set<GameAttempt>().Add(attempt);

        var lineups = await db.Set<GameLineup>().Where(l => l.GameId == game.Id).ToListAsync(ct);
        foreach (var l in lineups)
            db.Set<AttemptLineup>().Add(new AttemptLineup { AttemptId = attempt.Id, TeamId = l.TeamId, Position = l.Position, PlayerId = l.PlayerId, PlayerName = l.PlayerName });

        var slots = DraftRules.BuildSlots(attempt.Id, sequence, attempt.BlueTeamId, attempt.RedTeamId);
        foreach (var teamId in new[] { match.TeamAId, match.TeamBId })
            DraftRules.ApplyBanDeduction(slots, teamId, await penalties.BanSlotDeductionAsync(match.Id, game.GameNumber, teamId, ct));
        db.Set<DraftSlot>().AddRange(slots);

        await RecountSubstitutionsAsync(match, game, attempt, lineups, ct);

        game.Status = GameStatus.InProgress;
        audit.Log(AuditActions.MatchStart, nameof(GameAttempt), attempt.Id, null,
            new { game.GameNumber, attempt.AttemptNumber, attempt.BlueTeamId, attempt.RedTeamId, attempt.IsHiddenDraft, remake },
            scope: new AuditScope(match.TournamentId, match.Id, game.Id));
        access.PublishAll(match, MatchEvents.GameStarted, new
        {
            matchId = match.Id, gameId = game.Id, gameNumber = game.GameNumber, attemptId = attempt.Id, attemptNumber = attempt.AttemptNumber,
            isHiddenDraft = attempt.IsHiddenDraft, hiddenDraftExpiresAt = attempt.HiddenDraftTimer?.ExpiresAt,
        });
        await access.NotifyAsync(match, NotificationCategory.GameStart, NotificationSeverity.Info, "notifications.game.started",
            new { gameNumber = game.GameNumber }, false, true, ct);
        return attempt;
    }

    /// <summary>
    /// Substitutions are counted when the attempt starts, comparing to the previous valid game; a remake replaces
    /// the game's count instead of adding to it (§24.1, §29.4).
    /// </summary>
    private async Task RecountSubstitutionsAsync(Match match, Game game, GameAttempt attempt, List<GameLineup> lineups, CancellationToken ct)
    {
        var existing = await db.Set<SubstitutionRecord>().Where(s => s.GameId == game.Id).ToListAsync(ct);
        db.Set<SubstitutionRecord>().RemoveRange(existing);
        var previous = await access.PreviousPlayedGameAsync(match.Id, game.GameNumber, ct);
        if (previous is null) return;
        foreach (var teamId in new[] { match.TeamAId, match.TeamBId })
        {
            var before = await access.AttemptLineupAsync(previous.Value.AttemptId, teamId, ct);
            var now = lineups.Where(l => l.TeamId == teamId).Select(l => new LineupEntry(l.Position, l.PlayerId)).ToList();
            foreach (var (position, outId, inId) in LineupRules.Substitutions(before, now))
            {
                db.Set<SubstitutionRecord>().Add(new SubstitutionRecord
                {
                    MatchId = match.Id, GameId = game.Id, AttemptId = attempt.Id, TeamId = teamId, Position = position,
                    OutPlayerId = outId, InPlayerId = inId, CountedAt = clock.UtcNow,
                });
            }
        }
    }

    // ------------------------------------------------------------------ End Match (§35)
    public async Task EndMatchAsync(Guid matchId, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(matchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesOperate, ct);
        if (match.Status != MatchStatus.PendingFinalization) throw new BusinessRuleException(MatchErrors.MatchNotFinished);
        await db.InTransactionAsync(() => EndMatchCoreAsync(match, ct), ct);
    }

    private async Task EndMatchCoreAsync(Match match, CancellationToken ct)
    {
        var matchId = match.Id;
        match.Status = MatchStatus.Completed;
        match.ActualEndTime = clock.UtcNow;
        match.OperationLock = null;
        var open = await db.Set<ConfirmationWindow>().Where(w => w.MatchId == matchId && w.Status == ConfirmationWindowStatus.Open).ToListAsync(ct);
        foreach (var w in open)
        {
            w.Status = ConfirmationWindowStatus.Closed;
            w.Timer.Status = TimerStatus.Ended;
            w.ClosedAt = clock.UtcNow;
        }

        foreach (var observer in observers) await observer.OnMatchCompletedAsync(match.Id, ct);
        audit.Log(AuditActions.MatchCompletion, nameof(Match), match.Id, null,
            new { match.TeamAScore, match.TeamBScore, match.ActualTeamAScore, match.ActualTeamBScore, match.WinnerTeamId, match.ResultType },
            scope: new AuditScope(match.TournamentId, match.Id));
        access.PublishAll(match, MatchEvents.Completed, new { matchId = match.Id, winnerTeamId = match.WinnerTeamId, teamAScore = match.TeamAScore, teamBScore = match.TeamBScore });
        await access.NotifyAsync(match, NotificationCategory.MatchCompletion, NotificationSeverity.Important, "notifications.match.completed",
            new { matchCode = match.Code, teamAScore = match.TeamAScore, teamBScore = match.TeamBScore }, false, false, ct);

        // Close the room: every session of both Team accounts is revoked, including devices that never joined
        // or are offline (they are rejected on reconnect) (§35, §38.1). Commits together with the completion.
        var teams = await tournaments.GetTeamsAsync([match.TeamAId, match.TeamBId], ct);
        var accounts = teams.Values.Where(t => t.AccountUserId is not null).Select(t => t.AccountUserId!.Value).ToList();
        await sessionRevoker.RevokeAllForUsersAsync(accounts, "Match completed", ct, "session.matchCompleted");
        await db.SaveChangesAsync(ct);
    }

    // ------------------------------------------------------------------ Remake (§29)
    public async Task<Guid> RemakeAsync(Guid gameId, RemakeRequest r, CancellationToken ct)
    {
        var game = await access.GetGameAsync(gameId, ct);
        var match = await access.GetMatchAsync(game.MatchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesRemake, ct);
        var reason = Guard.Reason(r.Reason);
        if (game.Status == GameStatus.Completed) throw new BusinessRuleException(MatchErrors.RemakeCompletedGameNeedsApproval);
        if (game.Status != GameStatus.InProgress || match.Status != MatchStatus.InProgress) throw new BusinessRuleException(MatchErrors.GameInvalidState);
        return await db.InTransactionAsync(async () =>
        {
            var id = await RemakeInternalAsync(match, game, r with { Reason = reason }, ct);
            await db.SaveChangesAsync(ct);
            return id;
        }, ct);
    }

    /// <summary>Shared by the Referee flow and an approved RemakeCompletedGame change request.</summary>
    internal async Task<Guid> RemakeInternalAsync(Match match, Game game, RemakeRequest r, CancellationToken ct)
    {
        var current = await db.Set<GameAttempt>().Where(a => a.GameId == game.Id && a.Status != AttemptStatus.Cancelled)
            .OrderByDescending(a => a.AttemptNumber).FirstAsync(ct);
        var now = clock.UtcNow;
        // The old attempt is never deleted: it stays with its draft, lineup and incidents (§29.4).
        current.Status = AttemptStatus.Cancelled;
        current.CancelReason = r.Reason;
        current.CancelledAt = now;
        current.CancelledBy = currentUser.UserId;

        if (game.Status == GameStatus.Completed)
        {
            game.OfficialAttemptId = null;
            game.OfficialWinnerTeamId = null;
            game.OfficialLoserTeamId = null;
            game.OfficialResultSource = null;
        }

        if (r.Type == RemakeType.Full)
        {
            if (r.TeamASide is null || r.TeamALineup is null || r.TeamBLineup is null) throw new BusinessRuleException(MatchErrors.RemakeFullNeedsSetup);
            var namesA = await access.ValidateLineupAsync(match, match.TeamAId, r.TeamALineup, suspensions, now, ct);
            var namesB = await access.ValidateLineupAsync(match, match.TeamBId, r.TeamBLineup, suspensions, now, ct);
            (game.BlueTeamId, game.RedTeamId) = r.TeamASide == DraftSide.Blue ? (match.TeamAId, match.TeamBId) : (match.TeamBId, match.TeamAId);
            await access.SetGameLineupAsync(game.Id, match.TeamAId, r.TeamALineup, namesA, ct);
            await access.SetGameLineupAsync(game.Id, match.TeamBId, r.TeamBLineup, namesB, ct);
        }
        else
        {
            // Same / New Draft keep the sides and lineups of the cancelled attempt.
            game.BlueTeamId = current.BlueTeamId;
            game.RedTeamId = current.RedTeamId;
            var lineups = await db.Set<AttemptLineup>().Where(l => l.AttemptId == current.Id).ToListAsync(ct);
            foreach (var teamId in new[] { match.TeamAId, match.TeamBId })
                await access.SetGameLineupAsync(game.Id, teamId,
                    lineups.Where(l => l.TeamId == teamId).Select(l => new LineupEntry(l.Position, l.PlayerId)).ToList(),
                    lineups.ToDictionary(l => l.PlayerId, l => l.PlayerName), ct);
        }
        await db.SaveChangesAsync(ct);

        var attempt = await CreateAttemptAsync(match, game, r.Type, ct);
        if (r.Type == RemakeType.SameDraft)
        {
            var oldSlots = await db.Set<DraftSlot>().Where(s => s.AttemptId == current.Id).ToListAsync(ct);
            var newSlots = db.ChangeTracker.Entries<DraftSlot>().Select(e => e.Entity).Where(s => s.AttemptId == attempt.Id).ToList();
            foreach (var slot in newSlots)
            {
                var old = oldSlots.FirstOrDefault(o => o.ActionOrder == slot.ActionOrder);
                if (old is null) continue;
                slot.HeroId = old.HeroId;
                slot.PlayerId = old.PlayerId;
                slot.Status = old.Status;
            }
            attempt.DraftSequenceJson = current.DraftSequenceJson;
            attempt.DraftStatus = current.DraftStatus;
            attempt.DraftSavedAt = current.DraftSavedAt;
            attempt.DraftSavedBy = current.DraftSavedBy;
            attempt.HiddenDraftRevealedAt = current.HiddenDraftRevealedAt;
            if (current.HiddenDraftTimer is { } t)
                attempt.HiddenDraftTimer = new TimerState { StartedAt = t.StartedAt, DurationSeconds = t.DurationSeconds, PausedAt = t.PausedAt, PausedSeconds = t.PausedSeconds, Status = t.Status, FinishedAt = t.FinishedAt };
        }

        await access.RecomputeScoresAsync(match, ct);
        audit.Log(AuditActions.Remake, nameof(Game), game.Id, new { cancelledAttemptId = current.Id }, new { attemptId = attempt.Id, r.Type, r.TeamASide },
            r.Reason, new AuditScope(match.TournamentId, match.Id, game.Id));
        access.PublishAll(match, MatchEvents.Remade, new { matchId = match.Id, gameId = game.Id, attemptId = attempt.Id, type = r.Type.ToString() });
        await access.NotifyAsync(match, NotificationCategory.Remake, NotificationSeverity.Critical, "notifications.game.remade",
            new { gameNumber = game.GameNumber, type = r.Type.ToString() }, obsAcknowledgement: true, includeTeams: true, ct);
        return attempt.Id;
    }

    // ------------------------------------------------------------------ Side decision after penalty (§24)
    public async Task SetSideDecisionAsync(Guid gameId, SideDecisionRequest r, CancellationToken ct)
    {
        var game = await access.GetGameAsync(gameId, ct);
        var match = await access.GetMatchAsync(game.MatchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesOperate, ct);
        var reason = Guard.Reason(r.Reason);
        if (game.Status is not (GameStatus.AwaitingConfirmation or GameStatus.Ready)) throw new BusinessRuleException(MatchErrors.GameInvalidState);
        if (r.SideChooserTeamId is { } c && c != match.TeamAId && c != match.TeamBId) throw new BusinessRuleException(MatchErrors.SidesInvalid);
        // Only after a penalized game (§24, §31.5) and before any side was confirmed; otherwise use an Override (§27.2).
        var previousGame = await db.Set<Game>().FirstOrDefaultAsync(g => g.MatchId == match.Id && g.GameNumber == game.GameNumber - 1, ct);
        if (previousGame is null || previousGame.OfficialResultSource == GameResultSource.Played)
            throw new BusinessRuleException(MatchErrors.SideDecisionNotAllowed);
        var currentWindow = await db.Set<ConfirmationWindow>().FirstOrDefaultAsync(w => w.GameId == game.Id, ct);
        if (currentWindow is not null)
        {
            if (currentWindow.Status != ConfirmationWindowStatus.Open) throw new BusinessRuleException(MatchErrors.SideDecisionNotAllowed);
            if (await db.Set<TeamConfirmation>().AnyAsync(t => t.WindowId == currentWindow.Id && t.Status == TeamConfirmationStatus.Confirmed, ct))
                throw new BusinessRuleException(MatchErrors.SideDecisionNotAllowed);
        }
        var old = new { game.SideChooserTeamId, game.BlueTeamId, game.RedTeamId };
        game.SideChooserTeamId = r.SideChooserTeamId;
        game.SideChooserDecisionReason = reason;
        if (r.TeamASide is { } side) (game.BlueTeamId, game.RedTeamId) = side == DraftSide.Blue ? (match.TeamAId, match.TeamBId) : (match.TeamBId, match.TeamAId);
        var window = await db.Set<ConfirmationWindow>().FirstOrDefaultAsync(w => w.GameId == game.Id && w.Status == ConfirmationWindowStatus.Open, ct);
        if (window is not null)
        {
            var confirmations = await db.Set<TeamConfirmation>().Where(t => t.WindowId == window.Id).ToListAsync(ct);
            foreach (var tc in confirmations.Where(t => t.Status == TeamConfirmationStatus.Pending)) tc.CanChooseSide = tc.TeamId == r.SideChooserTeamId;
        }
        audit.Log(AuditActions.SideSelection, nameof(Game), game.Id, old, new { game.SideChooserTeamId, game.BlueTeamId, game.RedTeamId }, reason,
            new AuditScope(match.TournamentId, match.Id, game.Id));
        access.PublishAll(match, MatchEvents.SnapshotInvalidated, new { matchId = match.Id, reason = "sideDecision" });
        await db.SaveChangesAsync(ct);
    }

    // ------------------------------------------------------------------ Statistics (§23.1)
    private async Task SaveStatisticsAsync(Match match, GameAttempt attempt, EndGameRequest r, MatchSettings settings, CancellationToken ct)
    {
        var req = settings.GameStatistics;
        StatisticRequirement Req(string field) => req.GetValueOrDefault(field, StatisticRequirement.Optional);
        void Check(string field, bool provided)
        {
            var rq = Req(field);
            if (rq == StatisticRequirement.Required && !provided)
                throw new BusinessRuleException(MatchErrors.StatisticRequired, new Dictionary<string, object?> { ["field"] = field });
            if (rq == StatisticRequirement.Disabled && provided)
                throw new BusinessRuleException(MatchErrors.StatisticDisabled, new Dictionary<string, object?> { ["field"] = field });
        }
        static bool NonNegative(params int?[] values) => values.All(v => v is null or >= 0);

        var teams = r.Teams ?? [];
        var players = r.Players ?? [];
        if (teams.Any(t => t.TeamId != match.TeamAId && t.TeamId != match.TeamBId) || teams.Select(t => t.TeamId).Distinct().Count() != teams.Count)
            throw new BusinessRuleException(MatchErrors.StatisticInvalid);
        if (!NonNegative(r.DurationSeconds) || teams.Any(t => !NonNegative(t.TowersDestroyed, t.Kills, t.Gold, t.Objectives)) ||
            players.Any(p => !NonNegative(p.Kills, p.Deaths, p.Assists)))
            throw new BusinessRuleException(MatchErrors.StatisticInvalid);

        bool AllTeams(Func<TeamStatisticsInput, int?> f) => teams.Count == 2 && teams.All(t => f(t) is not null);
        bool AnyTeam(Func<TeamStatisticsInput, int?> f) => teams.Any(t => f(t) is not null);
        Check(StatisticFields.Duration, r.DurationSeconds is not null);
        Check(StatisticFields.TowersDestroyed, Req(StatisticFields.TowersDestroyed) == StatisticRequirement.Required ? AllTeams(t => t.TowersDestroyed) : AnyTeam(t => t.TowersDestroyed));
        Check(StatisticFields.Kills, Req(StatisticFields.Kills) == StatisticRequirement.Required ? AllTeams(t => t.Kills) : AnyTeam(t => t.Kills));
        Check(StatisticFields.Gold, Req(StatisticFields.Gold) == StatisticRequirement.Required ? AllTeams(t => t.Gold) : AnyTeam(t => t.Gold));
        Check(StatisticFields.Objectives, Req(StatisticFields.Objectives) == StatisticRequirement.Required ? AllTeams(t => t.Objectives) : AnyTeam(t => t.Objectives));
        Check(StatisticFields.Mvp, r.MvpPlayerId is not null);
        Check(StatisticFields.ResultScreenshot, !string.IsNullOrWhiteSpace(r.ScreenshotPath));
        Check(StatisticFields.RefereeNotes, !string.IsNullOrWhiteSpace(r.RefereeNotes));

        var lineup = await db.Set<AttemptLineup>().Where(l => l.AttemptId == attempt.Id).ToListAsync(ct);
        var kdaRequired = Req(StatisticFields.PlayerKda) == StatisticRequirement.Required;
        Check(StatisticFields.PlayerKda, kdaRequired
            ? lineup.All(l => players.Any(p => p.PlayerId == l.PlayerId && p.Kills is not null && p.Deaths is not null && p.Assists is not null))
            : players.Any(p => p.Kills is not null || p.Deaths is not null || p.Assists is not null));
        if (players.Any(p => lineup.All(l => l.PlayerId != p.PlayerId)) || (r.MvpPlayerId is { } mvp && lineup.All(l => l.PlayerId != mvp)))
            throw new BusinessRuleException(MatchErrors.StatisticInvalid);

        // Values not entered stay null — distinct from 0; no fake statistics (§23.1).
        foreach (var t in teams)
            db.Set<TeamGameStatistics>().Add(new TeamGameStatistics { AttemptId = attempt.Id, TeamId = t.TeamId, TowersDestroyed = t.TowersDestroyed, Kills = t.Kills, Gold = t.Gold, Objectives = t.Objectives });
        foreach (var p in players)
            db.Set<PlayerGameStatistics>().Add(new PlayerGameStatistics
            {
                AttemptId = attempt.Id, PlayerId = p.PlayerId, TeamId = lineup.First(l => l.PlayerId == p.PlayerId).TeamId,
                Kills = p.Kills, Deaths = p.Deaths, Assists = p.Assists,
            });
        db.Set<AttemptResultDetails>().Add(new AttemptResultDetails
        {
            AttemptId = attempt.Id, DurationSeconds = r.DurationSeconds, MvpPlayerId = r.MvpPlayerId,
            ScreenshotPath = Guard.Optional(r.ScreenshotPath, "screenshotPath", 512), RefereeNotes = Guard.Optional(r.RefereeNotes, "refereeNotes", 4000),
        });
    }

    private static TeamSnapshot Snapshot(TeamInfo t) => new(t.Id, t.Code, t.FullName, t.ShortName, t.LogoPath);
}
