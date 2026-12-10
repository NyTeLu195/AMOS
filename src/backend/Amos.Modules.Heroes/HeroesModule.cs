using System.Net;
using Amos.BuildingBlocks.Modules;
using Amos.Modules.Heroes.Application;
using Amos.Modules.Heroes.Application.Sync;
using Amos.Modules.Heroes.Contracts;
using Amos.Modules.Heroes.Infrastructure.Source;
using Amos.Modules.Heroes.Infrastructure.Storage;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Amos.Modules.Heroes;

public sealed class HeroesModule : IModule
{
    public string Name => "Heroes";

    public void Register(IServiceCollection services, IConfiguration configuration)
    {
        services.Configure<HeroesOptions>(configuration.GetSection(HeroesOptions.Section));
        services.TryAddSingleton(TimeProvider.System);

        // Source access: no cookies, bounded redirects; timeout/delay/User-Agent come from the source settings.
        services.AddHttpClient(HeroSourceHttp.ClientName, client => client.Timeout = Timeout.InfiniteTimeSpan)
            .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler
            {
                UseCookies = false,
                AllowAutoRedirect = true,
                MaxAutomaticRedirections = 5,
                AutomaticDecompression = DecompressionMethods.All,
            });
        services.AddSingleton<IHeroSourceAdapter, LienQuanSourceAdapter>();
        services.AddSingleton<IHeroAssetStorage, LocalHeroAssetStorage>();

        services.AddSingleton<HeroSyncQueue>();
        services.AddHostedService<HeroSyncWorker>();
        services.AddScoped<HeroSyncProcessor>();
        services.AddScoped<HeroSyncService>();
        services.AddScoped<HeroReadModel>();
        services.AddScoped<HeroService>();
        services.AddScoped<HeroAssetFileService>();
        services.AddScoped<IHeroCatalog, HeroCatalog>();
        // Ban screen check: recognises hero icons on in-game screenshots; references cached in memory.
        services.AddSingleton<Application.IconMatching.HeroIconIndex>();
        services.AddScoped<IHeroIconRecognizer, Application.IconMatching.HeroIconRecognizer>();
        services.AddScoped<Application.IconMatching.HeroIconSampleService>();
        services.AddScoped<IDataSeeder, HeroSyncSourceSeeder>();
    }
}
