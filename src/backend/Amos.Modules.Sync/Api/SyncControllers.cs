using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Web;
using Amos.Modules.Sync.Application;
using Amos.Modules.Sync.Domain;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace Amos.Modules.Sync.Api;

/// <summary>
/// Cloud API used by Local Servers (server-to-server). Authenticated by node id + key headers, not by user tokens.
/// Only available when this server runs with <c>Sync:Role = Cloud</c>.
/// </summary>
[ApiController]
[AllowAnonymous]
[Route("api/sync/node")]
[Produces("application/json")]
public sealed class SyncNodeController(CloudSyncService cloud, SyncFileStore files) : ControllerBase
{
    private Task<SyncNode> NodeAsync(CancellationToken ct) =>
        cloud.AuthenticateAsync(Request.Headers[CloudClient.NodeHeader].FirstOrDefault(), Request.Headers[CloudClient.KeyHeader].FirstOrDefault(), ct);

    [HttpPost("push")]
    [RequestSizeLimit(100 * 1024 * 1024)]
    public async Task<PushResponse> Push([FromBody] PushRequest request, CancellationToken ct) => await cloud.PushAsync(await NodeAsync(ct), request, ct);

    [HttpGet("pull")]
    public async Task<PullResponse> Pull([FromQuery] long after, [FromQuery] int take, CancellationToken ct) =>
        await cloud.PullAsync(await NodeAsync(ct), after, take == 0 ? 200 : take, ct);

    [HttpGet("snapshot/watermark")]
    public async Task<SnapshotWatermark> Watermark(CancellationToken ct) => await cloud.WatermarkAsync(await NodeAsync(ct), ct);

    [HttpGet("snapshot")]
    public async Task<SnapshotPage> Snapshot([FromQuery] string type, [FromQuery] int skip, [FromQuery] int take, CancellationToken ct)
    {
        await NodeAsync(ct);
        return await cloud.SnapshotPageAsync(type, skip, take == 0 ? 200 : take, ct);
    }

    [HttpPost("leases/{tournamentId:guid}/acquire")]
    public async Task<LeaseDto> Acquire(Guid tournamentId, CancellationToken ct) => await cloud.AcquireLeaseAsync(await NodeAsync(ct), tournamentId, ct);

    [HttpPost("leases/{tournamentId:guid}/release")]
    public async Task<IActionResult> Release(Guid tournamentId, [FromBody] ReleaseLeaseRequest request, CancellationToken ct)
    {
        await cloud.ReleaseLeaseAsync(await NodeAsync(ct), tournamentId, request.LastSequence, ct);
        return NoContent();
    }

    [HttpPost("files/missing")]
    public async Task<MissingFilesResponse> Missing([FromBody] MissingFilesRequest request, CancellationToken ct)
    {
        await NodeAsync(ct);
        return new MissingFilesResponse((request.Paths ?? []).Take(2000).Where(SyncFileStore.IsValidPath).Where(p => !files.Exists(p)).Distinct().ToList());
    }

    [HttpPut("files")]
    [RequestSizeLimit(SyncFileStore.MaxFileBytes + 1024 * 1024)]
    public async Task<IActionResult> Upload([FromQuery] string path, CancellationToken ct)
    {
        await NodeAsync(ct);
        if (!await files.SaveAsync(path, Request.Body, ct)) throw new ValidationException(SyncErrors.FileInvalid);
        return NoContent();
    }

    [HttpGet("files")]
    public async Task<IActionResult> Download([FromQuery] string path, CancellationToken ct)
    {
        await NodeAsync(ct);
        var stream = files.OpenRead(path);
        if (stream is null) return NotFound();
        Response.Headers.CacheControl = "private, no-store";
        return File(stream, "application/octet-stream");
    }
}

/// <summary>Synchronization Management (§45.5, Admin): status, check-out / check-in, Local Server registration, conflicts.</summary>
[Route("api/sync")]
[RequirePermission(Permissions.DataSyncManage)]
public sealed class SyncAdminController(SyncAdminService admin, IServiceProvider services) : AmosControllerBase
{
    [HttpGet("status")]
    public Task<SyncStatusDto> Status(CancellationToken ct) => admin.StatusAsync(ct);

    /// <summary>Local Server: synchronize now (skips the backoff wait).</summary>
    [HttpPost("run")]
    public async Task<SyncStatusDto> Run(CancellationToken ct)
    {
        Local().EnsureLocal();
        services.GetRequiredService<LocalSyncAgent>().Wake();
        await Task.Delay(500, ct);
        return await admin.StatusAsync(ct);
    }

    /// <summary>Local Server: re-download all data from Cloud (allowed only with no pending local changes).</summary>
    [HttpPost("snapshot")]
    public async Task<SyncStatusDto> Snapshot(CancellationToken ct)
    {
        var local = Local();
        local.EnsureLocal();
        await Agent().RunExclusiveAsync(async () => { await local.SnapshotAsync(ct); return true; }, ct);
        return await admin.StatusAsync(ct);
    }

    /// <summary>Local Server: take the write lease of a tournament from Cloud before the event.</summary>
    [HttpPost("leases/{tournamentId:guid}/checkout")]
    public async Task<LeaseDto> Checkout(Guid tournamentId, CancellationToken ct)
    {
        var local = Local();
        local.EnsureLocal();
        return await Agent().RunExclusiveAsync(() => local.CheckoutAsync(tournamentId, ct), ct);
    }

    /// <summary>Local Server: push everything and give the write lease back to Cloud after the event.</summary>
    [HttpPost("leases/{tournamentId:guid}/checkin")]
    public async Task<IActionResult> Checkin(Guid tournamentId, CancellationToken ct)
    {
        var local = Local();
        local.EnsureLocal();
        await Agent().RunExclusiveAsync(async () => { await local.CheckinAsync(tournamentId, ct); return true; }, ct);
        return NoContent();
    }

    /// <summary>Cloud: take a tournament back from a Local Server that cannot check in.</summary>
    [HttpPost("leases/{tournamentId:guid}/revoke")]
    public async Task<IActionResult> Revoke(Guid tournamentId, [FromBody] ReasonRequest request, CancellationToken ct)
    {
        await admin.RevokeLeaseAsync(tournamentId, request.Reason, ct);
        return NoContent();
    }

    [HttpGet("nodes")]
    public Task<IReadOnlyList<SyncNodeDto>> Nodes(CancellationToken ct) => admin.NodesAsync(ct);

    [HttpPost("nodes")]
    public Task<NodeCredentialsDto> CreateNode([FromBody] CreateNodeRequest request, CancellationToken ct) => admin.CreateNodeAsync(request, ct);

    [HttpPost("nodes/{nodeId:guid}/rotate-key")]
    public Task<NodeCredentialsDto> RotateKey(Guid nodeId, CancellationToken ct) => admin.RotateKeyAsync(nodeId, ct);

    [HttpPost("nodes/{nodeId:guid}/active")]
    public async Task<IActionResult> SetActive(Guid nodeId, [FromBody] SetNodeActiveRequest request, CancellationToken ct)
    {
        await admin.SetNodeActiveAsync(nodeId, request, ct);
        return NoContent();
    }

    [HttpGet("conflicts")]
    public Task<IReadOnlyList<SyncConflictDto>> Conflicts([FromQuery] string? status, [FromQuery] int take, CancellationToken ct) =>
        admin.ConflictsAsync(status, take == 0 ? 100 : take, ct);

    [HttpPost("conflicts/{id:guid}/resolve")]
    public async Task<IActionResult> Resolve(Guid id, [FromBody] ResolveConflictRequest request, CancellationToken ct)
    {
        await admin.ResolveConflictAsync(id, request, ct);
        return NoContent();
    }

    private LocalSyncService Local() => services.GetRequiredService<LocalSyncService>();
    private LocalSyncAgent Agent() => services.GetRequiredService<LocalSyncAgent>();
}
