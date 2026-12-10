using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Web;
using Amos.Modules.Identity.Application;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace Amos.Modules.Identity.Api;

public sealed record LoginRequest(string UserName, string Password, bool RememberMe = false);
public sealed record UserLookupDto(Guid Id, string UserName, string DisplayName, IReadOnlyList<string> Roles);
public sealed record RefreshRequest(string RefreshToken);
public sealed record ChangePasswordRequest(string CurrentPassword, string NewPassword);
public sealed record LanguageRequest(string Language);
public sealed record VerifyPasswordRequest(string Password);
public sealed record SetRolePermissionsRequest(IReadOnlyList<string> Permissions, string Reason);
public sealed record SetDevicePolicyRequest(bool RequireRegisteredDevice, string Reason);

public sealed record DevicePinRequest(string? Pin);

public sealed record SetDesktopPinRequest(string? Pin, string Reason);

[Route("api/auth")]
public sealed class AuthController(AuthService auth) : AmosControllerBase
{
    /// <summary>Login. A registered device sends X-Device-Id / X-Device-Secret headers.</summary>
    [HttpPost("login")]
    [AllowAnonymous]
    [EnableRateLimiting(RateLimitPolicies.Login)]
    public Task<AuthResult> Login([FromBody] LoginRequest request, CancellationToken ct)
    {
        Guid? deviceId = Guid.TryParse(Request.Headers[RequestHeaders.DeviceId], out var d) ? d : null;
        var secret = Request.Headers[RequestHeaders.DeviceSecret].ToString();
        return auth.LoginAsync(new LoginCommand(request.UserName, request.Password, deviceId,
            string.IsNullOrEmpty(secret) ? null : secret,
            HttpContext.Connection.RemoteIpAddress?.ToString(), Request.Headers.UserAgent.ToString(), request.RememberMe), ct);
    }

    [HttpPost("refresh")]
    [AllowAnonymous]
    [EnableRateLimiting(RateLimitPolicies.Login)]
    public Task<AuthResult> Refresh([FromBody] RefreshRequest request, CancellationToken ct) => auth.RefreshAsync(request.RefreshToken, ct);

    /// <summary>Lets the login page check whether this browser's device credential is still active (no secret echoed).</summary>
    [HttpPost("device-status")]
    [AllowAnonymous]
    [EnableRateLimiting(RateLimitPolicies.Login)]
    public Task<DeviceStatusResult> DeviceStatus([FromServices] DeviceService devices, CancellationToken ct)
    {
        Guid? deviceId = Guid.TryParse(Request.Headers[RequestHeaders.DeviceId], out var d) ? d : null;
        return devices.CheckCredentialAsync(deviceId, Request.Headers[RequestHeaders.DeviceSecret].ToString(), ct);
    }

    /// <summary>Strategy-room machine: signs in as the account the referee assigned to it (ADR-047).</summary>
    [HttpPost("device-login")]
    [AllowAnonymous]
    [EnableRateLimiting(RateLimitPolicies.Login)]
    public Task<AuthResult> DeviceLogin(CancellationToken ct)
    {
        Guid? deviceId = Guid.TryParse(Request.Headers[RequestHeaders.DeviceId], out var d) ? d : null;
        return auth.DeviceLoginAsync(deviceId, Request.Headers[RequestHeaders.DeviceSecret].ToString(),
            HttpContext.Connection.RemoteIpAddress?.ToString(), Request.Headers.UserAgent.ToString(), ct);
    }

    /// <summary>
    /// Strategy-room machine: current assignment, polled every few seconds by the desktop page. Authenticated by the
    /// 256-bit device secret, so it is not rate limited.
    /// </summary>
    [HttpGet("device-assignment")]
    [AllowAnonymous]
    public Task<DeviceAssignmentResult> DeviceAssignment([FromServices] DeviceService devices, [FromQuery] string? window, CancellationToken ct)
    {
        Guid? deviceId = Guid.TryParse(Request.Headers[RequestHeaders.DeviceId], out var d) ? d : null;
        return devices.GetAssignmentAsync(deviceId, Request.Headers[RequestHeaders.DeviceSecret].ToString(), window, ct);
    }

    /// <summary>Strategy-room machine: checks the shared referee PIN (settings, exit, emergency release).</summary>
    [HttpPost("device-pin")]
    [AllowAnonymous]
    [EnableRateLimiting(RateLimitPolicies.Login)]
    public async Task<IActionResult> DevicePin([FromBody] DevicePinRequest request, [FromServices] DeviceService devices, CancellationToken ct)
    {
        Guid? deviceId = Guid.TryParse(Request.Headers[RequestHeaders.DeviceId], out var d) ? d : null;
        await devices.VerifyPinAsync(deviceId, Request.Headers[RequestHeaders.DeviceSecret].ToString(), request.Pin, ct);
        return NoContent();
    }

    [HttpPost("logout")]
    public async Task<IActionResult> Logout(CancellationToken ct)
    {
        await auth.LogoutAsync(ct);
        return NoContent();
    }

    [HttpGet("me")]
    public Task<MeResponse> Me(CancellationToken ct) => auth.GetMeAsync(ct);

    [HttpPost("me/password")]
    [EnableRateLimiting(RateLimitPolicies.Reauthentication)]
    public async Task<IActionResult> ChangePassword([FromBody] ChangePasswordRequest request, CancellationToken ct)
    {
        await auth.ChangeOwnPasswordAsync(request.CurrentPassword, request.NewPassword, ct);
        return NoContent();
    }

    [HttpPut("me/language")]
    public async Task<IActionResult> SetLanguage([FromBody] LanguageRequest request, CancellationToken ct)
    {
        await auth.SetPreferredLanguageAsync(request.Language, ct);
        return NoContent();
    }
}

[Route("api/admin/users")]
public sealed class UsersController(UserService users) : AmosControllerBase
{
    [HttpGet]
    [RequirePermission(Permissions.UsersManage)]
    public Task<PagedResult<UserDto>> List([FromQuery] string? search, [FromQuery] string? role, [FromQuery] int page = 1, [FromQuery] int pageSize = 50,
        [FromQuery] string? sortBy = null, [FromQuery] string? sortDir = null, CancellationToken ct = default) =>
        users.ListAsync(search, role, new PageQuery(page, pageSize, sortBy, sortDir), ct);

    [HttpGet("{id:guid}")]
    [RequirePermission(Permissions.UsersManage)]
    public Task<UserDto> Get(Guid id, CancellationToken ct) => users.GetAsync(id, ct);

    /// <summary>
    /// Minimal user lookup for staff screens (referee assignment, team account picker): id, name, roles only.
    /// Change-request users (Approvals page) may look up the staff roles only, to show who requested / reviewed.
    /// </summary>
    [HttpGet("lookup")]
    public async Task<IReadOnlyList<UserLookupDto>> Lookup([FromQuery] string? search, [FromQuery] string? role, [FromServices] ICurrentUser currentUser, CancellationToken ct)
    {
        var any = currentUser.HasPermission(Permissions.RefereesAssign) || currentUser.HasPermission(Permissions.TeamsManage) || currentUser.HasPermission(Permissions.UsersManage);
        var staffOnly = (currentUser.HasPermission(Permissions.ChangeRequestsCreate) || currentUser.HasPermission(Permissions.ChangeRequestsReview))
                        && role is Roles.Referee or Roles.RefereeLead or Roles.Admin;
        if (!any && !staffOnly) throw new BuildingBlocks.Errors.ForbiddenException();
        var page = await users.ListAsync(search, role, new PageQuery(1, 50), ct);
        return page.Items.Where(u => u.Status == "Active").Select(u => new UserLookupDto(u.Id, u.UserName, u.DisplayName, u.Roles)).ToList();
    }

    [HttpPost]
    [RequirePermission(Permissions.UsersManage)]
    public Task<UserDto> Create([FromBody] CreateUserRequest request, CancellationToken ct) => users.CreateAsync(request, ct);

    [HttpPut("{id:guid}")]
    [RequirePermission(Permissions.UsersManage)]
    public Task<UserDto> Update(Guid id, [FromBody] UpdateUserRequest request, CancellationToken ct) => users.UpdateAsync(id, request, ct);

    [HttpPost("{id:guid}/reset-password")]
    [RequirePermission(Permissions.PasswordReset)]
    public async Task<IActionResult> ResetPassword(Guid id, [FromBody] ResetPasswordRequest request, CancellationToken ct)
    {
        await users.ResetPasswordAsync(id, request, ct);
        return NoContent();
    }
}

[Route("api/admin/roles")]
public sealed class RolesController(PermissionService permissions) : AmosControllerBase
{
    [HttpGet]
    [RequirePermission(Permissions.RolesManage)]
    public Task<IReadOnlyList<RolePermissionsDto>> List(CancellationToken ct) => permissions.ListAsync(ct);

    [HttpGet("permissions")]
    [RequirePermission(Permissions.RolesManage)]
    public IReadOnlyList<string> AllPermissions() => Permissions.All;

    [HttpPut("{role}")]
    [RequirePermission(Permissions.RolesManage)]
    public async Task<IActionResult> Set(string role, [FromBody] SetRolePermissionsRequest request, CancellationToken ct)
    {
        await permissions.SetRolePermissionsAsync(role, request.Permissions, request.Reason, ct);
        return NoContent();
    }
}

[Route("api/admin/sessions")]
public sealed class SessionsController(SessionService sessions) : AmosControllerBase
{
    [HttpGet]
    [RequirePermission(Permissions.SessionsView)]
    public Task<PagedResult<SessionDto>> List([FromQuery] Guid? userId, [FromQuery] bool activeOnly = true, [FromQuery] int page = 1, [FromQuery] int pageSize = 100,
        [FromQuery] string? sortBy = null, [FromQuery] string? sortDir = null, CancellationToken ct = default) =>
        sessions.ListAsync(userId, activeOnly, new PageQuery(page, pageSize, sortBy, sortDir), ct);

    [HttpPost("{id:guid}/force-logout")]
    [RequirePermission(Permissions.SessionsForceLogout)]
    public async Task<IActionResult> ForceLogout(Guid id, [FromBody] ReasonRequest request, CancellationToken ct)
    {
        await sessions.ForceLogoutAsync(id, request.Reason, ct);
        return NoContent();
    }

    [HttpPost("users/{userId:guid}/force-logout")]
    [RequirePermission(Permissions.SessionsForceLogout)]
    public async Task<object> ForceLogoutUser(Guid userId, [FromBody] ReasonRequest request, CancellationToken ct) =>
        new { revoked = await sessions.ForceLogoutUserAsync(userId, request.Reason, ct) };
}

[Route("api/admin/devices")]
public sealed class DevicesController(DeviceService devices) : AmosControllerBase
{
    [HttpGet]
    [RequirePermission(Permissions.DevicesView)]
    public Task<IReadOnlyList<DeviceDto>> List(CancellationToken ct) => devices.ListAsync(ct);

    /// <summary>Registers the calling browser as a device. The secret in the response is shown once.</summary>
    [HttpPost]
    [RequirePermission(Permissions.DevicesManage)]
    public Task<DeviceRegistrationResult> Register([FromBody] RegisterDeviceRequest request, CancellationToken ct) => devices.RegisterAsync(request, ct);

    [HttpPut("{id:guid}")]
    [RequirePermission(Permissions.DevicesManage)]
    public Task<DeviceDto> Update(Guid id, [FromBody] UpdateDeviceRequest request, CancellationToken ct) => devices.UpdateAsync(id, request, ct);

    [HttpPost("{id:guid}/approve")]
    [RequirePermission(Permissions.DevicesManage)]
    public async Task<IActionResult> Approve(Guid id, CancellationToken ct) { await devices.ApproveAsync(id, ct); return NoContent(); }

    [HttpPost("{id:guid}/reject")]
    [RequirePermission(Permissions.DevicesManage)]
    public async Task<IActionResult> Reject(Guid id, [FromBody] ReasonRequest r, CancellationToken ct) { await devices.RejectAsync(id, r.Reason, ct); return NoContent(); }

    [HttpPost("{id:guid}/disable")]
    [RequirePermission(Permissions.DevicesManage)]
    public async Task<IActionResult> Disable(Guid id, [FromBody] ReasonRequest r, CancellationToken ct) { await devices.DisableAsync(id, r.Reason, ct); return NoContent(); }

    [HttpPost("{id:guid}/revoke")]
    [RequirePermission(Permissions.DevicesManage)]
    public async Task<IActionResult> Revoke(Guid id, [FromBody] ReasonRequest r, CancellationToken ct) { await devices.RevokeAsync(id, r.Reason, ct); return NoContent(); }

    /// <summary>Shared referee PIN of the strategy-room desktop app (ADR-047): whether it is set.</summary>
    [HttpGet("desktop-pin")]
    [RequirePermission(Permissions.DevicesView)]
    public Task<DesktopPinStatus> DesktopPin(CancellationToken ct) => devices.GetPinStatusAsync(ct);

    [HttpPut("desktop-pin")]
    [RequirePermission(Permissions.DevicesManage)]
    public async Task<IActionResult> SetDesktopPin([FromBody] SetDesktopPinRequest r, CancellationToken ct)
    {
        await devices.SetPinAsync(string.IsNullOrEmpty(r.Pin) ? null : r.Pin, r.Reason, ct);
        return NoContent();
    }

    /// <summary>Reminder / lock policy of the strategy-room apps (ADR-047), also editable from the referee desk.</summary>
    [HttpGet("desktop-policy")]
    [RequirePermission(Permissions.DevicesView)]
    public Task<DesktopPolicyDto> DesktopPolicy(CancellationToken ct) => devices.GetPolicyAsync(ct);

    [HttpPut("desktop-policy")]
    [RequirePermission(Permissions.DevicesManage)]
    public Task<DesktopPolicyDto> SetDesktopPolicy([FromBody] SetDesktopPolicyRequest r, CancellationToken ct) => devices.SetPolicyAsync(r, ct);

    [HttpGet("policies")]
    [RequirePermission(Permissions.DevicesView)]
    public Task<IReadOnlyList<DevicePolicyDto>> Policies(CancellationToken ct) => devices.GetPoliciesAsync(ct);

    [HttpPut("policies/{role}")]
    [RequirePermission(Permissions.SystemConfigure)]
    public async Task<IActionResult> SetPolicy(string role, [FromBody] SetDevicePolicyRequest r, CancellationToken ct)
    {
        await devices.SetPolicyAsync(role, r.RequireRegisteredDevice, r.Reason, ct);
        return NoContent();
    }
}

public static class RateLimitPolicies
{
    public const string Login = "login";
    public const string Reauthentication = "reauth";
}
