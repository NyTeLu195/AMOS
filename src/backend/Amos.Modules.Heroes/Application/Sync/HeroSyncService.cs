using System.Threading.Channels;
using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Heroes.Domain;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Heroes.Application.Sync;

public sealed record StartHeroSyncRequest(string? SourceCode);
public sealed record StartHeroSyncResponse(Guid RunId);

public sealed record HeroSyncRunDto(
    Guid Id, Guid SourceId, string SourceCode, HeroSyncRunStatus Status, Guid? TriggeredByUserId, string? CorrelationId,
    DateTime StartedAt, DateTime? FinishedAt, int TotalReceived, int Created, int Updated, int Unchanged, int Failed,
    int Warnings, int MissingFromSource, int AssetsDownloaded, int AssetsFailed, string? FailureCode, string? FailureMessage);

public sealed record HeroSyncRunItemDto(
    Guid Id, string? ExternalId, Guid? HeroId, string? HeroCode, HeroSyncItemResult Result, string? ChangedFields,
    string? ErrorCode, string? ErrorMessage, DateTime CreatedAt);

/// <summary>In-memory hand-off from the API to the background worker. Lost entries are recovered as INTERRUPTED.</summary>
public sealed class HeroSyncQueue
{
    private readonly Channel<Guid> _channel = Channel.CreateUnbounded<Guid>(new UnboundedChannelOptions { SingleReader = true });

    public void Enqueue(Guid runId)
    {
        if (!_channel.Writer.TryWrite(runId)) throw new InvalidOperationException("Hero sync queue is closed");
    }

    public IAsyncEnumerable<Guid> ReadAllAsync(CancellationToken ct) => _channel.Reader.ReadAllAsync(ct);
}

/// <summary>Starts runs and exposes synchronization history (§6.10).</summary>
public sealed class HeroSyncService(AmosDbContext db, ICurrentUser currentUser, IAuditLogger audit, IClock clock, HeroSyncQueue queue)
{
    public const string DefaultSourceCode = "LIENQUAN_VN";

    public async Task<StartHeroSyncResponse> StartAsync(StartHeroSyncRequest? request, CancellationToken ct)
    {
        var code = string.IsNullOrWhiteSpace(request?.SourceCode) ? DefaultSourceCode : request.SourceCode.Trim();
        var source = await db.Set<HeroSyncSource>().AsNoTracking().FirstOrDefaultAsync(s => s.Code == code, ct)
                     ?? throw new NotFoundException(HeroErrors.SyncSourceNotFound, new Dictionary<string, object?> { ["sourceCode"] = code });
        if (!source.IsEnabled) throw new BusinessRuleException(HeroErrors.SyncSourceDisabled, new Dictionary<string, object?> { ["sourceCode"] = code });
        HeroSyncSourceSettings.Parse(source.Settings);

        var run = new HeroSyncRun(source.Id, currentUser.UserId, currentUser.CorrelationId, clock.UtcNow);
        db.Set<HeroSyncRun>().Add(run);
        audit.Log(AuditActions.DataSynchronization, nameof(HeroSyncRun), run.Id, newValue: new { Event = "Started", SourceCode = source.Code });
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (ex.IsUniqueViolation())
        {
            // BR-HERO-010: the filtered unique index allows one Running run per source.
            throw new ConflictException(HeroErrors.SyncAlreadyRunning, new Dictionary<string, object?> { ["sourceCode"] = code });
        }

        queue.Enqueue(run.Id);
        return new StartHeroSyncResponse(run.Id);
    }

    public async Task<PagedResult<HeroSyncRunDto>> ListRunsAsync(string? sourceCode, PageQuery page, CancellationToken ct)
    {
        var query = RunQuery();
        if (!string.IsNullOrWhiteSpace(sourceCode)) query = query.Where(x => x.Source.Code == sourceCode);
        var total = await query.CountAsync(ct);
        var sort = SortMap.For(query, x => x.OrderByDescending(r => r.Run.StartedAt), x => x.ThenBy(r => r.Run.Id))
            .Add("started", r => r.Run.StartedAt).Add("status", r => r.Run.Status).Add("source", r => r.Source.Code)
            .Add("received", r => r.Run.TotalReceived).Add("created", r => r.Run.Created).Add("updated", r => r.Run.Updated)
            .Add("unchanged", r => r.Run.Unchanged).Add("failed", r => r.Run.Failed).Add("warnings", r => r.Run.Warnings)
            .Add("missing", r => r.Run.MissingFromSource).Add("assets", r => r.Run.AssetsDownloaded).Add("failure", r => r.Run.FailureCode);
        var rows = await sort.Apply(query, page, db).Skip(page.Skip).Take(page.SafePageSize).ToListAsync(ct);
        return new PagedResult<HeroSyncRunDto>(rows.Select(x => ToDto(x.Run, x.Source)).ToList(), page.SafePage, page.SafePageSize, total);
    }

    public async Task<HeroSyncRunDto> GetRunAsync(Guid runId, CancellationToken ct)
    {
        var row = await RunQuery().FirstOrDefaultAsync(x => x.Run.Id == runId, ct) ?? throw new NotFoundException(HeroErrors.SyncRunNotFound);
        return ToDto(row.Run, row.Source);
    }

    public async Task<PagedResult<HeroSyncRunItemDto>> ListItemsAsync(Guid runId, HeroSyncItemResult? result, PageQuery page, CancellationToken ct)
    {
        if (!await db.Set<HeroSyncRun>().AnyAsync(r => r.Id == runId, ct)) throw new NotFoundException(HeroErrors.SyncRunNotFound);
        var query = from item in db.Set<HeroSyncRunItem>().AsNoTracking()
            where item.RunId == runId
            join hero in db.Set<Hero>() on item.HeroId equals hero.Id into heroes
            from hero in heroes.DefaultIfEmpty()
            select new { item, HeroCode = hero == null ? null : hero.Code };
        if (result is { } r) query = query.Where(x => x.item.Result == r);
        var total = await query.CountAsync(ct);
        var sort = SortMap.For(query, x => x.OrderBy(r => r.item.CreatedAt).ThenBy(r => r.item.ExternalId), x => x.ThenBy(r => r.item.Id))
            .Add("time", r => r.item.CreatedAt).Add("result", r => r.item.Result).Add("hero", r => r.HeroCode).Add("error", r => r.item.ErrorCode);
        var rows = await sort.Apply(query, page, db).Skip(page.Skip).Take(page.SafePageSize).ToListAsync(ct);
        var items = rows.Select(x => new HeroSyncRunItemDto(x.item.Id, x.item.ExternalId, x.item.HeroId, x.HeroCode, x.item.Result,
            x.item.ChangedFields, x.item.ErrorCode, x.item.ErrorMessage, x.item.CreatedAt)).ToList();
        return new PagedResult<HeroSyncRunItemDto>(items, page.SafePage, page.SafePageSize, total);
    }

    /// <summary>Member-initialized (not positional) so EF can translate filters on it.</summary>
    private sealed class RunRow
    {
        public required HeroSyncRun Run { get; init; }
        public required HeroSyncSource Source { get; init; }
    }

    private IQueryable<RunRow> RunQuery() =>
        db.Set<HeroSyncRun>().AsNoTracking()
            .Join(db.Set<HeroSyncSource>().AsNoTracking(), run => run.SourceId, source => source.Id, (run, source) => new RunRow { Run = run, Source = source });

    private static HeroSyncRunDto ToDto(HeroSyncRun run, HeroSyncSource source) =>
        new(run.Id, run.SourceId, source.Code, run.Status, run.TriggeredByUserId, run.CorrelationId,
            run.StartedAt, run.FinishedAt, run.TotalReceived, run.Created, run.Updated, run.Unchanged, run.Failed,
            run.Warnings, run.MissingFromSource, run.AssetsDownloaded, run.AssetsFailed, run.FailureCode, run.FailureMessage);
}
