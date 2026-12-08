using Amos.BuildingBlocks.Modules;
using Microsoft.AspNetCore.Http;

namespace Amos.Host.Infrastructure;

/// <summary>Composition root: every domain module of the modular monolith.</summary>
public static class HostModules
{
    public static IModule[] All { get; } =
    [
        new Amos.Modules.Identity.IdentityModule(),
        new Amos.Modules.Heroes.HeroesModule(),
        new Amos.Modules.Notifications.NotificationsModule(),
        new Amos.Modules.Tournaments.TournamentsModule(),
        new Amos.Modules.Matches.MatchesModule(),
        new Amos.Modules.Discipline.DisciplineModule(),
        new Amos.Modules.Competition.CompetitionModule(),
        new Amos.Modules.Sync.SyncModule(),
        new Amos.Modules.Discord.DiscordModule(),
    ];

    /// <summary>Public, non-sensitive images (team/tournament logos, player avatars). Evidence files are served by their modules with authorization.</summary>
    private static readonly string[] PublicCategories = ["logos", "avatars"];

    public static void MapStaticContent(WebApplication app)
    {
        app.MapGet("/api/files/{category}/{**path}", (string category, string path, Amos.BuildingBlocks.Files.IFileStore store, HttpContext http) =>
        {
            if (!PublicCategories.Contains(category)) return Results.NotFound();
            var file = store.Open($"{category}/{path}");
            if (file is null) return Results.NotFound();
            http.Response.Headers.CacheControl = "public, max-age=31536000, immutable";
            return Results.Stream(file.Value.Stream, file.Value.ContentType);
        }).AllowAnonymous();
    }
}
