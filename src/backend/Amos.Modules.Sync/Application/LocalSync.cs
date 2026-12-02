using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Sync.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Amos.Modules.Sync.Application;

/// <summary>Error returned by (or while reaching) Cloud. Cloud error codes are passed through to the caller.</summary>
public sealed class SyncCloudException(string code, int statusCode, IReadOnlyDictionary<string, object?>? parameters = null)
    : AppException(code, statusCode, parameters);

/// <summary>HTTP client of the Cloud node API, authenticated with the node id + key (headers).</summary>
public sealed class CloudClient(HttpClient http, IOptions<SyncOptions> options)
{
    public const string NodeHeader = "X-Sync-Node";
    public const string KeyHeader = "X-Sync-Key";

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter() } };

    public Task<PushResponse> PushAsync(PushRequest request, CancellationToken ct) => SendAsync<PushResponse>(HttpMethod.Post, "push", request, ct);

    public Task<PullResponse> PullAsync(long after, int take, CancellationToken ct) => SendAsync<PullResponse>(HttpMethod.Get, $"pull?after={after}&take={take}", null, ct);

    public Task<SnapshotWatermark> WatermarkAsync(CancellationToken ct) => SendAsync<SnapshotWatermark>(HttpMethod.Get, "snapshot/watermark", null, ct);

    public Task<SnapshotPage> SnapshotAsync(string type, int skip, int take, CancellationToken ct) =>
        SendAsync<SnapshotPage>(HttpMethod.Get, $"snapshot?type={Uri.EscapeDataString(type)}&skip={skip}&take={take}", null, ct);

    public Task<LeaseDto> AcquireAsync(Guid tournamentId, CancellationToken ct) => SendAsync<LeaseDto>(HttpMethod.Post, $"leases/{tournamentId}/acquire", new { }, ct);

    public Task ReleaseAsync(Guid tournamentId, long lastSequence, CancellationToken ct) =>
        SendAsync<object>(HttpMethod.Post, $"leases/{tournamentId}/release", new ReleaseLeaseRequest(lastSequence), ct);

    public async Task<IReadOnlyList<string>> MissingFilesAsync(IReadOnlyList<string> paths, CancellationToken ct) =>
        (await SendAsync<MissingFilesResponse>(HttpMethod.Post, "files/missing", new MissingFilesRequest(paths), ct)).Missing;

    public async Task UploadFileAsync(string path, Stream content, CancellationToken ct)
    {
        using var request = Request(HttpMethod.Put, $"files?path={Uri.EscapeDataString(path)}");
        request.Content = new StreamContent(content);
        using var response = await SendRawAsync(request, ct);
        await EnsureSuccessAsync(response, ct);
    }

    public async Task<byte[]?> DownloadFileAsync(string path, CancellationToken ct)
    {
        using var request = Request(HttpMethod.Get, $"files?path={Uri.EscapeDataString(path)}");
        using var response = await SendRawAsync(request, ct);
        if (response.StatusCode == HttpStatusCode.NotFound) return null;
        await EnsureSuccessAsync(response, ct);
        return await response.Content.ReadAsByteArrayAsync(ct);
    }

    private async Task<T> SendAsync<T>(HttpMethod method, string path, object? body, CancellationToken ct)
    {
        using var request = Request(method, path);
        if (body is not null) request.Content = JsonContent.Create(body, options: Json);
        using var response = await SendRawAsync(request, ct);
        await EnsureSuccessAsync(response, ct);
        if (response.StatusCode == HttpStatusCode.NoContent) return default!;
        return (await response.Content.ReadFromJsonAsync<T>(Json, ct))!;
    }

    private HttpRequestMessage Request(HttpMethod method, string path)
    {
        var o = options.Value;
        var request = new HttpRequestMessage(method, new Uri(new Uri(o.CloudUrl!.TrimEnd('/') + "/api/sync/node/"), path));
        request.Headers.Add(NodeHeader, o.NodeId.ToString());
        request.Headers.Add(KeyHeader, o.NodeKey);
        return request;
    }

    private async Task<HttpResponseMessage> SendRawAsync(HttpRequestMessage request, CancellationToken ct)
    {
        try
        {
            return await http.SendAsync(request, ct);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException && !ct.IsCancellationRequested)
        {
            throw new SyncCloudException(SyncErrors.CloudUnreachable, 503, new Dictionary<string, object?> { ["detail"] = ex.Message });
        }
    }

    private static async Task EnsureSuccessAsync(HttpResponseMessage response, CancellationToken ct)
    {
        if (response.IsSuccessStatusCode) return;
        string? code = null;
        IReadOnlyDictionary<string, object?>? parameters = null;
        try
        {
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
            if (doc.RootElement.TryGetProperty("code", out var c)) code = c.GetString();
            if (doc.RootElement.TryGetProperty("parameters", out var p) && p.ValueKind == JsonValueKind.Object)
                parameters = p.EnumerateObject().ToDictionary(x => x.Name, x => (object?)x.Value.ToString());
        }
        catch (JsonException)
        {
        }
        var status = (int)response.StatusCode;
        if (code is null || status >= 500)
            throw new SyncCloudException(SyncErrors.CloudRejected, 502, new Dictionary<string, object?> { ["status"] = status, ["code"] = code });
        throw new SyncCloudException(code, status is 401 or 403 ? 502 : status, parameters);
    }
}

/// <summary>Local Server side of replication: push own outbox, pull Cloud changes, snapshot, check-out / check-in.</summary>
public sealed class LocalSyncService(
    AmosDbContext db,
    CloudClient cloud,
    ApplyEngine engine,
    SyncModelAccessor models,
    SyncFileStore files,
    LeaseRegistry leases,
    IAuditLogger audit,
    ICurrentUser currentUser,
    IOptions<SyncOptions> options,
    IServiceProvider services,
    IClock clock,
    ILogger<LocalSyncService> logger)
{
    private SyncOptions O => options.Value;

    public void EnsureLocal()
    {
        if (O.Role != SyncRole.Local) throw new NotFoundException(SyncErrors.NotAvailable);
    }

    public async Task<SyncLocalState> StateAsync(CancellationToken ct)
    {
        var state = await db.Set<SyncLocalState>().FirstOrDefaultAsync(s => s.Id == 1, ct);
        if (state is not null) return state;
        state = new SyncLocalState();
        db.Add(state);
        await db.SaveChangesAsync(ct);
        return state;
    }

    public async Task<int> PendingCountAsync(CancellationToken ct)
    {
        var pushed = (await StateAsync(ct)).LastPushedSequence;
        return await db.Set<SyncOutboxItem>().CountAsync(i => i.Sequence > pushed, ct);
    }

    // ------------------------------------------------------------------ push

    /// <summary>Pushes every pending change (in order, in batches). Sends a heartbeat when nothing is pending.</summary>
    public async Task<int> PushAsync(bool heartbeat, CancellationToken ct)
    {
        var state = await StateAsync(ct);
        var pushed = 0;
        var sent = false;
        while (true)
        {
            var batch = await db.Set<SyncOutboxItem>().AsNoTracking()
                .Where(i => i.Sequence > state.LastPushedSequence).OrderBy(i => i.Sequence).Take(O.BatchSize).ToListAsync(ct);
            // An empty push is a heartbeat: Cloud records that this server is connected and fully synchronized.
            if (batch.Count == 0 && (!heartbeat || sent)) break;
            sent = true;

            await UploadFilesAsync(batch, ct);
            var pending = await db.Set<SyncOutboxItem>().CountAsync(i => i.Sequence > state.LastPushedSequence, ct);
            var response = await cloud.PushAsync(new PushRequest(batch.Select(SyncItemDto.From).ToList(), pending,
                typeof(LocalSyncService).Assembly.GetName().Version?.ToString()), ct);

            var acked = Math.Max(state.LastPushedSequence, Math.Min(response.AppliedThrough, batch.Count > 0 ? batch[^1].Sequence : state.LastPushedSequence));
            state.LastPushedSequence = acked;
            state.LastPushAt = clock.UtcNow;
            state.LastContactAt = clock.UtcNow;
            state.CloudReportedConflicts = response.PendingConflicts;
            await db.SaveChangesAsync(ct);
            // Pushed rows are no longer needed locally (row versions are kept in EntityVersions).
            await db.Set<SyncOutboxItem>().Where(i => i.Sequence <= acked).ExecuteDeleteAsync(ct);
            pushed += batch.Count;
            if (batch.Count < O.BatchSize) break;
        }
        return pushed;
    }

    private async Task UploadFilesAsync(IReadOnlyList<SyncOutboxItem> batch, CancellationToken ct)
    {
        var paths = batch.SelectMany(i => SyncModel.FilePaths(i.Payload)).Distinct().Where(files.Exists).ToList();
        if (paths.Count == 0) return;
        foreach (var path in await cloud.MissingFilesAsync(paths, ct))
        {
            await using var stream = files.OpenRead(path);
            if (stream is not null) await cloud.UploadFileAsync(path, stream, ct);
        }
    }

    private async Task DownloadFilesAsync(IEnumerable<SyncItemDto> items, CancellationToken ct)
    {
        foreach (var path in items.SelectMany(i => SyncModel.FilePaths(i.Payload)).Distinct().Where(p => !files.Exists(p)))
        {
            var bytes = await cloud.DownloadFileAsync(path, ct);
            if (bytes is null) continue;
            using var stream = new MemoryStream(bytes);
            if (!await files.SaveAsync(path, stream, ct)) logger.LogWarning("Rejected synchronized file {Path}", path);
        }
    }

    // ------------------------------------------------------------------ pull

    public async Task<int> PullAsync(CancellationToken ct)
    {
        var state = await StateAsync(ct);
        var applied = 0;
        while (true)
        {
            var response = await cloud.PullAsync(state.CloudCursor, O.BatchSize, ct);
            await DownloadFilesAsync(response.Items, ct);
            if (response.Items.Count > 0)
            {
                ApplyResult? r = null;
                await db.InTransactionAsync(async () =>
                {
                    db.ChangeTracker.Clear();
                    r = await engine.ApplyAsync(response.Items.Select(i => i.ToIncoming()).ToList(),
                        new ApplyContext { SourceNodeId = Guid.Empty, Mode = ApplyMode.Incremental }, ct);
                }, ct);
                applied += r!.Applied + r.Merged;
                r.NotifyObservers(services);
            }
            state = await StateAsync(ct);
            state.CloudCursor = response.HighWatermark;
            state.LastPullAt = clock.UtcNow;
            state.LastContactAt = clock.UtcNow;
            await db.SaveChangesAsync(ct);
            await MirrorLeasesAsync(response.Leases, ct);
            if (!response.HasMore) break;
        }
        return applied;
    }

    private async Task MirrorLeasesAsync(IReadOnlyList<LeaseDto> cloudLeases, CancellationToken ct)
    {
        var own = cloudLeases.Where(l => l.OwnerNodeId == O.NodeId).ToList();
        var local = await db.Set<SyncLease>().ToListAsync(ct);
        var changed = false;
        foreach (var l in local.Where(l => own.All(o => o.TournamentId != l.TournamentId)))
        {
            db.Remove(l);
            changed = true;
            logger.LogWarning("Write lease of tournament {TournamentId} is no longer held by this server", l.TournamentId);
        }
        foreach (var o in own.Where(o => local.All(l => l.TournamentId != o.TournamentId)))
        {
            db.Add(new SyncLease { TournamentId = o.TournamentId, OwnerNodeId = o.OwnerNodeId, TournamentName = o.TournamentName, AcquiredAt = o.AcquiredAt });
            changed = true;
        }
        if (!changed) return;
        await db.SaveChangesAsync(ct);
        leases.Invalidate();
    }

    // ------------------------------------------------------------------ snapshot

    /// <summary>
    /// Provisioning (§41.1 "data prepared at the Local Server"): copies every replicated table from Cloud, then
    /// continues the change feed from the watermark taken before the copy (changes during the copy are re-applied).
    /// </summary>
    public async Task SnapshotAsync(CancellationToken ct)
    {
        // Only unsent data that a snapshot could overwrite blocks it (push-only rows such as audit entries do not).
        var model = models.Get(db);
        var pushOnly = model.Types.Where(t => t.PushOnly).Select(t => t.Name).ToList();
        var pushed = (await StateAsync(ct)).LastPushedSequence;
        var pending = await db.Set<SyncOutboxItem>().CountAsync(i => i.Sequence > pushed && !pushOnly.Contains(i.EntityType), ct);
        if (pending > 0) throw new ConflictException(SyncErrors.PendingChanges, new Dictionary<string, object?> { ["pending"] = pending });

        var watermark = await cloud.WatermarkAsync(ct);
        var rows = 0;
        foreach (var info in model.Types.Where(t => !t.PushOnly && watermark.Types.Contains(t.Name)))
        {
            for (var skip = 0; ; skip += O.BatchSize)
            {
                var page = await cloud.SnapshotAsync(info.Name, skip, O.BatchSize, ct);
                await DownloadFilesAsync(page.Rows, ct);
                if (page.Rows.Count > 0)
                {
                    ApplyResult? applyResult = null;
                    await db.InTransactionAsync(async () =>
                    {
                        db.ChangeTracker.Clear();
                        applyResult = await engine.ApplyAsync(page.Rows.Select(r => r.ToIncoming()).ToList(),
                            new ApplyContext { SourceNodeId = Guid.Empty, Mode = ApplyMode.Snapshot }, ct);
                    }, ct);
                    applyResult!.NotifyObservers(services);
                    rows += page.Rows.Count;
                }
                if (!page.HasMore) break;
            }
        }

        var state = await StateAsync(ct);
        state.CloudCursor = watermark.Watermark;
        state.SnapshotCompletedAt = clock.UtcNow;
        state.LastContactAt = clock.UtcNow;
        audit.Log(SyncAuditActions.SnapshotLoaded, nameof(SyncLocalState), 1, newValue: new { rows, watermark.Watermark });
        await db.SaveChangesAsync(ct);
        logger.LogInformation("Snapshot from Cloud loaded: {Rows} rows, watermark {Watermark}", rows, watermark.Watermark);
    }

    // ------------------------------------------------------------------ check-out / check-in (OQ-SYNC-02)

    public async Task<LeaseDto> CheckoutAsync(Guid tournamentId, CancellationToken ct)
    {
        var lease = await cloud.AcquireAsync(tournamentId, ct);
        if (!await db.Set<SyncLease>().AnyAsync(l => l.TournamentId == tournamentId, ct))
            db.Add(new SyncLease { TournamentId = tournamentId, OwnerNodeId = O.NodeId, TournamentName = lease.TournamentName, AcquiredAt = lease.AcquiredAt, AcquiredByUserId = currentUser.UserId });
        audit.Log(SyncAuditActions.LeaseAcquired, nameof(SyncLease), tournamentId, newValue: new { lease.TournamentName }, scope: new AuditScope(tournamentId));
        await db.SaveChangesAsync(ct);
        leases.Invalidate();
        // Bring the tournament data up to date before operating it.
        await PullAsync(ct);
        return lease with { OwnerName = "local" };
    }

    public async Task CheckinAsync(Guid tournamentId, CancellationToken ct)
    {
        var lease = await db.Set<SyncLease>().FirstOrDefaultAsync(l => l.TournamentId == tournamentId, ct)
                    ?? throw new NotFoundException(SyncErrors.LeaseNotFound);
        await PushAsync(heartbeat: false, ct);
        var pending = await PendingCountAsync(ct);
        if (pending > 0) throw new ConflictException(SyncErrors.PendingChanges, new Dictionary<string, object?> { ["pending"] = pending });
        var state = await StateAsync(ct);
        await cloud.ReleaseAsync(tournamentId, state.LastPushedSequence, ct);
        db.Remove(lease);
        audit.Log(SyncAuditActions.LeaseReleased, nameof(SyncLease), tournamentId, oldValue: new { lease.TournamentName }, scope: new AuditScope(tournamentId));
        await db.SaveChangesAsync(ct);
        leases.Invalidate();
    }
}

/// <summary>
/// Background replication loop of a Local Server (§41.2): when Cloud is reachable, provisions (first run), pushes pending
/// changes (or a heartbeat), pulls Cloud changes; retries with exponential backoff while Cloud/Internet is unavailable.
/// LAN operation never depends on it.
/// </summary>
public sealed class LocalSyncAgent(IServiceScopeFactory scopeFactory, IOptions<SyncOptions> options, IClock clock, ILogger<LocalSyncAgent> logger)
    : BackgroundService
{
    private readonly SemaphoreSlim _gate = new(1, 1);
    private readonly SemaphoreSlim _wake = new(0, 1);

    public bool Online { get; private set; }
    public DateTime? NextAttemptAt { get; private set; }

    public void Wake()
    {
        if (_wake.CurrentCount == 0) _wake.Release();
    }

    /// <summary>Runs an operation exclusively with the background loop (no concurrent push/pull).</summary>
    public async Task<T> RunExclusiveAsync<T>(Func<Task<T>> work, CancellationToken ct)
    {
        await _gate.WaitAsync(ct);
        try
        {
            return await work();
        }
        finally
        {
            _gate.Release();
        }
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var o = options.Value;
        if (o.Role != SyncRole.Local) return;
        var failures = 0;
        var lastHeartbeat = DateTime.MinValue;
        while (!stoppingToken.IsCancellationRequested)
        {
            TimeSpan delay;
            try
            {
                var heartbeat = clock.UtcNow - lastHeartbeat >= TimeSpan.FromSeconds(o.HeartbeatSeconds);
                await RunExclusiveAsync(async () =>
                {
                    using var scope = scopeFactory.CreateSystemScope();
                    var sync = scope.ServiceProvider.GetRequiredService<LocalSyncService>();
                    var state = await sync.StateAsync(stoppingToken);
                    if (state.SnapshotCompletedAt is null) await sync.SnapshotAsync(stoppingToken);
                    await sync.PushAsync(heartbeat, stoppingToken);
                    await sync.PullAsync(stoppingToken);
                    state = await sync.StateAsync(stoppingToken);
                    state.ConsecutiveFailures = 0;
                    state.LastError = null;
                    await scope.ServiceProvider.GetRequiredService<AmosDbContext>().SaveChangesAsync(stoppingToken);
                    return true;
                }, stoppingToken);
                if (heartbeat) lastHeartbeat = clock.UtcNow;
                failures = 0;
                Online = true;
                delay = TimeSpan.FromSeconds(o.IntervalSeconds);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                failures++;
                Online = false;
                delay = TimeSpan.FromSeconds(Math.Min(o.MaxBackoffSeconds, Math.Pow(2, Math.Min(failures, 10))));
                logger.LogWarning("Cloud synchronization failed ({Failures}): {Error}", failures, ex is AppException app ? app.Code : ex.Message);
                await RecordFailureAsync(ex, failures, stoppingToken);
            }

            NextAttemptAt = clock.UtcNow + delay;
            await _wake.WaitAsync(delay, stoppingToken).ContinueWith(_ => { }, CancellationToken.None);
        }
    }

    private async Task RecordFailureAsync(Exception ex, int failures, CancellationToken ct)
    {
        try
        {
            using var scope = scopeFactory.CreateSystemScope();
            var db = scope.ServiceProvider.GetRequiredService<AmosDbContext>();
            var state = await scope.ServiceProvider.GetRequiredService<LocalSyncService>().StateAsync(ct);
            state.ConsecutiveFailures = failures;
            state.LastErrorAt = clock.UtcNow;
            var message = ex is AppException app ? app.Code : ex.Message;
            state.LastError = message.Length > 1900 ? message[..1900] : message;
            await db.SaveChangesAsync(ct);
        }
        catch (Exception inner) when (inner is not OperationCanceledException)
        {
            logger.LogError(inner, "Could not record synchronization failure");
        }
    }
}
