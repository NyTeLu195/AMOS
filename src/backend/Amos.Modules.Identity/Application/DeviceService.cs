using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Realtime;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Identity.Domain;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Identity.Application;

public sealed record RegisterDeviceRequest(string Code, string Name, DeviceType DeviceType, IReadOnlyList<string>? AllowedRoles, string? AssignedRoom, bool ApproveImmediately);

public sealed record UpdateDeviceRequest(string Name, DeviceType DeviceType, IReadOnlyList<string>? AllowedRoles, string? AssignedRoom);

/// <summary>Returned once at registration. The secret is stored by the browser and never shown again.</summary>
public sealed record DeviceRegistrationResult(DeviceDto Device, string DeviceSecret);

public sealed record DeviceDto(Guid Id, string Code, string Name, string DeviceType, IReadOnlyList<string> AllowedRoles, string? AssignedRoom,
    DateTime RegisteredAt, Guid? RegisteredBy, Guid? ApprovedBy, DateTime? ApprovedAt, DateTime? LastConnectedAt,
    string Status, string? RevokedReason, int ActiveSessions, bool Online);

public sealed record DevicePolicyDto(string Role, bool RequireRegisteredDevice);

public sealed record DeviceStatusResult(bool Valid, string? Status, string? Name, string? Code);

/// <summary>
/// What a strategy-room machine should do now (ADR-047); polled by the desktop page. Also carries the reminder / lock
/// policy and the last referee desk command (unlock / hide) for the app.
/// </summary>
public sealed record DeviceAssignmentResult(bool Valid, string? Status, string? Name, string? Code, string? Room,
    bool Assigned, Guid? UserId, string? DisplayName, DateTime? AssignedAt, bool PinConfigured,
    bool EnforceLock = true, int LockAfterSeconds = DesktopSettings.DefaultLockAfterSeconds, DesktopCommandDto? Command = null,
    bool RecordScreen = true);

public sealed record DesktopPinStatus(bool Configured, DateTime? UpdatedAt, Guid? UpdatedBy);

public sealed class DeviceService(
    AmosDbContext db,
    SessionService sessions,
    IAuditLogger audit,
    ICurrentUser currentUser,
    IClock clock,
    DesktopPresence presence,
    IRealtimePublisher realtime) : IStrategyRoomDevices
{
    private static readonly Microsoft.AspNetCore.Identity.PasswordHasher<DesktopSettings> PinHasher = new();

    public async Task<IReadOnlyList<DeviceDto>> ListAsync(CancellationToken ct)
    {
        var now = clock.UtcNow;
        var devices = await db.Set<Device>().AsNoTracking().OrderBy(d => d.Code).ToListAsync(ct);
        var stats = await db.Set<Session>().AsNoTracking()
            .Where(s => s.DeviceId != null && s.RevokedAt == null && s.ExpiresAt > now)
            .GroupBy(s => s.DeviceId!.Value)
            .Select(g => new { DeviceId = g.Key, Count = g.Count(), Online = g.Any(s => s.ConnectionStatus == ConnectionStatus.Online) })
            .ToListAsync(ct);
        return devices.Select(d =>
        {
            var st = stats.FirstOrDefault(s => s.DeviceId == d.Id);
            return ToDto(d, st?.Count ?? 0, st?.Online ?? false);
        }).ToList();
    }

    /// <summary>
    /// Registers the browser the request comes from. The device credential is a random 256-bit secret
    /// (ADR-006); only its hash is stored.
    /// </summary>
    public async Task<DeviceRegistrationResult> RegisterAsync(RegisterDeviceRequest request, CancellationToken ct)
    {
        var code = Guard.NotBlank(request.Code, "code", 64).ToUpperInvariant();
        var name = Guard.NotBlank(request.Name, "name", 128);
        var roles = ValidateRoles(request.AllowedRoles);
        if (await db.Set<Device>().AnyAsync(d => d.Code == code, ct)) throw new ConflictException(IdentityErrors.DeviceCodeTaken);

        var secret = TokenService.CreateOpaqueToken();
        var now = clock.UtcNow;
        var device = new Device
        {
            Code = code,
            Name = name,
            DeviceType = request.DeviceType,
            AllowedRoles = string.Join(',', roles),
            AssignedRoom = Guard.Optional(request.AssignedRoom, "assignedRoom", 128),
            SecretHash = TokenService.Hash(secret),
            RegisteredAt = now,
            RegisteredBy = currentUser.UserId,
            Status = DeviceStatus.Pending,
        };
        if (request.ApproveImmediately)
        {
            device.Status = DeviceStatus.Active;
            device.ApprovedAt = now;
            device.ApprovedBy = currentUser.UserId;
        }

        db.Set<Device>().Add(device);
        audit.Log(AuditActions.DeviceRegistered, nameof(Device), device.Id, newValue: new { code, name, device.DeviceType, roles, device.Status });
        if (request.ApproveImmediately) audit.Log(AuditActions.DeviceApproved, nameof(Device), device.Id);
        await db.SaveChangesAsync(ct);
        return new DeviceRegistrationResult(ToDto(device, 0, false), secret);
    }

    public async Task<DeviceDto> UpdateAsync(Guid id, UpdateDeviceRequest request, CancellationToken ct)
    {
        var device = await GetAsync(id, ct);
        var old = ToDto(device, 0, false);
        device.Name = Guard.NotBlank(request.Name, "name", 128);
        device.DeviceType = request.DeviceType;
        device.AllowedRoles = string.Join(',', ValidateRoles(request.AllowedRoles));
        device.AssignedRoom = Guard.Optional(request.AssignedRoom, "assignedRoom", 128);
        audit.Log(AuditActions.DeviceUpdated, nameof(Device), device.Id, old, ToDto(device, 0, false));
        await db.SaveChangesAsync(ct);
        return ToDto(device, 0, false);
    }

    public Task ApproveAsync(Guid id, CancellationToken ct) => TransitionAsync(id, DeviceStatus.Active, [DeviceStatus.Pending, DeviceStatus.Disabled], null, AuditActions.DeviceApproved, ct);

    public Task RejectAsync(Guid id, string reason, CancellationToken ct) => TransitionAsync(id, DeviceStatus.Rejected, [DeviceStatus.Pending], Guard.Reason(reason), AuditActions.DeviceRejected, ct);

    public Task DisableAsync(Guid id, string reason, CancellationToken ct) => TransitionAsync(id, DeviceStatus.Disabled, [DeviceStatus.Active], Guard.Reason(reason), AuditActions.DeviceUpdated, ct);

    /// <summary>Revocation is final: the device credential can never be used again and its sessions end.</summary>
    public Task RevokeAsync(Guid id, string reason, CancellationToken ct) => TransitionAsync(id, DeviceStatus.Revoked,
        [DeviceStatus.Pending, DeviceStatus.Active, DeviceStatus.Disabled], Guard.Reason(reason), AuditActions.DeviceRevoked, ct);

    public async Task<DeviceStatusResult> CheckCredentialAsync(Guid? deviceId, string? secret, CancellationToken ct)
    {
        if (deviceId is null || string.IsNullOrEmpty(secret)) return new DeviceStatusResult(false, null, null, null);
        var device = await db.Set<Device>().AsNoTracking().FirstOrDefaultAsync(d => d.Id == deviceId, ct);
        if (device is null || device.SecretHash != TokenService.Hash(secret)) return new DeviceStatusResult(false, null, null, null);
        return new DeviceStatusResult(device.Status == DeviceStatus.Active, device.Status.ToString(), device.Name, device.Code);
    }

    // ------------------------------------------------------------------ strategy-room desktop app (ADR-047)

    /// <summary>The machine identified by its credential, or null when the credential is unknown or wrong.</summary>
    internal async Task<Device?> FindByCredentialAsync(Guid? deviceId, string? secret, CancellationToken ct)
    {
        if (deviceId is null || string.IsNullOrEmpty(secret)) return null;
        var device = await db.Set<Device>().FirstOrDefaultAsync(d => d.Id == deviceId, ct);
        if (device is null) return null;
        return System.Security.Cryptography.CryptographicOperations.FixedTimeEquals(
            System.Text.Encoding.ASCII.GetBytes(device.SecretHash), System.Text.Encoding.ASCII.GetBytes(TokenService.Hash(secret)))
            ? device
            : null;
    }

    /// <param name="window">Window state reported by the app (<see cref="DesktopWindowStates"/>), shown on the referee desk.</param>
    public async Task<DeviceAssignmentResult> GetAssignmentAsync(Guid? deviceId, string? secret, string? window, CancellationToken ct)
    {
        var device = await FindByCredentialAsync(deviceId, secret, ct);
        var settings = await db.Set<DesktopSettings>().AsNoTracking().FirstOrDefaultAsync(x => x.Id == DesktopSettings.SingletonId, ct);
        var pin = !string.IsNullOrEmpty(settings?.PinHash);
        var enforce = settings?.EnforceLock ?? true;
        var lockAfter = settings?.LockAfterSeconds ?? DesktopSettings.DefaultLockAfterSeconds;
        var record = settings?.RecordScreen ?? true;
        if (device is null) return new DeviceAssignmentResult(false, null, null, null, null, false, null, null, null, pin, enforce, lockAfter, RecordScreen: record);
        var now = clock.UtcNow;
        var active = device.Status == DeviceStatus.Active;
        var desktop = active && device.DeviceType == DeviceType.TeamDesktop;
        if (desktop) presence.Seen(device.Id, now, window);
        User? user = null;
        if (active && device.AssignedUserId is { } uid) user = await db.Set<User>().AsNoTracking().FirstOrDefaultAsync(u => u.Id == uid, ct);
        var assigned = user is not null && user.Status == UserStatus.Active;
        return new DeviceAssignmentResult(active, device.Status.ToString(), device.Name, device.Code, device.AssignedRoom,
            assigned, assigned ? user!.Id : null, assigned ? user!.DisplayName : null, assigned ? device.AssignedAt : null, pin,
            enforce, lockAfter, desktop ? presence.PendingCommand(device.Id, now) : null, record);
    }

    public async Task<DesktopPolicyDto> GetPolicyAsync(CancellationToken ct)
    {
        var s = await db.Set<DesktopSettings>().AsNoTracking().FirstOrDefaultAsync(x => x.Id == DesktopSettings.SingletonId, ct);
        return new DesktopPolicyDto(s?.EnforceLock ?? true, s?.LockAfterSeconds ?? DesktopSettings.DefaultLockAfterSeconds, s?.PolicyUpdatedAt, s?.PolicyUpdatedBy,
            s?.RecordScreen ?? true);
    }

    public async Task<DesktopPolicyDto> SetPolicyAsync(SetDesktopPolicyRequest request, CancellationToken ct)
    {
        if (request.LockAfterSeconds is < 0 or > DesktopSettings.MaxLockAfterSeconds)
            throw new ValidationException(IdentityErrors.DesktopLockDelayInvalid, new Dictionary<string, object?> { ["max"] = DesktopSettings.MaxLockAfterSeconds });
        var s = await db.Set<DesktopSettings>().FirstOrDefaultAsync(x => x.Id == DesktopSettings.SingletonId, ct);
        if (s is null) db.Set<DesktopSettings>().Add(s = new DesktopSettings());
        var old = new { s.EnforceLock, s.LockAfterSeconds, s.RecordScreen };
        if (old.EnforceLock != request.EnforceLock || old.LockAfterSeconds != request.LockAfterSeconds || old.RecordScreen != request.RecordScreen)
        {
            s.EnforceLock = request.EnforceLock;
            s.LockAfterSeconds = request.LockAfterSeconds;
            s.RecordScreen = request.RecordScreen;
            s.PolicyUpdatedAt = clock.UtcNow;
            s.PolicyUpdatedBy = currentUser.UserId;
            audit.Log(AuditActions.ConfigurationChanged, nameof(DesktopSettings), DesktopSettings.SingletonId.ToString(),
                old, new { s.EnforceLock, s.LockAfterSeconds, s.RecordScreen });
            await db.SaveChangesAsync(ct);
        }
        return new DesktopPolicyDto(s.EnforceLock, s.LockAfterSeconds, s.PolicyUpdatedAt, s.PolicyUpdatedBy, s.RecordScreen);
    }

    public async Task SendCommandAsync(Guid deviceId, string action, CancellationToken ct)
    {
        if (!DesktopCommands.All.Contains(action)) throw new ValidationException(IdentityErrors.DesktopCommandInvalid);
        var device = await GetAsync(deviceId, ct);
        if (device.DeviceType != DeviceType.TeamDesktop || device.Status != DeviceStatus.Active)
            throw new BusinessRuleException(IdentityErrors.DeviceNotStrategyRoom);
        var now = clock.UtcNow;
        var command = presence.Issue(device.Id, action, now);
        // Instant delivery to the team signed in on the machine; the assignment poll covers the rest (no team yet, offline).
        var sessionIds = await db.Set<Session>().AsNoTracking()
            .Where(s => s.DeviceId == device.Id && s.RevokedAt == null && s.ExpiresAt > now)
            .Select(s => s.Id).ToListAsync(ct);
        realtime.Publish(RealtimeEvents.DesktopCommand, new { commandId = command.Id, action },
            sessionIds.Select(RealtimeGroups.Session).ToArray());
        audit.Log(AuditActions.DeviceCommand, nameof(Device), device.Id, newValue: new { action });
    }

    public async Task<DesktopPinStatus> GetPinStatusAsync(CancellationToken ct)
    {
        var s = await db.Set<DesktopSettings>().AsNoTracking().FirstOrDefaultAsync(x => x.Id == DesktopSettings.SingletonId, ct);
        return new DesktopPinStatus(!string.IsNullOrEmpty(s?.PinHash), s?.PinUpdatedAt, s?.PinUpdatedBy);
    }

    /// <summary>Sets the shared referee PIN (4–8 digits); null removes it (the app settings are then open).</summary>
    public async Task SetPinAsync(string? pin, string reason, CancellationToken ct)
    {
        reason = Guard.Reason(reason);
        if (pin is not null && (pin.Length is < 4 or > 8 || !pin.All(char.IsAsciiDigit)))
            throw new ValidationException(IdentityErrors.DesktopPinInvalid, new Dictionary<string, object?> { ["min"] = 4, ["max"] = 8 });
        var s = await db.Set<DesktopSettings>().FirstOrDefaultAsync(x => x.Id == DesktopSettings.SingletonId, ct);
        if (s is null) db.Set<DesktopSettings>().Add(s = new DesktopSettings());
        var had = !string.IsNullOrEmpty(s.PinHash);
        s.PinHash = pin is null ? null : PinHasher.HashPassword(s, pin);
        s.PinUpdatedAt = clock.UtcNow;
        s.PinUpdatedBy = currentUser.UserId;
        // The PIN itself is never logged.
        audit.Log(AuditActions.ConfigurationChanged, nameof(DesktopSettings), DesktopSettings.SingletonId.ToString(),
            new { pinConfigured = had }, new { pinConfigured = pin is not null }, reason);
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Checks the shared PIN typed on a registered machine. Wrong PIN → DESKTOP_PIN_INCORRECT.</summary>
    public async Task VerifyPinAsync(Guid? deviceId, string? secret, string? pin, CancellationToken ct)
    {
        var device = await FindByCredentialAsync(deviceId, secret, ct);
        if (device is null || device.Status != DeviceStatus.Active) throw new UnauthorizedException(IdentityErrors.DeviceInvalid);
        var s = await db.Set<DesktopSettings>().AsNoTracking().FirstOrDefaultAsync(x => x.Id == DesktopSettings.SingletonId, ct);
        if (string.IsNullOrEmpty(s?.PinHash)) return; // No PIN configured: open.
        if (string.IsNullOrEmpty(pin) || PinHasher.VerifyHashedPassword(s, s.PinHash, pin) == Microsoft.AspNetCore.Identity.PasswordVerificationResult.Failed)
        {
            audit.Log(AuditActions.LoginFailed, nameof(Device), device.Id, newValue: new { desktopPin = true });
            await db.SaveChangesAsync(ct);
            throw new BusinessRuleException(IdentityErrors.DesktopPinIncorrect);
        }
    }

    Task<IReadOnlyList<StrategyRoomDevice>> IStrategyRoomDevices.ListAsync(CancellationToken ct) => ListStrategyRoomsAsync(ct);

    public async Task<IReadOnlyList<StrategyRoomDevice>> ListStrategyRoomsAsync(CancellationToken ct)
    {
        var now = clock.UtcNow;
        var devices = await db.Set<Device>().AsNoTracking()
            .Where(d => d.DeviceType == DeviceType.TeamDesktop && d.Status == DeviceStatus.Active)
            .OrderBy(d => d.AssignedRoom ?? d.Name).ThenBy(d => d.Code).ToListAsync(ct);
        devices = devices.Where(d => d.AllowedRoleList.Count == 0 || d.AllowedRoleList.Contains(Roles.Team)).ToList();
        var ids = devices.Select(d => d.Id).ToList();
        var online = await db.Set<Session>().AsNoTracking()
            .Where(s => s.DeviceId != null && ids.Contains(s.DeviceId.Value) && s.RevokedAt == null && s.ExpiresAt > now && s.ConnectionStatus == ConnectionStatus.Online)
            .Select(s => s.DeviceId!.Value).Distinct().ToListAsync(ct);
        return devices.Select(d =>
        {
            // Last activity: the last session connection or the last poll of the open app, whichever is later.
            var seen = presence.LastSeen(d.Id);
            var last = seen is { } s && (d.LastConnectedAt is null || s > d.LastConnectedAt) ? s : d.LastConnectedAt;
            return new StrategyRoomDevice(d.Id, d.Code, d.Name, d.AssignedRoom, d.Status.ToString(), d.AssignedUserId,
                d.AssignedMatchId, d.AssignedAt, online.Contains(d.Id), presence.IsOpen(d.Id, now), last, presence.WindowState(d.Id, now));
        }).ToList();
    }

    public async Task AssignAsync(Guid deviceId, Guid? userId, Guid? matchId, CancellationToken ct)
    {
        var device = await GetAsync(deviceId, ct);
        if (device.DeviceType != DeviceType.TeamDesktop || device.Status != DeviceStatus.Active ||
            (device.AllowedRoleList.Count > 0 && !device.AllowedRoleList.Contains(Roles.Team)))
            throw new BusinessRuleException(IdentityErrors.DeviceNotStrategyRoom);
        if (device.AssignedUserId == userId && device.AssignedMatchId == matchId) return;

        var affected = new List<Device> { device };
        if (userId is { } uid)
        {
            var user = await db.Set<User>().FirstOrDefaultAsync(u => u.Id == uid, ct) ?? throw new NotFoundException(IdentityErrors.UserNotFound);
            if (!user.Roles.Any(r => r.Role == Roles.Team)) throw new BusinessRuleException(IdentityErrors.DeviceRoleNotAllowed);
            // One machine per account: the account leaves the machine it was on.
            var others = await db.Set<Device>().Where(d => d.AssignedUserId == uid && d.Id != device.Id).ToListAsync(ct);
            foreach (var o in others) Clear(o);
            affected.AddRange(others);
        }

        var old = new { device.AssignedUserId, device.AssignedMatchId };
        device.AssignedUserId = userId;
        device.AssignedMatchId = userId is null ? null : matchId;
        device.AssignedAt = userId is null ? null : clock.UtcNow;
        device.AssignedBy = userId is null ? null : currentUser.UserId;
        audit.Log(AuditActions.DeviceAssigned, nameof(Device), device.Id, old, new { device.AssignedUserId, device.AssignedMatchId });
        // The machine signs in again as the new account (or goes back to waiting).
        foreach (var d in affected) await sessions.ForceLogoutDeviceAsync(d.Id, "Strategy room reassigned", ct);
    }

    public async Task ClearForMatchAsync(Guid matchId, CancellationToken ct)
    {
        var devices = await db.Set<Device>().Where(d => d.AssignedMatchId == matchId).ToListAsync(ct);
        foreach (var d in devices)
        {
            audit.Log(AuditActions.DeviceAssigned, nameof(Device), d.Id, new { d.AssignedUserId, d.AssignedMatchId }, new { AssignedUserId = (Guid?)null });
            Clear(d);
        }
    }

    private static void Clear(Device d)
    {
        d.AssignedUserId = null;
        d.AssignedMatchId = null;
        d.AssignedAt = null;
        d.AssignedBy = null;
    }

    public async Task<IReadOnlyList<DevicePolicyDto>> GetPoliciesAsync(CancellationToken ct) =>
        await db.Set<DevicePolicy>().AsNoTracking().OrderBy(p => p.Role)
            .Select(p => new DevicePolicyDto(p.Role, p.RequireRegisteredDevice)).ToListAsync(ct);

    public async Task SetPolicyAsync(string role, bool required, string reason, CancellationToken ct)
    {
        if (!Roles.IsValid(role)) throw new ValidationException(IdentityErrors.RoleInvalid);
        reason = Guard.Reason(reason);
        var policy = await db.Set<DevicePolicy>().FirstOrDefaultAsync(p => p.Role == role, ct);
        var old = policy?.RequireRegisteredDevice;
        if (policy is null) db.Set<DevicePolicy>().Add(policy = new DevicePolicy { Role = role });
        policy.RequireRegisteredDevice = required;
        audit.Log(AuditActions.ConfigurationChanged, nameof(DevicePolicy), role, new { required = old }, new { required }, reason);
        await db.SaveChangesAsync(ct);
    }

    private async Task TransitionAsync(Guid id, DeviceStatus target, DeviceStatus[] allowedFrom, string? reason, string action, CancellationToken ct)
    {
        var device = await GetAsync(id, ct);
        if (!allowedFrom.Contains(device.Status))
            throw new BusinessRuleException(IdentityErrors.DeviceInvalidState, new Dictionary<string, object?> { ["status"] = device.Status.ToString() });
        var old = device.Status;
        device.Status = target;
        if (target == DeviceStatus.Active)
        {
            device.ApprovedAt = clock.UtcNow;
            device.ApprovedBy = currentUser.UserId;
        }
        if (target is DeviceStatus.Revoked or DeviceStatus.Rejected or DeviceStatus.Disabled) device.RevokedReason = reason;
        audit.Log(action, nameof(Device), device.Id, new { status = old.ToString() }, new { status = target.ToString() }, reason);
        await db.InTransactionAsync(async () =>
        {
            await db.SaveChangesAsync(ct);
            if (target is DeviceStatus.Revoked or DeviceStatus.Disabled)
                await sessions.ForceLogoutDeviceAsync(device.Id, reason ?? action, ct);
        }, ct);
    }

    private async Task<Device> GetAsync(Guid id, CancellationToken ct) =>
        await db.Set<Device>().FirstOrDefaultAsync(d => d.Id == id, ct) ?? throw new NotFoundException(IdentityErrors.DeviceNotFound);

    private static List<string> ValidateRoles(IReadOnlyList<string>? roles)
    {
        var list = (roles ?? []).Distinct().ToList();
        if (list.Any(r => !Roles.IsValid(r))) throw new ValidationException(IdentityErrors.RoleInvalid);
        return list;
    }

    private static DeviceDto ToDto(Device d, int sessions, bool online) => new(d.Id, d.Code, d.Name, d.DeviceType.ToString(),
        d.AllowedRoleList, d.AssignedRoom, d.RegisteredAt, d.RegisteredBy, d.ApprovedBy, d.ApprovedAt, d.LastConnectedAt,
        d.Status.ToString(), d.RevokedReason, sessions, online);
}
