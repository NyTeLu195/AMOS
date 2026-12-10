using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Realtime;
using Amos.Modules.Matches.Application;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Amos.Modules.Matches;

public sealed class MatchesModule : IModule
{
    public string Name => "Matches";

    public void Register(IServiceCollection services, IConfiguration configuration)
    {
        services.AddScoped<MatchAccess>();
        services.AddScoped<ScheduleService>();
        services.AddScoped<MatchVenueResolver>();
        services.AddScoped<PreMatchSupport>();
        services.AddScoped<TeamPortalService>();
        services.AddScoped<ItemReviewService>();
        services.AddScoped<MatchOperationsService>();
        services.AddScoped<DraftService>();
        services.AddScoped<ConfirmationService>();
        services.AddScoped<CampSignatureService>();
        services.AddScoped<BanScreenCheckService>();
        services.AddScoped<OverrideService>();
        services.AddScoped<LiveSnapshotService>();
        services.AddScoped<ChangeRequestService>();
        services.AddScoped<MatchResultService>();
        services.AddScoped<MatchResetService>();
        services.AddScoped<StrategyRoomService>();
        services.AddScoped<IMatchResultService>(sp => sp.GetRequiredService<MatchResultService>());
        services.AddScoped<IMatchRealtimeAccess, MatchRealtimeAccess>();
        services.AddScoped<IPeriodicWork, MatchTimerWork>();
        services.AddScoped<IPeriodicWork, PreMatchReminderWork>();
        services.AddScoped<IChangeRequestHandler, DraftEditHandler>();
        services.AddScoped<IChangeRequestHandler, SideEditHandler>();
        services.AddScoped<IChangeRequestHandler, LineupEditHandler>();
        services.AddScoped<IChangeRequestHandler, GameResultEditHandler>();
        services.AddScoped<IChangeRequestHandler, MatchResultEditHandler>();
        services.AddScoped<IChangeRequestHandler, ResultCancellationHandler>();
        services.AddScoped<IChangeRequestHandler, RemakeCompletedGameHandler>();
    }
}
