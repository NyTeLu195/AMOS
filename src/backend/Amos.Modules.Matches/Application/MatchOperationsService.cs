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

/// <summary>Team statistics; the values after Objectives come from the game summary export (optional, informational).</summary>
public sealed record TeamStatisticsInput(Guid TeamId, int? TowersDestroyed, int? Kills, int? Gold, int? Objectives,
    int? Deaths = null, int? Assists = null, int? DamageDealt = null, int? DamageTaken = null, int? Dragons = null, int? DarkSlayers = null,
    int? AncientDragons = null, bool? FirstTower = null, int? FirstTowerSeconds = null);
/// <summary>Player statistics; the values after Assists come from the game summary export (optional, informational).</summary>
public sealed record PlayerStatisticsInput(Guid PlayerId, int? Kills, int? Deaths, int? Assists,
    int? Gold = null, int? DamageDealt = null, int? DamageTaken = null, int? Healing = null, int? LastHits = null, int? JungleKills = null,
    int? Level = null, int? KillParticipation = null, int? KdaScore = null, int? GameHeroId = null);
/// <summary>
/// ImportedSummaryJson: the game summary export row the statistics were filled from. At End Game null = none; on a
/// correction null = keep the one saved, "" = remove it.
/// </summary>
public sealed record EndGameRequest(Guid WinnerTeamId, int? DurationSeconds, IReadOnlyList<TeamStatisticsInput>? Teams,
    IReadOnlyList<PlayerStatisticsInput>? Players, Guid? MvpPlayerId, IReadOnlyList<string>? ScreenshotPaths, string? RefereeNotes,
    string? ImportedBattleId = null, string? ImportedSummaryJson = null);

/// <summary>Supplement / correction of the statistics of a completed game (the result is unchanged); the reason is audited.</summary>
public sealed record UpdateGameStatisticsRequest(int? DurationSeconds, IReadOnlyList<TeamStatisticsInput>? Teams,
    IReadOnlyList<PlayerStatisticsInput>? Players, Guid? MvpPlayerId, IReadOnlyList<string>? ScreenshotPaths, string? RefereeNotes, string Reason,
    string? ImportedBattleId = null, string? ImportedSummaryJson = null);

public sealed record RemakeRequest(RemakeType Type, string Reason, DraftSide? TeamASide, IReadOnlyList<LineupEntry>? TeamALineup, IReadOnlyList<LineupEntry>? TeamBLineup);

/// <summary>Referee decision on the next game's side selection after a penalty Game Loss (§24, §31.5).</summary>
public sealed record SideDecisionRequest(Guid? SideChooserTeamId, DraftSide? TeamASide, string Reason);
/// <summary>Panels of the team workspace the referee shows or hides for both teams.</summary>
public sealed record TeamViewRequest(bool ShowGlobalBanPick, bool ShowGames, bool ShowDraft = true);

/// <summary>Match lifecycle (§16–§19, §23, §29, §35).</summary>
public sealed class MatchOperationsService(
    AmosDbContext db,
    MatchAccess access,
    ITournamentDirectory tournaments,
    IMatchSettingsResolver settingsResolver,
    PreMatchSupport preMatch,
    IParticipantSuspensionChecker suspensions,
    IMatchPenaltyEffects penalties,
    DraftService drafts,
    IEnumerable<IMatchResultObserver> observers,
    ISessionRevoker sessionRevoker,
    IStrategyRoomDevices strategyRooms,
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

        // Prepare does not take the single-active lock ("Ready to start" does, ADR-049): the next match can be prepared
        // while another one is played, but a team never sits in two open matches at once.
        var busy = await db.Set<Match>().AsNoTracking()
            .Where(m => m.Id != match.Id && (m.Status == MatchStatus.Preparing || m.Status == MatchStatus.WaitingForTeams
                || m.Status == MatchStatus.InProgress || m.Status == MatchStatus.PendingFinalization)
                && (m.TeamAId == match.TeamAId || m.TeamBId == match.TeamAId || m.TeamAId == match.TeamBId || m.TeamBId == match.TeamBId))
            .Select(m => m.Code).FirstOrDefaultAsync(ct);
        if (busy is not null) throw new BusinessRuleException(MatchErrors.TeamInAnotherMatch, new Dictionary<string, object?> { ["matchCode"] = busy });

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

        match.Status = MatchStatus.Preparing;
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
        await preMatch.RecordRefereeLineupAsync(match, match.TeamAId, null, r.TeamALineup, namesA, now, ct);
        await preMatch.RecordRefereeLineupAsync(match, match.TeamBId, null, r.TeamBLineup, namesB, now, ct);

        audit.Log(AuditActions.MatchPreparation, nameof(Match), match.Id, null,
            new { r.TeamASide, r.TeamALineup, r.TeamBLineup, settings.BestOf }, scope: new AuditScope(match.TournamentId, match.Id, game.Id));
        var payload = new { matchId = match.Id, status = match.Status.ToString() };
        access.PublishAll(match, MatchEvents.Prepared, payload);
        await access.PublishToTeamAccountsAsync(match, MatchEvents.Prepared, payload, ct);
        await access.NotifyAsync(match, NotificationCategory.StartingLineup, NotificationSeverity.Important, "notifications.match.prepared",
            new { matchCode = match.Code }, obsAcknowledgement: true, includeTeams: true, ct);
        access.PublishOperations(match, MatchEvents.Updated);

        await db.SaveChangesAsync(ct);
    }

    /// <summary>
    /// Prepared match, Game 1 selection not locked yet (ADR-051): the referee changes the Game 1 side and the starting
    /// lineups (ADR-054). The teams signed for a side: when it changes, their Game 1 signatures are removed and they sign
    /// again. Locked selection → unlock first (with a reason).
    /// </summary>
    public async Task UpdatePreparationAsync(Guid matchId, PrepareMatchRequest r, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(matchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesOperate, ct);
        if (match.Status != MatchStatus.Preparing) throw new BusinessRuleException(MatchErrors.InvalidState, new Dictionary<string, object?> { ["status"] = match.Status.ToString() });
        if (match.SelectionConfirmedAt is not null) throw new BusinessRuleException(MatchErrors.SelectionConfirmed);
        var now = clock.UtcNow;
        var namesA = await access.ValidateLineupAsync(match, match.TeamAId, r.TeamALineup, suspensions, now, ct);
        var namesB = await access.ValidateLineupAsync(match, match.TeamBId, r.TeamBLineup, suspensions, now, ct);
        if (r.TeamALineup.Select(l => l.PlayerId).Intersect(r.TeamBLineup.Select(l => l.PlayerId)).Any())
            throw new BusinessRuleException(MatchErrors.LineupDuplicatePlayer);

        var game = await db.Set<Game>().FirstAsync(g => g.MatchId == matchId && g.GameNumber == 1, ct);
        var oldA = await access.GameLineupAsync(game.Id, match.TeamAId, ct);
        var oldB = await access.GameLineupAsync(game.Id, match.TeamBId, ct);
        var oldSide = game.BlueTeamId == match.TeamAId ? DraftSide.Blue : DraftSide.Red;
        var sideChanged = oldSide != r.TeamASide;
        var lineupChanged = !LineupRules.SameLineup(oldA, r.TeamALineup) || !LineupRules.SameLineup(oldB, r.TeamBLineup);
        if (!sideChanged && !lineupChanged) return;

        if (sideChanged)
        {
            (game.BlueTeamId, game.RedTeamId) = r.TeamASide == DraftSide.Blue ? (match.TeamAId, match.TeamBId) : (match.TeamBId, match.TeamAId);
            // The signatures were given for the other side: the teams sign the new one.
            db.Set<CampSignature>().RemoveRange(await db.Set<CampSignature>().Where(s => s.GameId == game.Id).ToListAsync(ct));
        }
        if (lineupChanged)
        {
            await access.SetGameLineupAsync(game.Id, match.TeamAId, r.TeamALineup, namesA, ct);
            await access.SetGameLineupAsync(game.Id, match.TeamBId, r.TeamBLineup, namesB, ct);
            await preMatch.RecordRefereeLineupAsync(match, match.TeamAId, oldA, r.TeamALineup, namesA, now, ct);
            await preMatch.RecordRefereeLineupAsync(match, match.TeamBId, oldB, r.TeamBLineup, namesB, now, ct);
        }

        audit.Log(AuditActions.MatchPreparation, nameof(Match), match.Id,
            new { TeamASide = oldSide, TeamALineup = oldA, TeamBLineup = oldB },
            new { r.TeamASide, r.TeamALineup, r.TeamBLineup, signaturesCleared = sideChanged }, scope: new AuditScope(match.TournamentId, match.Id, game.Id));
        access.PublishAll(match, MatchEvents.SnapshotInvalidated, new { matchId = match.Id, reason = "preparationUpdated" });
        access.PublishOperations(match, MatchEvents.Updated);
        await db.SaveChangesAsync(ct);
    }

    // ------------------------------------------------------------------ Ready to start (ADR-049)
    /// <summary>
    /// Prepared → Waiting for teams: this match becomes the one being run (single-active lock, §15), so OBS follows it.
    /// Only once the previous match has ended; Game 1 camp selection must be signed when the settings require it.
    /// </summary>
    public async Task ReadyToStartAsync(Guid matchId, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(matchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesOperate, ct);
        if (match.Status != MatchStatus.Preparing) throw new BusinessRuleException(MatchErrors.InvalidState, new Dictionary<string, object?> { ["status"] = match.Status.ToString() });
        if (await db.Set<Match>().AnyAsync(m => m.Id != match.Id && m.OperationLock == true, ct))
            throw new ConflictException(MatchErrors.AnotherMatchActive);
        var game = await db.Set<Game>().FirstAsync(g => g.MatchId == matchId && g.GameNumber == 1, ct);
        if (MatchAccess.Settings(match).CampSignatureRequired && await db.Set<CampSignature>().CountAsync(s => s.GameId == game.Id, ct) < 2)
            throw new BusinessRuleException(MatchErrors.CampSignatureMissing);

        match.Status = MatchStatus.WaitingForTeams;
        match.OperationLock = true;
        // Ready to start also locks the selection when the referee did not confirm it before (ADR-051).
        if (match.SelectionConfirmedAt is null)
        {
            match.SelectionConfirmedAt = clock.UtcNow;
            match.SelectionConfirmedBy = currentUser.UserId;
        }
        audit.Log(AuditActions.MatchReadyToStart, nameof(Match), match.Id, null, null, scope: new AuditScope(match.TournamentId, match.Id, game.Id));
        var payload = new { matchId = match.Id, status = match.Status.ToString() };
        access.PublishAll(match, MatchEvents.Updated, payload);
        access.PublishOperations(match, MatchEvents.Updated);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (ex.IsUniqueViolation("UX_Matches_SingleActive"))
        {
            // Two referees making different matches ready at the same time: the database lets only one win (§15, §52).
            throw new ConflictException(MatchErrors.AnotherMatchActive);
        }
    }

    // ------------------------------------------------------------------ Confirm selection (ADR-051)
    /// <summary>
    /// Locks the Game 1 selection of a Prepared match once both teams signed (when required): signatures can no longer
    /// be redone. Independent of the single-active lock, so it is done right after signing while another match is played.
    /// </summary>
    public async Task ConfirmSelectionAsync(Guid matchId, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(matchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesOperate, ct);
        if (match.Status != MatchStatus.Preparing) throw new BusinessRuleException(MatchErrors.InvalidState, new Dictionary<string, object?> { ["status"] = match.Status.ToString() });
        if (match.SelectionConfirmedAt is not null) throw new BusinessRuleException(MatchErrors.SelectionConfirmed);
        var game = await db.Set<Game>().FirstAsync(g => g.MatchId == matchId && g.GameNumber == 1, ct);
        var signatures = await db.Set<CampSignature>().CountAsync(s => s.GameId == game.Id, ct);
        if (MatchAccess.Settings(match).CampSignatureRequired && signatures < 2)
            throw new BusinessRuleException(MatchErrors.CampSignatureMissing);

        match.SelectionConfirmedAt = clock.UtcNow;
        match.SelectionConfirmedBy = currentUser.UserId;
        audit.Log(AuditActions.MatchSelectionConfirmed, nameof(Match), match.Id, null, new { gameId = game.Id, signatures },
            scope: new AuditScope(match.TournamentId, match.Id, game.Id));
        var payload = new { matchId = match.Id, status = match.Status.ToString() };
        access.PublishAll(match, MatchEvents.Updated, payload);
        access.PublishOperations(match, MatchEvents.Updated);
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Undoes "Confirm selection" while the match is still Prepared (e.g. a signature has to be redone); audited with the reason.</summary>
    public async Task UnlockSelectionAsync(Guid matchId, string? reason, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(matchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesOperate, ct);
        if (match.Status != MatchStatus.Preparing) throw new BusinessRuleException(MatchErrors.InvalidState, new Dictionary<string, object?> { ["status"] = match.Status.ToString() });
        if (match.SelectionConfirmedAt is null) throw new BusinessRuleException(MatchErrors.SelectionNotConfirmed);
        var why = Guard.NotBlank(reason, "reason", 1000);

        var before = new { match.SelectionConfirmedAt, match.SelectionConfirmedBy };
        match.SelectionConfirmedAt = null;
        match.SelectionConfirmedBy = null;
        audit.Log(AuditActions.MatchSelectionUnlocked, nameof(Match), match.Id, before, null, why, new AuditScope(match.TournamentId, match.Id));
        var payload = new { matchId = match.Id, status = match.Status.ToString() };
        access.PublishAll(match, MatchEvents.Updated, payload);
        access.PublishOperations(match, MatchEvents.Updated);
        await db.SaveChangesAsync(ct);
    }

    // ------------------------------------------------------------------ Start (§17.3)
    public async Task StartAsync(Guid matchId, StartMatchRequest r, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(matchId, ct);
        await access.EnsureCanOperateAsync(match, r.Force ? Permissions.MatchesForceStart : Permissions.MatchesOperate, ct);
        if (match.Status != MatchStatus.WaitingForTeams) throw new BusinessRuleException(MatchErrors.InvalidState);
        // The lock is taken by "Ready to start" (ADR-049); kept here for matches made ready before that step existed.
        if (await db.Set<Match>().AnyAsync(m => m.Id != match.Id && m.OperationLock == true, ct))
            throw new ConflictException(MatchErrors.AnotherMatchActive);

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
        match.OperationLock = true;
        match.ActualStartTime = clock.UtcNow;
        var attempt = await CreateAttemptAsync(match, game, null, ct);

        audit.Log(AuditActions.MatchStart, nameof(Match), match.Id, scope: new AuditScope(match.TournamentId, match.Id, game.Id));
        access.PublishAll(match, MatchEvents.Started, new { matchId = match.Id, gameId = game.Id, attemptId = attempt.Id });
        // Game 1 sides are set at Prepare: the start notification tells OBS who plays Blue / Red (ADR-044).
        var (teamAName, teamBName) = (await access.TeamShortNameAsync(match.TeamAId, ct), await access.TeamShortNameAsync(match.TeamBId, ct));
        await access.NotifyAsync(match, NotificationCategory.MatchStart, NotificationSeverity.Info, "notifications.match.started",
            new
            {
                matchCode = match.Code, teamAName, teamBName,
                blueTeamName = game.BlueTeamId == match.TeamAId ? teamAName : teamBName,
                redTeamName = game.RedTeamId == match.TeamAId ? teamAName : teamBName,
            }, obsAcknowledgement: false, includeTeams: true, ct);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (ex.IsUniqueViolation("UX_Matches_SingleActive"))
        {
            // Two referees starting different matches at the same time: the database lets only one win (§15, §52).
            throw new ConflictException(MatchErrors.AnotherMatchActive);
        }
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
        await SaveStatisticsAsync(match, attempt, StatisticsOf(r), settings, ct);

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
        // Side-selection privilege of the match (e.g. grand final): wins over the loser rule for its games.
        if (sideChooserOverride is null && match.SidePriorityChooser(nextNumber) is { } privileged) chooser = privileged;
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
            new
            {
                matchCode = match.Code, teamAScore = match.TeamAScore, teamBScore = match.TeamBScore,
                teamAName = await access.TeamShortNameAsync(match.TeamAId, ct), teamBName = await access.TeamShortNameAsync(match.TeamBId, ct),
            }, false, false, ct);

        // Close the room: every session of both Team accounts is revoked, including devices that never joined
        // or are offline (they are rejected on reconnect) (§35, §38.1). Commits together with the completion.
        var teams = await tournaments.GetTeamsAsync([match.TeamAId, match.TeamBId], ct);
        var accounts = teams.Values.Where(t => t.AccountUserId is not null).Select(t => t.AccountUserId!.Value).ToList();
        // Strategy-room machines of this match go back to waiting (ADR-047) before their sessions end.
        await strategyRooms.ClearForMatchAsync(match.Id, ct);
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

    /// <summary>
    /// Referee shows / hides the Global Ban/Pick panel and the games table on the team workspace (both teams). Display
    /// only: the rules and the data are unchanged; OBS and referees always see both.
    /// </summary>
    public async Task SetTeamViewAsync(Guid matchId, TeamViewRequest r, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(matchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesOperate, ct);
        var old = new { showGlobalBanPick = !match.TeamViewHideGlobalBanPick, showGames = !match.TeamViewHideGames, showDraft = !match.TeamViewHideDraft };
        if (old.showGlobalBanPick == r.ShowGlobalBanPick && old.showGames == r.ShowGames && old.showDraft == r.ShowDraft) return;
        match.TeamViewHideGlobalBanPick = !r.ShowGlobalBanPick;
        match.TeamViewHideGames = !r.ShowGames;
        match.TeamViewHideDraft = !r.ShowDraft;
        audit.Log(AuditActions.TeamView, nameof(Match), match.Id, old,
            new { showGlobalBanPick = r.ShowGlobalBanPick, showGames = r.ShowGames, showDraft = r.ShowDraft }, null,
            new AuditScope(match.TournamentId, match.Id, null));
        // Realtime goes through the transactional outbox: queue the event before saving, or it is never sent.
        access.PublishAll(match, MatchEvents.SnapshotInvalidated, new { matchId = match.Id, reason = "teamView" });
        await db.SaveChangesAsync(ct);
    }

    // ------------------------------------------------------------------ Statistics (§23.1)
    private static GameStatisticsData StatisticsOf(EndGameRequest r) =>
        new(r.DurationSeconds, r.Teams, r.Players, r.MvpPlayerId, r.ScreenshotPaths, r.RefereeNotes, r.ImportedBattleId, r.ImportedSummaryJson);

    /// <summary>Validates the statistics against the match settings and writes them (insert or update in place).</summary>
    private async Task SaveStatisticsAsync(Match match, GameAttempt attempt, GameStatisticsData r, MatchSettings settings, CancellationToken ct)
    {
        var lineup = await db.Set<AttemptLineup>().Where(l => l.AttemptId == attempt.Id).ToListAsync(ct);
        var problem = GameStatisticsRules.Validate(settings.GameStatistics, match.TeamAId, match.TeamBId, lineup.Select(l => l.PlayerId).ToList(), r);
        if (problem is not null)
            throw new BusinessRuleException(problem.Code, problem.Field is null ? null : new Dictionary<string, object?> { ["field"] = problem.Field });

        // Values not entered stay null — distinct from 0; no fake statistics (§23.1).
        var teams = r.Teams ?? [];
        var players = r.Players ?? [];
        var teamRows = await db.Set<TeamGameStatistics>().Where(x => x.AttemptId == attempt.Id).ToListAsync(ct);
        foreach (var t in teams)
        {
            var row = teamRows.FirstOrDefault(x => x.TeamId == t.TeamId);
            if (row is null) db.Set<TeamGameStatistics>().Add(row = new TeamGameStatistics { AttemptId = attempt.Id, TeamId = t.TeamId });
            (row.TowersDestroyed, row.Kills, row.Gold, row.Objectives) = (t.TowersDestroyed, t.Kills, t.Gold, t.Objectives);
            (row.Deaths, row.Assists, row.DamageDealt, row.DamageTaken) = (t.Deaths, t.Assists, t.DamageDealt, t.DamageTaken);
            (row.Dragons, row.DarkSlayers, row.AncientDragons, row.FirstTower, row.FirstTowerSeconds) =
                (t.Dragons, t.DarkSlayers, t.AncientDragons, t.FirstTower, t.FirstTowerSeconds);
        }
        db.Set<TeamGameStatistics>().RemoveRange(teamRows.Where(x => teams.All(t => t.TeamId != x.TeamId)));

        var playerRows = await db.Set<PlayerGameStatistics>().Where(x => x.AttemptId == attempt.Id).ToListAsync(ct);
        foreach (var p in players)
        {
            var row = playerRows.FirstOrDefault(x => x.PlayerId == p.PlayerId);
            if (row is null) db.Set<PlayerGameStatistics>().Add(row = new PlayerGameStatistics { AttemptId = attempt.Id, PlayerId = p.PlayerId });
            row.TeamId = lineup.First(l => l.PlayerId == p.PlayerId).TeamId;
            (row.Kills, row.Deaths, row.Assists) = (p.Kills, p.Deaths, p.Assists);
            (row.Gold, row.DamageDealt, row.DamageTaken, row.Healing, row.LastHits) = (p.Gold, p.DamageDealt, p.DamageTaken, p.Healing, p.LastHits);
            (row.JungleKills, row.Level, row.KillParticipation, row.KdaScore, row.GameHeroId) = (p.JungleKills, p.Level, p.KillParticipation, p.KdaScore, p.GameHeroId);
        }
        db.Set<PlayerGameStatistics>().RemoveRange(playerRows.Where(x => players.All(p => p.PlayerId != x.PlayerId)));

        var details = await db.Set<AttemptResultDetails>().FirstOrDefaultAsync(x => x.AttemptId == attempt.Id, ct);
        if (details is null) db.Set<AttemptResultDetails>().Add(details = new AttemptResultDetails { AttemptId = attempt.Id });
        details.DurationSeconds = r.DurationSeconds;
        details.MvpPlayerId = r.MvpPlayerId;
        details.ScreenshotPathsJson = ResultScreenshots.Serialize(r.ScreenshotPaths);
        details.RefereeNotes = Guard.Optional(r.RefereeNotes, "refereeNotes", 4000);
        // null keeps the export saved before (a correction without a new file); "" removes it.
        if (r.ImportedSummaryJson is not null)
        {
            var hasImport = r.ImportedSummaryJson.Trim().Length > 0;
            details.ImportedSummaryJson = hasImport ? r.ImportedSummaryJson.Trim() : null;
            details.ImportedBattleId = hasImport ? Guard.Optional(r.ImportedBattleId, "importedBattleId", GameImport.BattleIdMaxLength) : null;
        }
    }

    /// <summary>Current statistics of an attempt, for the audit trail of a correction.</summary>
    private async Task<object> StatisticsAuditAsync(Guid attemptId, CancellationToken ct)
    {
        var details = await db.Set<AttemptResultDetails>().AsNoTracking().FirstOrDefaultAsync(x => x.AttemptId == attemptId, ct);
        return new
        {
            durationSeconds = details?.DurationSeconds,
            mvpPlayerId = details?.MvpPlayerId,
            screenshotPaths = ResultScreenshots.Parse(details?.ScreenshotPathsJson),
            refereeNotes = details?.RefereeNotes,
            importedBattleId = details?.ImportedBattleId,
            teams = await db.Set<TeamGameStatistics>().AsNoTracking().Where(x => x.AttemptId == attemptId).ToListAsync(ct),
            players = await db.Set<PlayerGameStatistics>().AsNoTracking().Where(x => x.AttemptId == attemptId).ToListAsync(ct),
        };
    }

    /// <summary>
    /// Supplements / corrects the statistics of a game already played (K/D/A, MVP, duration, team statistics,
    /// screenshot, notes) without touching its result. The whole statistics set is replaced and validated like at
    /// End Game; the change is audited with the previous values and the reason (§23.1, §42).
    /// </summary>
    public async Task UpdateStatisticsAsync(Guid gameId, UpdateGameStatisticsRequest r, CancellationToken ct)
    {
        var game = await access.GetGameAsync(gameId, ct);
        var match = await access.GetMatchAsync(game.MatchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesOperate, ct);
        if (match.Status is not (MatchStatus.InProgress or MatchStatus.PendingFinalization or MatchStatus.Completed))
            throw new BusinessRuleException(MatchErrors.InvalidState, new Dictionary<string, object?> { ["status"] = match.Status.ToString() });
        if (game.Status != GameStatus.Completed || game.OfficialAttemptId is not { } attemptId) throw new BusinessRuleException(MatchErrors.GameInvalidState);
        var attempt = await access.GetAttemptAsync(attemptId, ct);
        if (attempt.Status != AttemptStatus.Completed) throw new BusinessRuleException(MatchErrors.GameInvalidState);
        var reason = Guard.NotBlank(r.Reason, "reason", 1000);

        await db.InTransactionAsync(async () =>
        {
            var before = await StatisticsAuditAsync(attempt.Id, ct);
            var towersBefore = await db.Set<TeamGameStatistics>().AsNoTracking().Where(x => x.AttemptId == attempt.Id)
                .Select(x => new { x.TeamId, x.TowersDestroyed }).ToListAsync(ct);
            var data = new GameStatisticsData(r.DurationSeconds, r.Teams, r.Players, r.MvpPlayerId, r.ScreenshotPaths, r.RefereeNotes,
                r.ImportedBattleId, r.ImportedSummaryJson);
            await SaveStatisticsAsync(match, attempt, data, MatchAccess.Settings(match), ct);
            await db.SaveChangesAsync(ct);

            audit.Log(AuditActions.GameStatisticsEdit, nameof(Game), game.Id, before, await StatisticsAuditAsync(attempt.Id, ct), reason,
                new AuditScope(match.TournamentId, match.Id, game.Id));
            // Towers destroyed is a standings tie-breaker: refresh the competition tables of a completed match.
            var towersChanged = new[] { match.TeamAId, match.TeamBId }.Any(teamId =>
                towersBefore.FirstOrDefault(x => x.TeamId == teamId)?.TowersDestroyed != (r.Teams ?? []).FirstOrDefault(x => x.TeamId == teamId)?.TowersDestroyed);
            if (match.Status == MatchStatus.Completed && game.CountsForStatistics && towersChanged)
                foreach (var observer in observers) await observer.OnOfficialResultChangedAsync(match.Id, ct);
            access.PublishAll(match, MatchEvents.SnapshotInvalidated, new { matchId = match.Id, reason = "statistics" });
            await db.SaveChangesAsync(ct);
        }, ct);
    }

    /// <summary>Imported game summary export of the official attempt of a game (staff who can operate the match).</summary>
    public async Task<string?> GetImportedSummaryAsync(Guid gameId, CancellationToken ct)
    {
        var game = await access.GetGameAsync(gameId, ct);
        var match = await access.GetMatchAsync(game.MatchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesOperate, ct);
        if (game.OfficialAttemptId is not { } attemptId) return null;
        return await db.Set<AttemptResultDetails>().AsNoTracking().Where(x => x.AttemptId == attemptId)
            .Select(x => x.ImportedSummaryJson).FirstOrDefaultAsync(ct);
    }

    private static TeamSnapshot Snapshot(TeamInfo t) => new(t.Id, t.Code, t.FullName, t.ShortName, t.LogoPath);
}
