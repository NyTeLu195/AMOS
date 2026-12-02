using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Persistence;
using Amos.Modules.Sync.Application;
using Amos.Modules.Sync.Domain;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;

namespace Amos.Modules.Sync;

/// <summary>
/// Local-first replication between Local Server and Cloud (§41): change capture (outbox), idempotent ordered apply
/// (inbox + versions), tournament write leases, conflicts, snapshots, Remote OBS freshness.
/// <c>Sync:Role = Standalone</c> (default) disables everything.
/// </summary>
public sealed class SyncModule : IModule
{
    public string Name => "Sync";

    public void Register(IServiceCollection services, IConfiguration configuration)
    {
        var options = configuration.GetSection(SyncOptions.Section).Get<SyncOptions>() ?? new SyncOptions();
        options.Validate();
        services.Configure<SyncOptions>(configuration.GetSection(SyncOptions.Section));

        services.AddSingleton<SyncModelAccessor>();
        services.AddSingleton<ScopeResolver>();
        services.AddSingleton<LeaseRegistry>();
        services.AddSingleton<SyncFileStore>();
        services.AddScoped<SyncCaptureScope>();
        services.AddScoped<SyncChangeCapture>();
        services.AddScoped<IInterceptor>(sp => sp.GetRequiredService<SyncChangeCapture>());
        services.AddScoped<ApplyEngine>();
        services.AddScoped<CloudSyncService>();
        services.AddScoped<SyncAdminService>();
        services.AddScoped<ISessionRevocationPropagation, SyncSessionRevocationPropagation>();
        services.AddScoped<IDataFreshnessProvider, SyncDataFreshnessProvider>();

        services.AddHttpClient<CloudClient>(c => c.Timeout = TimeSpan.FromSeconds(Math.Max(5, options.RequestTimeoutSeconds)));
        services.AddScoped<LocalSyncService>();
        services.AddSingleton<LocalSyncAgent>();
        services.AddHostedService(sp => sp.GetRequiredService<LocalSyncAgent>());
    }

    /// <summary>A Local Server receives its reference data (accounts, permissions, settings…) from the Cloud snapshot.</summary>
    public static bool SkipsSeeding(IConfiguration configuration) =>
        configuration.GetSection(SyncOptions.Section).Get<SyncOptions>()?.Role == SyncRole.Local;
}
