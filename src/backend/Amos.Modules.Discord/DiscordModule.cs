using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Web;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Amos.Modules.Discord;

public sealed record CreateDiscordCodeRequest(Guid TournamentId, Guid TeamId);

/// <summary>Discord channels of the teams (ADR-056). Managed by those who manage tournaments.</summary>
[Route("api/discord")]
[RequirePermission(Permissions.TournamentsManage)]
public sealed class DiscordController(DiscordLinkService links) : AmosControllerBase
{
    [HttpGet("status")]
    public DiscordStatusDto Status() => links.Status();

    [HttpGet("tournaments/{tournamentId:guid}/teams")]
    public Task<IReadOnlyList<DiscordTeamLinkDto>> Teams(Guid tournamentId, CancellationToken ct) => links.TeamsAsync(tournamentId, ct);

    [HttpPost("codes")]
    public Task<DiscordCodeDto> CreateCode([FromBody] CreateDiscordCodeRequest r, CancellationToken ct) => links.CreateCodeAsync(r.TournamentId, r.TeamId, ct);

    [HttpPost("links/{id:guid}/test")]
    public async Task<IActionResult> Test(Guid id, CancellationToken ct)
    {
        await links.TestAsync(id, ct);
        return NoContent();
    }

    [HttpDelete("links/{id:guid}/mentions/{mentionId}")]
    public async Task<IActionResult> RemoveMention(Guid id, string mentionId, CancellationToken ct)
    {
        await links.RemoveMentionAsync(id, mentionId, ct);
        return NoContent();
    }

    [HttpDelete("links/{id:guid}")]
    public async Task<IActionResult> Disconnect(Guid id, CancellationToken ct)
    {
        await links.DisconnectAsync(id, ct);
        return NoContent();
    }
}

public sealed class DiscordModule : IModule
{
    public string Name => "Discord";

    public void Register(IServiceCollection services, IConfiguration configuration)
    {
        services.Configure<DiscordOptions>(configuration.GetSection(DiscordOptions.Section));
        services.AddSingleton<DiscordBotState>();
        services.AddScoped<DiscordLinkService>();
        services.AddHostedService<DiscordBotService>();
    }
}
