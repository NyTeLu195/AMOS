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

/// <param name="ApplyImmediately">Apply at once without the target team's acceptance (needs Matches.OverrideWithoutAcceptance).</param>
public sealed record CreateOverrideRequest(Guid GameId, Guid TargetTeamId, DraftSide? TargetTeamSide, IReadOnlyList<LineupEntry>? Lineup, string Reason,
    bool ApplyImmediately = false);
public sealed record OverrideResponseRequest(string? Password, string? Note);
public sealed record OverrideData(Guid BlueTeamId, Guid RedTeamId, IReadOnlyList<LineupEntry> Lineup);
public sealed record OverrideDto(Guid Id, Guid MatchId, Guid GameId, int GameNumber, Guid TargetTeamId, Guid OpponentTeamId,
    OverrideData Previous, OverrideData Proposed, string Reason, Guid RequestedBy, DateTime RequestedAt, object Timer, string Status,
    Guid? RespondedBy, DateTime? RespondedAt, string? ResponseNote);

/// <summary>
/// Referee Override Case 2 (§27.2, ADR-052): changing a team's data after confirmation/timeout needs that team's (the target
/// team's) Accept within the Override Confirmation Timer. Reject or timeout cancels only the override; nothing is force-applied.
/// Once applied, the other team only acknowledges that it received the change (side / lineup notices, with OBS).
/// A referee with Matches.OverrideWithoutAcceptance may apply it at once instead (status Applied, audited with the reason).
/// </summary>
public sealed class OverrideService(
    AmosDbContext db,
    MatchAccess access,
    IPasswordReauthenticator reauth,
    IParticipantSuspensionChecker suspensions,
    IAuditLogger audit,
    ICurrentUser currentUser,
    IClock clock)
{
    public async Task<OverrideDto> CreateAsync(Guid matchId, CreateOverrideRequest r, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(matchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesOverride, ct);
        if (r.ApplyImmediately) currentUser.RequirePermission(Permissions.MatchesOverrideWithoutAcceptance);
        var reason = Guard.Reason(r.Reason);
        var game = await access.GetGameAsync(r.GameId, ct);
        if (game.MatchId != matchId || game.Status is not (GameStatus.Ready or GameStatus.AwaitingConfirmation) || match.Status != MatchStatus.InProgress)
            throw new BusinessRuleException(MatchErrors.GameInvalidState);
        if (r.TargetTeamId != match.TeamAId && r.TargetTeamId != match.TeamBId) throw new BusinessRuleException(MatchErrors.NotParticipant);

        // Before the team confirmed and before the deadline, the Referee uses Assist (Case 1) instead.
        var window = await db.Set<ConfirmationWindow>().FirstOrDefaultAsync(w => w.GameId == game.Id, ct);
        if (window is { Status: ConfirmationWindowStatus.Open })
        {
            var tc = await db.Set<TeamConfirmation>().FirstAsync(t => t.WindowId == window.Id && t.TeamId == r.TargetTeamId, ct);
            if (tc.Status == TeamConfirmationStatus.Pending) throw new BusinessRuleException(MatchErrors.OverrideUseAssist);
        }
        if (await db.Set<OverrideRequest>().AnyAsync(o => o.GameId == game.Id && o.Status == OverrideStatus.Pending, ct))
            throw new ConflictException(MatchErrors.OverridePending);

        var settings = MatchAccess.Settings(match);
        var previousLineup = await access.GameLineupAsync(game.Id, r.TargetTeamId, ct);
        var lineup = r.Lineup ?? previousLineup;
        var roster = await access.ValidateLineupAsync(match, r.TargetTeamId, lineup, suspensions, clock.UtcNow, ct);
        var swap = LineupRules.ValidateNoSwap(previousLineup, lineup);
        if (swap is not null) throw new BusinessRuleException(swap);
        var opponent = MatchAccess.Opponent(match, r.TargetTeamId);
        var (blue, red) = r.TargetTeamSide switch
        {
            DraftSide.Blue => (r.TargetTeamId, opponent),
            DraftSide.Red => (opponent, r.TargetTeamId),
            _ => (game.BlueTeamId, game.RedTeamId),
        };

        var previous = new OverrideData(game.BlueTeamId, game.RedTeamId, previousLineup);
        var proposed = new OverrideData(blue, red, lineup);
        var now = clock.UtcNow;
        var request = new OverrideRequest
        {
            MatchId = matchId, GameId = game.Id, TargetTeamId = r.TargetTeamId, OpponentTeamId = opponent,
            PreviousDataJson = SettingsJson.Serialize(previous),
            ProposedDataJson = SettingsJson.Serialize(proposed),
            Reason = reason, RequestedBy = currentUser.RequireUserId(), RequestedAt = now,
            Timer = TimerState.Start(now, settings.OverrideConfirmationTimeLimitSeconds),
            Status = OverrideStatus.Pending,
        };
        db.Set<OverrideRequest>().Add(request);
        audit.Log(AuditActions.RefereeOverride, nameof(OverrideRequest), request.Id, request.PreviousDataJson, request.ProposedDataJson, reason,
            new AuditScope(match.TournamentId, match.Id, game.Id));

        if (r.ApplyImmediately)
        {
            // Applied by the referee alone: no acceptance step, so the timer ends at once.
            request.Status = OverrideStatus.Applied;
            request.RespondedBy = request.RequestedBy;
            request.RespondedAt = now;
            request.Timer.Status = TimerStatus.Ended;
            request.Timer.FinishedAt = now;
            await ApplyAsync(match, game, request, previous, proposed, roster, ct);
            audit.Log(AuditActions.RefereeOverride, nameof(OverrideRequest), request.Id, null, new { status = request.Status.ToString() },
                "Applied without the target team's acceptance", new AuditScope(match.TournamentId, match.Id, game.Id));
            var applied = ToDto(request, game.GameNumber);
            access.PublishAll(match, MatchEvents.OverrideResolved, applied);
            await access.NotifyAsync(match, NotificationCategory.RefereeOverride, NotificationSeverity.Important, "notifications.override.applied",
                new { gameNumber = game.GameNumber, targetTeamId = r.TargetTeamId }, obsAcknowledgement: true, includeTeams: true, ct);
            await db.SaveChangesAsync(ct);
            return applied;
        }

        var dto = ToDto(request, game.GameNumber);
        access.PublishAll(match, MatchEvents.OverrideRequested, dto);
        await access.NotifyAsync(match, NotificationCategory.RefereeOverride, NotificationSeverity.Critical, "notifications.override.requested",
            new { gameNumber = game.GameNumber, targetTeamId = r.TargetTeamId }, obsAcknowledgement: true, includeTeams: true, ct);
        await db.SaveChangesAsync(ct);
        return dto;
    }

    /// <summary>
    /// Writes the proposed sides / lineup to the game and the target team's confirmation, then notifies OBS and the other
    /// team, which must acknowledge that it received the change.
    /// </summary>
    private async Task ApplyAsync(Match match, Game game, OverrideRequest request, OverrideData previous, OverrideData proposed,
        IReadOnlyDictionary<Guid, string> roster, CancellationToken ct)
    {
        var targetTeamId = request.TargetTeamId;
        game.BlueTeamId = proposed.BlueTeamId;
        game.RedTeamId = proposed.RedTeamId;
        await access.SetGameLineupAsync(game.Id, targetTeamId, proposed.Lineup, roster, ct);
        var window = await db.Set<ConfirmationWindow>().FirstOrDefaultAsync(w => w.GameId == game.Id, ct);
        if (window is not null)
        {
            var tc = await db.Set<TeamConfirmation>().FirstOrDefaultAsync(x => x.WindowId == window.Id && x.TeamId == targetTeamId, ct);
            if (tc is { Status: TeamConfirmationStatus.Confirmed })
            {
                tc.ConfirmedLineupJson = SettingsJson.Serialize(proposed.Lineup);
                if (proposed.BlueTeamId != previous.BlueTeamId)
                    tc.ConfirmedSide = proposed.BlueTeamId == targetTeamId ? DraftSide.Blue : DraftSide.Red;
            }
        }
        // OBS gets the resulting sides / substitutions in detail; the override itself is not an OBS notification (ADR-044).
        if (proposed.BlueTeamId != previous.BlueTeamId)
            await access.NotifySidesAsync(match, game, null, changed: true, byReferee: true, request.OpponentTeamId, ct);
        await access.NotifySubstitutionsAsync(match, game, targetTeamId, previous.Lineup, proposed.Lineup, roster, byReferee: true, request.OpponentTeamId, ct);
    }

    public Task AcceptAsync(Guid id, OverrideResponseRequest r, CancellationToken ct) => RespondAsync(id, accept: true, r, ct);
    public Task RejectAsync(Guid id, OverrideResponseRequest r, CancellationToken ct) => RespondAsync(id, accept: false, r, ct);

    private async Task RespondAsync(Guid id, bool accept, OverrideResponseRequest r, CancellationToken ct)
    {
        var request = await db.Set<OverrideRequest>().FirstOrDefaultAsync(o => o.Id == id, ct) ?? throw new NotFoundException(MatchErrors.OverrideNotFound);
        var match = await access.GetMatchAsync(request.MatchId, ct);
        var teamId = await access.RequireParticipatingTeamAsync(match, ct);
        // The team whose side / lineup changes answers; the other team only acknowledges the applied change.
        if (teamId != request.TargetTeamId) throw new ForbiddenException(MatchErrors.OverrideNotTargetTeam);
        if (MatchAccess.Settings(match).OverridePasswordConfirmation) await reauth.VerifyCurrentUserPasswordAsync(r.Password ?? string.Empty, ct);
        if (request.Status != OverrideStatus.Pending) throw new ConflictException(MatchErrors.OverrideNotPending);
        if (await ExpireIfDueAsync(request, ct))
        {
            await db.SaveChangesAsync(ct);
            throw new BusinessRuleException(MatchErrors.OverrideNotPending);
        }

        var game = await access.GetGameAsync(request.GameId, ct);
        request.Status = accept ? OverrideStatus.Accepted : OverrideStatus.Rejected;
        request.RespondedBy = currentUser.UserId;
        request.RespondedAt = clock.UtcNow;
        request.ResponseNote = Guard.Optional(r.Note, "note", 1000);
        request.Timer.Status = TimerStatus.Ended;
        request.Timer.FinishedAt = request.RespondedAt;
        if (accept)
        {
            if (game.Status is not (GameStatus.Ready or GameStatus.AwaitingConfirmation)) throw new BusinessRuleException(MatchErrors.GameInvalidState);
            // Data version: the override was prepared against a specific state; if sides or the target lineup changed
            // since (e.g. the other team confirmed a side), applying it would silently undo a valid confirmation.
            var previous = SettingsJson.Deserialize<OverrideData>(request.PreviousDataJson)!;
            var currentLineup = await access.GameLineupAsync(game.Id, request.TargetTeamId, ct);
            if (previous.BlueTeamId != game.BlueTeamId || previous.RedTeamId != game.RedTeamId || !LineupRules.SameLineup(previous.Lineup, currentLineup))
                throw new ConflictException(MatchErrors.OverrideDataChanged);
            var proposed = SettingsJson.Deserialize<OverrideData>(request.ProposedDataJson)!;
            var roster = await access.ValidateLineupAsync(match, request.TargetTeamId, proposed.Lineup, suspensions, clock.UtcNow, ct);
            await ApplyAsync(match, game, request, previous, proposed, roster, ct);
        }
        audit.Log(AuditActions.RefereeOverride, nameof(OverrideRequest), request.Id, null, new { status = request.Status.ToString(), request.ResponseNote },
            accept ? "Accepted by the target team" : "Rejected by the target team", new AuditScope(match.TournamentId, match.Id, game.Id));
        access.PublishAll(match, MatchEvents.OverrideResolved, ToDto(request, game.GameNumber));
        await access.NotifyAsync(match, NotificationCategory.RefereeOverride, NotificationSeverity.Important,
            accept ? "notifications.override.accepted" : "notifications.override.rejected", new { gameNumber = game.GameNumber }, obsAcknowledgement: accept, includeTeams: true, ct);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (ConflictException)
        {
            throw new ConflictException(MatchErrors.OverrideNotPending);
        }
    }

    public async Task CancelAsync(Guid id, string reason, CancellationToken ct)
    {
        reason = Guard.Reason(reason);
        var request = await db.Set<OverrideRequest>().FirstOrDefaultAsync(o => o.Id == id, ct) ?? throw new NotFoundException(MatchErrors.OverrideNotFound);
        var match = await access.GetMatchAsync(request.MatchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesOverride, ct);
        if (request.Status != OverrideStatus.Pending) throw new BusinessRuleException(MatchErrors.OverrideNotPending);
        request.Status = OverrideStatus.Cancelled;
        request.Timer.Status = TimerStatus.Ended;
        request.Timer.FinishedAt = clock.UtcNow;
        var game = await access.GetGameAsync(request.GameId, ct);
        audit.Log(AuditActions.RefereeOverride, nameof(OverrideRequest), request.Id, null, new { status = "Cancelled" }, reason, new AuditScope(match.TournamentId, match.Id, game.Id));
        access.PublishAll(match, MatchEvents.OverrideResolved, ToDto(request, game.GameNumber));
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Expired override: cancelled automatically, never force-applied (§27.2).</summary>
    public async Task<bool> ExpireIfDueAsync(OverrideRequest request, CancellationToken ct)
    {
        if (request.Status != OverrideStatus.Pending || !request.Timer.CheckExpiry(clock.UtcNow)) return false;
        request.Status = OverrideStatus.Expired;
        var match = await access.GetMatchAsync(request.MatchId, ct);
        var game = await access.GetGameAsync(request.GameId, ct);
        audit.Log(AuditActions.RefereeOverride, nameof(OverrideRequest), request.Id, null, new { status = "Expired" }, "Override confirmation timeout",
            new AuditScope(match.TournamentId, match.Id, game.Id));
        access.PublishAll(match, MatchEvents.OverrideResolved, ToDto(request, game.GameNumber));
        return true;
    }

    public async Task<IReadOnlyList<OverrideDto>> ListAsync(Guid matchId, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(matchId, ct);
        var viewer = await access.ResolveViewerAsync(match, ct);
        var requests = await db.Set<OverrideRequest>().AsNoTracking().Where(o => o.MatchId == matchId).OrderByDescending(o => o.RequestedAt).ToListAsync(ct);
        var games = await db.Set<Game>().AsNoTracking().Where(g => g.MatchId == matchId).ToDictionaryAsync(g => g.Id, g => g.GameNumber, ct);
        return requests.Select(r => ToDto(r, games.GetValueOrDefault(r.GameId))).ToList();
    }

    private OverrideDto ToDto(OverrideRequest r, int gameNumber) => new(r.Id, r.MatchId, r.GameId, gameNumber, r.TargetTeamId, r.OpponentTeamId,
        SettingsJson.Deserialize<OverrideData>(r.PreviousDataJson)!, SettingsJson.Deserialize<OverrideData>(r.ProposedDataJson)!, r.Reason,
        r.RequestedBy, r.RequestedAt, DraftService.TimerView(r.Timer, clock.UtcNow), r.Status.ToString(), r.RespondedBy, r.RespondedAt, r.ResponseNote);
}
