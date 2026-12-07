using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Realtime;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Identity.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.DependencyInjection;

namespace Amos.Modules.Identity.Application;

/// <summary>
/// Session validity check with a very short cache. Revocations on this node invalidate the cache
/// immediately; the 5 s TTL bounds staleness if a revocation happens through another path.
/// </summary>
public sealed class CachedSessionValidator(IServiceScopeFactory scopeFactory, IMemoryCache cache, IClock clock) : ISessionValidator
{
    private static readonly TimeSpan Ttl = TimeSpan.FromSeconds(5);

    public async Task<bool> IsActiveAsync(Guid sessionId, CancellationToken ct)
    {
        if (cache.TryGetValue(Key(sessionId), out bool active)) return active;
        using var scope = scopeFactory.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AmosDbContext>();
        var now = clock.UtcNow;
        active = await db.Set<Session>().AsNoTracking()
            .AnyAsync(s => s.Id == sessionId && s.RevokedAt == null && s.ExpiresAt > now, ct);
        cache.Set(Key(sessionId), active, Ttl);
        return active;
    }

    public void Invalidate(Guid sessionId) => cache.Remove(Key(sessionId));

    private static string Key(Guid id) => $"session-active:{id}";
}

public sealed record SessionDto(Guid Id, Guid UserId, string UserName, IReadOnlyList<string> Roles, Guid? DeviceId, string? DeviceName,
    DateTime LoginAt, DateTime LastActivityAt, string? IpAddress, string ConnectionStatus, DateTime ExpiresAt,
    DateTime? RevokedAt, Guid? RevokedBy, string? RevokedReason, bool IsActive);

public sealed class SessionService(
    AmosDbContext db,
    ISessionValidator validator,
    IRealtimePublisher realtime,
    IAuditLogger audit,
    ICurrentUser currentUser,
    IClock clock,
    ISessionRevocationPropagation propagation) : ISessionRevoker, IRemoteSessionRevocationHandler
{
    public async Task<PagedResult<SessionDto>> ListAsync(Guid? userId, bool activeOnly, PageQuery page, CancellationToken ct)
    {
        var now = clock.UtcNow;
        var query = from s in db.Set<Session>().AsNoTracking()
                    join u in db.Set<User>().AsNoTracking() on s.UserId equals u.Id
                    join d in db.Set<Device>().AsNoTracking() on s.DeviceId equals d.Id into devices
                    from d in devices.DefaultIfEmpty()
                    select new { s, u, DeviceName = d != null ? d.Name : null };
        if (userId is { } uid) query = query.Where(x => x.s.UserId == uid);
        if (activeOnly) query = query.Where(x => x.s.RevokedAt == null && x.s.ExpiresAt > now);

        var total = await query.CountAsync(ct);
        var sort = SortMap.For(query, x => x.OrderByDescending(r => r.s.LastActivityAt), x => x.ThenBy(r => r.s.Id))
            .Add("user", r => r.u.UserName).Add("device", r => r.DeviceName).Add("loginAt", r => r.s.LoginAt)
            .Add("lastActivity", r => r.s.LastActivityAt).Add("ip", r => r.s.IpAddress).Add("connection", r => r.s.ConnectionStatus)
            .Add("expiresAt", r => r.s.ExpiresAt);
        var rows = await sort.Apply(query, page, db).Skip(page.Skip).Take(page.SafePageSize).ToListAsync(ct);
        var items = rows.Select(x => new SessionDto(x.s.Id, x.u.Id, x.u.UserName, x.u.Roles.Select(r => r.Role).ToList(),
            x.s.DeviceId, x.DeviceName, x.s.LoginAt, x.s.LastActivityAt, x.s.IpAddress, x.s.ConnectionStatus.ToString(),
            x.s.ExpiresAt, x.s.RevokedAt, x.s.RevokedBy, x.s.RevokedReason, x.s.IsActive(now))).ToList();
        return new PagedResult<SessionDto>(items, page.SafePage, page.SafePageSize, total);
    }

    /// <summary>Manual Force Logout of one session (Referee Lead / Admin only, §35, §38.1).</summary>
    public async Task ForceLogoutAsync(Guid sessionId, string reason, CancellationToken ct)
    {
        reason = Guard.Reason(reason);
        if (!await db.Set<Session>().AnyAsync(s => s.Id == sessionId, ct)) throw new NotFoundException(IdentityErrors.SessionNotFound);
        await RevokeWhereAsync(s => s.Id == sessionId, reason, "session.revoked", ct);
    }

    public async Task<int> ForceLogoutUserAsync(Guid userId, string reason, CancellationToken ct)
    {
        reason = Guard.Reason(reason);
        return await RevokeAllForUsersAsync([userId], reason, ct);
    }

    public Task<int> ForceLogoutDeviceAsync(Guid deviceId, string reason, CancellationToken ct) =>
        RevokeWhereAsync(s => s.DeviceId == deviceId, Guard.Reason(reason), "session.deviceRevoked", ct);

    /// <summary>
    /// Revokes every active session of the given users — including devices that never joined the match
    /// and devices currently offline (they are rejected on their next request/reconnect).
    /// Commits within the caller's transaction when there is one.
    /// </summary>
    public async Task<int> RevokeAllForUsersAsync(IReadOnlyCollection<Guid> userIds, string reason, CancellationToken ct, string reasonKey = "session.revoked")
    {
        // §41.3: the other server (Local ↔ Cloud) revokes its own sessions of these users when this is synchronized.
        propagation.Record(userIds, reasonKey, clock.UtcNow);
        var count = await RevokeWhereAsync(s => userIds.Contains(s.UserId), reason, reasonKey, ct);
        if (count == 0) await db.SaveChangesAsync(ct);
        return count;
    }

    /// <summary>Revocation received from the other server through synchronization (not propagated again).</summary>
    public Task<int> RevokeAsync(Guid userId, DateTime revokedBefore, string reasonKey, CancellationToken ct) =>
        RevokeWhereAsync(s => s.UserId == userId && s.LoginAt <= revokedBefore, "Synchronized revocation", reasonKey, ct);

    /// <summary>
    /// Set-based revocation: never conflicts with concurrent connection-status updates on the same rows
    /// (which would otherwise make a revocation fail on rowversion and leave sessions alive).
    /// </summary>
    private async Task<int> RevokeWhereAsync(System.Linq.Expressions.Expression<Func<Session, bool>> filter, string reason, string reasonKey, CancellationToken ct)
    {
        var targets = await db.Set<Session>().Where(filter).Where(s => s.RevokedAt == null).Select(s => new { s.Id, s.UserId, s.DeviceId }).ToListAsync(ct);
        if (targets.Count == 0) return 0;
        var ids = targets.Select(x => x.Id).ToList();
        var now = clock.UtcNow;
        var by = currentUser.UserId;
        await db.Set<Session>().Where(s => ids.Contains(s.Id) && s.RevokedAt == null)
            .ExecuteUpdateAsync(u => u.SetProperty(s => s.RevokedAt, now).SetProperty(s => s.RevokedBy, by).SetProperty(s => s.RevokedReason, reason), ct);
        foreach (var s in targets)
        {
            audit.Log(AuditActions.SessionRevoked, nameof(Session), s.Id, reason: reason, newValue: new { s.UserId, s.DeviceId });
            realtime.Publish(RealtimeEvents.ForceLogout, new { sessionId = s.Id, reasonKey }, RealtimeGroups.Session(s.Id));
        }
        await db.SaveChangesAsync(ct);
        foreach (var id in ids) validator.Invalidate(id);
        return targets.Count;
    }
}
