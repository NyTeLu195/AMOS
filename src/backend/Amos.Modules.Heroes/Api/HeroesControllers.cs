using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Web;
using Amos.Modules.Heroes.Application;
using Amos.Modules.Heroes.Application.IconMatching;
using Amos.Modules.Heroes.Application.Sync;
using Amos.Modules.Heroes.Domain;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;
using Microsoft.Net.Http.Headers;

namespace Amos.Modules.Heroes.Api;

[Route("api/admin/hero-sync/runs")]
public sealed class HeroSyncController(HeroSyncService sync) : AmosControllerBase
{
    /// <summary>Starts a synchronization in the background → 202 {runId}; 409 HERO_SYNC_ALREADY_RUNNING.</summary>
    [HttpPost]
    [RequirePermission(Permissions.HeroSyncExecute)]
    [ProducesResponseType<StartHeroSyncResponse>(StatusCodes.Status202Accepted)]
    public async Task<IActionResult> Start([FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] StartHeroSyncRequest? request, CancellationToken ct)
    {
        var result = await sync.StartAsync(request, ct);
        return AcceptedAtAction(nameof(Get), new { id = result.RunId }, result);
    }

    [HttpGet]
    [RequirePermission(Permissions.HeroSyncViewHistory)]
    public Task<PagedResult<HeroSyncRunDto>> List([FromQuery] string? sourceCode, [FromQuery] int page = 1, [FromQuery] int pageSize = 50,
        [FromQuery] string? sortBy = null, [FromQuery] string? sortDir = null, CancellationToken ct = default) =>
        sync.ListRunsAsync(sourceCode, new PageQuery(page, pageSize, sortBy, sortDir), ct);

    [HttpGet("{id:guid}")]
    [RequirePermission(Permissions.HeroSyncViewHistory)]
    public Task<HeroSyncRunDto> Get(Guid id, CancellationToken ct) => sync.GetRunAsync(id, ct);

    [HttpGet("{id:guid}/items")]
    [RequirePermission(Permissions.HeroSyncViewHistory)]
    public Task<PagedResult<HeroSyncRunItemDto>> Items(Guid id, [FromQuery] HeroSyncItemResult? result, [FromQuery] int page = 1, [FromQuery] int pageSize = 100,
        [FromQuery] string? sortBy = null, [FromQuery] string? sortDir = null, CancellationToken ct = default) =>
        sync.ListItemsAsync(id, result, new PageQuery(page, pageSize, sortBy, sortDir), ct);
}

public sealed record ReasonOnlyRequest(string? Reason);

[Route("api/heroes")]
public sealed class HeroesController(HeroService heroes) : AmosControllerBase
{
    /// <summary>Upper bound for the multipart request; the configured file limit is checked by the service.</summary>
    private const long MaxUploadRequestBytes = 32 * 1024 * 1024;

    [HttpGet]
    [RequirePermission(Permissions.HeroesView)]
    public Task<IReadOnlyList<HeroDto>> List([FromQuery] HeroStatus? status, CancellationToken ct) => heroes.ListAsync(status, ct);

    [HttpGet("classes")]
    [RequirePermission(Permissions.HeroesView)]
    public Task<IReadOnlyList<HeroClassDto>> Classes(CancellationToken ct) => heroes.ListClassesAsync(ct);

    [HttpGet("{id:guid}")]
    [RequirePermission(Permissions.HeroesView)]
    public Task<HeroDto> Get(Guid id, CancellationToken ct) => heroes.GetAsync(id, ct);

    [HttpPut("{id:guid}/names")]
    [RequirePermission(Permissions.HeroesManage)]
    public Task<HeroDto> SetNames(Guid id, [FromBody] SetHeroNamesRequest request, CancellationToken ct) => heroes.SetLocalizedNamesAsync(id, request, ct);

    [HttpPut("{id:guid}/default-name")]
    [RequirePermission(Permissions.HeroesManage)]
    public Task<HeroDto> SetDefaultName(Guid id, [FromBody] SetHeroDefaultNameRequest request, CancellationToken ct) => heroes.SetDefaultNameAsync(id, request, ct);

    [HttpPut("{id:guid}/positions")]
    [RequirePermission(Permissions.HeroesManage)]
    public Task<HeroDto> SetPositions(Guid id, [FromBody] SetHeroPositionsRequest request, CancellationToken ct) => heroes.SetPositionsAsync(id, request, ct);

    /// <summary>Game hero ids of several heroes (import of the game's hero list).</summary>
    [HttpPut("game-ids")]
    [RequirePermission(Permissions.HeroesManage)]
    public Task<SetHeroGameIdsResult> SetGameIds([FromBody] SetHeroGameIdsRequest request, CancellationToken ct) => heroes.SetGameIdsAsync(request, ct);

    [HttpPut("{id:guid}/status")]
    [RequirePermission(Permissions.HeroesManage)]
    public Task<HeroDto> SetStatus(Guid id, [FromBody] SetHeroStatusRequest request, CancellationToken ct) => heroes.SetStatusAsync(id, request, ct);

    /// <summary>Uploads a replacement Avatar or SplashArt (multipart field "file"). Format checked by magic bytes.</summary>
    [HttpPut("{id:guid}/assets/{assetType}")]
    [RequirePermission(Permissions.HeroesManage)]
    [Consumes("multipart/form-data")]
    [RequestSizeLimit(MaxUploadRequestBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = MaxUploadRequestBytes)]
    public async Task<HeroDto> UploadAsset(Guid id, string assetType, IFormFile? file, [FromForm] string? reason, CancellationToken ct)
    {
        if (file is null) throw new Amos.BuildingBlocks.Errors.ValidationException(HeroErrors.AssetFileRequired);
        await using var stream = file.OpenReadStream();
        return await heroes.UploadAssetAsync(id, assetType, stream, file.Length, reason, ct);
    }

    /// <summary>Returns the asset type to synchronization control by making the latest synced image current.</summary>
    [HttpPost("{id:guid}/assets/{assetType}/restore-synced")]
    [RequirePermission(Permissions.HeroesManage)]
    public Task<HeroDto> RestoreSyncedAsset(Guid id, string assetType, [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] ReasonOnlyRequest? request, CancellationToken ct) =>
        heroes.RestoreSyncedAssetAsync(id, assetType, request?.Reason, ct);
}

[Route("api/hero-assets")]
public sealed class HeroAssetsController(HeroAssetFileService files) : AmosControllerBase
{
    /// <summary>
    /// Serves an image by asset id only (no client-supplied path). Anonymous so OBS overlays and &lt;img&gt; tags
    /// can load it; files are content-addressed and immutable.
    /// </summary>
    [HttpGet("{assetId:guid}")]
    [AllowAnonymous]
    public async Task<IActionResult> Get(Guid assetId, CancellationToken ct)
    {
        var file = await files.GetAsync(assetId, ct);
        Response.Headers.CacheControl = "public, max-age=31536000, immutable";
        Response.Headers.XContentTypeOptions = "nosniff";
        return PhysicalFile(file.FullPath, file.ContentType, lastModified: null,
            entityTag: new EntityTagHeaderValue($"\"{file.ContentHash}\""), enableRangeProcessing: false);
    }
}

/// <summary>In-game icons learned by the ban screen check (ADR-057): review, correct the hero, delete.</summary>
[Route("api/hero-icon-samples")]
[RequirePermission(Permissions.HeroesManageIconSamples)]
public sealed class HeroIconSamplesController(HeroIconSampleService samples) : AmosControllerBase
{
    [HttpGet]
    public Task<PagedResult<HeroIconSampleDto>> List([FromQuery] HeroIconSampleQuery query, CancellationToken ct) => samples.ListAsync(query, ct);

    [HttpGet("{id:guid}/image")]
    public async Task<IActionResult> Image(Guid id, CancellationToken ct)
    {
        var (stream, contentType) = await samples.OpenImageAsync(id, ct);
        Response.Headers.CacheControl = "private, max-age=86400";
        return File(stream, contentType);
    }

    [HttpPut("{id:guid}/hero")]
    public async Task<IActionResult> Relabel(Guid id, [FromBody] RelabelHeroIconSampleRequest r, CancellationToken ct)
    {
        await samples.RelabelAsync(id, r, ct);
        return NoContent();
    }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        await samples.DeleteAsync(id, ct);
        return NoContent();
    }
}
