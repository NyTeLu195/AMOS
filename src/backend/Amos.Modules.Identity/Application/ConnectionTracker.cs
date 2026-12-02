using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Realtime;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Identity.Domain;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Identity.Application;

/// <summary>
/// Records Online/Offline per session (§17.2). Losing the connection never ends the session.
/// Uses set-based updates so it never conflicts with business writes on the session row.
/// </summary>
public sealed class ConnectionTracker(AmosDbContext db, IClock clock) : IConnectionTracker
{
    public async Task MarkAsync(Guid sessionId, bool online, CancellationToken ct)
    {
        var now = clock.UtcNow;
        var status = online ? ConnectionStatus.Online : ConnectionStatus.Offline;
        await db.Set<Session>().Where(s => s.Id == sessionId)
            .ExecuteUpdateAsync(u => u.SetProperty(s => s.ConnectionStatus, status).SetProperty(s => s.LastActivityAt, now), ct);
        if (online)
        {
            var deviceId = await db.Set<Session>().Where(s => s.Id == sessionId).Select(s => s.DeviceId).FirstOrDefaultAsync(ct);
            if (deviceId is { } d)
                await db.Set<Device>().Where(x => x.Id == d).ExecuteUpdateAsync(u => u.SetProperty(x => x.LastConnectedAt, now), ct);
        }
    }
}
