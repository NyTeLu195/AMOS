using Amos.Modules.Identity.Application;
using Amos.BuildingBlocks.Files;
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
    public async Task<object> Current(CancellationToken ct)
    {
        var (current, played) = await live.CurrentMatchAsync(ct);
        return new { matchId = current, liveMatchId = played };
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
    public Task<PagedResult<ChangeRequestDto>> List([FromQuery] string? status, [FromQuery] Guid? matchId, [FromQuery] int page = 1, [FromQuery] int pageSize = 50, CancellationToken ct = default) =>
        requests.ListAsync(status, matchId, new PageQuery(page, pageSize), ct);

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
