using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Heroes.Contracts;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Notifications;
using Amos.Modules.Tournaments.Settings;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Matches.Application;

public sealed record SetDraftSlotRequest(Guid? HeroId, Guid? PlayerId);
public sealed record DraftSlotResult(int ActionOrder, Guid? HeroId, Guid? PlayerId, string Status, IReadOnlyList<string> Warnings);
public sealed record TimerControlRequest(TimerAction Action, int? Seconds, string Reason);
public enum TimerAction { Pause, Resume, Reset, Extend, EndEarly }

/// <summary>Draft entry, validation, Global Ban/Pick and Hidden Draft (§20–§22).</summary>
public sealed class DraftService(
    AmosDbContext db,
    MatchAccess access,
    IHeroCatalog heroes,
    IAuditLogger audit,
    ICurrentUser currentUser,
    IClock clock)
{
    /// <summary>
    /// Referee enters/changes one slot (Sequential or Free input — both store the official action order).
    /// Before Save Draft only; afterwards changes go through the Approval Workflow (§20.3).
    /// </summary>
    public async Task<DraftSlotResult> SetSlotAsync(Guid attemptId, int actionOrder, SetDraftSlotRequest r, CancellationToken ct)
    {
        var attempt = await access.GetAttemptAsync(attemptId, ct);
        var match = await access.GetMatchAsync(attempt.MatchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesOperate, ct);
        if (attempt.Status != AttemptStatus.InProgress) throw new BusinessRuleException(MatchErrors.GameInvalidState);
        if (attempt.DraftStatus == DraftStatus.Saved) throw new BusinessRuleException(MatchErrors.DraftAlreadySaved);

        var slots = await db.Set<DraftSlot>().Where(s => s.AttemptId == attemptId).ToListAsync(ct);
        var slot = slots.FirstOrDefault(s => s.ActionOrder == actionOrder) ?? throw new NotFoundException(MatchErrors.DraftSlotNotFound);
        if (slot.Status == DraftSlotStatus.Forfeited) throw new BusinessRuleException(MatchErrors.DraftSlotForfeited);

        var warnings = new List<string>();
        // Previous warnings of this slot no longer describe the current entry.
        await db.Set<DraftViolation>().Where(v => v.AttemptId == attemptId && v.ActionOrder == actionOrder && !v.Resolved)
            .ForEachAsync(v => v.Resolved = true, ct);
        if (r.HeroId is { } heroId)
        {
            var errors = await ValidateHeroAsync(match, attempt, slot, heroId, slots, ct);
            var settings = MatchAccess.Settings(match);
            var integrity = errors.Where(DraftRules.IntegrityCodes.Contains).ToList();
            if (integrity.Count > 0) throw new BusinessRuleException(integrity[0]);
            if (errors.Count > 0)
            {
                if (settings.DraftValidationMode == DraftValidationMode.Strict)
                    throw new BusinessRuleException(errors[0], new Dictionary<string, object?> { ["violations"] = errors });
                // Warning Only: record the real draft, flag and audit the violation, never auto-penalize (§20.4).
                foreach (var code in errors)
                    db.Set<DraftViolation>().Add(new DraftViolation
                    {
                        AttemptId = attemptId, ActionOrder = actionOrder, Code = code, HeroId = heroId, TeamId = slot.TeamId,
                        RecordedAt = clock.UtcNow, RecordedBy = currentUser.UserId,
                    });
                warnings.AddRange(errors);
            }
        }

        if (r.PlayerId is { } playerId)
        {
            if (slot.ActionType != DraftActionType.Pick) throw new BusinessRuleException(MatchErrors.DraftPlayerNotInLineup);
            var inLineup = await db.Set<AttemptLineup>().AnyAsync(l => l.AttemptId == attemptId && l.TeamId == slot.TeamId && l.PlayerId == playerId, ct);
            if (!inLineup) throw new BusinessRuleException(MatchErrors.DraftPlayerNotInLineup);
            if (slots.Any(s => s.Id != slot.Id && s.PlayerId == playerId)) throw new BusinessRuleException(MatchErrors.DraftPlayerAlreadyMapped);
        }

        var old = new { slot.HeroId, slot.PlayerId };
        slot.HeroId = r.HeroId;
        slot.PlayerId = r.HeroId is null ? null : r.PlayerId;
        slot.Status = r.HeroId is null ? DraftSlotStatus.Empty : DraftSlotStatus.Entered;
        slot.UpdatedAt = clock.UtcNow;
        slot.UpdatedBy = currentUser.UserId;
        attempt.DraftVersion++;

        var game = await access.GetGameAsync(attempt.GameId, ct);
        audit.Log(AuditActions.DraftModification, nameof(DraftSlot), slot.Id, old, new { slot.HeroId, slot.PlayerId, warnings },
            scope: new AuditScope(match.TournamentId, match.Id, game.Id));
        var payload = new
        {
            matchId = match.Id, attemptId, draftVersion = attempt.DraftVersion, saved = false,
            slot = new { slot.ActionOrder, slot.HeroId, slot.PlayerId, status = slot.Status.ToString(), slot.TeamId, actionType = slot.ActionType.ToString() },
            warnings,
        };
        PublishDraft(match, attempt, MatchEvents.DraftUpdated, payload);
        await db.SaveChangesAsync(ct);
        return new DraftSlotResult(slot.ActionOrder, slot.HeroId, slot.PlayerId, slot.Status.ToString(), warnings);
    }

    /// <summary>Save Draft = the official draft (§20.3). All pick slots must be filled; empty bans mean "no ban".</summary>
    public async Task SaveAsync(Guid attemptId, CancellationToken ct)
    {
        var attempt = await access.GetAttemptAsync(attemptId, ct);
        var match = await access.GetMatchAsync(attempt.MatchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesOperate, ct);
        if (attempt.Status != AttemptStatus.InProgress) throw new BusinessRuleException(MatchErrors.GameInvalidState);
        if (attempt.DraftStatus == DraftStatus.Saved) throw new BusinessRuleException(MatchErrors.DraftAlreadySaved);
        var slots = await db.Set<DraftSlot>().Where(s => s.AttemptId == attemptId).OrderBy(s => s.ActionOrder).ToListAsync(ct);
        if (slots.Any(s => s.ActionType == DraftActionType.Pick && s.Status != DraftSlotStatus.Entered))
            throw new BusinessRuleException(MatchErrors.DraftIncomplete);

        attempt.DraftStatus = DraftStatus.Saved;
        attempt.DraftSavedAt = clock.UtcNow;
        attempt.DraftSavedBy = currentUser.UserId;
        var game = await access.GetGameAsync(attempt.GameId, ct);
        audit.Log(AuditActions.DraftConfirmation, nameof(GameAttempt), attempt.Id, null,
            slots.Select(s => new { s.ActionOrder, s.TeamId, s.ActionType, s.HeroId, s.PlayerId, s.Status }), scope: new AuditScope(match.TournamentId, match.Id, game.Id));
        PublishDraft(match, attempt, MatchEvents.DraftSaved, new { matchId = match.Id, attemptId, saved = true, draft = PublicSlots(slots) });
        await TryRevealHiddenDraftAsync(match, attempt, slots, ct);
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Hidden Draft timer controls (§22.2). Never re-hides a revealed draft.</summary>
    public async Task ControlHiddenTimerAsync(Guid attemptId, TimerControlRequest r, CancellationToken ct)
    {
        var attempt = await access.GetAttemptAsync(attemptId, ct);
        var match = await access.GetMatchAsync(attempt.MatchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesControlTimer, ct);
        var reason = Guard.Reason(r.Reason);
        if (!attempt.IsHiddenDraft || attempt.HiddenDraftTimer is null || attempt.Status != AttemptStatus.InProgress)
            throw new BusinessRuleException(MatchErrors.HiddenDraftNotActive);
        if (attempt.HiddenDraftRevealedAt is not null) throw new BusinessRuleException(MatchErrors.HiddenDraftAlreadyRevealed);

        var timer = attempt.HiddenDraftTimer;
        var now = clock.UtcNow;
        var before = TimerView(timer, now);
        TimerOperations.Apply(timer, r.Action, r.Seconds, now);
        var after = TimerView(timer, now);
        var game = await access.GetGameAsync(attempt.GameId, ct);
        audit.Log(AuditActions.TimerAdjustment, "HiddenDraftTimer", attempt.Id, before, new { action = r.Action.ToString(), after }, reason,
            new AuditScope(match.TournamentId, match.Id, game.Id));
        access.PublishAll(match, MatchEvents.HiddenDraftTimer, new { matchId = match.Id, attemptId, timer = after });
        var slots = await db.Set<DraftSlot>().Where(s => s.AttemptId == attemptId).ToListAsync(ct);
        await TryRevealHiddenDraftAsync(match, attempt, slots, ct);
        await db.SaveChangesAsync(ct);
    }

    /// <summary>
    /// Reveal only when the timer has ended AND the draft is saved (§22.1). Either condition alone keeps it hidden.
    /// </summary>
    internal async Task<bool> TryRevealHiddenDraftAsync(Match match, GameAttempt attempt, IReadOnlyList<DraftSlot> slots, CancellationToken ct)
    {
        if (!attempt.IsHiddenDraft || attempt.HiddenDraftRevealedAt is not null || attempt.HiddenDraftTimer is null) return false;
        attempt.HiddenDraftTimer.CheckExpiry(clock.UtcNow);
        if (!attempt.HiddenDraftTimer.IsFinished || attempt.DraftStatus != DraftStatus.Saved) return false;

        attempt.HiddenDraftRevealedAt = clock.UtcNow;
        audit.Log(AuditActions.HiddenDraftReveal, nameof(GameAttempt), attempt.Id, scope: new AuditScope(match.TournamentId, match.Id, attempt.GameId));
        access.PublishAll(match, MatchEvents.HiddenDraftRevealed, new { matchId = match.Id, attemptId = attempt.Id, draft = PublicSlots(slots) });
        await access.NotifyAsync(match, NotificationCategory.HiddenDraftReveal, NotificationSeverity.Important, "notifications.draft.hiddenRevealed",
            null, false, true, ct);
        return true;
    }

    /// <summary>
    /// A finished game's hidden draft is no longer secret (the game was played or ended by a penalty): reveal it so
    /// history and OBS never keep a permanently hidden draft.
    /// </summary>
    internal async Task RevealFinishedAttemptAsync(Match match, GameAttempt attempt, CancellationToken ct)
    {
        if (!attempt.IsHiddenDraft || attempt.HiddenDraftRevealedAt is not null || attempt.Status == AttemptStatus.InProgress) return;
        attempt.HiddenDraftRevealedAt = clock.UtcNow;
        if (attempt.HiddenDraftTimer is { IsFinished: false } timer)
        {
            timer.Status = TimerStatus.Ended;
            timer.FinishedAt = attempt.HiddenDraftRevealedAt;
        }
        var slots = await db.Set<DraftSlot>().Where(s => s.AttemptId == attempt.Id).ToListAsync(ct);
        audit.Log(AuditActions.HiddenDraftReveal, nameof(GameAttempt), attempt.Id, null, new { reason = "GameFinished" },
            scope: new AuditScope(match.TournamentId, match.Id, attempt.GameId));
        access.PublishAll(match, MatchEvents.HiddenDraftRevealed, new { matchId = match.Id, attemptId = attempt.Id, draft = PublicSlots(slots) });
    }

    public async Task<IReadOnlyList<string>> ValidateHeroAsync(Match match, GameAttempt attempt, DraftSlot slot, Guid heroId, IReadOnlyList<DraftSlot> slots, CancellationToken ct)
    {
        var settings = MatchAccess.Settings(match);
        var game = await access.GetGameAsync(attempt.GameId, ct);
        var all = await heroes.GetAllAsync(ct);
        var available = game.IsDecidingGame && settings.DecidingGameRulesApply && settings.DecidingGame.AvailableHeroIds is { } d ? d : settings.AvailableHeroIds;
        var used = settings.GlobalBanPickEnabled && !attempt.IgnoreGlobalBanPick
            ? (await access.UsedHeroesAsync(match, game.GameNumber, ct)).GetValueOrDefault(slot.TeamId) ?? []
            : [];
        var ctx = new DraftValidationContext(
            all.Where(h => h.IsActive).Select(h => h.Id).ToHashSet(),
            all.Select(h => h.Id).ToHashSet(),
            available?.ToHashSet(),
            settings.DisabledHeroIds.ToHashSet(),
            slots,
            used,
            settings.GlobalBanPickEnabled && !attempt.IgnoreGlobalBanPick,
            attempt.AllowMirrorPick);
        return DraftRules.Validate(slot, heroId, ctx);
    }

    /// <summary>Draft events never reach Team/OBS while a Hidden Draft is unrevealed (§22.1, §44).</summary>
    private void PublishDraft(Match match, GameAttempt attempt, string eventName, object payload)
    {
        if (attempt.IsDraftVisibleToPublic) access.PublishAll(match, eventName, payload);
        else access.PublishReferees(match, eventName, payload);
    }

    public static object PublicSlots(IEnumerable<DraftSlot> slots) => slots.OrderBy(s => s.ActionOrder).Select(s => new
    {
        s.ActionOrder, s.Phase, side = s.Side.ToString(), s.TeamId, actionType = s.ActionType.ToString(), s.HeroId, s.PlayerId, status = s.Status.ToString(),
    }).ToList();

    public static object TimerView(TimerState t, DateTime now) => new
    {
        status = t.Status.ToString(), durationSeconds = t.DurationSeconds, remainingSeconds = Math.Round(t.RemainingSeconds(now), 1),
        expiresAt = t.ExpiresAt, startedAt = t.StartedAt, serverTime = now,
    };
}

public static class TimerOperations
{
    /// <summary>Pause / Resume / Reset / Extend / End Early on a server-side timer (§22.2, §26.2).</summary>
    public static void Apply(TimerState timer, TimerAction action, int? seconds, DateTime now)
    {
        timer.CheckExpiry(now);
        switch (action)
        {
            case TimerAction.Pause when timer.Status == TimerStatus.Running:
                timer.Status = TimerStatus.Paused;
                timer.PausedAt = now;
                break;
            case TimerAction.Resume when timer.Status == TimerStatus.Paused:
                timer.PausedSeconds += (now - timer.PausedAt!.Value).TotalSeconds;
                timer.PausedAt = null;
                timer.Status = TimerStatus.Running;
                break;
            case TimerAction.Reset when timer.Status is TimerStatus.Running or TimerStatus.Paused or TimerStatus.Expired:
                timer.StartedAt = now;
                timer.PausedAt = null;
                timer.PausedSeconds = 0;
                if (seconds is > 0 and <= 3600) timer.DurationSeconds = seconds.Value;
                timer.Status = TimerStatus.Running;
                timer.FinishedAt = null;
                break;
            case TimerAction.Extend when seconds is > 0 and <= 3600 && timer.Status is TimerStatus.Running or TimerStatus.Paused:
                timer.DurationSeconds += seconds!.Value;
                break;
            case TimerAction.Extend when seconds is > 0 and <= 3600 && timer.Status == TimerStatus.Expired:
                // Extending an expired timer restarts the countdown with the extra time.
                timer.StartedAt = now;
                timer.PausedSeconds = 0;
                timer.DurationSeconds = seconds!.Value;
                timer.Status = TimerStatus.Running;
                timer.FinishedAt = null;
                break;
            case TimerAction.EndEarly when timer.Status is TimerStatus.Running or TimerStatus.Paused:
                timer.Status = TimerStatus.Ended;
                timer.FinishedAt = now;
                timer.PausedAt = null;
                break;
            default:
                throw new BusinessRuleException(MatchErrors.TimerInvalidAction, new Dictionary<string, object?> { ["action"] = action.ToString(), ["status"] = timer.Status.ToString() });
        }
    }
}
