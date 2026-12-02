using Amos.BuildingBlocks.Errors;

namespace Amos.BuildingBlocks.Security;

/// <summary>The authenticated principal of the current request, resolved on the server.</summary>
public interface ICurrentUser
{
    bool IsAuthenticated { get; }
    Guid? UserId { get; }
    string? UserName { get; }
    IReadOnlyCollection<string> Roles { get; }
    Guid? SessionId { get; }
    Guid? DeviceId { get; }
    string? IpAddress { get; }
    string? CorrelationId { get; }
    bool HasPermission(string permission);
    bool IsInRole(string role);
}

public static class CurrentUserExtensions
{
    public static Guid RequireUserId(this ICurrentUser user) =>
        user.UserId ?? throw new UnauthorizedException();

    public static void RequirePermission(this ICurrentUser user, string permission)
    {
        if (!user.HasPermission(permission)) throw new ForbiddenException();
    }

    /// <summary>Highest-privilege role, used for Audit "Actor Role".</summary>
    public static string? PrimaryRole(this ICurrentUser user)
    {
        foreach (var role in new[] { Security.Roles.Admin, Security.Roles.RefereeLead, Security.Roles.Referee, Security.Roles.Obs, Security.Roles.Team })
            if (user.IsInRole(role)) return role;
        return null;
    }

    /// <summary>Referee Lead and Admin are not limited by tournament assignment (§39.4).</summary>
    public static bool IsLeadOrAdmin(this ICurrentUser user) =>
        user.IsInRole(Security.Roles.Admin) || user.IsInRole(Security.Roles.RefereeLead);
}

/// <summary>Fixed identity for background work (timers, sync, outbox).</summary>
public sealed class SystemUser : ICurrentUser
{
    public static readonly SystemUser Instance = new();
    public bool IsAuthenticated => true;
    public Guid? UserId => null;
    public string? UserName => "system";
    public IReadOnlyCollection<string> Roles => [];
    public Guid? SessionId => null;
    public Guid? DeviceId => null;
    public string? IpAddress => null;
    public string? CorrelationId => null;
    public bool HasPermission(string permission) => true;
    public bool IsInRole(string role) => false;
}
