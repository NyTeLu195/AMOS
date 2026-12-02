using System.Collections.Concurrent;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Realtime;
using Amos.BuildingBlocks.Security;
using Amos.Host.Infrastructure;
using Amos.Modules.Identity.Application;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;

namespace Amos.Host.Realtime;

/// <summary>
/// Single realtime hub. Group membership is decided only by the server: user/session/role groups on
/// connect, match groups through <see cref="IMatchRealtimeAccess"/>. Each invocation re-checks the session.
/// </summary>
[Authorize]
public sealed class AmosHub(
    ConnectionRegistry registry,
    ISessionValidator sessionValidator,
    IServiceScopeFactory scopeFactory,
    ILogger<AmosHub> logger) : Hub
{
    public const string Path = "/hubs/amos";

    public override async Task OnConnectedAsync()
    {
        var (userId, sessionId, roles) = Identify();
        if (!await sessionValidator.IsActiveAsync(sessionId, Context.ConnectionAborted))
        {
            Context.Abort();
            return;
        }

        registry.Add(sessionId, Context);
        await Groups.AddToGroupAsync(Context.ConnectionId, RealtimeGroups.User(userId));
        await Groups.AddToGroupAsync(Context.ConnectionId, RealtimeGroups.Session(sessionId));
        foreach (var role in roles) await Groups.AddToGroupAsync(Context.ConnectionId, RealtimeGroups.Role(role));
        if (roles.Any(r => r is Roles.Referee or Roles.RefereeLead or Roles.Admin or Roles.Obs))
            await Groups.AddToGroupAsync(Context.ConnectionId, RealtimeGroups.Operations);

        await TrackAsync(sessionId, true);
        await base.OnConnectedAsync();
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        if (TryIdentify(out _, out var sessionId) && registry.Remove(sessionId, Context) == 0)
            await TrackAsync(sessionId, false);
        await base.OnDisconnectedAsync(exception);
    }

    /// <summary>Joins the match groups this user is entitled to. Returns the granted group kinds.</summary>
    public async Task<IReadOnlyList<string>> JoinMatch(Guid matchId)
    {
        await EnsureSessionAsync();
        using var scope = scopeFactory.CreateScope();
        var currentUser = scope.ServiceProvider.GetRequiredService<HttpCurrentUser>();
        currentUser.OverridePrincipal = Context.User;
        var access = scope.ServiceProvider.GetRequiredService<IMatchRealtimeAccess>();
        var groups = await access.ResolveMatchGroupsAsync(currentUser, matchId, Context.ConnectionAborted);
        if (groups.Count == 0) throw new HubException(ErrorCodes.Forbidden);
        foreach (var g in groups) await Groups.AddToGroupAsync(Context.ConnectionId, g);
        registry.TrackMatchGroups(Context.ConnectionId, groups);
        return groups.Select(g => g.Contains(":team:") ? "team" : g.EndsWith(":obs") ? "obs" : "referee").Distinct().ToList();
    }

    public async Task LeaveMatch(Guid matchId)
    {
        foreach (var g in registry.MatchGroups(Context.ConnectionId).Where(g => g.StartsWith($"match:{matchId}:")))
            await Groups.RemoveFromGroupAsync(Context.ConnectionId, g);
    }

    /// <summary>Heartbeat; also re-validates the session so a revoked/expired session is disconnected promptly.</summary>
    public async Task<DateTime> Ping()
    {
        await EnsureSessionAsync();
        return DateTime.UtcNow;
    }

    private async Task EnsureSessionAsync()
    {
        var (_, sessionId, _) = Identify();
        if (!await sessionValidator.IsActiveAsync(sessionId, Context.ConnectionAborted))
        {
            Context.Abort();
            throw new HubException(IdentityErrors.SessionRevoked);
        }
    }

    private async Task TrackAsync(Guid sessionId, bool online)
    {
        try
        {
            using var scope = scopeFactory.CreateScope();
            await scope.ServiceProvider.GetRequiredService<IConnectionTracker>().MarkAsync(sessionId, online, CancellationToken.None);
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Could not update connection status for session {SessionId}", sessionId);
        }
    }

    private (Guid UserId, Guid SessionId, string[] Roles) Identify()
    {
        if (!TryIdentify(out var userId, out var sessionId)) throw new HubException(ErrorCodes.Unauthorized);
        var roles = Context.User!.FindAll(AmosClaims.Role).Select(c => c.Value).ToArray();
        return (userId, sessionId, roles);
    }

    private bool TryIdentify(out Guid userId, out Guid sessionId)
    {
        userId = sessionId = Guid.Empty;
        return Guid.TryParse(Context.User?.FindFirst(AmosClaims.UserId)?.Value, out userId)
               && Guid.TryParse(Context.User?.FindFirst(AmosClaims.SessionId)?.Value, out sessionId);
    }
}

/// <summary>Tracks live connections per session so revoked sessions can be disconnected immediately.</summary>
public sealed class ConnectionRegistry
{
    private readonly ConcurrentDictionary<Guid, ConcurrentDictionary<string, HubCallerContext>> _bySession = new();
    private readonly ConcurrentDictionary<string, HashSet<string>> _matchGroups = new();

    public void Add(Guid sessionId, HubCallerContext context) =>
        _bySession.GetOrAdd(sessionId, _ => new()).TryAdd(context.ConnectionId, context);

    public int Remove(Guid sessionId, HubCallerContext context)
    {
        _matchGroups.TryRemove(context.ConnectionId, out _);
        if (!_bySession.TryGetValue(sessionId, out var conns)) return 0;
        conns.TryRemove(context.ConnectionId, out _);
        if (conns.IsEmpty) _bySession.TryRemove(sessionId, out _);
        return conns.Count;
    }

    public void TrackMatchGroups(string connectionId, IEnumerable<string> groups)
    {
        var set = _matchGroups.GetOrAdd(connectionId, _ => []);
        lock (set) set.UnionWith(groups);
    }

    public IReadOnlyList<string> MatchGroups(string connectionId)
    {
        if (!_matchGroups.TryGetValue(connectionId, out var set)) return [];
        lock (set) return set.ToList();
    }

    /// <summary>Connections of a user (all sessions) with the match groups they joined.</summary>
    public IReadOnlyList<(string ConnectionId, IReadOnlyList<string> Groups)> MatchConnectionsOfUser(Guid userId)
    {
        var result = new List<(string, IReadOnlyList<string>)>();
        foreach (var conns in _bySession.Values)
            foreach (var ctx in conns.Values)
                if (ctx.User?.FindFirst(AmosClaims.UserId)?.Value == userId.ToString())
                    result.Add((ctx.ConnectionId, MatchGroups(ctx.ConnectionId)));
        return result;
    }

    public void ForgetMatchGroups(string connectionId) => _matchGroups.TryRemove(connectionId, out _);

    public void AbortSession(Guid sessionId)
    {
        if (!_bySession.TryRemove(sessionId, out var conns)) return;
        foreach (var ctx in conns.Values) ctx.Abort();
    }
}
