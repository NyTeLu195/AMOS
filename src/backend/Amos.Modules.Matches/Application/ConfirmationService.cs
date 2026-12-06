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

public sealed record TeamSelectionRequest(DraftSide? Side, IReadOnlyList<LineupEntry> Lineup);
/// <summary>
/// Password: required when settings.TeamConfirmationPassword (default), otherwise ignored. Signature: the camp
/// selection signature (PNG data URL), required when settings.CampSignatureRequired (ADR-049) for the team choosing the
/// side; the team receiving it may send it only once the side is chosen (ADR-053).
/// </summary>
public sealed record TeamConfirmRequest(string? Password, DraftSide? Side, IReadOnlyList<LineupEntry> Lineup, string? Signature = null);
public sealed record RefereeAssistRequest(Guid TeamId, DraftSide? Side, IReadOnlyList<LineupEntry> Lineup, string Reason);

/// <summary>
/// Confirmation Window (§25–§26): one Confirm button for side + substitutions, password re-authentication,
/// First Valid Confirmation Wins, server-authoritative timer, timeout handling, Referee assist (§27.1).
/// </summary>
public sealed class ConfirmationService(
    AmosDbContext db,
    MatchAccess access,
    IPasswordReauthenticator reauth,
    IParticipantSuspensionChecker suspensions,
    IMatchPenaltyEffects penalties,
    CampSignatureService signatures,
    IAuditLogger audit,
    ICurrentUser currentUser,
    IClock clock)
{
    /// <summary>Team saves an unconfirmed selection; only that team's devices see it (§25.2).</summary>
    public async Task SaveSelectionAsync(Guid windowId, TeamSelectionRequest r, CancellationToken ct)
    {
        var (window, match, game) = await LoadAsync(windowId, ct);
        var teamId = await access.RequireParticipatingTeamAsync(match, ct);
        await EnsureOpenAsync(window, match, ct);
        var tc = await db.Set<TeamConfirmation>().FirstAsync(t => t.WindowId == windowId && t.TeamId == teamId, ct);
        if (tc.Status != TeamConfirmationStatus.Pending) throw new BusinessRuleException(MatchErrors.ConfirmationAlreadyConfirmed);
        if (r.Side is not null && !tc.CanChooseSide) throw new BusinessRuleException(MatchErrors.ConfirmationSideNotAllowed);
        tc.PendingSide = r.Side;
        tc.PendingLineupJson = SettingsJson.Serialize(r.Lineup);
        access.PublishTeam(match, teamId, MatchEvents.ConfirmationSelection, new { matchId = match.Id, windowId, side = r.Side, lineup = r.Lineup });
        await db.SaveChangesAsync(ct);
    }

    /// <summary>
    /// Confirm flow (§25.1): password (unless turned off in the match settings) → session/device (validated by the
    /// auth pipeline) → permission → deadline → side → lineup → substitution limits → save → apply → lock → realtime.
    /// </summary>
    public async Task ConfirmAsync(Guid windowId, TeamConfirmRequest r, CancellationToken ct)
    {
        var (window, match, game) = await LoadAsync(windowId, ct);
        if (MatchAccess.Settings(match).TeamConfirmationPassword) await reauth.VerifyCurrentUserPasswordAsync(r.Password ?? string.Empty, ct);
        var teamId = await access.RequireParticipatingTeamAsync(match, ct);
        await EnsureOpenAsync(window, match, ct);
        var tc = await db.Set<TeamConfirmation>().FirstAsync(t => t.WindowId == windowId && t.TeamId == teamId, ct);
        if (tc.Status != TeamConfirmationStatus.Pending) throw new ConflictException(MatchErrors.ConfirmationAlreadyConfirmed);
        // The side chooser signs its choice with Confirm. The other team signs on receiving the side (ADR-053): with
        // Confirm when the side is already chosen, otherwise afterwards with "Ký nhận màu" — never before it is known.
        var receiver = await signatures.IsSideReceiverAsync(window.Id, tc, ct);
        if (string.IsNullOrWhiteSpace(r.Signature))
        {
            if (!receiver && MatchAccess.Settings(match).CampSignatureRequired) throw new BusinessRuleException(MatchErrors.CampSignatureRequired);
        }
        else
        {
            if (receiver) await signatures.EnsureSideChosenAsync(window.Id, teamId, ct);
            await signatures.SaveFromTeamAsync(match, game.Id, teamId, r.Signature, ct);
        }

        await ApplyConfirmationAsync(match, game, window, tc, r.Side, r.Lineup, assisted: false, reason: null, ct);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (ConflictException)
        {
            // Another device of the same team confirmed first, or the deadline was processed at the same instant:
            // never overwrite, report the state that won (§25.3, §26.1).
            db.ChangeTracker.Clear();
            var latest = await db.Set<TeamConfirmation>().AsNoTracking().FirstAsync(t => t.Id == tc.Id, ct);
            throw latest.Status == TeamConfirmationStatus.TimedOut
                ? new BusinessRuleException(MatchErrors.ConfirmationExpired)
                : new ConflictException(MatchErrors.ConfirmationAlreadyConfirmed);
        }
        await CloseIfAllConfirmedAsync(window.Id, ct);
    }

    /// <summary>Referee Override Case 1: enter side/lineup for a team that has not confirmed yet (§27.1).</summary>
    public async Task AssistAsync(Guid windowId, RefereeAssistRequest r, CancellationToken ct)
    {
        var (window, match, game) = await LoadAsync(windowId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesOverride, ct);
        var reason = Guard.Reason(r.Reason);
        await EnsureOpenAsync(window, match, ct);
        var tc = await db.Set<TeamConfirmation>().FirstOrDefaultAsync(t => t.WindowId == windowId && t.TeamId == r.TeamId, ct)
                 ?? throw new NotFoundException(MatchErrors.ConfirmationNotFound);
        if (tc.Status != TeamConfirmationStatus.Pending) throw new BusinessRuleException(MatchErrors.OverrideUseAssist);
        await ApplyConfirmationAsync(match, game, window, tc, r.Side, r.Lineup, assisted: true, reason, ct);
        audit.Log(AuditActions.RefereeOverride, nameof(TeamConfirmation), tc.Id, null, new { r.TeamId, r.Side, r.Lineup, case_ = "Assist" }, reason,
            new AuditScope(match.TournamentId, match.Id, game.Id));
        await db.SaveChangesAsync(ct);
        await CloseIfAllConfirmedAsync(window.Id, ct);
    }

    private async Task ApplyConfirmationAsync(Match match, Game game, ConfirmationWindow window, TeamConfirmation tc, DraftSide? side,
        IReadOnlyList<LineupEntry> lineup, bool assisted, string? reason, CancellationToken ct)
    {
        if (side is not null && !tc.CanChooseSide) throw new BusinessRuleException(MatchErrors.ConfirmationSideNotAllowed);
        var settings = MatchAccess.Settings(match);
        var now = clock.UtcNow;
        var names = await access.ValidateLineupAsync(match, tc.TeamId, lineup, suspensions, now, ct);

        var inherited = await access.GameLineupAsync(game.Id, tc.TeamId, ct);
        var swap = LineupRules.ValidateNoSwap(inherited, lineup);
        if (swap is not null) throw new BusinessRuleException(swap);

        // Substitution limits: planned changes vs the previous valid game (§24.1).
        var previous = await access.PreviousPlayedGameAsync(match.Id, game.GameNumber, ct);
        var baseline = previous is { } p ? await access.AttemptLineupAsync(p.AttemptId, tc.TeamId, ct) : inherited;
        var planned = LineupRules.Substitutions(baseline, lineup).Count;
        var countedBefore = await db.Set<SubstitutionRecord>().CountAsync(s => s.MatchId == match.Id && s.TeamId == tc.TeamId && s.GameId != game.Id, ct);
        var restriction = await penalties.SubstitutionRestrictionAsync(match.Id, tc.TeamId, ct);
        var maxMatch = restriction is { } rmax ? Math.Min(rmax, settings.MaxSubstitutionsPerMatch ?? int.MaxValue) : settings.MaxSubstitutionsPerMatch;
        var limit = LineupRules.CheckLimits(planned, countedBefore, settings.MaxSubstitutionsPerGame, maxMatch);
        if (limit is not null) throw new BusinessRuleException(restriction is not null && limit == MatchErrors.SubstitutionLimitMatch ? MatchErrors.SubstitutionRestricted : limit);

        var oldSides = new { game.BlueTeamId, game.RedTeamId };
        tc.Status = TeamConfirmationStatus.Confirmed;
        tc.ConfirmedSide = side;
        tc.ConfirmedLineupJson = SettingsJson.Serialize(lineup);
        tc.ConfirmedAt = now;
        tc.ConfirmedByUserId = currentUser.UserId;
        tc.ConfirmedSessionId = currentUser.SessionId;
        tc.ConfirmedDeviceId = currentUser.DeviceId;
        tc.PendingSide = null;
        tc.PendingLineupJson = null;
        tc.RefereeAssisted = assisted;
        tc.RefereeAssistReason = reason;

        // Applied immediately (§25.1 step 11).
        var sideChanged = false;
        if (side is { } s)
        {
            var opponent = MatchAccess.Opponent(match, tc.TeamId);
            var (blue, red) = s == DraftSide.Blue ? (tc.TeamId, opponent) : (opponent, tc.TeamId);
            sideChanged = blue != game.BlueTeamId;
            game.BlueTeamId = blue;
            game.RedTeamId = red;
        }
        var lineupChanged = !LineupRules.SameLineup(inherited, lineup);
        if (lineupChanged) await access.SetGameLineupAsync(game.Id, tc.TeamId, lineup, names, ct);

        var scope = new AuditScope(match.TournamentId, match.Id, game.Id);
        audit.Log(AuditActions.TeamConfirmation, nameof(TeamConfirmation), tc.Id, null, new { tc.TeamId, side, lineup, assisted }, reason, scope);
        if (sideChanged) audit.Log(AuditActions.SideSelection, nameof(Game), game.Id, oldSides, new { game.BlueTeamId, game.RedTeamId }, reason, scope);
        if (lineupChanged) audit.Log(AuditActions.Substitution, nameof(Game), game.Id, inherited, lineup, reason, scope);

        // Now public: opponent, referees, OBS and the team's other devices get it immediately (§25.2).
        access.PublishAll(match, MatchEvents.ConfirmationTeamConfirmed, new
        {
            matchId = match.Id, windowId = window.Id, gameId = game.Id, teamId = tc.TeamId, side, lineup,
            blueTeamId = game.BlueTeamId, redTeamId = game.RedTeamId, assisted, confirmedAt = now,
        });
        await access.NotifyAsync(match, NotificationCategory.TeamConfirmation, NotificationSeverity.Info, "notifications.confirmation.teamConfirmed",
            new { teamId = tc.TeamId, gameNumber = game.GameNumber }, false, false, ct);
        // OBS and the opposing team are told which team took which side — also when the chooser keeps the previous game's
        // side — and who replaced whom; both must acknowledge it (ADR-044).
        var otherTeam = MatchAccess.Opponent(match, tc.TeamId);
        if (side is not null)
            await access.NotifySidesAsync(match, game, tc.TeamId, sideChanged, byReferee: assisted, otherTeam, ct);
        if (lineupChanged)
            await access.NotifySubstitutionsAsync(match, game, tc.TeamId, inherited, lineup, names, byReferee: assisted, otherTeam, ct);
    }

    /// <summary>Both teams confirmed → stop the timer, close the window, Ready for Next Game (§26).</summary>
    public async Task CloseIfAllConfirmedAsync(Guid windowId, CancellationToken ct)
    {
        var window = await db.Set<ConfirmationWindow>().FirstAsync(w => w.Id == windowId, ct);
        if (window.Status != ConfirmationWindowStatus.Open) return;
        var all = await db.Set<TeamConfirmation>().Where(t => t.WindowId == windowId).ToListAsync(ct);
        if (all.Any(t => t.Status != TeamConfirmationStatus.Confirmed)) return;
        var match = await access.GetMatchAsync(window.MatchId, ct);
        var game = await access.GetGameAsync(window.GameId, ct);
        Close(window, game, ConfirmationCloseReason.BothConfirmed);
        access.PublishAll(match, MatchEvents.ConfirmationClosed, new { matchId = match.Id, windowId, gameId = game.Id, reason = "BothConfirmed" });
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (ConflictException)
        {
            // Closed concurrently by the other team's request or the timer worker: nothing to do.
        }
    }

    /// <summary>
    /// Timeout (§26.1): unconfirmed changes are discarded, confirmed ones kept, previous lineup/side remain,
    /// the window closes and later normal confirmations are rejected.
    /// </summary>
    public async Task<bool> ProcessTimeoutAsync(ConfirmationWindow window, CancellationToken ct)
    {
        if (window.Status != ConfirmationWindowStatus.Open || !window.Timer.CheckExpiry(clock.UtcNow)) return false;
        var match = await access.GetMatchAsync(window.MatchId, ct);
        var game = await access.GetGameAsync(window.GameId, ct);
        var pending = await db.Set<TeamConfirmation>().Where(t => t.WindowId == window.Id && t.Status == TeamConfirmationStatus.Pending).ToListAsync(ct);
        foreach (var tc in pending)
        {
            tc.Status = TeamConfirmationStatus.TimedOut;
            tc.PendingLineupJson = null;
            tc.PendingSide = null;
        }
        Close(window, game, ConfirmationCloseReason.Timeout);
        audit.Log(AuditActions.TeamConfirmation, nameof(ConfirmationWindow), window.Id, null,
            new { timedOutTeams = pending.Select(p => p.TeamId) }, "Timeout", new AuditScope(match.TournamentId, match.Id, game.Id));
        access.PublishAll(match, MatchEvents.ConfirmationClosed, new { matchId = match.Id, windowId = window.Id, gameId = game.Id, reason = "Timeout", timedOutTeams = pending.Select(p => p.TeamId) });
        await access.NotifyAsync(match, NotificationCategory.ConfirmationTimeout, NotificationSeverity.Important, "notifications.confirmation.timeout",
            new { gameNumber = game.GameNumber }, false, true, ct);
        return true;
    }

    /// <summary>Confirmation Timer controls with reason + audit (§26.2).</summary>
    public async Task ControlTimerAsync(Guid windowId, TimerControlRequest r, CancellationToken ct)
    {
        var (window, match, game) = await LoadAsync(windowId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesControlTimer, ct);
        var reason = Guard.Reason(r.Reason);
        if (window.Status != ConfirmationWindowStatus.Open) throw new BusinessRuleException(MatchErrors.ConfirmationClosed);
        var now = clock.UtcNow;
        if (await ProcessTimeoutAsync(window, ct))
        {
            await db.SaveChangesAsync(ct);
            throw new BusinessRuleException(MatchErrors.ConfirmationExpired);
        }
        var before = DraftService.TimerView(window.Timer, now);
        if (r.Action == TimerAction.EndEarly)
        {
            // End Early behaves as the deadline: unconfirmed teams keep the previous data.
            window.Timer.Status = TimerStatus.Running;
            window.Timer.DurationSeconds = 0;
            window.Timer.StartedAt = now.AddSeconds(-1);
            window.Timer.PausedSeconds = 0;
            window.Timer.PausedAt = null;
            await ProcessTimeoutAsync(window, ct);
            window.CloseReason = ConfirmationCloseReason.EndedEarly;
            window.Timer.Status = TimerStatus.Ended;
        }
        else
        {
            TimerOperations.Apply(window.Timer, r.Action, r.Seconds, now);
        }
        var after = DraftService.TimerView(window.Timer, now);
        audit.Log(AuditActions.TimerAdjustment, "ConfirmationTimer", window.Id, before, new { action = r.Action.ToString(), after }, reason,
            new AuditScope(match.TournamentId, match.Id, game.Id));
        access.PublishAll(match, MatchEvents.ConfirmationTimer, new { matchId = match.Id, windowId, timer = after, action = r.Action.ToString() });
        await access.NotifyAsync(match, NotificationCategory.TimerAdjustment, NotificationSeverity.Info, "notifications.timer.adjusted",
            new { action = r.Action.ToString() }, false, true, ct);
        await db.SaveChangesAsync(ct);
    }

    private static void Close(ConfirmationWindow window, Game game, ConfirmationCloseReason reason)
    {
        window.Status = ConfirmationWindowStatus.Closed;
        window.CloseReason = reason;
        window.ClosedAt = window.Timer.FinishedAt ?? DateTime.UtcNow;
        if (window.Timer.Status is TimerStatus.Running or TimerStatus.Paused)
        {
            window.Timer.Status = TimerStatus.Ended;
            window.Timer.FinishedAt = window.ClosedAt;
        }
        // Not auto-starting the next game: the Referee decides (§19).
        if (game.Status == GameStatus.AwaitingConfirmation) game.Status = GameStatus.Ready;
    }

    private async Task EnsureOpenAsync(ConfirmationWindow window, Match match, CancellationToken ct)
    {
        if (match.Status != MatchStatus.InProgress || window.Status != ConfirmationWindowStatus.Open)
            throw new BusinessRuleException(MatchErrors.ConfirmationClosed);
        if (await ProcessTimeoutAsync(window, ct))
        {
            await db.SaveChangesAsync(ct);
            throw new BusinessRuleException(MatchErrors.ConfirmationExpired);
        }
    }

    private async Task<(ConfirmationWindow, Match, Game)> LoadAsync(Guid windowId, CancellationToken ct)
    {
        var window = await db.Set<ConfirmationWindow>().FirstOrDefaultAsync(w => w.Id == windowId, ct) ?? throw new NotFoundException(MatchErrors.ConfirmationNotFound);
        return (window, await access.GetMatchAsync(window.MatchId, ct), await access.GetGameAsync(window.GameId, ct));
    }
}
