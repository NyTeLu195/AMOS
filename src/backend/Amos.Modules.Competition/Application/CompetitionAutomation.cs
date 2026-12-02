using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Competition.Domain;
using Amos.Modules.Matches.Application;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Tournaments;
using Amos.Modules.Tournaments.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace Amos.Modules.Competition.Application;

/// <summary>
/// Receives match result notifications inside the Matches transaction and only queues a signal row
/// (committed together with the result). Standings / bracket automation then runs in the background worker,
/// so it can never block or roll back Match Operations (§7.4, §35).
/// </summary>
public sealed class CompetitionMatchObserver(AmosDbContext db, IClock clock) : IMatchResultObserver
{
    public Task OnMatchCompletedAsync(Guid matchId, CancellationToken ct) => Queue(matchId, CompetitionSignalKind.MatchCompleted);

    public Task OnOfficialResultChangedAsync(Guid matchId, CancellationToken ct) => Queue(matchId, CompetitionSignalKind.OfficialResultChanged);

    private Task Queue(Guid matchId, CompetitionSignalKind kind)
    {
        db.Set<CompetitionSignal>().Add(new CompetitionSignal { MatchId = matchId, Kind = kind, CreatedAt = clock.UtcNow });
        return Task.CompletedTask;
    }
}

/// <summary>Refreshes standings and bracket progression for one match result.</summary>
public sealed class CompetitionAutomationService(
    AmosDbContext db,
    ITournamentDirectory directory,
    StandingsService standings,
    BracketService brackets)
{
    public async Task ProcessMatchAsync(Guid matchId, CancellationToken ct)
    {
        var match = await db.Set<Match>().AsNoTracking().FirstOrDefaultAsync(m => m.Id == matchId, ct);
        if (match is null || match.Kind == MatchKind.Friendly) return;
        var season = await directory.GetSeasonAsync(match.SeasonId, ct);
        if (season is null) return;

        await db.InTransactionAsync(async () =>
        {
            // Automatic mode maintains the stage / group tables itself; other modes refresh only tables that exist.
            if (season.ManagementMode == ManagementMode.Automatic && match.StageId is { } stageId)
            {
                await standings.EnsureTableAsync(new StandingsScope(match.SeasonId, stageId, null), ct);
                if (match.GroupId is { } groupId) await standings.EnsureTableAsync(new StandingsScope(match.SeasonId, stageId, groupId), ct);
                await db.SaveChangesAsync(ct);
            }
            await standings.RecalculateTablesForMatchAsync(match.SeasonId, match.StageId, match.GroupId, ct);

            await brackets.OnMatchResultAsync(match, season, ct);
            await db.SaveChangesAsync(ct);
        }, ct);
    }
}

/// <summary>Processes queued <see cref="CompetitionSignal"/> rows. Failures are logged and retried; they never affect match operations.</summary>
public sealed class CompetitionSignalWork(
    AmosDbContext db,
    CompetitionAutomationService automation,
    IClock clock,
    ILogger<CompetitionSignalWork> logger) : IPeriodicWork
{
    private const int MaxAttempts = 5;
    private const int BatchSize = 50;

    public TimeSpan Interval => TimeSpan.FromSeconds(2);

    public async Task ExecuteAsync(CancellationToken ct)
    {
        var pending = await db.Set<CompetitionSignal>().AsNoTracking()
            .Where(s => s.ProcessedAt == null && s.Attempts < MaxAttempts)
            .OrderBy(s => s.Id).Take(BatchSize).ToListAsync(ct);

        foreach (var group in pending.GroupBy(s => s.MatchId))
        {
            var ids = group.Select(s => s.Id).ToList();
            try
            {
                await automation.ProcessMatchAsync(group.Key, ct);
                await MarkAsync(ids, error: null, ct);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogError(ex, "Competition automation failed for match {MatchId}", group.Key);
                db.ChangeTracker.Clear();
                await MarkAsync(ids, ex.Message, ct);
            }
        }
    }

    private async Task MarkAsync(IReadOnlyList<long> ids, string? error, CancellationToken ct)
    {
        var rows = await db.Set<CompetitionSignal>().Where(s => ids.Contains(s.Id)).ToListAsync(ct);
        foreach (var row in rows)
        {
            if (error is null) row.ProcessedAt = clock.UtcNow;
            else
            {
                row.Attempts++;
                row.LastError = error.Length > 1900 ? error[..1900] : error;
            }
        }
        await db.SaveChangesAsync(ct);
    }
}
