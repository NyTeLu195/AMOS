using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Matches.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace Amos.Modules.Matches.Application;

/// <summary>
/// Server-side timer processing (ADR-012): confirmation timeouts, override expiry, hidden draft reveal,
/// and closing windows where both teams confirmed concurrently. State lives in the database, so a Local
/// Server restart resumes correctly (§26).
/// </summary>
public sealed class MatchTimerWork(
    AmosDbContext db,
    ConfirmationService confirmations,
    OverrideService overrides,
    DraftService drafts,
    MatchAccess access,
    IClock clock,
    ILogger<MatchTimerWork> logger) : IPeriodicWork
{
    public TimeSpan Interval => TimeSpan.FromSeconds(1);

    public async Task ExecuteAsync(CancellationToken ct)
    {
        var now = clock.UtcNow;
        var openWindows = await db.Set<ConfirmationWindow>().Where(w => w.Status == ConfirmationWindowStatus.Open).ToListAsync(ct);
        foreach (var window in openWindows)
        {
            await GuardAsync(async () =>
            {
                if (await confirmations.ProcessTimeoutAsync(window, ct)) await db.SaveChangesAsync(ct);
                else await confirmations.CloseIfAllConfirmedAsync(window.Id, ct);
            }, ct);
        }

        var pendingOverrides = await db.Set<OverrideRequest>().Where(o => o.Status == OverrideStatus.Pending).ToListAsync(ct);
        foreach (var o in pendingOverrides)
            await GuardAsync(async () => { if (await overrides.ExpireIfDueAsync(o, ct)) await db.SaveChangesAsync(ct); }, ct);

        var finishedHidden = await db.Set<GameAttempt>()
            .Where(a => a.IsHiddenDraft && a.HiddenDraftRevealedAt == null && a.Status == AttemptStatus.Completed).ToListAsync(ct);
        foreach (var attempt in finishedHidden)
        {
            await GuardAsync(async () =>
            {
                await drafts.RevealFinishedAttemptAsync(await access.GetMatchAsync(attempt.MatchId, ct), attempt, ct);
                await db.SaveChangesAsync(ct);
            }, ct);
        }

        var hidden = await db.Set<GameAttempt>()
            .Where(a => a.IsHiddenDraft && a.HiddenDraftRevealedAt == null && a.Status == AttemptStatus.InProgress).ToListAsync(ct);
        foreach (var attempt in hidden)
        {
            await GuardAsync(async () =>
            {
                var match = await access.GetMatchAsync(attempt.MatchId, ct);
                var slots = await db.Set<DraftSlot>().Where(s => s.AttemptId == attempt.Id).ToListAsync(ct);
                var expiredNow = attempt.HiddenDraftTimer?.Status == TimerStatus.Running && attempt.HiddenDraftTimer.RemainingSeconds(now) <= 0;
                if (await drafts.TryRevealHiddenDraftAsync(match, attempt, slots, ct) || expiredNow)
                {
                    if (expiredNow)
                        access.PublishAll(match, MatchEvents.HiddenDraftTimer, new { matchId = match.Id, attemptId = attempt.Id, timer = DraftService.TimerView(attempt.HiddenDraftTimer!, now) });
                    await db.SaveChangesAsync(ct);
                }
            }, ct);
        }
    }

    private async Task GuardAsync(Func<Task> work, CancellationToken ct)
    {
        try
        {
            await work();
        }
        catch (ConflictException)
        {
            // A user request changed the same row first; the next tick re-reads the state.
            db.ChangeTracker.Clear();
        }
        catch (AppException ex)
        {
            logger.LogWarning("Match timer work skipped an item: {Code}", ex.Code);
            db.ChangeTracker.Clear();
        }
    }
}
