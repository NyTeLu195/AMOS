using Amos.BuildingBlocks.Modules;
using Amos.Modules.Competition.Application;
using Amos.Modules.Matches.Application;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Amos.Modules.Competition;

/// <summary>
/// Competition Engine, Standings, Ranking Points, Tie-breakers, Mini Standings, Manual Ranking,
/// Qualification and Brackets (§8, §32–§34). SQL schema <c>comp</c>. Every automation is optional and runs
/// outside the Match Operations transaction (see <see cref="CompetitionMatchObserver"/>).
/// </summary>
public sealed class CompetitionModule : IModule
{
    public string Name => "Competition";

    public void Register(IServiceCollection services, IConfiguration configuration)
    {
        services.AddScoped<CompetitionAccess>();
        services.AddScoped<StandingsDataLoader>();
        services.AddScoped<CompetitionMatchFactory>();
        services.AddScoped<StandingsService>();
        services.AddScoped<RankingAdjustmentService>();
        services.AddScoped<CompetitionEngineService>();
        services.AddScoped<BracketService>();
        services.AddScoped<CompetitionAutomationService>();
        services.AddScoped<MatchReportService>();
        services.AddScoped<IMatchResultObserver, CompetitionMatchObserver>();
        services.AddScoped<IMatchResetGuard, CompetitionMatchResetGuard>();
        services.AddScoped<IPeriodicWork, CompetitionSignalWork>();
    }
}
