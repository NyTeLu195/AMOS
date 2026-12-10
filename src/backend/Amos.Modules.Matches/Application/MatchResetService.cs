using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Realtime;
using Amos.BuildingBlocks.Security;
using Amos.Modules.Matches.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;

namespace Amos.Modules.Matches.Application;

/// <summary>A reason that prevents (Blocking) or should be acknowledged before (Warning) a match reset.</summary>
public sealed record MatchResetIssue(string Code, bool Blocking, IReadOnlyDictionary<string, object?>? Parameters = null);

/// <summary>Other modules report data that depends on a match (discipline records, bracket progression, Swiss pairings).</summary>
public interface IMatchResetGuard
{
    Task<IReadOnlyList<MatchResetIssue>> CheckAsync(Match match, CancellationToken ct);
}

public sealed record MatchResetCounts(int Games, int Attempts, int DraftSlots, int Confirmations, int Overrides, int Substitutions, int ChangeRequests, int Statistics);

public sealed record MatchResetPreview(bool Enabled, bool CanReset, string Status, string Code, MatchResetCounts Counts, IReadOnlyList<MatchResetIssue> Issues);

public sealed record ResetMatchRequest(string Reason, string ConfirmationCode);

/// <summary>
/// Test support (ADR-040): returns a match to "Scheduled" as if it had just been created – same code, teams, schedule,
/// Best Of and settings override – by removing its operational data (games, attempts, drafts, lineups, confirmations,
/// overrides, substitutions, statistics, change requests, room presence). Enabled only by configuration
/// (<c>Matches:ResetEnabled</c>), permission <c>Matches.Reset</c>, mandatory reason and typed match code; audited with a
/// summary of what was removed. Refused while other data depends on the match (discipline records, later bracket matches).
/// </summary>
public sealed class MatchResetService(
    AmosDbContext db,
    MatchAccess access,
    IEnumerable<IMatchResetGuard> guards,
    IEnumerable<IMatchResultObserver> observers,
    Amos.Modules.Identity.Application.IStrategyRoomDevices strategyRooms,
    IAuditLogger audit,
    ICurrentUser currentUser,
    IConfiguration configuration)
{
    public bool Enabled => configuration.GetValue("Matches:ResetEnabled", false);

    public async Task<MatchResetPreview> PreviewAsync(Guid matchId, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.MatchesReset);
        var match = await access.GetMatchAsync(matchId, ct);
        var (counts, issues) = await InspectAsync(match, ct);
        return new MatchResetPreview(Enabled, Enabled && issues.All(i => !i.Blocking), match.Status.ToString(), match.Code, counts, issues);
    }

    public async Task ResetAsync(Guid matchId, ResetMatchRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.MatchesReset);
        if (!Enabled) throw new BusinessRuleException(MatchErrors.ResetDisabled);
        var reason = Guard.Reason(r.Reason);
        await db.InTransactionAsync(async () =>
        {
            var match = await access.GetMatchAsync(matchId, ct);
            if (!string.Equals(r.ConfirmationCode?.Trim(), match.Code, StringComparison.OrdinalIgnoreCase))
                throw new ValidationException(MatchErrors.ResetConfirmationMismatch);
            var (counts, issues) = await InspectAsync(match, ct);
            var blockers = issues.Where(i => i.Blocking).ToList();
            if (blockers.Count > 0)
                throw new BusinessRuleException(MatchErrors.ResetBlocked, new Dictionary<string, object?> { ["issues"] = blockers.Select(b => b.Code).ToList() });
            var wasCompleted = match.Status == MatchStatus.Completed;
            var before = new
            {
                status = match.Status.ToString(), match.TeamAScore, match.TeamBScore, match.ActualTeamAScore, match.ActualTeamBScore,
                match.WinnerTeamId, resultType = match.ResultType.ToString(), match.ActualStartTime, match.ActualEndTime, match.ForceStarted, counts,
            };

            // Tracked deletes (not ExecuteDelete): captured for Cloud synchronization like any other change.
            var gameIds = await db.Set<Game>().Where(g => g.MatchId == match.Id).Select(g => g.Id).ToListAsync(ct);
            var attemptIds = await db.Set<GameAttempt>().Where(a => a.MatchId == match.Id).Select(a => a.Id).ToListAsync(ct);
            var windowIds = await db.Set<ConfirmationWindow>().Where(w => w.MatchId == match.Id).Select(w => w.Id).ToListAsync(ct);
            await RemoveAsync(db.Set<DraftSlot>().Where(x => attemptIds.Contains(x.AttemptId)), ct);
            await RemoveAsync(db.Set<DraftViolation>().Where(x => attemptIds.Contains(x.AttemptId)), ct);
            await RemoveAsync(db.Set<AttemptLineup>().Where(x => attemptIds.Contains(x.AttemptId)), ct);
            await RemoveAsync(db.Set<AttemptResultDetails>().Where(x => attemptIds.Contains(x.AttemptId)), ct);
            await RemoveAsync(db.Set<PlayerGameStatistics>().Where(x => attemptIds.Contains(x.AttemptId)), ct);
            await RemoveAsync(db.Set<TeamGameStatistics>().Where(x => attemptIds.Contains(x.AttemptId)), ct);
            await RemoveAsync(db.Set<SubstitutionRecord>().Where(x => x.MatchId == match.Id), ct);
            await RemoveAsync(db.Set<CampSignature>().Where(x => x.MatchId == match.Id), ct);
            await RemoveAsync(db.Set<BanScreenCheck>().Where(x => x.MatchId == match.Id), ct);
            await RemoveAsync(db.Set<TeamConfirmation>().Where(x => windowIds.Contains(x.WindowId)), ct);
            await RemoveAsync(db.Set<OverrideRequest>().Where(x => x.MatchId == match.Id), ct);
            await RemoveAsync(db.Set<ChangeRequest>().Where(x => x.MatchId == match.Id || (x.GameId != null && gameIds.Contains(x.GameId.Value))), ct);
            await RemoveAsync(db.Set<MatchRoomPresence>().Where(x => x.MatchId == match.Id), ct);
            await db.SaveChangesAsync(ct);
            await RemoveAsync(db.Set<ConfirmationWindow>().Where(x => x.MatchId == match.Id), ct);
            await RemoveAsync(db.Set<GameLineup>().Where(x => gameIds.Contains(x.GameId)), ct);
            await RemoveAsync(db.Set<GameAttempt>().Where(x => x.MatchId == match.Id), ct);
            await db.SaveChangesAsync(ct);
            await RemoveAsync(db.Set<Game>().Where(x => x.MatchId == match.Id), ct);

            match.Status = MatchStatus.Scheduled;
            match.OperationLock = null;
            match.ActualStartTime = null;
            match.ActualEndTime = null;
            match.TeamAScore = match.TeamBScore = match.ActualTeamAScore = match.ActualTeamBScore = 0;
            match.WinnerTeamId = null;
            match.ResultType = MatchResultType.Normal;
            match.ResultPenaltyId = null;
            match.SettingsSnapshotJson = null;
            match.TeamASnapshotJson = null;
            match.TeamBSnapshotJson = null;
            match.ForceStarted = false;
            match.ForceStartReason = null;
            match.PreparedBy = null;
            match.PreparedAt = null;
            match.SelectionConfirmedAt = null;
            match.SelectionConfirmedBy = null;
            match.PostponeReason = null;
            match.CancelReason = null;

            await strategyRooms.ClearForMatchAsync(match.Id, ct);
            audit.Log(AuditActions.MatchReset, nameof(Match), match.Id, before, new { status = nameof(MatchStatus.Scheduled) }, reason,
                new AuditScope(match.TournamentId, match.Id));
            access.PublishAll(match, MatchEvents.SnapshotInvalidated, new { matchId = match.Id, reason = "reset" });
            await db.SaveChangesAsync(ct);
            if (wasCompleted)
                foreach (var o in observers) await o.OnOfficialResultChangedAsync(match.Id, ct);
            await db.SaveChangesAsync(ct);
        }, ct);
    }

    private async Task<(MatchResetCounts, List<MatchResetIssue>)> InspectAsync(Match match, CancellationToken ct)
    {
        var attemptIds = db.Set<GameAttempt>().Where(a => a.MatchId == match.Id).Select(a => a.Id);
        var gameIds = db.Set<Game>().Where(g => g.MatchId == match.Id).Select(g => g.Id);
        var counts = new MatchResetCounts(
            await gameIds.CountAsync(ct),
            await attemptIds.CountAsync(ct),
            await db.Set<DraftSlot>().CountAsync(x => attemptIds.Contains(x.AttemptId) && x.HeroId != null, ct),
            await db.Set<ConfirmationWindow>().CountAsync(x => x.MatchId == match.Id, ct),
            await db.Set<OverrideRequest>().CountAsync(x => x.MatchId == match.Id, ct),
            await db.Set<SubstitutionRecord>().CountAsync(x => x.MatchId == match.Id, ct),
            await db.Set<ChangeRequest>().CountAsync(x => x.MatchId == match.Id || (x.GameId != null && gameIds.Contains(x.GameId.Value)), ct),
            await db.Set<PlayerGameStatistics>().CountAsync(x => attemptIds.Contains(x.AttemptId), ct)
                + await db.Set<TeamGameStatistics>().CountAsync(x => attemptIds.Contains(x.AttemptId), ct));
        var issues = new List<MatchResetIssue>();
        foreach (var g in guards) issues.AddRange(await g.CheckAsync(match, ct));
        return (counts, issues);
    }

    private async Task RemoveAsync<T>(IQueryable<T> rows, CancellationToken ct) where T : class =>
        db.Set<T>().RemoveRange(await rows.ToListAsync(ct));
}
