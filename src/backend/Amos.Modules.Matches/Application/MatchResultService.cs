using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Notifications;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Matches.Application;

/// <summary>
/// Official-result effects of penalties (§31.5–§31.7). Actual results, drafts, lineups and statistics are never
/// fabricated or overwritten; only the official result changes and is linked to the penalty.
/// </summary>
public sealed class MatchResultService(
    AmosDbContext db,
    MatchAccess access,
    MatchOperationsService operations,
    IEnumerable<IMatchResultObserver> observers,
    IAuditLogger audit,
    IClock clock) : IMatchResultService
{
    public async Task ApplyGameLossAsync(Guid gameId, Guid losingTeamId, Guid penaltyId, bool countGlobalBanPick, bool countStatistics, string reason, CancellationToken ct)
    {
        var game = await access.GetGameAsync(gameId, ct);
        var match = await access.GetMatchAsync(game.MatchId, ct);
        if (losingTeamId != match.TeamAId && losingTeamId != match.TeamBId) throw new BusinessRuleException(MatchErrors.WinnerInvalid);
        if (match.Status is MatchStatus.Cancelled or MatchStatus.Scheduled or MatchStatus.Postponed) throw new BusinessRuleException(MatchErrors.InvalidState);
        var winner = MatchAccess.Opponent(match, losingTeamId);

        await db.InTransactionAsync(async () =>
        {
            var wasCompleted = game.Status == GameStatus.Completed;
            var running = await db.Set<GameAttempt>().FirstOrDefaultAsync(a => a.GameId == gameId && a.Status == AttemptStatus.InProgress, ct);
            var played = wasCompleted || running is not null;
            if (running is not null)
            {
                // Interrupted by the penalty: the attempt ends without an actual winner (nothing invented).
                running.Status = AttemptStatus.Completed;
                running.EndedAt = clock.UtcNow;
                game.OfficialAttemptId = running.Id;
            }

            game.Status = GameStatus.Completed;
            game.OfficialWinnerTeamId = winner;
            game.OfficialLoserTeamId = losingTeamId;
            game.OfficialResultSource = GameResultSource.PenaltyGameLoss;
            game.PenaltyId = penaltyId;
            // A game that was never played cannot contribute heroes or statistics (§31.5).
            game.CountsForGlobalBanPick = played && countGlobalBanPick;
            game.CountsForStatistics = played && countStatistics;
            game.PenaltyDecisionReason = reason;

            // Close a pending confirmation window of this game: it will not be played.
            var window = await db.Set<ConfirmationWindow>().FirstOrDefaultAsync(w => w.GameId == gameId && w.Status == ConfirmationWindowStatus.Open, ct);
            if (window is not null)
            {
                window.Status = ConfirmationWindowStatus.Closed;
                window.Timer.Status = TimerStatus.Ended;
                window.ClosedAt = clock.UtcNow;
            }
            await db.SaveChangesAsync(ct);

            await access.RecomputeScoresAsync(match, ct);
            audit.Log(AuditActions.ResultModification, nameof(Game), game.Id, new { wasCompleted }, new { winner, losingTeamId, penaltyId, countGlobalBanPick, countStatistics },
                reason, new AuditScope(match.TournamentId, match.Id, game.Id));
            access.PublishAll(match, MatchEvents.ResultChanged, new { matchId = match.Id, gameId, teamAScore = match.TeamAScore, teamBScore = match.TeamBScore, penaltyId });
            await access.NotifyAsync(match, NotificationCategory.Penalty, NotificationSeverity.Critical, "notifications.penalty.gameLoss",
                new { gameNumber = game.GameNumber, losingTeamId }, obsAcknowledgement: true, includeTeams: true, ct);

            var isLatest = !await db.Set<Game>().AnyAsync(g => g.MatchId == match.Id && g.GameNumber > game.GameNumber, ct);
            if (match.Status == MatchStatus.InProgress && isLatest)
                await operations.AdvanceAfterGameAsync(match, game, sideChooserOverride: null, ct); // Referee decides the side right afterwards
            else
                await MatchResultFlow.ReconcileSeriesStateAsync(db, access, operations, observers, match, clock, ct);
            await db.SaveChangesAsync(ct);
        }, ct);
    }

    public async Task ApplyMatchLossAsync(Guid matchId, Guid losingTeamId, MatchResultType resultType, Guid penaltyId, string reason, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(matchId, ct);
        if (losingTeamId != match.TeamAId && losingTeamId != match.TeamBId) throw new BusinessRuleException(MatchErrors.WinnerInvalid);
        if (resultType == MatchResultType.Normal || match.Status == MatchStatus.Cancelled) throw new BusinessRuleException(MatchErrors.InvalidState);

        await db.InTransactionAsync(async () =>
        {
            var bestOf = await access.BestOfAsync(match, ct);
            var (w, l) = SeriesRules.MatchLossScore(bestOf);
            var old = new { match.TeamAScore, match.TeamBScore, match.ResultType, match.Status };
            var winner = MatchAccess.Opponent(match, losingTeamId);
            match.ResultType = resultType;
            match.ResultPenaltyId = penaltyId;
            match.WinnerTeamId = winner;
            match.TeamAScore = winner == match.TeamAId ? w : l;
            match.TeamBScore = winner == match.TeamBId ? w : l;

            var running = await db.Set<GameAttempt>().Where(a => a.MatchId == matchId && a.Status == AttemptStatus.InProgress).ToListAsync(ct);
            foreach (var a in running)
            {
                a.Status = AttemptStatus.Completed;
                a.EndedAt = clock.UtcNow;
            }
            var pendingGames = await db.Set<Game>().Where(g => g.MatchId == matchId && g.Status != GameStatus.Completed).ToListAsync(ct);
            foreach (var g in pendingGames) g.Status = GameStatus.NotPlayed;
            var windows = await db.Set<ConfirmationWindow>().Where(x => x.MatchId == matchId && x.Status == ConfirmationWindowStatus.Open).ToListAsync(ct);
            foreach (var x in windows)
            {
                x.Status = ConfirmationWindowStatus.Closed;
                x.Timer.Status = TimerStatus.Ended;
                x.ClosedAt = clock.UtcNow;
            }

            if (match.Status is MatchStatus.Preparing or MatchStatus.WaitingForTeams or MatchStatus.InProgress)
                match.Status = MatchStatus.PendingFinalization; // the Referee still performs End Match (§35)
            else if (match.Status is MatchStatus.Scheduled or MatchStatus.Postponed)
            {
                // Walkover / forfeit of a match that never started: official result only, no fake games.
                match.Status = MatchStatus.Completed;
                match.ActualEndTime = clock.UtcNow;
            }
            await db.SaveChangesAsync(ct);
            await access.RecomputeScoresAsync(match, ct);

            audit.Log(AuditActions.ResultModification, nameof(Match), match.Id, old,
                new { match.TeamAScore, match.TeamBScore, resultType, penaltyId, match.ActualTeamAScore, match.ActualTeamBScore }, reason,
                new AuditScope(match.TournamentId, match.Id));
            access.PublishAll(match, MatchEvents.ResultChanged, new { matchId, teamAScore = match.TeamAScore, teamBScore = match.TeamBScore, resultType = resultType.ToString() });
            await access.NotifyAsync(match, NotificationCategory.Penalty, NotificationSeverity.Critical, "notifications.penalty.matchLoss",
                new { losingTeamId, resultType = resultType.ToString() }, obsAcknowledgement: true, includeTeams: true, ct);
            if (match.Status == MatchStatus.Completed)
                foreach (var o in observers) await o.OnOfficialResultChangedAsync(match.Id, ct);
            await db.SaveChangesAsync(ct);
        }, ct);
    }

    public async Task RevertPenaltyAsync(Guid penaltyId, string reason, CancellationToken ct)
    {
        await db.InTransactionAsync(async () =>
        {
            var matches = await db.Set<Match>().Where(m => m.ResultPenaltyId == penaltyId).ToListAsync(ct);
            var games = await db.Set<Game>().Where(g => g.PenaltyId == penaltyId).ToListAsync(ct);
            var affected = matches.Select(m => m.Id).Union(games.Select(g => g.MatchId)).Distinct().ToList();

            foreach (var game in games)
            {
                var attempt = game.OfficialAttemptId is { } aid ? await db.Set<GameAttempt>().FirstOrDefaultAsync(a => a.Id == aid, ct) : null;
                game.PenaltyId = null;
                game.CountsForGlobalBanPick = true;
                game.CountsForStatistics = true;
                if (attempt?.ActualWinnerTeamId is { } actual)
                {
                    var m = await access.GetMatchAsync(game.MatchId, ct);
                    game.OfficialWinnerTeamId = actual;
                    game.OfficialLoserTeamId = MatchAccess.Opponent(m, actual);
                    game.OfficialResultSource = GameResultSource.Played;
                }
                else
                {
                    // No actual result exists: the game returns to "not played" (a Remake / replay is a Referee decision).
                    game.OfficialWinnerTeamId = null;
                    game.OfficialLoserTeamId = null;
                    game.OfficialResultSource = null;
                    game.Status = GameStatus.NotPlayed;
                }
            }
            foreach (var m in matches)
            {
                m.ResultType = MatchResultType.Normal;
                m.ResultPenaltyId = null;
            }
            await db.SaveChangesAsync(ct);

            foreach (var matchId in affected)
            {
                var m = await access.GetMatchAsync(matchId, ct);
                var old = new { m.TeamAScore, m.TeamBScore };
                await access.RecomputeScoresAsync(m, ct);
                audit.Log(AuditActions.PenaltyRevocation, nameof(Match), m.Id, old, new { m.TeamAScore, m.TeamBScore, penaltyId }, reason, new AuditScope(m.TournamentId, m.Id));
                access.PublishAll(m, MatchEvents.ResultChanged, new { matchId, teamAScore = m.TeamAScore, teamBScore = m.TeamBScore, revertedPenaltyId = penaltyId });
                await access.NotifyAsync(m, NotificationCategory.ResultModification, NotificationSeverity.Critical, "notifications.penalty.revoked",
                    new { matchCode = m.Code }, obsAcknowledgement: true, includeTeams: false, ct);
                var hasGames = await db.Set<Game>().AnyAsync(g => g.MatchId == m.Id && g.Status == GameStatus.Completed, ct);
                if (m.Status == MatchStatus.Completed && !hasGames && m.ActualStartTime is null)
                {
                    // Walkover/forfeit of a match that never started is revoked: the match goes back to the schedule.
                    m.Status = MatchStatus.Scheduled;
                    m.ActualEndTime = null;
                    m.WinnerTeamId = null;
                    foreach (var o in observers) await o.OnOfficialResultChangedAsync(m.Id, ct);
                }
                else
                {
                    await MatchResultFlow.ReconcileSeriesStateAsync(db, access, operations, observers, m, clock, ct);
                }
            }
            await db.SaveChangesAsync(ct);
        }, ct);
    }

    public async Task VoidMatchResultAsync(Guid matchId, Guid penaltyId, string reason, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(matchId, ct);
        if (match.Status != MatchStatus.Completed) throw new BusinessRuleException(MatchErrors.InvalidState);
        var old = new { match.TeamAScore, match.TeamBScore, match.ResultType };
        match.ResultType = MatchResultType.Voided;
        match.ResultPenaltyId = penaltyId;
        match.TeamAScore = 0;
        match.TeamBScore = 0;
        match.WinnerTeamId = null;
        audit.Log(AuditActions.ResultModification, nameof(Match), match.Id, old, new { resultType = "Voided", penaltyId }, reason, new AuditScope(match.TournamentId, match.Id));
        access.PublishAll(match, MatchEvents.ResultChanged, new { matchId, voided = true, penaltyId });
        foreach (var o in observers) await o.OnOfficialResultChangedAsync(match.Id, ct);
        await db.SaveChangesAsync(ct);
    }

    public async Task CancelUnplayedMatchAsync(Guid matchId, Guid penaltyId, string reason, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(matchId, ct);
        if (match.Status is not (MatchStatus.Scheduled or MatchStatus.Postponed)) throw new BusinessRuleException(MatchErrors.InvalidState);
        var old = match.Status;
        match.Status = MatchStatus.Cancelled;
        match.CancelReason = reason;
        match.ResultPenaltyId = penaltyId;
        audit.Log(AuditActions.MatchScheduling, nameof(Match), match.Id, new { status = old.ToString() }, new { status = "Cancelled", penaltyId }, reason, new AuditScope(match.TournamentId, match.Id));
        access.PublishAll(match, MatchEvents.Updated, new { matchId });
        await db.SaveChangesAsync(ct);
    }

    public async Task<IReadOnlyList<MatchScopeInfo>> TeamMatchesAsync(Guid seasonId, Guid teamId, CancellationToken ct) =>
        await db.Set<Match>().AsNoTracking().Where(m => m.SeasonId == seasonId && (m.TeamAId == teamId || m.TeamBId == teamId))
            .OrderBy(m => m.ScheduledStartTime).Select(m => new MatchScopeInfo(m.Id, m.TournamentId, m.SeasonId, m.StageId, m.TeamAId, m.TeamBId, m.Status.ToString()))
            .ToListAsync(ct);

    public async Task<MatchScopeInfo?> GetScopeAsync(Guid matchId, CancellationToken ct) =>
        await db.Set<Match>().AsNoTracking().Where(m => m.Id == matchId)
            .Select(m => new MatchScopeInfo(m.Id, m.TournamentId, m.SeasonId, m.StageId, m.TeamAId, m.TeamBId, m.Status.ToString())).FirstOrDefaultAsync(ct);
}
