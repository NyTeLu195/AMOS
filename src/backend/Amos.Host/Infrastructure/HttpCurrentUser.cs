using System.Security.Claims;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Web;
using Amos.Modules.Identity.Application;

namespace Amos.Host.Infrastructure;

/// <summary>
/// Request-scoped principal. Roles come from the validated token; permissions are resolved from the
/// database role→permission table (never trusted from the client).
/// </summary>
public sealed class HttpCurrentUser(IHttpContextAccessor accessor, IPermissionResolver permissions) : ICurrentUser
{
    private IReadOnlySet<string>? _permissions;
    private ClaimsPrincipal? Principal => OverridePrincipal ?? accessor.HttpContext?.User;

    /// <summary>Set by the SignalR hub, where HttpContext may not reflect the hub caller.</summary>
    public ClaimsPrincipal? OverridePrincipal { get; set; }

    public bool IsAuthenticated => Principal?.Identity?.IsAuthenticated == true;
    public Guid? UserId => ParseGuid(AmosClaims.UserId);
    public string? UserName => Principal?.FindFirst(AmosClaims.UserName)?.Value;
    public IReadOnlyCollection<string> Roles => Principal?.FindAll(AmosClaims.Role).Select(c => c.Value).ToArray() ?? [];
    public Guid? SessionId => ParseGuid(AmosClaims.SessionId);
    public Guid? DeviceId => ParseGuid(AmosClaims.DeviceId);
    public string? IpAddress => accessor.HttpContext?.Connection.RemoteIpAddress?.ToString();
    public string? CorrelationId => accessor.HttpContext?.Items[RequestHeaders.CorrelationId] as string ?? accessor.HttpContext?.TraceIdentifier;

    public bool HasPermission(string permission)
    {
        if (!IsAuthenticated) return false;
        _permissions ??= permissions.GetPermissionsAsync(Roles, CancellationToken.None).GetAwaiter().GetResult();
        return _permissions.Contains(permission);
    }

    public bool IsInRole(string role) => Roles.Contains(role);

    private Guid? ParseGuid(string claim) => Guid.TryParse(Principal?.FindFirst(claim)?.Value, out var g) ? g : null;
}
