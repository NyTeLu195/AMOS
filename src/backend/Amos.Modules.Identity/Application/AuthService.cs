using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Identity.Domain;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Identity.Application;

public sealed record LoginCommand(string UserName, string Password, Guid? DeviceId, string? DeviceSecret, string? IpAddress, string? UserAgent,
    bool RememberMe = false);

public sealed record AuthResult(
    string AccessToken, DateTime AccessTokenExpiresAt, string RefreshToken, DateTime RefreshTokenExpiresAt,
    Guid SessionId, MeResponse User);

public sealed record MeResponse(Guid Id, string UserName, string DisplayName, IReadOnlyList<string> Roles,
    IReadOnlyList<string> Permissions, string PreferredLanguage, Guid? DeviceId, Guid SessionId);

public sealed class AuthService(
    AmosDbContext db,
    TokenService tokens,
    IPasswordHasher<User> hasher,
    IPermissionResolver permissions,
    ISessionValidator sessionValidator,
    IAuditLogger audit,
    BuildingBlocks.Realtime.IRealtimePublisher realtime,
    ICurrentUser currentUser,
    IClock clock) : IPasswordReauthenticator
{
    public async Task<AuthResult> LoginAsync(LoginCommand cmd, CancellationToken ct)
    {
        var normalized = User.Normalize(cmd.UserName ?? string.Empty);
        var user = await db.Set<User>().FirstOrDefaultAsync(u => u.NormalizedUserName == normalized, ct);
        if (user is null || string.IsNullOrEmpty(cmd.Password) ||
            hasher.VerifyHashedPassword(user, user.PasswordHash, cmd.Password) == PasswordVerificationResult.Failed)
        {
            audit.Log(AuditActions.LoginFailed, nameof(User), user?.Id, newValue: new { userName = cmd.UserName });
            await db.SaveChangesAsync(ct);
            throw new UnauthorizedException(IdentityErrors.InvalidCredentials);
        }

        if (user.Status != UserStatus.Active) throw new ForbiddenException(IdentityErrors.UserDisabled);

        var device = await ValidateDeviceAsync(user, cmd.DeviceId, cmd.DeviceSecret, ct);
        return await StartSessionAsync(user, device, cmd.IpAddress, cmd.UserAgent, AuditActions.Login, cmd.RememberMe, ct);
    }

    /// <summary>
    /// Strategy-room machine sign-in without a password (ADR-047): the device credential signs in as the account the
    /// referee assigned to the machine.
    /// </summary>
    public async Task<AuthResult> DeviceLoginAsync(Guid? deviceId, string? secret, string? ipAddress, string? userAgent, CancellationToken ct)
    {
        if (deviceId is null || string.IsNullOrEmpty(secret)) throw new UnauthorizedException(IdentityErrors.DeviceInvalid);
        var device = await db.Set<Device>().FirstOrDefaultAsync(d => d.Id == deviceId, ct);
        if (device is null || !CryptographicEquals(device.SecretHash, TokenService.Hash(secret))) throw new UnauthorizedException(IdentityErrors.DeviceInvalid);
        if (device.Status != DeviceStatus.Active) throw new ForbiddenException(IdentityErrors.DeviceNotActive);
        if (device.DeviceType != DeviceType.TeamDesktop) throw new ForbiddenException(IdentityErrors.DeviceNotStrategyRoom);
        if (device.AssignedUserId is not { } userId) throw new BusinessRuleException(IdentityErrors.DeviceNotAssigned);
        var user = await db.Set<User>().FirstOrDefaultAsync(u => u.Id == userId, ct) ?? throw new BusinessRuleException(IdentityErrors.DeviceNotAssigned);
        if (user.Status != UserStatus.Active) throw new ForbiddenException(IdentityErrors.UserDisabled);
        if (!user.Roles.Any(r => r.Role == Roles.Team)) throw new ForbiddenException(IdentityErrors.DeviceRoleNotAllowed);
        // Same checks as a password login from this machine (allowed roles, active).
        var validated = await ValidateDeviceAsync(user, deviceId, secret, ct) ?? throw new ForbiddenException(IdentityErrors.DeviceRoleNotAllowed);
        return await StartSessionAsync(user, validated, ipAddress, userAgent, AuditActions.DeviceLogin, rememberMe: false, ct);
    }

    private async Task<AuthResult> StartSessionAsync(User user, Device? device, string? ipAddress, string? userAgent, string action, bool rememberMe, CancellationToken ct)
    {
        var now = clock.UtcNow;
        var refreshToken = TokenService.CreateOpaqueToken();
        var session = new Session
        {
            UserId = user.Id,
            DeviceId = device?.Id,
            LoginAt = now,
            LastActivityAt = now,
            IpAddress = ipAddress,
            UserAgent = userAgent is { Length: > 500 } ua ? ua[..500] : userAgent,
            ConnectionStatus = ConnectionStatus.Offline,
            RefreshTokenHash = TokenService.Hash(refreshToken),
            RefreshTokenExpiresAt = tokens.RefreshExpiry(rememberMe),
            RememberMe = rememberMe,
        };
        session.ExpiresAt = session.RefreshTokenExpiresAt;
        db.Set<Session>().Add(session);
        user.LastLoginAt = now;
        if (device is not null) device.LastConnectedAt = now;

        db.AuditLogs.Add(new AuditLog
        {
            ActorUserId = user.Id,
            ActorRole = user.Roles.Select(r => r.Role).FirstOrDefault(),
            Action = action,
            EntityType = nameof(Session),
            EntityId = session.Id.ToString(),
            Timestamp = now,
            SessionId = session.Id,
            DeviceId = device?.Id,
            IpAddress = ipAddress,
            CorrelationId = currentUser.CorrelationId,
        });
        await db.SaveChangesAsync(ct);

        return await BuildResultAsync(user, session, refreshToken, ct);
    }

    public async Task<AuthResult> RefreshAsync(string refreshToken, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(refreshToken)) throw new UnauthorizedException(IdentityErrors.RefreshTokenInvalid);
        var hash = TokenService.Hash(refreshToken);
        var session = await db.Set<Session>().FirstOrDefaultAsync(s => s.RefreshTokenHash == hash, ct)
                      ?? throw new UnauthorizedException(IdentityErrors.RefreshTokenInvalid);
        var now = clock.UtcNow;
        if (!session.IsActive(now) || session.RefreshTokenExpiresAt <= now)
            throw new UnauthorizedException(IdentityErrors.SessionRevoked);

        var user = await db.Set<User>().FirstAsync(u => u.Id == session.UserId, ct);
        if (user.Status != UserStatus.Active) throw new ForbiddenException(IdentityErrors.UserDisabled);
        if (session.DeviceId is { } deviceId)
        {
            var device = await db.Set<Device>().FirstAsync(d => d.Id == deviceId, ct);
            if (device.Status != DeviceStatus.Active) throw new UnauthorizedException(IdentityErrors.DeviceNotActive);
        }

        // Rotate: the old refresh token can never be used again.
        var newToken = TokenService.CreateOpaqueToken();
        session.RefreshTokenHash = TokenService.Hash(newToken);
        session.LastActivityAt = now;
        // "Keep me signed in": every refresh pushes the end out again, so a session in use never expires.
        if (session.RememberMe) session.ExpiresAt = session.RefreshTokenExpiresAt = tokens.RefreshExpiry(rememberMe: true);
        await db.SaveChangesAsync(ct);
        return await BuildResultAsync(user, session, newToken, ct);
    }

    public async Task LogoutAsync(CancellationToken ct)
    {
        if (currentUser.SessionId is not { } sid) return;
        var session = await db.Set<Session>().FirstOrDefaultAsync(s => s.Id == sid, ct);
        if (session is null || session.RevokedAt is not null) return;
        session.RevokedAt = clock.UtcNow;
        session.RevokedBy = currentUser.UserId;
        session.RevokedReason = "Logout";
        audit.Log(AuditActions.Logout, nameof(Session), sid);
        // Close this session's realtime connections too (no event delivery after logout).
        realtime.Publish(RealtimeEvents.ForceLogout, new { sessionId = sid, reasonKey = "session.loggedOut" }, BuildingBlocks.Realtime.RealtimeGroups.Session(sid));
        await db.SaveChangesAsync(ct);
        sessionValidator.Invalidate(sid);
    }

    public async Task<MeResponse> GetMeAsync(CancellationToken ct)
    {
        var userId = currentUser.RequireUserId();
        var user = await db.Set<User>().FirstAsync(u => u.Id == userId, ct);
        var roles = user.Roles.Select(r => r.Role).ToList();
        var perms = await permissions.GetPermissionsAsync(roles, ct);
        return new MeResponse(user.Id, user.UserName, user.DisplayName, roles, perms.OrderBy(p => p).ToList(),
            user.PreferredLanguage, currentUser.DeviceId, currentUser.SessionId ?? Guid.Empty);
    }

    public async Task ChangeOwnPasswordAsync(string currentPassword, string newPassword, CancellationToken ct)
    {
        var userId = currentUser.RequireUserId();
        var user = await db.Set<User>().FirstAsync(u => u.Id == userId, ct);
        if (hasher.VerifyHashedPassword(user, user.PasswordHash, currentPassword ?? string.Empty) == PasswordVerificationResult.Failed)
            throw new BusinessRuleException(IdentityErrors.PasswordIncorrect);
        PasswordRules.Validate(newPassword);
        user.PasswordHash = hasher.HashPassword(user, newPassword);
        user.PasswordChangedAt = clock.UtcNow;
        audit.Log(AuditActions.PasswordReset, nameof(User), user.Id, reason: "Self service");
        // Other sessions of the account (e.g. a leaked device on a shared Team account) are ended; this one stays.
        var others = await db.Set<Session>().Where(s => s.UserId == user.Id && s.Id != currentUser.SessionId && s.RevokedAt == null).ToListAsync(ct);
        foreach (var s in others)
        {
            s.RevokedAt = clock.UtcNow;
            s.RevokedBy = user.Id;
            s.RevokedReason = "Password changed";
            realtime.Publish(RealtimeEvents.ForceLogout, new { sessionId = s.Id, reasonKey = "session.passwordChanged" }, BuildingBlocks.Realtime.RealtimeGroups.Session(s.Id));
        }
        await db.SaveChangesAsync(ct);
        foreach (var s in others) sessionValidator.Invalidate(s.Id);
    }

    public async Task SetPreferredLanguageAsync(string language, CancellationToken ct)
    {
        if (!BuildingBlocks.Modules.Languages.IsSupported(language)) throw new ValidationException(IdentityErrors.LanguageInvalid);
        var userId = currentUser.RequireUserId();
        var user = await db.Set<User>().FirstAsync(u => u.Id == userId, ct);
        user.PreferredLanguage = language;
        await db.SaveChangesAsync(ct);
    }

    public async Task VerifyCurrentUserPasswordAsync(string password, CancellationToken ct)
    {
        var userId = currentUser.RequireUserId();
        var user = await db.Set<User>().AsNoTracking().FirstAsync(u => u.Id == userId, ct);
        if (string.IsNullOrEmpty(password) ||
            hasher.VerifyHashedPassword(user, user.PasswordHash, password) == PasswordVerificationResult.Failed)
            throw new BusinessRuleException(IdentityErrors.PasswordIncorrect);
    }

    private async Task<Device?> ValidateDeviceAsync(User user, Guid? deviceId, string? secret, CancellationToken ct)
    {
        var roles = user.Roles.Select(r => r.Role).ToList();
        var requiredRoles = await db.Set<DevicePolicy>().Where(p => p.RequireRegisteredDevice).Select(p => p.Role).ToListAsync(ct);
        var deviceRequired = roles.Any(requiredRoles.Contains);

        if (deviceId is null || string.IsNullOrEmpty(secret))
        {
            if (deviceRequired) throw new ForbiddenException(IdentityErrors.DeviceRequired);
            return null;
        }

        var device = await db.Set<Device>().FirstOrDefaultAsync(d => d.Id == deviceId, ct);
        if (device is null || !CryptographicEquals(device.SecretHash, TokenService.Hash(secret)))
        {
            if (deviceRequired) throw new ForbiddenException(IdentityErrors.DeviceInvalid);
            return null; // Unknown credential on a role that does not need a device: ignore it.
        }

        if (device.Status != DeviceStatus.Active)
        {
            if (deviceRequired) throw new ForbiddenException(IdentityErrors.DeviceNotActive);
            return null;
        }

        var allowed = device.AllowedRoleList;
        if (allowed.Count > 0 && !roles.Any(allowed.Contains))
        {
            if (deviceRequired) throw new ForbiddenException(IdentityErrors.DeviceRoleNotAllowed);
            return null;
        }

        return device;
    }

    private static bool CryptographicEquals(string a, string b) =>
        System.Security.Cryptography.CryptographicOperations.FixedTimeEquals(
            System.Text.Encoding.ASCII.GetBytes(a), System.Text.Encoding.ASCII.GetBytes(b));

    private async Task<AuthResult> BuildResultAsync(User user, Session session, string refreshToken, CancellationToken ct)
    {
        var access = tokens.CreateAccessToken(user, session, out var accessExpiry);
        var roles = user.Roles.Select(r => r.Role).ToList();
        var perms = await permissions.GetPermissionsAsync(roles, ct);
        var me = new MeResponse(user.Id, user.UserName, user.DisplayName, roles, perms.OrderBy(p => p).ToList(),
            user.PreferredLanguage, session.DeviceId, session.Id);
        return new AuthResult(access, accessExpiry, refreshToken, session.RefreshTokenExpiresAt, session.Id, me);
    }
}

public static class PasswordRules
{
    public const int MinLength = 8;

    public static void Validate(string? password)
    {
        if (string.IsNullOrEmpty(password) || password.Length < MinLength || password.Length > 128 ||
            !password.Any(char.IsLetter) || !password.Any(char.IsDigit))
            throw new ValidationException(IdentityErrors.PasswordTooWeak, new Dictionary<string, object?> { ["minLength"] = MinLength });
    }
}
