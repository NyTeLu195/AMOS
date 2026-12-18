using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Web;
using Amos.Modules.Competition.Application;
using Microsoft.AspNetCore.Mvc;

namespace Amos.Modules.Competition.Api;

public sealed record StandingsScopeRequest(Guid SeasonId, Guid? StageId, Guid? GroupId);

/// <summary>Standings, Manual Ranking, publication, qualification and tie-break matches (§32–§34).</summary>
[Route("api/competition/standings")]
public sealed class StandingsController(StandingsService standings) : AmosControllerBase
{
    [HttpGet]
    [RequirePermission(Permissions.StandingsView)]
    public Task<StandingsTableDto> Get([FromQuery] Guid seasonId, [FromQuery] Guid? stageId, [FromQuery] Guid? groupId, CancellationToken ct) =>
        standings.GetAsync(new StandingsScope(seasonId, stageId, groupId), ct);

    [HttpGet("{tableId:guid}")]
    [RequirePermission(Permissions.StandingsView)]
    public Task<StandingsTableDto> GetById(Guid tableId, CancellationToken ct) => standings.GetByIdAsync(tableId, ct);

    [HttpPost("recalculate")]
    [RequirePermission(Permissions.CompetitionManage)]
    public Task<StandingsTableDto> Recalculate([FromBody] StandingsScopeRequest r, CancellationToken ct) =>
        standings.RecalculateAsync(new StandingsScope(r.SeasonId, r.StageId, r.GroupId), ct);

    [HttpPut("{tableId:guid}/manual-ranks")]
    [RequirePermission(Permissions.StandingsManualRank)]
    public Task<RankingChangeResult> ManualRanks(Guid tableId, [FromBody] ManualRankingRequest r, CancellationToken ct) =>
        standings.SetManualRanksAsync(tableId, r, ct);

    [HttpPost("{tableId:guid}/restore-automatic-rank")]
    [RequirePermission(Permissions.StandingsRestoreAutomaticRank)]
    public Task<RankingChangeResult> RestoreAutomaticRank(Guid tableId, [FromBody] RestoreAutomaticRankRequest r, CancellationToken ct) =>
        standings.RestoreAutomaticRankAsync(tableId, r, ct);

    [HttpPost("{tableId:guid}/publish")]
    [RequirePermission(Permissions.StandingsPublish)]
    public Task<StandingsTableDto> Publish(Guid tableId, [FromBody] PublishStandingsRequest r, CancellationToken ct) =>
        standings.PublishAsync(tableId, r, ct);

    [HttpGet("{tableId:guid}/publications")]
    [RequirePermission(Permissions.StandingsView)]
    public Task<IReadOnlyList<PublicationDto>> Publications(Guid tableId, CancellationToken ct) => standings.ListPublicationsAsync(tableId, ct);

    [HttpGet("{tableId:guid}/publications/{version:int}")]
    [RequirePermission(Permissions.StandingsView)]
    public Task<PublicationDto> Publication(Guid tableId, int version, CancellationToken ct) => standings.GetPublicationAsync(tableId, version, ct);

    [HttpPut("{tableId:guid}/qualification")]
    [RequirePermission(Permissions.StandingsManageQualification)]
    public Task<StandingsTableDto> Qualification(Guid tableId, [FromBody] QualificationRequest r, CancellationToken ct) =>
        standings.SetQualificationAsync(tableId, r, ct);

    [HttpPost("{tableId:guid}/qualification/restore-automatic")]
    [RequirePermission(Permissions.StandingsManageQualification)]
    public Task<StandingsTableDto> RestoreQualification(Guid tableId, [FromBody] RestoreQualificationRequest r, CancellationToken ct) =>
        standings.RestoreAutomaticQualificationAsync(tableId, r, ct);

    [HttpPost("{tableId:guid}/tie-break-matches")]
    [RequirePermission(Permissions.MatchesCreateTieBreak)]
    public async Task<object> CreateTieBreakMatch(Guid tableId, [FromBody] TieBreakMatchRequest r, CancellationToken ct) =>
        new { matchId = await standings.CreateTieBreakMatchAsync(tableId, r, ct) };
}

/// <summary>Ranking Point Adjustments (§32, §34) and per-stage competition settings.</summary>
[Route("api/competition")]
public sealed class RankingAdjustmentsController(RankingAdjustmentService adjustments) : AmosControllerBase
{
    [HttpGet("seasons/{seasonId:guid}/point-adjustments")]
    [RequirePermission(Permissions.StandingsView)]
    public Task<IReadOnlyList<PointAdjustmentDto>> List(Guid seasonId, CancellationToken ct) => adjustments.ListAsync(seasonId, ct);

    [HttpPost("seasons/{seasonId:guid}/point-adjustments")]
    [RequirePermission(Permissions.StandingsAdjustPoints)]
    public Task<PointAdjustmentDto> Create(Guid seasonId, [FromBody] PointAdjustmentRequest r, CancellationToken ct) => adjustments.CreateAsync(seasonId, r, ct);

    [HttpPost("point-adjustments/{id:guid}/revoke")]
    [RequirePermission(Permissions.StandingsAdjustPoints)]
    public Task<PointAdjustmentDto> Revoke(Guid id, [FromBody] ReasonRequest r, CancellationToken ct) => adjustments.RevokeAsync(id, r.Reason, ct);

    [HttpGet("stages/{stageId:guid}/settings")]
    [RequirePermission(Permissions.StandingsView)]
    public Task<StageCompetitionSettingsDto> StageSettings(Guid stageId, CancellationToken ct) => adjustments.GetStageSettingsAsync(stageId, ct);

    [HttpPut("stages/{stageId:guid}/settings")]
    [RequirePermission(Permissions.CompetitionManage)]
    public Task<StageCompetitionSettingsDto> UpdateStageSettings(Guid stageId, [FromBody] StageCompetitionSettingsRequest r, CancellationToken ct) =>
        adjustments.UpdateStageSettingsAsync(stageId, r, ct);
}

/// <summary>Competition Engine: group draw, Round Robin and Swiss pairing (§8). Preview never saves.</summary>
[Route("api/competition/stages/{stageId:guid}")]
[RequirePermission(Permissions.CompetitionManage)]
public sealed class CompetitionEngineController(CompetitionEngineService engine) : AmosControllerBase
{
    [HttpPost("group-draw/preview")]
    public Task<GroupDrawPreviewDto> PreviewGroupDraw(Guid stageId, [FromBody] GroupDrawPreviewRequest r, CancellationToken ct) =>
        engine.PreviewGroupDrawAsync(stageId, r, ct);

    [HttpPost("group-draw/apply")]
    public async Task<IActionResult> ApplyGroupDraw(Guid stageId, [FromBody] GroupDrawApplyRequest r, CancellationToken ct)
    {
        await engine.ApplyGroupDrawAsync(stageId, r, ct);
        return NoContent();
    }

    [HttpPost("round-robin/preview")]
    public Task<SchedulePreviewDto> PreviewRoundRobin(Guid stageId, [FromBody] RoundRobinRequest r, CancellationToken ct) =>
        engine.PreviewRoundRobinAsync(stageId, r, ct);

    [HttpPost("round-robin/apply")]
    public Task<ScheduleApplyResult> ApplyRoundRobin(Guid stageId, [FromBody] RoundRobinRequest r, CancellationToken ct) =>
        engine.ApplyRoundRobinAsync(stageId, r, ct);

    [HttpPost("swiss/preview")]
    public Task<SwissPreviewDto> PreviewSwiss(Guid stageId, [FromBody] SwissPreviewRequest r, CancellationToken ct) =>
        engine.PreviewSwissAsync(stageId, r, ct);

    [HttpPost("swiss/apply")]
    public Task<ScheduleApplyResult> ApplySwiss(Guid stageId, [FromBody] SwissApplyRequest r, CancellationToken ct) =>
        engine.ApplySwissAsync(stageId, r, ct);
}

/// <summary>Elimination brackets (§8).</summary>
[Route("api/competition")]
public sealed class BracketController(BracketService brackets) : AmosControllerBase
{
    [HttpGet("stages/{stageId:guid}/bracket")]
    [RequirePermission(Permissions.StandingsView)]
    public Task<BracketDto> Get(Guid stageId, CancellationToken ct) => brackets.GetAsync(stageId, ct);

    /// <summary>Bracket matches not created yet (teams still unknown), for the upcoming match lists.</summary>
    [HttpGet("bracket-pending")]
    public Task<IReadOnlyList<PendingBracketMatchDto>> Pending([FromQuery] Guid? tournamentId, CancellationToken ct) => brackets.PendingAsync(tournamentId, ct);

    [HttpPost("stages/{stageId:guid}/bracket/preview")]
    [RequirePermission(Permissions.CompetitionManage)]
    public Task<BracketDto> Preview(Guid stageId, [FromBody] BracketRequest r, CancellationToken ct) => brackets.PreviewAsync(stageId, r, ct);

    [HttpPost("stages/{stageId:guid}/bracket/apply")]
    [RequirePermission(Permissions.CompetitionManage)]
    public Task<BracketDto> Apply(Guid stageId, [FromBody] BracketRequest r, CancellationToken ct) => brackets.ApplyAsync(stageId, r, ct);

    [HttpPost("stages/{stageId:guid}/bracket/template")]
    [RequirePermission(Permissions.CompetitionManage)]
    public Task<BracketDto> Template(Guid stageId, [FromBody] BracketTemplateRequest r, CancellationToken ct) => brackets.TemplateAsync(stageId, r, ct);

    [HttpPut("stages/{stageId:guid}/bracket/layout")]
    [RequirePermission(Permissions.CompetitionManage)]
    public Task<BracketDto> SaveLayout(Guid stageId, [FromBody] BracketLayoutRequest r, CancellationToken ct) => brackets.SaveLayoutAsync(stageId, r, ct);

    [HttpPost("stages/{stageId:guid}/bracket/entries")]
    [RequirePermission(Permissions.CompetitionManage)]
    public Task<BracketDto> SetEntries(Guid stageId, [FromBody] BracketEntriesRequest r, CancellationToken ct) => brackets.SetEntriesAsync(stageId, r, ct);

    [HttpPost("stages/{stageId:guid}/bracket/progress")]
    [RequirePermission(Permissions.CompetitionManage)]
    public Task<BracketDto> Progress(Guid stageId, [FromBody] OptionalReasonRequest r, CancellationToken ct) => brackets.ProgressAsync(stageId, r, ct);

    [HttpPut("bracket-nodes/{nodeId:guid}/teams")]
    [RequirePermission(Permissions.CompetitionManage)]
    public Task<BracketDto> SetTeams(Guid nodeId, [FromBody] BracketNodeTeamsRequest r, CancellationToken ct) => brackets.SetNodeTeamsAsync(nodeId, r, ct);

    /// <summary>Planned time of a bracket node: Competition.Manage or Matches.Schedule (checked in the service).</summary>
    [HttpPut("bracket-nodes/{nodeId:guid}/schedule")]
    public Task<BracketDto> SetSchedule(Guid nodeId, [FromBody] BracketNodeScheduleRequest r, CancellationToken ct) => brackets.SetNodeScheduleAsync(nodeId, r, ct);

    [HttpPost("bracket-nodes/{nodeId:guid}/match")]
    [RequirePermission(Permissions.CompetitionManage)]
    public Task<BracketDto> CreateMatch(Guid nodeId, [FromBody] OptionalReasonRequest r, CancellationToken ct) => brackets.CreateNodeMatchAsync(nodeId, r, ct);
}

/// <summary>Data of the printed match reports (Match Report per team, Replacement Report) – ADR-048.</summary>
[Route("api/matches/{matchId:guid}/report")]
public sealed class MatchReportController(MatchReportService reports) : AmosControllerBase
{
    [HttpGet]
    [RequirePermission(Permissions.MatchesViewReport)]
    public Task<MatchReportDto> Get(Guid matchId, CancellationToken ct) => reports.GetAsync(matchId, ct);
}
