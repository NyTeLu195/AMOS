using Amos.BuildingBlocks.Security;

namespace Amos.BuildingBlocks.Realtime;

/// <summary>
/// Decides which SignalR groups a user may join for a match. Clients can never choose groups
/// themselves (§40); the hub asks this resolver (implemented by the Matches module).
/// </summary>
public interface IMatchRealtimeAccess
{
    Task<IReadOnlyList<string>> ResolveMatchGroupsAsync(ICurrentUser user, Guid matchId, CancellationToken ct);
}

/// <summary>Updates session connection status (implemented by Identity, called by the hub).</summary>
public interface IConnectionTracker
{
    Task MarkAsync(Guid sessionId, bool online, CancellationToken ct);
}
