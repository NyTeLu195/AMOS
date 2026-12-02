namespace Amos.Modules.Identity.Application;

public static class IdentityErrors
{
    public const string InvalidCredentials = "AUTH_INVALID_CREDENTIALS";
    public const string UserDisabled = "AUTH_USER_DISABLED";
    public const string DeviceRequired = "AUTH_DEVICE_REQUIRED";
    public const string DeviceInvalid = "AUTH_DEVICE_INVALID";
    public const string DeviceNotActive = "AUTH_DEVICE_NOT_ACTIVE";
    public const string DeviceRoleNotAllowed = "AUTH_DEVICE_ROLE_NOT_ALLOWED";
    public const string RefreshTokenInvalid = "AUTH_REFRESH_TOKEN_INVALID";
    public const string SessionRevoked = "AUTH_SESSION_REVOKED";
    public const string PasswordIncorrect = "AUTH_PASSWORD_INCORRECT";
    public const string PasswordTooWeak = "AUTH_PASSWORD_TOO_WEAK";
    public const string UserNameTaken = "IAM_USERNAME_TAKEN";
    public const string UserNotFound = "IAM_USER_NOT_FOUND";
    public const string RoleInvalid = "IAM_ROLE_INVALID";
    public const string PermissionInvalid = "IAM_PERMISSION_INVALID";
    public const string LanguageInvalid = "IAM_LANGUAGE_INVALID";
    public const string DeviceNotFound = "DEVICE_NOT_FOUND";
    public const string DeviceCodeTaken = "DEVICE_CODE_TAKEN";
    public const string DeviceInvalidState = "DEVICE_INVALID_STATE";
    public const string SessionNotFound = "SESSION_NOT_FOUND";
    public const string CannotRemoveLastAdmin = "IAM_CANNOT_REMOVE_LAST_ADMIN";
}

/// <summary>Password re-authentication used by Team Confirmation and Override acceptance (§25.1, §27.2).</summary>
public interface IPasswordReauthenticator
{
    /// <summary>Verifies the current user's password; throws AUTH_PASSWORD_INCORRECT on failure.</summary>
    Task VerifyCurrentUserPasswordAsync(string password, CancellationToken ct);
}

/// <summary>Session revocation used by End Match automatic force logout (§35).</summary>
public interface ISessionRevoker
{
    Task<int> RevokeAllForUsersAsync(IReadOnlyCollection<Guid> userIds, string reason, CancellationToken ct, string reasonKey = "session.revoked");
}

public sealed record UserSummary(Guid Id, string UserName, string DisplayName, IReadOnlyList<string> Roles, string Status);

public interface IUserDirectory
{
    Task<UserSummary?> FindAsync(Guid userId, CancellationToken ct);
    Task<IReadOnlyList<UserSummary>> FindManyAsync(IReadOnlyCollection<Guid> userIds, CancellationToken ct);
    Task<IReadOnlyList<Guid>> UsersInRoleAsync(string role, CancellationToken ct);
}

/// <summary>Validates that a session is still active (cached briefly, invalidated on revocation).</summary>
public interface ISessionValidator
{
    Task<bool> IsActiveAsync(Guid sessionId, CancellationToken ct);
    void Invalidate(Guid sessionId);
}

public interface IPermissionResolver
{
    Task<IReadOnlySet<string>> GetPermissionsAsync(IReadOnlyCollection<string> roles, CancellationToken ct);
    void InvalidateCache();
}

public static class RealtimeEvents
{
    public const string SessionRevoked = "session.revoked";
    public const string ForceLogout = "session.forceLogout";
}
