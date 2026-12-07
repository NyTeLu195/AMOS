using Amos.BuildingBlocks.Files;
using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Web;
using Amos.Modules.Tournaments.Application;
using Amos.Modules.Tournaments.Settings;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace Amos.Modules.Tournaments.Api;

public sealed record AddSeasonTeamRequest(Guid TeamId, int? Seed);
public sealed record SeedRequest(int? Seed);
public sealed record GroupTeamsRequest(IReadOnlyList<Guid> TeamIds, string Reason);
public sealed record AssignRefereeRequest(Guid UserId);
public sealed record SystemDefaultRequest(MatchSettings Settings, string Reason);

internal static class Uploads
{
    public const long MaxImageBytes = 5 * 1024 * 1024;

    public static async Task<string> SaveImageAsync(IFileStore store, string category, IFormFile? file, CancellationToken ct)
    {
        if (file is null) throw new BuildingBlocks.Errors.ValidationException(FileErrors.FileEmpty);
        await using var stream = file.OpenReadStream();
        var saved = await store.SaveAsync(category, stream, LocalFileStore.Images, MaxImageBytes, ct);
        return $"/api/files/{saved.RelativePath}";
    }
}

[Route("api/tournaments")]
public sealed class TournamentsController(StructureService structure, HeroAvailabilityService heroes, IFileStore files) : AmosControllerBase
{
    [HttpGet]
    [RequirePermission(Permissions.TournamentsView)]
    public Task<IReadOnlyList<TournamentDto>> List(CancellationToken ct) => structure.ListTournamentsAsync(ct);

    [HttpGet("{id:guid}")]
    [RequirePermission(Permissions.TournamentsView)]
    public async Task<TournamentDto> Get(Guid id, CancellationToken ct)
    {
        await structure.EnsureCanViewTournamentAsync(id, ct);
        return await structure.GetTournamentAsync(id, ct);
    }

    [HttpPost]
    [RequirePermission(Permissions.TournamentsManage)]
    public Task<TournamentDto> Create([FromBody] TournamentRequest r, CancellationToken ct) => structure.CreateTournamentAsync(r, ct);

    [HttpPut("{id:guid}")]
    [RequirePermission(Permissions.TournamentsManage)]
    public Task<TournamentDto> Update(Guid id, [FromBody] TournamentRequest r, CancellationToken ct) => structure.UpdateTournamentAsync(id, r, ct);

    [HttpPost("{id:guid}/logo")]
    [RequirePermission(Permissions.TournamentsManage)]
    [RequestSizeLimit(6 * 1024 * 1024)]
    public async Task<object> UploadLogo(Guid id, IFormFile file, CancellationToken ct)
    {
        var path = await Uploads.SaveImageAsync(files, "logos", file, ct);
        await structure.SetTournamentLogoAsync(id, path, ct);
        return new { logoPath = path };
    }

    /// <summary>Header image of the printed match reports (ADR-048).</summary>
    [HttpPost("{id:guid}/report-logo")]
    [RequirePermission(Permissions.TournamentsManage)]
    [RequestSizeLimit(6 * 1024 * 1024)]
    public async Task<object> UploadReportLogo(Guid id, IFormFile file, CancellationToken ct)
    {
        var path = await Uploads.SaveImageAsync(files, "logos", file, ct);
        await structure.SetReportLogoAsync(id, path, ct);
        return new { reportLogoPath = path };
    }

    [HttpDelete("{id:guid}/report-logo")]
    [RequirePermission(Permissions.TournamentsManage)]
    public Task RemoveReportLogo(Guid id, CancellationToken ct) => structure.SetReportLogoAsync(id, null, ct);

    [HttpPut("{id:guid}/report-settings")]
    [RequirePermission(Permissions.TournamentsManage)]
    public Task<TournamentDto> ReportSettings(Guid id, [FromBody] ReportSettingsRequest r, CancellationToken ct) => structure.SetReportSettingsAsync(id, r, ct);

    [HttpGet("{id:guid}/seasons")]
    [RequirePermission(Permissions.TournamentsView)]
    public Task<IReadOnlyList<SeasonDto>> Seasons(Guid id, CancellationToken ct) => structure.ListSeasonsAsync(id, ct);

    [HttpPost("{id:guid}/seasons")]
    [RequirePermission(Permissions.TournamentsManage)]
    public Task<SeasonDto> CreateSeason(Guid id, [FromBody] SeasonRequest r, CancellationToken ct) => structure.CreateSeasonAsync(id, r, ct);

    [HttpGet("{id:guid}/referees")]
    [RequirePermission(Permissions.TournamentsView)]
    public Task<IReadOnlyList<RefereeDto>> Referees(Guid id, CancellationToken ct) => structure.ListRefereesAsync(id, ct);

    [HttpPost("{id:guid}/referees")]
    [RequirePermission(Permissions.RefereesAssign)]
    public async Task<IActionResult> AssignReferee(Guid id, [FromBody] AssignRefereeRequest r, CancellationToken ct)
    {
        await structure.AssignRefereeAsync(id, r.UserId, ct);
        return NoContent();
    }

    [HttpPost("{id:guid}/referees/{userId:guid}/unassign")]
    [RequirePermission(Permissions.RefereesAssign)]
    public async Task<IActionResult> UnassignReferee(Guid id, Guid userId, [FromBody] ReasonRequest r, CancellationToken ct)
    {
        await structure.UnassignRefereeAsync(id, userId, r.Reason, ct);
        return NoContent();
    }

    [HttpGet("{id:guid}/heroes")]
    [RequirePermission(Permissions.TournamentsView)]
    public Task<IReadOnlyList<TournamentHeroDto>> Heroes(Guid id, CancellationToken ct) => heroes.ListAsync(id, ct);

    [HttpPut("{id:guid}/heroes")]
    [RequirePermission(Permissions.HeroesManageAvailability)]
    public async Task<IActionResult> SetHeroes(Guid id, [FromBody] HeroAvailabilityRequest r, CancellationToken ct)
    {
        await heroes.SetAsync(id, r, ct);
        return NoContent();
    }
}

[Route("api/seasons")]
public sealed class SeasonsController(StructureService structure) : AmosControllerBase
{
    [HttpGet("{id:guid}")]
    [RequirePermission(Permissions.TournamentsView)]
    public Task<SeasonDto> Get(Guid id, CancellationToken ct) => structure.GetSeasonAsync(id, ct);

    [HttpPut("{id:guid}")]
    [RequirePermission(Permissions.TournamentsManage)]
    public Task<SeasonDto> Update(Guid id, [FromBody] SeasonRequest r, CancellationToken ct) => structure.UpdateSeasonAsync(id, r, ct);

    [HttpPut("{id:guid}/settings")]
    [RequirePermission(Permissions.TournamentsManage)]
    public Task<SeasonDto> UpdateSettings(Guid id, [FromBody] SettingsUpdateRequest r, CancellationToken ct) => structure.UpdateSeasonSettingsAsync(id, r, ct);

    [HttpGet("{id:guid}/effective-settings")]
    [RequirePermission(Permissions.TournamentsView)]
    public Task<MatchSettings> EffectiveSettings(Guid id, [FromQuery] Guid? stageId, CancellationToken ct) => structure.PreviewEffectiveSettingsAsync(id, stageId, ct);

    [HttpGet("{id:guid}/teams")]
    [RequirePermission(Permissions.TournamentsView)]
    public Task<IReadOnlyList<SeasonTeamDto>> Teams(Guid id, CancellationToken ct) => structure.ListSeasonTeamsAsync(id, ct);

    [HttpPost("{id:guid}/teams")]
    [RequirePermission(Permissions.TournamentsManage)]
    public async Task<IActionResult> AddTeam(Guid id, [FromBody] AddSeasonTeamRequest r, CancellationToken ct)
    {
        await structure.AddSeasonTeamAsync(id, r.TeamId, r.Seed, ct);
        return NoContent();
    }

    [HttpPut("{id:guid}/teams/{teamId:guid}/seed")]
    [RequirePermission(Permissions.TournamentsManage)]
    public async Task<IActionResult> SetSeed(Guid id, Guid teamId, [FromBody] SeedRequest r, CancellationToken ct)
    {
        await structure.UpdateSeasonTeamSeedAsync(id, teamId, r.Seed, ct);
        return NoContent();
    }

    [HttpPost("{id:guid}/teams/{teamId:guid}/remove")]
    [RequirePermission(Permissions.TournamentsManage)]
    public async Task<IActionResult> RemoveTeam(Guid id, Guid teamId, [FromBody] ReasonRequest r, CancellationToken ct)
    {
        await structure.RemoveSeasonTeamAsync(id, teamId, r.Reason, ct);
        return NoContent();
    }

    [HttpGet("{id:guid}/stages")]
    [RequirePermission(Permissions.TournamentsView)]
    public Task<IReadOnlyList<StageDto>> Stages(Guid id, CancellationToken ct) => structure.ListStagesAsync(id, ct);

    [HttpPost("{id:guid}/stages")]
    [RequirePermission(Permissions.TournamentsManage)]
    public Task<StageDto> CreateStage(Guid id, [FromBody] StageRequest r, CancellationToken ct) => structure.CreateStageAsync(id, r, ct);
}

/// <summary>Venues (khu thi đấu) and their areas (ADR-055). Listing is open to schedule viewers; changes need Tournaments.Manage.</summary>
[Route("api/venues")]
public sealed class VenuesController(VenueService venues) : AmosControllerBase
{
    [HttpGet]
    public Task<IReadOnlyList<VenueDto>> List([FromQuery] bool includeInactive, CancellationToken ct) => venues.ListAsync(includeInactive, ct);

    [HttpPost]
    [RequirePermission(Permissions.TournamentsManage)]
    public Task<VenueDto> Create([FromBody] VenueRequest r, CancellationToken ct) => venues.CreateAsync(r, ct);

    [HttpPut("{id:guid}")]
    [RequirePermission(Permissions.TournamentsManage)]
    public Task<VenueDto> Update(Guid id, [FromBody] VenueRequest r, CancellationToken ct) => venues.UpdateAsync(id, r, ct);

    [HttpPost("{id:guid}/areas")]
    [RequirePermission(Permissions.TournamentsManage)]
    public Task<VenueAreaDto> CreateArea(Guid id, [FromBody] VenueAreaRequest r, CancellationToken ct) => venues.CreateAreaAsync(id, r, ct);

    [HttpPut("areas/{areaId:guid}")]
    [RequirePermission(Permissions.TournamentsManage)]
    public Task<VenueAreaDto> UpdateArea(Guid areaId, [FromBody] VenueAreaRequest r, CancellationToken ct) => venues.UpdateAreaAsync(areaId, r, ct);

    [HttpPut("{id:guid}/areas/order")]
    [RequirePermission(Permissions.TournamentsManage)]
    public async Task<IActionResult> ReorderAreas(Guid id, [FromBody] AreaOrderRequest r, CancellationToken ct)
    {
        await venues.ReorderAreasAsync(id, r, ct);
        return NoContent();
    }
}

[Route("api/seasons/{seasonId:guid}/venues")]
public sealed class SeasonVenuesController(VenueService venues) : AmosControllerBase
{
    [HttpGet]
    [RequirePermission(Permissions.TournamentsView)]
    public Task<SeasonVenuesDto> Get(Guid seasonId, CancellationToken ct) => venues.GetSeasonVenuesAsync(seasonId, ct);

    [HttpPut]
    [RequirePermission(Permissions.TournamentsManage)]
    public Task<SeasonVenuesDto> Set(Guid seasonId, [FromBody] SeasonVenuesRequest r, CancellationToken ct) => venues.SetSeasonVenuesAsync(seasonId, r, ct);
}

[Route("api/stages")]
public sealed class StagesController(StructureService structure) : AmosControllerBase
{
    [HttpPut("{id:guid}")]
    [RequirePermission(Permissions.TournamentsManage)]
    public Task<StageDto> Update(Guid id, [FromBody] StageRequest r, CancellationToken ct) => structure.UpdateStageAsync(id, r, ct);

    [HttpPut("{id:guid}/settings")]
    [RequirePermission(Permissions.TournamentsManage)]
    public Task<StageDto> UpdateSettings(Guid id, [FromBody] SettingsUpdateRequest r, CancellationToken ct) => structure.UpdateStageSettingsAsync(id, r, ct);

    [HttpGet("{id:guid}/groups")]
    [RequirePermission(Permissions.TournamentsView)]
    public Task<IReadOnlyList<GroupDto>> Groups(Guid id, CancellationToken ct) => structure.ListGroupsAsync(id, ct);

    [HttpPost("{id:guid}/groups")]
    [RequirePermission(Permissions.TournamentsManage)]
    public Task<GroupDto> CreateGroup(Guid id, [FromBody] GroupRequest r, CancellationToken ct) => structure.CreateGroupAsync(id, r, ct);

    [HttpPut("groups/{groupId:guid}/teams")]
    [RequirePermission(Permissions.TournamentsManage)]
    public async Task<IActionResult> SetGroupTeams(Guid groupId, [FromBody] GroupTeamsRequest r, CancellationToken ct)
    {
        await structure.SetGroupTeamsAsync(groupId, r.TeamIds, r.Reason, ct);
        return NoContent();
    }
}

[Route("api/settings/system-default")]
public sealed class SystemDefaultSettingsController(StructureService structure) : AmosControllerBase
{
    [HttpGet]
    [RequirePermission(Permissions.TournamentsView)]
    public Task<MatchSettings> Get(CancellationToken ct) => structure.GetSystemDefaultAsync(ct);

    [HttpPut]
    [RequirePermission(Permissions.SystemConfigure)]
    public Task<MatchSettings> Update([FromBody] SystemDefaultRequest r, CancellationToken ct) => structure.UpdateSystemDefaultAsync(r.Settings, r.Reason, ct);
}

[Route("api/teams")]
public sealed class TeamsController(ParticipantService participants, IFileStore files) : AmosControllerBase
{
    [HttpGet]
    [RequirePermission(Permissions.TournamentsView)]
    public Task<PagedResult<TeamDto>> List([FromQuery] string? search, [FromQuery] int page = 1, [FromQuery] int pageSize = 100,
        [FromQuery] string? sortBy = null, [FromQuery] string? sortDir = null, CancellationToken ct = default) =>
        participants.ListTeamsAsync(search, new PageQuery(page, pageSize, sortBy, sortDir), ct);

    [HttpGet("{id:guid}")]
    [RequirePermission(Permissions.TournamentsView)]
    public Task<TeamDto> Get(Guid id, CancellationToken ct) => participants.GetTeamAsync(id, ct);

    [HttpGet("{id:guid}/history")]
    [RequirePermission(Permissions.TournamentsView)]
    public Task<IReadOnlyList<TeamHistoryDto>> History(Guid id, CancellationToken ct) => participants.GetTeamHistoryAsync(id, ct);

    [HttpPost]
    [RequirePermission(Permissions.TeamsManage)]
    public Task<TeamDto> Create([FromBody] TeamRequest r, CancellationToken ct) => participants.CreateTeamAsync(r, ct);

    [HttpPut("{id:guid}")]
    [RequirePermission(Permissions.TeamsManage)]
    public Task<TeamDto> Update(Guid id, [FromBody] TeamRequest r, CancellationToken ct) => participants.UpdateTeamAsync(id, r, ct);

    [HttpPost("{id:guid}/logo")]
    [RequirePermission(Permissions.TeamsManage)]
    [RequestSizeLimit(6 * 1024 * 1024)]
    public async Task<object> UploadLogo(Guid id, IFormFile file, CancellationToken ct)
    {
        var path = await Uploads.SaveImageAsync(files, "logos", file, ct);
        await participants.SetTeamLogoAsync(id, path, ct);
        return new { logoPath = path };
    }
}

[Route("api/players")]
public sealed class PlayersController(ParticipantService participants, IFileStore files) : AmosControllerBase
{
    [HttpGet]
    [RequirePermission(Permissions.TournamentsView)]
    public Task<PagedResult<PlayerDto>> List([FromQuery] string? search, [FromQuery] Guid? teamId, [FromQuery] int page = 1, [FromQuery] int pageSize = 100,
        [FromQuery] string? sortBy = null, [FromQuery] string? sortDir = null, CancellationToken ct = default) =>
        participants.ListPlayersAsync(search, teamId, new PageQuery(page, pageSize, sortBy, sortDir), ct);

    [HttpGet("{id:guid}")]
    [RequirePermission(Permissions.TournamentsView)]
    public Task<PlayerDto> Get(Guid id, CancellationToken ct) => participants.GetPlayerAsync(id, ct);

    [HttpPost]
    [RequirePermission(Permissions.PlayersManage)]
    public Task<PlayerDto> Create([FromBody] PlayerRequest r, CancellationToken ct) => participants.CreatePlayerAsync(r, ct);

    [HttpPut("{id:guid}")]
    [RequirePermission(Permissions.PlayersManage)]
    public Task<PlayerDto> Update(Guid id, [FromBody] PlayerRequest r, CancellationToken ct) => participants.UpdatePlayerAsync(id, r, ct);

    [HttpPost("{id:guid}/avatar")]
    [RequirePermission(Permissions.PlayersManage)]
    [RequestSizeLimit(6 * 1024 * 1024)]
    public async Task<object> UploadAvatar(Guid id, IFormFile file, CancellationToken ct)
    {
        var path = await Uploads.SaveImageAsync(files, "avatars", file, ct);
        await participants.SetPlayerAvatarAsync(id, path, ct);
        return new { avatarPath = path };
    }

    [HttpGet("transfers")]
    [RequirePermission(Permissions.TournamentsView)]
    public Task<IReadOnlyList<TransferDto>> Transfers([FromQuery] Guid? playerId, [FromQuery] Guid? teamId, CancellationToken ct) =>
        participants.ListTransfersAsync(playerId, teamId, ct);

    [HttpPost("transfers")]
    [RequirePermission(Permissions.TransfersManage)]
    public Task<TransferDto> RecordTransfer([FromBody] TransferRequest r, CancellationToken ct) => participants.RecordTransferAsync(r, ct);
}

[Route("api/seasons/{seasonId:guid}/roster")]
public sealed class RosterController(ParticipantService participants) : AmosControllerBase
{
    [HttpGet]
    [RequirePermission(Permissions.TournamentsView)]
    public Task<IReadOnlyList<RosterEntryDto>> List(Guid seasonId, [FromQuery] Guid? teamId, [FromQuery] bool includeRemoved = false, CancellationToken ct = default) =>
        participants.ListRosterAsync(seasonId, teamId, includeRemoved, ct);

    [HttpPost]
    [RequirePermission(Permissions.RostersManage)]
    public Task<RosterEntryDto> Add(Guid seasonId, [FromBody] RosterAddRequest r, CancellationToken ct) => participants.AddRosterEntryAsync(seasonId, r, ct);

    [HttpPut("{entryId:guid}")]
    [RequirePermission(Permissions.RostersManage)]
    public async Task<IActionResult> Update(Guid seasonId, Guid entryId, [FromBody] RosterUpdateRequest r, CancellationToken ct)
    {
        await participants.UpdateRosterEntryAsync(entryId, r, ct);
        return NoContent();
    }

    [HttpPost("{entryId:guid}/remove")]
    [RequirePermission(Permissions.RostersManage)]
    public async Task<IActionResult> Remove(Guid seasonId, Guid entryId, [FromBody] ReasonRequest r, CancellationToken ct)
    {
        await participants.RemoveRosterEntryAsync(entryId, r.Reason, ct);
        return NoContent();
    }
}
