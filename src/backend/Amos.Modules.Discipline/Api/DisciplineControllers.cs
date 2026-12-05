using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Files;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Web;
using Amos.Modules.Discipline.Application;
using Amos.Modules.Discipline.Domain;
using Amos.BuildingBlocks.Persistence;
using Amos.Modules.Matches.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace Amos.Modules.Discipline.Api;

[Route("api/discipline/incidents")]
public sealed class IncidentsController(IncidentService incidents) : AmosControllerBase
{
    [HttpGet]
    [RequirePermission(Permissions.IncidentsManage)]
    public Task<IReadOnlyList<IncidentDto>> List([FromQuery] Guid? seasonId, [FromQuery] Guid? matchId, [FromQuery] string? status, CancellationToken ct) =>
        incidents.ListAsync(seasonId, matchId, status, ct);

    [HttpPost]
    [RequirePermission(Permissions.IncidentsManage)]
    public Task<IncidentDto> Create([FromBody] IncidentRequest r, CancellationToken ct) => incidents.CreateAsync(r, ct);

    [HttpPut("{id:guid}")]
    [RequirePermission(Permissions.IncidentsManage)]
    public Task<IncidentDto> Update(Guid id, [FromBody] IncidentUpdateRequest r, CancellationToken ct) => incidents.UpdateAsync(id, r, ct);

    [HttpPost("{id:guid}/status")]
    [RequirePermission(Permissions.IncidentsManage)]
    public Task<IncidentDto> Status(Guid id, [FromBody] IncidentStatusRequest r, CancellationToken ct) => incidents.ChangeStatusAsync(id, r, ct);
}

[Route("api/discipline/violations")]
public sealed class ViolationsController(ViolationService violations) : AmosControllerBase
{
    [HttpGet]
    [RequirePermission(Permissions.ViolationsRecord)]
    public Task<IReadOnlyList<ViolationDto>> List([FromQuery] Guid? seasonId, [FromQuery] Guid? matchId, CancellationToken ct) => violations.ListAsync(seasonId, matchId, ct);

    [HttpPost]
    [RequirePermission(Permissions.ViolationsRecord)]
    public Task<ViolationDto> Create([FromBody] ViolationRequest r, CancellationToken ct) => violations.CreateAsync(r, ct);

    [HttpPost("{id:guid}/status")]
    [RequirePermission(Permissions.PenaltiesManage)]
    public Task<ViolationDto> Status(Guid id, [FromBody] ViolationStatusRequest r, CancellationToken ct) => violations.ChangeStatusAsync(id, r, ct);
}

[Route("api/discipline/penalties")]
public sealed class PenaltiesController(PenaltyService penalties) : AmosControllerBase
{
    [HttpGet]
    public Task<IReadOnlyList<PenaltyDto>> List([FromQuery] Guid? seasonId, [FromQuery] Guid? matchId, [FromQuery] string? status, CancellationToken ct) =>
        penalties.ListAsync(seasonId, matchId, status, ct);

    /// <summary>Lead/Admin issue; Referee issues Warning directly or creates a Penalty Request.</summary>
    [HttpPost]
    public Task<PenaltyDto> Create([FromBody] PenaltyRequest r, CancellationToken ct) => penalties.CreateAsync(r, ct);

    [HttpPost("{id:guid}/approve")]
    [RequirePermission(Permissions.PenaltiesManage)]
    public Task<PenaltyDto> Approve(Guid id, [FromBody] PenaltyDecisionRequest r, CancellationToken ct) => penalties.ApproveAsync(id, r, ct);

    [HttpPost("{id:guid}/reject")]
    [RequirePermission(Permissions.PenaltiesManage)]
    public Task<PenaltyDto> Reject(Guid id, [FromBody] PenaltyDecisionRequest r, CancellationToken ct) => penalties.RejectAsync(id, r, ct);

    [HttpPut("{id:guid}")]
    [RequirePermission(Permissions.PenaltiesManage)]
    public Task<PenaltyDto> Edit(Guid id, [FromBody] PenaltyEditRequest r, CancellationToken ct) => penalties.EditAsync(id, r, ct);

    [HttpPost("{id:guid}/revoke")]
    [RequirePermission(Permissions.PenaltiesManage)]
    public Task<PenaltyDto> Revoke(Guid id, [FromBody] ReasonRequest r, CancellationToken ct) => penalties.RevokeAsync(id, r.Reason, ct);

    [HttpGet("disqualification-impact")]
    [RequirePermission(Permissions.PenaltiesManage)]
    public Task<DisqualificationImpactDto> Impact([FromQuery] Guid seasonId, [FromQuery] Guid teamId, [FromQuery] DisqualificationPolicy policy, CancellationToken ct) =>
        penalties.PreviewDisqualificationAsync(seasonId, teamId, policy, ct);

    [HttpGet("catalog/{tournamentId:guid}")]
    public Task<IReadOnlyList<CatalogEntryDto>> Catalog(Guid tournamentId, CancellationToken ct) => penalties.CatalogAsync(tournamentId, ct);

    [HttpPut("catalog/{tournamentId:guid}")]
    [RequirePermission(Permissions.PenaltiesManage)]
    public async Task<IActionResult> SetCatalog(Guid tournamentId, [FromBody] CatalogEntryRequest r, CancellationToken ct)
    {
        await penalties.SetCatalogAsync(tournamentId, r, ct);
        return NoContent();
    }
}

/// <summary>Private evidence files (§44): upload and download only for discipline staff.</summary>
[Route("api/discipline/evidence")]
public sealed class EvidenceController(IFileStore files, ICurrentUser currentUser) : AmosControllerBase
{
    private const long MaxBytes = 50 * 1024 * 1024;

    [HttpPost]
    [RequestSizeLimit(MaxBytes + 1024 * 1024)]
    public async Task<object> Upload(IFormFile file, CancellationToken ct)
    {
        EnsureStaff();
        await using var stream = file.OpenReadStream();
        var saved = await files.SaveAsync("evidence", stream, LocalFileStore.Evidence, MaxBytes, ct);
        return new { path = saved.RelativePath, saved.ContentType, saved.Size };
    }

    /// <summary>
    /// Download is allowed only for staff who can access the tournament of a record referencing the file
    /// (incident, violation or game result screenshot). Unreferenced uploads: Referee Lead / Admin only.
    /// </summary>
    [HttpGet]
    public async Task<IActionResult> Download([FromQuery] string path, [FromServices] AmosDbContext db, [FromServices] DisciplineScope scope, CancellationToken ct)
    {
        EnsureStaff();
        if (string.IsNullOrWhiteSpace(path) || !path.StartsWith("evidence/", StringComparison.Ordinal)) throw new NotFoundException(FileErrors.FileNotFound);
        var quoted = "\"" + path + "\"";
        var tournaments = await db.Set<Incident>().AsNoTracking().Where(i => i.EvidenceJson.Contains(quoted)).Select(i => i.TournamentId)
            .Concat(db.Set<Violation>().AsNoTracking().Where(v => v.EvidenceJson.Contains(quoted)).Select(v => v.TournamentId))
            .Concat(from d in db.Set<AttemptResultDetails>().AsNoTracking()
                    join a in db.Set<GameAttempt>().AsNoTracking() on d.AttemptId equals a.Id
                    join m in db.Set<Match>().AsNoTracking() on a.MatchId equals m.Id
                    where d.ScreenshotPathsJson.Contains(quoted)
                    select m.TournamentId)
            .Distinct().ToListAsync(ct);
        var allowed = tournaments.Count == 0 ? currentUser.IsLeadOrAdmin() : false;
        foreach (var t in tournaments) allowed |= await scope.CanAccessTournamentAsync(t, ct);
        if (!allowed) throw new ForbiddenException();
        var file = files.Open(path) ?? throw new NotFoundException(FileErrors.FileNotFound);
        Response.Headers.CacheControl = "private, no-store";
        return File(file.Stream, file.ContentType);
    }

    private void EnsureStaff()
    {
        if (!currentUser.HasPermission(Permissions.IncidentsManage) && !currentUser.HasPermission(Permissions.ViolationsRecord) &&
            !currentUser.HasPermission(Permissions.PenaltiesManage) && !currentUser.HasPermission(Permissions.ChangeRequestsReview))
            throw new ForbiddenException();
    }
}
