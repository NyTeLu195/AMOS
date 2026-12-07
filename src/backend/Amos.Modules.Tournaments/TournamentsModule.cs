using Amos.BuildingBlocks.Modules;
using Amos.Modules.Tournaments.Application;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Amos.Modules.Tournaments;

public sealed class TournamentsModule : IModule
{
    public string Name => "Tournaments";

    public void Register(IServiceCollection services, IConfiguration configuration)
    {
        services.AddScoped<MatchSettingsResolver>();
        services.AddScoped<IMatchSettingsResolver>(sp => sp.GetRequiredService<MatchSettingsResolver>());
        services.AddScoped<TournamentDirectory>();
        services.AddScoped<ITournamentDirectory>(sp => sp.GetRequiredService<TournamentDirectory>());
        services.AddScoped<StructureService>();
        services.AddScoped<VenueService>();
        services.AddScoped<IVenueDirectory>(sp => sp.GetRequiredService<VenueService>());
        services.AddScoped<ParticipantService>();
        services.AddScoped<HeroAvailabilityService>();
        services.AddScoped<IDataSeeder, TournamentSeeder>();
    }
}
