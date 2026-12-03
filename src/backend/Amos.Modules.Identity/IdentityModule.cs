using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Modules;
using Amos.Modules.Identity.Application;
using Amos.Modules.Identity.Domain;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Amos.Modules.Identity;

public sealed class IdentityModule : IModule
{
    public string Name => "Identity";

    public void Register(IServiceCollection services, IConfiguration configuration)
    {
        services.Configure<JwtOptions>(configuration.GetSection(JwtOptions.Section));
        services.Configure<BootstrapOptions>(configuration.GetSection(BootstrapOptions.Section));
        services.AddSingleton<IPasswordHasher<User>, PasswordHasher<User>>();
        services.AddSingleton<TokenService>();
        services.AddSingleton<ISessionValidator, CachedSessionValidator>();
        services.AddSingleton<PermissionService>();
        services.AddSingleton<IPermissionResolver>(sp => sp.GetRequiredService<PermissionService>());
        services.AddSingleton<IReplicatedChangeObserver>(sp => sp.GetRequiredService<PermissionService>());
        services.AddScoped<AuthService>();
        services.AddScoped<IPasswordReauthenticator>(sp => sp.GetRequiredService<AuthService>());
        services.AddScoped<SessionService>();
        services.AddScoped<ISessionRevoker>(sp => sp.GetRequiredService<SessionService>());
        services.AddScoped<IRemoteSessionRevocationHandler>(sp => sp.GetRequiredService<SessionService>());
        services.AddScoped<DeviceService>();
        services.AddScoped<IStrategyRoomDevices>(sp => sp.GetRequiredService<DeviceService>());
        services.AddSingleton<DesktopPresence>();
        services.AddScoped<UserService>();
        services.AddScoped<IUserDirectory>(sp => sp.GetRequiredService<UserService>());
        services.AddScoped<IDataSeeder, IdentitySeeder>();
        services.AddScoped<Amos.BuildingBlocks.Realtime.IConnectionTracker, ConnectionTracker>();
    }
}
