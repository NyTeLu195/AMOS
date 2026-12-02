using Microsoft.Extensions.DependencyInjection;

namespace Amos.BuildingBlocks.Security;

/// <summary>
/// Lets background scopes act as <see cref="SystemUser"/>. Set <see cref="Override"/> right after
/// creating a scope and before resolving any service that depends on <see cref="ICurrentUser"/>.
/// </summary>
public sealed class CurrentUserHolder
{
    public ICurrentUser? Override { get; set; }
}

public static class ServiceScopeExtensions
{
    /// <summary>Creates a DI scope whose <see cref="ICurrentUser"/> is <see cref="SystemUser"/>.</summary>
    public static IServiceScope CreateSystemScope(this IServiceScopeFactory factory)
    {
        var scope = factory.CreateScope();
        scope.ServiceProvider.GetRequiredService<CurrentUserHolder>().Override = SystemUser.Instance;
        return scope;
    }
}
