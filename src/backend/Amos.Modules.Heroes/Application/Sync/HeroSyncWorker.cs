using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Heroes.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Amos.Modules.Heroes.Application.Sync;

/// <summary>
/// Processes queued runs one at a time in a <see cref="SystemUser"/> scope. On start, runs left Running by a
/// previous process are marked Failed HERO_SYNC_INTERRUPTED (§6.3, server restart §47).
/// </summary>
public sealed class HeroSyncWorker(HeroSyncQueue queue, IServiceScopeFactory scopeFactory, IClock clock, ILogger<HeroSyncWorker> logger)
    : BackgroundService
{
    public override async Task StartAsync(CancellationToken cancellationToken)
    {
        // Runs before the server accepts requests, so every Running run belongs to a previous process.
        var startedAt = clock.UtcNow;
        try
        {
            await MarkInterruptedRunsAsync(startedAt, cancellationToken);
        }
        catch (Exception ex) when (ex is DbUpdateException or InvalidOperationException or Microsoft.Data.SqlClient.SqlException)
        {
            logger.LogError(ex, "Could not mark interrupted hero sync runs");
        }
        await base.StartAsync(cancellationToken);
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await foreach (var runId in queue.ReadAllAsync(stoppingToken))
        {
            try
            {
                using var scope = scopeFactory.CreateSystemScope();
                await scope.ServiceProvider.GetRequiredService<HeroSyncProcessor>().RunAsync(runId, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                logger.LogWarning("Hero sync run {RunId} interrupted by shutdown", runId);
                return;
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Hero sync run {RunId} could not be completed", runId);
            }
        }
    }

    private async Task MarkInterruptedRunsAsync(DateTime startedAt, CancellationToken ct)
    {
        using var scope = scopeFactory.CreateSystemScope();
        var db = scope.ServiceProvider.GetRequiredService<AmosDbContext>();
        var audit = scope.ServiceProvider.GetRequiredService<IAuditLogger>();
        var stale = await db.Set<HeroSyncRun>().Where(r => r.Status == HeroSyncRunStatus.Running && r.StartedAt <= startedAt).ToListAsync(ct);
        if (stale.Count == 0) return;
        foreach (var run in stale)
        {
            run.Status = HeroSyncRunStatus.Failed;
            run.FinishedAt = startedAt;
            run.FailureCode = HeroErrors.SyncInterrupted;
            audit.Log(AuditActions.DataSynchronization, nameof(HeroSyncRun), run.Id,
                newValue: new { Event = "Failed", run.Status, run.FailureCode });
        }
        await db.SaveChangesAsync(ct);
        logger.LogWarning("{Count} interrupted hero sync run(s) marked {Code}", stale.Count, HeroErrors.SyncInterrupted);
    }
}
