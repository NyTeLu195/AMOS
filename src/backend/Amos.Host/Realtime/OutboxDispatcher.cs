using System.Text.Json;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Realtime;
using Amos.BuildingBlocks.Security;
using Amos.Host.Infrastructure;
using Amos.Modules.Identity.Application;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace Amos.Host.Realtime;

/// <summary>
/// Delivers committed outbox messages to SignalR (ADR-004). The outbox id is used as a monotonically
/// increasing sequence so clients can detect gaps / out-of-order events and resync from a snapshot.
/// </summary>
public sealed class OutboxDispatcher(
    IServiceScopeFactory scopeFactory,
    IHubContext<AmosHub> hub,
    ConnectionRegistry registry,
    ILogger<OutboxDispatcher> logger) : BackgroundService
{
    private const int BatchSize = 200;
    private const int MaxAttempts = 10;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            var dispatched = 0;
            try
            {
                dispatched = await DispatchBatchAsync(stoppingToken);
            }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogError(ex, "Outbox dispatch failed");
            }

            if (dispatched < BatchSize)
                await Task.Delay(TimeSpan.FromMilliseconds(200), stoppingToken).ContinueWith(_ => { }, CancellationToken.None);
        }
    }

    private async Task<int> DispatchBatchAsync(CancellationToken ct)
    {
        using var scope = scopeFactory.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AmosDbContext>();
        var messages = await db.OutboxMessages
            .Where(m => m.DispatchedAt == null && m.Attempts < MaxAttempts)
            .OrderBy(m => m.Id).Take(BatchSize).ToListAsync(ct);
        if (messages.Count == 0) return 0;

        foreach (var message in messages)
        {
            try
            {
                var data = JsonSerializer.Deserialize<JsonElement>(message.Payload);
                var envelope = new RealtimeEnvelope(message.EventName, message.Id, message.OccurredAt, data);
                var targets = message.Targets.Split(',', StringSplitOptions.RemoveEmptyEntries);
                await hub.Clients.Groups(targets).SendAsync("event", envelope, ct);

                if (message.EventName == RealtimeEvents.ForceLogout)
                {
                    foreach (var t in targets.Where(t => t.StartsWith("session:", StringComparison.Ordinal)))
                        if (Guid.TryParse(t["session:".Length..], out var sid)) registry.AbortSession(sid);
                }

                if (message.EventName == RealtimeSystemEvents.MatchAccessRevoked && data.TryGetProperty("userId", out var uid) && Guid.TryParse(uid.GetString(), out var userId))
                {
                    foreach (var (connectionId, groups) in registry.MatchConnectionsOfUser(userId))
                    {
                        foreach (var g in groups) await hub.Groups.RemoveFromGroupAsync(connectionId, g, ct);
                        registry.ForgetMatchGroups(connectionId);
                    }
                }

                message.DispatchedAt = DateTime.UtcNow;
            }
            catch (Exception ex)
            {
                message.Attempts++;
                message.LastError = ex.Message.Length > 1900 ? ex.Message[..1900] : ex.Message;
                logger.LogWarning(ex, "Outbox message {Id} failed (attempt {Attempt})", message.Id, message.Attempts);
            }
        }

        await db.SaveChangesAsync(ct);
        return messages.Count;
    }
}

/// <summary>Runs all registered <see cref="BuildingBlocks.Modules.IPeriodicWork"/> on their intervals.</summary>
public sealed class PeriodicWorkScheduler(IServiceScopeFactory scopeFactory, ILogger<PeriodicWorkScheduler> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var lastRun = new Dictionary<Type, DateTime>();
        while (!stoppingToken.IsCancellationRequested)
        {
            using (var probe = scopeFactory.CreateSystemScope())
            {
                var types = probe.ServiceProvider.GetServices<BuildingBlocks.Modules.IPeriodicWork>()
                    .Select(w => (w.GetType(), w.Interval)).ToList();
                foreach (var (type, interval) in types)
                {
                    if (lastRun.TryGetValue(type, out var at) && DateTime.UtcNow - at < interval) continue;
                    lastRun[type] = DateTime.UtcNow;
                    try
                    {
                        using var scope = scopeFactory.CreateSystemScope();
                        var work = scope.ServiceProvider.GetServices<BuildingBlocks.Modules.IPeriodicWork>().First(w => w.GetType() == type);
                        await work.ExecuteAsync(stoppingToken);
                    }
                    catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
                    {
                        logger.LogError(ex, "Periodic work {Work} failed", type.Name);
                    }
                }
            }

            await Task.Delay(TimeSpan.FromMilliseconds(500), stoppingToken).ContinueWith(_ => { }, CancellationToken.None);
        }
    }
}
