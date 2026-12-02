using Amos.BuildingBlocks.Modules;
using Amos.Modules.Discipline.Application;
using Amos.Modules.Discipline.Contracts;
using Amos.Modules.Matches.Application;
using Amos.Modules.Tournaments;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Amos.Modules.Discipline;

public sealed class DisciplineModule : IModule
{
    public string Name => "Discipline";

    public void Register(IServiceCollection services, IConfiguration configuration)
    {
        services.AddScoped<DisciplineScope>();
        services.AddScoped<IncidentService>();
        services.AddScoped<ViolationService>();
        services.AddScoped<PenaltyService>();
        services.AddScoped<PenaltyEffects>();
        services.AddScoped<IMatchPenaltyEffects>(sp => sp.GetRequiredService<PenaltyEffects>());
        services.AddScoped<IParticipantSuspensionChecker>(sp => sp.GetRequiredService<PenaltyEffects>());
        services.AddScoped<IRankingPenaltySource>(sp => sp.GetRequiredService<PenaltyEffects>());
        services.AddScoped<IChangeRequestHandler, PenaltyEditChangeHandler>();
        services.AddScoped<IPeriodicWork, PenaltyExpiryWork>();
        services.AddScoped<Amos.Modules.Matches.Application.IMatchResetGuard, DisciplineMatchResetGuard>();
    }
}
