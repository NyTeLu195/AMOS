using Amos.Modules.Identity.Application;
using Amos.BuildingBlocks.Files;
using Amos.BuildingBlocks.Persistence;
using Amos.Modules.Matches.Domain;
using Microsoft.EntityFrameworkCore;
using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Web;
using Amos.Modules.Matches.Application;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace Amos.Modules.Matches.Api;

public sealed record UpdateScheduleRequest(ScheduleMatchRequest Match, string? Reason);

[Route("api/matches")]
public sealed class MatchesController(
    ScheduleService schedule,
    MatchOperationsService operations,
    LiveSnapshotService live,
    OverrideService overrides,
    IFileStore files,
    MatchAccess access) : AmosControllerBase
{
    [HttpGet]
    public Task<PagedResult<MatchSummaryDto>> List([FromQuery] MatchListQuery query, CancellationToken ct) => schedule.ListAsync(query, ct);

    /// <summary>The active match for the caller (auto-join after login, §17.1).</summary>
    [HttpGet("current")]
    public async Task<object> Current([FromServices] MatchAccess access, [FromServices] AmosDbContext db, CancellationToken ct)
    {
        var (current, played) = await live.CurrentMatchAsync(ct);
        // Team accounts: whether this client may open the room (web browsers may be limited to the Team Desktop app, ADR-055).
        var roomAllowed = true;
        if (current is { } id && User.IsInRole(Roles.Team) && await db.Set<Match>().AsNoTracking().FirstOrDefaultAsync(m => m.Id == id, ct) is { } match)
            roomAllowed = await access.TeamRoomAllowedAsync(match, ct);
        return new { matchId = current, liveMatchId = played, roomAllowed };
    }

    [HttpGet("{id:guid}")]
    public Task<MatchSummaryDto> Get(Guid id, CancellationToken ct) => schedule.GetAsync(id, ct);

    /// <summary>Authoritative, role-filtered live snapshot. Clients call it on load and after every reconnect.</summary>
    [HttpGet("{id:guid}/live")]
    public Task<object> Live(Guid id, CancellationToken ct) => live.GetAsync(id, ct);

    [HttpGet("{id:guid}/rosters")]
    public Task<object> Rosters(Guid id, [FromServices] Amos.Modules.Tournaments.IParticipantSuspensionChecker suspensions, CancellationToken ct) =>
        live.RostersAsync(id, suspensions, ct);

    [HttpGet("{id:guid}/connections")]
    [RequirePermission(Permissions.MatchesOperate)]
    public async Task<object> Connections(Guid id, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(id, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesOperate, ct);
        return await live.ConnectionsAsync(match, ct);
    }

    [HttpPost]
    public Task<MatchSummaryDto> Create([FromBody] ScheduleMatchRequest r, CancellationToken ct) => schedule.CreateAsync(r, ct);

    [HttpPut("{id:guid}")]
    [RequirePermission(Permissions.MatchesSchedule)]
    public Task<MatchSummaryDto> Update(Guid id, [FromBody] UpdateScheduleRequest r, CancellationToken ct) => schedule.UpdateAsync(id, r.Match, r.Reason, ct);

    /// <summary>Test support: what a reset would remove and what prevents it (ADR-040).</summary>
    [HttpGet("{id:guid}/reset-preview")]
    [RequirePermission(Permissions.MatchesReset)]
    public Task<MatchResetPreview> ResetPreview(Guid id, [FromServices] MatchResetService reset, CancellationToken ct) => reset.PreviewAsync(id, ct);

    /// <summary>Test support: returns the match to Scheduled (operational data removed, audited). Requires Matches:ResetEnabled.</summary>
    [HttpPost("{id:guid}/reset")]
    [RequirePermission(Permissions.MatchesReset)]
    public async Task<IActionResult> Reset(Guid id, [FromBody] ResetMatchRequest r, [FromServices] MatchResetService reset, CancellationToken ct)
    {
        await reset.ResetAsync(id, r, ct);
        return NoContent();
    }

    [HttpPost("{id:guid}/postpone")]
    [RequirePermission(Permissions.MatchesSchedule)]
    public async Task<IActionResult> Postpone(Guid id, [FromBody] ReasonRequest r, CancellationToken ct) { await schedule.PostponeAsync(id, r.Reason, ct); return NoContent(); }

    [HttpPost("{id:guid}/cancel")]
    [RequirePermission(Permissions.MatchesSchedule)]
    public async Task<IActionResult> Cancel(Guid id, [FromBody] ReasonRequest r, CancellationToken ct) { await schedule.CancelAsync(id, r.Reason, ct); return NoContent(); }

    [HttpPost("{id:guid}/prepare")]
    [RequirePermission(Permissions.MatchesOperate)]
    public async Task<IActionResult> Prepare(Guid id, [FromBody] PrepareMatchRequest r, CancellationToken ct) { await operations.PrepareAsync(id, r, ct); return NoContent(); }

    /// <summary>Prepared, selection not locked yet: change the Game 1 side and starting lineups (ADR-054).</summary>
    [HttpPut("{id:guid}/prepare")]
    [RequirePermission(Permissions.MatchesOperate)]
    public async Task<IActionResult> UpdatePreparation(Guid id, [FromBody] PrepareMatchRequest r, CancellationToken ct) { await operations.UpdatePreparationAsync(id, r, ct); return NoContent(); }

    /// <summary>Prepared → Waiting for teams (takes the single-active lock, ADR-049).</summary>
    [HttpPost("{id:guid}/ready")]
    [RequirePermission(Permissions.MatchesOperate)]
    public async Task<IActionResult> Ready(Guid id, CancellationToken ct) { await operations.ReadyToStartAsync(id, ct); return NoContent(); }

    /// <summary>Prepared: locks the Game 1 selection and signatures (ADR-051); allowed while another match is played.</summary>
    [HttpPost("{id:guid}/confirm-selection")]
    [RequirePermission(Permissions.MatchesOperate)]
    public async Task<IActionResult> ConfirmSelection(Guid id, CancellationToken ct) { await operations.ConfirmSelectionAsync(id, ct); return NoContent(); }

    [HttpPost("{id:guid}/unlock-selection")]
    [RequirePermission(Permissions.MatchesOperate)]
    public async Task<IActionResult> UnlockSelection(Guid id, [FromBody] ReasonRequest r, CancellationToken ct) { await operations.UnlockSelectionAsync(id, r.Reason, ct); return NoContent(); }

    [HttpPost("{id:guid}/start")]
    [RequirePermission(Permissions.MatchesOperate)]
    public async Task<IActionResult> Start(Guid id, [FromBody] StartMatchRequest r, CancellationToken ct) { await operations.StartAsync(id, r, ct); return NoContent(); }

    [HttpPost("{id:guid}/next-game")]
    [RequirePermission(Permissions.MatchesOperate)]
    public async Task<object> NextGame(Guid id, CancellationToken ct) => new { attemptId = await operations.StartNextGameAsync(id, ct) };

    [HttpPost("{id:guid}/end")]
    [RequirePermission(Permissions.MatchesOperate)]
    public async Task<IActionResult> End(Guid id, CancellationToken ct) { await operations.EndMatchAsync(id, ct); return NoContent(); }

    [HttpPut("{id:guid}/team-view")]
    [RequirePermission(Permissions.MatchesOperate)]
    public async Task<IActionResult> TeamView(Guid id, [FromBody] TeamViewRequest r, CancellationToken ct) { await operations.SetTeamViewAsync(id, r, ct); return NoContent(); }

    /// <summary>Strategy-room machines (AMOS Team Desktop) and the team of this match each one signs in as (ADR-047).</summary>
    [HttpGet("{id:guid}/strategy-rooms")]
    [RequirePermission(Permissions.MatchesOperate)]
    public Task<IReadOnlyList<StrategyRoomDto>> StrategyRooms(Guid id, [FromServices] StrategyRoomService rooms, CancellationToken ct) => rooms.ListAsync(id, ct);

    [HttpPut("{id:guid}/strategy-rooms/{deviceId:guid}")]
    [RequirePermission(Permissions.MatchesOperate)]
    public async Task<IActionResult> AssignStrategyRoom(Guid id, Guid deviceId, [FromBody] AssignStrategyRoomRequest r, [FromServices] StrategyRoomService rooms, CancellationToken ct)
    {
        await rooms.AssignAsync(id, deviceId, r, ct);
        return NoContent();
    }

    /// <summary>Remote command to a strategy-room app: <c>release</c> (unlock) or <c>hide</c> (unlock and hide the window).</summary>
    [HttpPost("{id:guid}/strategy-rooms/{deviceId:guid}/command")]
    [RequirePermission(Permissions.MatchesOperate)]
    public async Task<IActionResult> StrategyRoomCommand(Guid id, Guid deviceId, [FromBody] StrategyRoomCommandRequest r, [FromServices] StrategyRoomService rooms, CancellationToken ct)
    {
        await rooms.SendCommandAsync(id, deviceId, r, ct);
        return NoContent();
    }

    /// <summary>Reminder / lock policy of every strategy-room app (same setting as Admin → Devices).</summary>
    [HttpGet("{id:guid}/strategy-rooms/policy")]
    [RequirePermission(Permissions.MatchesOperate)]
    public Task<DesktopPolicyDto> StrategyRoomPolicy(Guid id, [FromServices] StrategyRoomService rooms, CancellationToken ct) => rooms.GetPolicyAsync(id, ct);

    [HttpPut("{id:guid}/strategy-rooms/policy")]
    [RequirePermission(Permissions.MatchesOperate)]
    public Task<DesktopPolicyDto> SetStrategyRoomPolicy(Guid id, [FromBody] SetDesktopPolicyRequest r, [FromServices] StrategyRoomService rooms, CancellationToken ct) =>
        rooms.SetPolicyAsync(id, r, ct);

    [HttpGet("{id:guid}/overrides")]
    public Task<IReadOnlyList<OverrideDto>> Overrides(Guid id, CancellationToken ct) => overrides.ListAsync(id, ct);

    [HttpPost("{id:guid}/overrides")]
    [RequirePermission(Permissions.MatchesOverride)]
    public Task<OverrideDto> CreateOverride(Guid id, [FromBody] CreateOverrideRequest r, CancellationToken ct) => overrides.CreateAsync(id, r, ct);

    /// <summary>Result screenshot upload (stored privately; served only to staff through the evidence endpoint).</summary>
    [HttpPost("{id:guid}/screenshots")]
    [RequirePermission(Permissions.MatchesOperate)]
    [RequestSizeLimit(11 * 1024 * 1024)]
    public async Task<object> UploadScreenshot(Guid id, IFormFile file, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(id, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesOperate, ct);
        await using var stream = file.OpenReadStream();
        var saved = await files.SaveAsync("evidence", stream, LocalFileStore.Images, 10 * 1024 * 1024, ct);
        return new { path = saved.RelativePath };
    }

    /// <summary>
    /// Ban screen check (ADR-057): screenshots (1–4) of one team's in-game "Ban heroes" list → recognised tiles and the
    /// heroes expected for that team. Nothing is saved as a result until <see cref="ConfirmBanCheck"/>.
    /// </summary>
    [HttpPost("{id:guid}/ban-checks")]
    [RequirePermission(Permissions.MatchesCheckBanScreen)]
    [RequestSizeLimit(BanScreenCheckService.MaxImages * BanScreenCheckService.MaxImageBytes + 1024 * 1024)]
    public async Task<BanCheckScanDto> ScanBanCheck(Guid id, [FromForm] Guid teamId, [FromForm] List<IFormFile> files, [FromServices] BanScreenCheckService checks, CancellationToken ct)
    {
        var streams = files.Select(f => (f.OpenReadStream(), f.Length)).ToList();
        try
        {
            return await checks.ScanAsync(id, teamId, streams, ct);
        }
        finally
        {
            foreach (var (stream, _) in streams) await stream.DisposeAsync();
        }
    }

    /// <summary>Saves the check with the heroes confirmed by staff; shown to the referees of the match.</summary>
    [HttpPost("{id:guid}/ban-checks/{checkId:guid}/confirm")]
    [RequirePermission(Permissions.MatchesCheckBanScreen)]
    public Task<BanCheckDto> ConfirmBanCheck(Guid id, Guid checkId, [FromBody] ConfirmBanCheckRequest r, [FromServices] BanScreenCheckService checks, CancellationToken ct) =>
        checks.ConfirmAsync(id, checkId, r, ct);

    /// <summary>A saved check as it was reviewed (tiles, heroes chosen and suggested), to look at it again.</summary>
    [HttpGet("{id:guid}/ban-checks/{checkId:guid}")]
    [RequirePermission(Permissions.MatchesCheckBanScreen)]
    public Task<BanCheckDetailDto> GetBanCheck(Guid id, Guid checkId, [FromServices] BanScreenCheckService checks, CancellationToken ct) =>
        checks.GetAsync(id, checkId, ct);

    /// <summary>A screenshot kept with a saved check (evidence).</summary>
    [HttpGet("{id:guid}/ban-checks/{checkId:guid}/screenshots/{index:int}")]
    [RequirePermission(Permissions.MatchesCheckBanScreen)]
    public async Task<IActionResult> BanCheckScreenshot(Guid id, Guid checkId, int index, [FromServices] BanScreenCheckService checks, CancellationToken ct)
    {
        var (stream, contentType) = await checks.OpenScreenshotAsync(id, checkId, index, ct);
        Response.Headers.CacheControl = "private, max-age=3600";
        return File(stream, contentType);
    }
}

[Route("api/games")]
public sealed class GamesController(MatchOperationsService operations, CampSignatureService signatures) : AmosControllerBase
{
    /// <summary>Referee desk: a team signs its camp (side) selection of a game not played yet (Game 1 after Prepare, ADR-049).</summary>
    [HttpPut("{id:guid}/camp-signatures/{teamId:guid}")]
    [RequirePermission(Permissions.MatchesOperate)]
    public async Task<IActionResult> Sign(Guid id, Guid teamId, [FromBody] CampSignatureRequest r, CancellationToken ct)
    {
        await signatures.RecordByRefereeAsync(id, teamId, r, ct);
        return NoContent();
    }

    /// <summary>Team: "Ký nhận màu" — signs the side chosen by the opponent, Game 2+, before the game starts (ADR-053).</summary>
    [HttpPut("{id:guid}/camp-signature")]
    [RequirePermission(Permissions.TeamParticipate)]
    public async Task<IActionResult> SignReceivedSide(Guid id, [FromBody] CampSignatureRequest r, CancellationToken ct)
    {
        await signatures.SignReceivedSideAsync(id, r, ct);
        return NoContent();
    }

    /// <summary>The signature PNG (Referees of the match, or the signing team while the match is open).</summary>
    [HttpGet("{id:guid}/camp-signatures/{teamId:guid}")]
    public async Task<IActionResult> Signature(Guid id, Guid teamId, CancellationToken ct)
    {
        var (stream, contentType) = await signatures.OpenAsync(id, teamId, ct);
        Response.Headers.CacheControl = "private, no-store";
        return File(stream, contentType);
    }

    [HttpPost("{id:guid}/end")]
    [RequirePermission(Permissions.MatchesOperate)]
    public async Task<IActionResult> End(Guid id, [FromBody] EndGameRequest r, CancellationToken ct) { await operations.EndGameAsync(id, r, ct); return NoContent(); }

    /// <summary>Supplement / correct the statistics of a completed game (K/D/A, MVP, …); the result is unchanged.</summary>
    [HttpPut("{id:guid}/statistics")]
    [RequirePermission(Permissions.MatchesOperate)]
    public async Task<IActionResult> Statistics(Guid id, [FromBody] UpdateGameStatisticsRequest r, CancellationToken ct) { await operations.UpdateStatisticsAsync(id, r, ct); return NoContent(); }

    /// <summary>The game summary export row the statistics of the game were imported from (JSON), 404 when none.</summary>
    [HttpGet("{id:guid}/statistics/import")]
    [RequirePermission(Permissions.MatchesOperate)]
    public async Task<IActionResult> ImportedSummary(Guid id, CancellationToken ct)
    {
        var json = await operations.GetImportedSummaryAsync(id, ct);
        if (json is null) return NotFound();
        Response.Headers.CacheControl = "private, no-store";
        return Content(json, "application/json");
    }

    [HttpPost("{id:guid}/remake")]
    [RequirePermission(Permissions.MatchesRemake)]
    public async Task<object> Remake(Guid id, [FromBody] RemakeRequest r, CancellationToken ct) => new { attemptId = await operations.RemakeAsync(id, r, ct) };

    [HttpPost("{id:guid}/side-decision")]
    [RequirePermission(Permissions.MatchesOperate)]
    public async Task<IActionResult> SideDecision(Guid id, [FromBody] SideDecisionRequest r, CancellationToken ct) { await operations.SetSideDecisionAsync(id, r, ct); return NoContent(); }
}

[Route("api/attempts")]
public sealed class AttemptsController(DraftService drafts) : AmosControllerBase
{
    [HttpPut("{id:guid}/draft/slots/{order:int}")]
    [RequirePermission(Permissions.MatchesOperate)]
    public Task<DraftSlotResult> SetSlot(Guid id, int order, [FromBody] SetDraftSlotRequest r, CancellationToken ct) => drafts.SetSlotAsync(id, order, r, ct);

    [HttpPost("{id:guid}/draft/save")]
    [RequirePermission(Permissions.MatchesOperate)]
    public async Task<IActionResult> Save(Guid id, CancellationToken ct) { await drafts.SaveAsync(id, ct); return NoContent(); }

    [HttpPost("{id:guid}/hidden-timer")]
    [RequirePermission(Permissions.MatchesControlTimer)]
    public async Task<IActionResult> HiddenTimer(Guid id, [FromBody] TimerControlRequest r, CancellationToken ct) { await drafts.ControlHiddenTimerAsync(id, r, ct); return NoContent(); }
}

[Route("api/confirmations")]
public sealed class ConfirmationsController(ConfirmationService confirmations) : AmosControllerBase
{
    [HttpPut("{windowId:guid}/selection")]
    [RequirePermission(Permissions.TeamParticipate)]
    public async Task<IActionResult> SaveSelection(Guid windowId, [FromBody] TeamSelectionRequest r, CancellationToken ct) { await confirmations.SaveSelectionAsync(windowId, r, ct); return NoContent(); }

    /// <summary>Team Confirm with password re-authentication (§25.1). Rate limited (§44).</summary>
    [HttpPost("{windowId:guid}/confirm")]
    [RequirePermission(Permissions.TeamParticipate)]
    [EnableRateLimiting("reauth")]
    public async Task<IActionResult> Confirm(Guid windowId, [FromBody] TeamConfirmRequest r, CancellationToken ct) { await confirmations.ConfirmAsync(windowId, r, ct); return NoContent(); }

    [HttpPost("{windowId:guid}/assist")]
    [RequirePermission(Permissions.MatchesOverride)]
    public async Task<IActionResult> Assist(Guid windowId, [FromBody] RefereeAssistRequest r, CancellationToken ct) { await confirmations.AssistAsync(windowId, r, ct); return NoContent(); }

    [HttpPost("{windowId:guid}/timer")]
    [RequirePermission(Permissions.MatchesControlTimer)]
    public async Task<IActionResult> Timer(Guid windowId, [FromBody] TimerControlRequest r, CancellationToken ct) { await confirmations.ControlTimerAsync(windowId, r, ct); return NoContent(); }
}

[Route("api/overrides")]
public sealed class OverridesController(OverrideService overrides) : AmosControllerBase
{
    [HttpPost("{id:guid}/accept")]
    [RequirePermission(Permissions.TeamParticipate)]
    [EnableRateLimiting("reauth")]
    public async Task<IActionResult> Accept(Guid id, [FromBody] OverrideResponseRequest r, CancellationToken ct) { await overrides.AcceptAsync(id, r, ct); return NoContent(); }

    [HttpPost("{id:guid}/reject")]
    [RequirePermission(Permissions.TeamParticipate)]
    [EnableRateLimiting("reauth")]
    public async Task<IActionResult> Reject(Guid id, [FromBody] OverrideResponseRequest r, CancellationToken ct) { await overrides.RejectAsync(id, r, ct); return NoContent(); }

    [HttpPost("{id:guid}/cancel")]
    [RequirePermission(Permissions.MatchesOverride)]
    public async Task<IActionResult> Cancel(Guid id, [FromBody] ReasonRequest r, CancellationToken ct) { await overrides.CancelAsync(id, r.Reason, ct); return NoContent(); }
}

[Route("api/change-requests")]
public sealed class ChangeRequestsController(ChangeRequestService requests) : AmosControllerBase
{
    [HttpGet]
    public Task<PagedResult<ChangeRequestDto>> List([FromQuery] string? status, [FromQuery] Guid? matchId, [FromQuery] int page = 1, [FromQuery] int pageSize = 50,
        [FromQuery] string? sortBy = null, [FromQuery] string? sortDir = null, CancellationToken ct = default) =>
        requests.ListAsync(status, matchId, new PageQuery(page, pageSize, sortBy, sortDir), ct);

    [HttpPost]
    [RequirePermission(Permissions.ChangeRequestsCreate)]
    public Task<ChangeRequestDto> Create([FromBody] CreateChangeRequest r, CancellationToken ct) => requests.CreateAsync(r, ct);

    [HttpPost("direct")]
    [RequirePermission(Permissions.MatchesDirectEdit)]
    public Task<ChangeRequestDto> Direct([FromBody] CreateChangeRequest r, CancellationToken ct) => requests.DirectEditAsync(r, ct);

    [HttpPost("{id:guid}/approve")]
    [RequirePermission(Permissions.ChangeRequestsReview)]
    public Task<ChangeRequestDto> Approve(Guid id, [FromBody] ReviewChangeRequest r, CancellationToken ct) => requests.ApproveAsync(id, r, ct);

    [HttpPost("{id:guid}/reject")]
    [RequirePermission(Permissions.ChangeRequestsReview)]
    public Task<ChangeRequestDto> Reject(Guid id, [FromBody] ReviewChangeRequest r, CancellationToken ct) => requests.RejectAsync(id, r, ct);

    [HttpPost("{id:guid}/cancel")]
    public Task<ChangeRequestDto> Cancel(Guid id, CancellationToken ct) => requests.CancelAsync(id, ct);
}

/// <summary>The team's own pages (ADR-055): schedule, Game 1 lineup and item requests, without an active match.</summary>
[Route("api/team-portal")]
public sealed class TeamPortalController(TeamPortalService portal) : AmosControllerBase
{
    [HttpGet]
    [RequirePermission(Permissions.TeamParticipate)]
    public Task<TeamPortalOverviewDto> Overview(CancellationToken ct) => portal.OverviewAsync(ct);

    [HttpGet("matches/{id:guid}")]
    [RequirePermission(Permissions.TeamParticipate)]
    public Task<TeamPortalMatchDto> Match(Guid id, CancellationToken ct) => portal.MatchAsync(id, ct);

    [HttpPut("matches/{id:guid}/lineup")]
    [RequirePermission(Permissions.TeamParticipate)]
    public async Task<IActionResult> SubmitLineup(Guid id, [FromBody] LineupSubmissionRequest r, CancellationToken ct)
    {
        await portal.SubmitLineupAsync(id, r, ct);
        return NoContent();
    }

    [HttpPost("matches/{id:guid}/items")]
    [RequirePermission(Permissions.TeamParticipate)]
    public Task<ItemDto> CreateItem(Guid id, [FromBody] ItemRequestBody r, CancellationToken ct) => portal.CreateItemAsync(id, r, ct);

    [HttpPost("matches/{id:guid}/items/submit")]
    [RequirePermission(Permissions.TeamParticipate)]
    public async Task<IActionResult> SubmitItems(Guid id, [FromBody] ItemIdsRequest r, CancellationToken ct)
    {
        await portal.SubmitItemsAsync(id, r, ct);
        return NoContent();
    }

    [HttpGet("matches/{id:guid}/items/copy-sources")]
    [RequirePermission(Permissions.TeamParticipate)]
    public Task<IReadOnlyList<CopySourceDto>> CopySources(Guid id, CancellationToken ct) => portal.CopySourcesAsync(id, ct);

    [HttpPost("matches/{id:guid}/items/copy")]
    [RequirePermission(Permissions.TeamParticipate)]
    public Task<CopyItemsResultDto> CopyItems(Guid id, [FromBody] CopyItemsRequest r, CancellationToken ct) => portal.CopyItemsAsync(id, r, ct);

    [HttpPut("items/{itemId:guid}")]
    [RequirePermission(Permissions.TeamParticipate)]
    public Task<ItemDto> UpdateItem(Guid itemId, [FromBody] ItemRequestBody r, CancellationToken ct) => portal.UpdateItemAsync(itemId, r, ct);

    [HttpPost("items/{itemId:guid}/cancel")]
    [RequirePermission(Permissions.TeamParticipate)]
    public async Task<IActionResult> CancelItem(Guid itemId, [FromBody] OptionalReasonRequest? r, CancellationToken ct)
    {
        await portal.CancelItemAsync(itemId, r?.Reason, ct);
        return NoContent();
    }

    [HttpDelete("items/{itemId:guid}")]
    [RequirePermission(Permissions.TeamParticipate)]
    public async Task<IActionResult> DeleteDraft(Guid itemId, CancellationToken ct)
    {
        await portal.DeleteDraftAsync(itemId, ct);
        return NoContent();
    }

    [HttpPost("item-images")]
    [RequirePermission(Permissions.TeamParticipate)]
    [RequestSizeLimit(ItemImages.MaxBytes + 1024 * 1024)]
    public async Task<object> UploadImage(IFormFile file, CancellationToken ct)
    {
        await using var stream = file.OpenReadStream();
        return new { path = await portal.UploadImageAsync(stream, ct) };
    }
}

public sealed record OptionalReasonRequest(string? Reason);

/// <summary>Item photos for the owning team and the staff reviewing them (ADR-055).</summary>
[Route("api/item-images")]
public sealed class ItemImagesController(TeamPortalService portal) : AmosControllerBase
{
    [HttpGet]
    public async Task<IActionResult> Get([FromQuery] string path, CancellationToken ct)
    {
        var (stream, contentType) = await portal.OpenImageAsync(path, ct);
        Response.Headers.CacheControl = "private, max-age=3600";
        return File(stream, contentType);
    }
}

/// <summary>Item review by the Referee Lead (Items.Review); read access with Items.View (ADR-055).</summary>
[Route("api/item-review")]
public sealed class ItemReviewController(ItemReviewService review) : AmosControllerBase
{
    [HttpGet("matches")]
    public Task<IReadOnlyList<ReviewMatchDto>> Matches([FromQuery] bool includeAll, CancellationToken ct) => review.MatchesAsync(includeAll, ct);

    [HttpGet("matches/{id:guid}")]
    public Task<MatchItemsDto> MatchItems(Guid id, CancellationToken ct) => review.MatchItemsAsync(id, ct);

    [HttpPost("matches/{id:guid}/approve-all")]
    [RequirePermission(Permissions.ItemsReview)]
    public async Task<IActionResult> ApproveAll(Guid id, [FromBody] ApproveAllRequest r, CancellationToken ct)
    {
        await review.ApproveAllAsync(id, r.TeamId, ct);
        return NoContent();
    }

    [HttpPost("items/{itemId:guid}/approve")]
    [RequirePermission(Permissions.ItemsReview)]
    public async Task<IActionResult> Approve(Guid itemId, [FromBody] ApproveItemRequest r, CancellationToken ct)
    {
        await review.ApproveAsync(itemId, r, ct);
        return NoContent();
    }

    [HttpPost("items/{itemId:guid}/reject")]
    [RequirePermission(Permissions.ItemsReview)]
    public async Task<IActionResult> Reject(Guid itemId, [FromBody] ReasonRequest r, CancellationToken ct)
    {
        await review.RejectAsync(itemId, r.Reason, ct);
        return NoContent();
    }

    [HttpPost("items/{itemId:guid}/unapprove")]
    [RequirePermission(Permissions.ItemsReview)]
    public async Task<IActionResult> Unapprove(Guid itemId, [FromBody] ReasonRequest r, CancellationToken ct)
    {
        await review.UnapproveAsync(itemId, r.Reason, ct);
        return NoContent();
    }

    /// <summary>Game 1 lineups submitted by the teams (prefill of the referee's Prepare form).</summary>
    [HttpGet("matches/{id:guid}/submitted-lineups")]
    [RequirePermission(Permissions.MatchesOperate)]
    public Task<SubmittedLineupsDto> SubmittedLineups(Guid id, CancellationToken ct) => review.SubmittedLineupsAsync(id, ct);
}
