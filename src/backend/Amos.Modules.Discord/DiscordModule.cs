using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Web;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Amos.Modules.Discord;

public sealed record CreateDiscordCodeRequest(Guid TournamentId, Guid TeamId);

/// <summary>Discord channels of the teams (ADR-056): Discord.View to see them, Discord.Manage to change them.</summary>
[Route("api/discord")]
public sealed class DiscordController(DiscordLinkService links) : AmosControllerBase
{
    [HttpGet("status")]
    [RequirePermission(Permissions.DiscordView)]
    public DiscordStatusDto Status() => links.Status();

    [HttpGet("tournaments/{tournamentId:guid}/teams")]
    [RequirePermission(Permissions.DiscordView)]
    public Task<IReadOnlyList<DiscordTeamLinkDto>> Teams(Guid tournamentId, CancellationToken ct) => links.TeamsAsync(tournamentId, ct);

    [HttpPost("codes")]
    [RequirePermission(Permissions.DiscordManage)]
    public Task<DiscordCodeDto> CreateCode([FromBody] CreateDiscordCodeRequest r, CancellationToken ct) => links.CreateCodeAsync(r.TournamentId, r.TeamId, ct);

    [HttpPost("links/{id:guid}/test")]
    [RequirePermission(Permissions.DiscordManage)]
    public async Task<IActionResult> Test(Guid id, CancellationToken ct)
    {
        await links.TestAsync(id, ct);
        return NoContent();
    }

    [HttpDelete("links/{id:guid}/mentions/{mentionId}")]
    [RequirePermission(Permissions.DiscordManage)]
    public async Task<IActionResult> RemoveMention(Guid id, string mentionId, CancellationToken ct)
    {
        await links.RemoveMentionAsync(id, mentionId, ct);
        return NoContent();
    }

    [HttpDelete("links/{id:guid}")]
    [RequirePermission(Permissions.DiscordManage)]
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
