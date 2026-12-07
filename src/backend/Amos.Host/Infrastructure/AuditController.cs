using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Web;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Amos.Host.Infrastructure;

public sealed record AuditQuery(string? Action, string? EntityType, string? EntityId, Guid? ActorUserId, Guid? TournamentId, Guid? MatchId,
    DateTime? From, DateTime? To, int Page = 1, int PageSize = 100, string? SortBy = null, string? SortDir = null);

/// <summary>Read-only Audit Log (§42). There is intentionally no update or delete endpoint.</summary>
[Route("api/audit")]
public sealed class AuditController(AmosDbContext db) : AmosControllerBase
{
    [HttpGet]
    [RequirePermission(Permissions.AuditView)]
    public async Task<PagedResult<AuditLog>> List([FromQuery] AuditQuery q, CancellationToken ct)
    {
        var page = new PageQuery(q.Page, q.PageSize, q.SortBy, q.SortDir);
        var query = db.AuditLogs.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(q.Action)) query = query.Where(a => a.Action.StartsWith(q.Action));
        if (!string.IsNullOrWhiteSpace(q.EntityType)) query = query.Where(a => a.EntityType == q.EntityType);
        if (!string.IsNullOrWhiteSpace(q.EntityId)) query = query.Where(a => a.EntityId == q.EntityId);
        if (q.ActorUserId is { } actor) query = query.Where(a => a.ActorUserId == actor);
        if (q.TournamentId is { } t) query = query.Where(a => a.TournamentId == t);
        if (q.MatchId is { } m) query = query.Where(a => a.MatchId == m);
        if (q.From is { } from) query = query.Where(a => a.Timestamp >= from);
        if (q.To is { } to) query = query.Where(a => a.Timestamp <= to);
        var total = await query.CountAsync(ct);
        var sort = SortMap.For(query, x => x.OrderByDescending(a => a.Id), x => x.ThenByDescending(a => a.Id))
            .Add("time", a => a.Timestamp).Add("action", a => a.Action).Add("entity", a => a.EntityType).Add("reason", a => a.Reason);
        var items = await sort.Apply(query, page, db).Skip(page.Skip).Take(page.SafePageSize).ToListAsync(ct);
        return new PagedResult<AuditLog>(items, page.SafePage, page.SafePageSize, total);
    }

    [HttpGet("actions")]
    [RequirePermission(Permissions.AuditView)]
    public IReadOnlyList<string> Actions() => typeof(AuditActions).GetFields()
        .Where(f => f.IsLiteral).Select(f => (string)f.GetRawConstantValue()!).OrderBy(x => x).ToList();
}
