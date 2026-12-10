using Amos.BuildingBlocks.Domain;

namespace Amos.Modules.Identity.Domain;

public enum UserStatus { Active, Disabled }

public sealed class User : AggregateRoot
{
    private readonly List<UserRole> _roles = [];

    private User() { }

    public User(string userName, string displayName, string preferredLanguage)
    {
        UserName = userName;
        NormalizedUserName = Normalize(userName);
        DisplayName = displayName;
        PreferredLanguage = preferredLanguage;
        Status = UserStatus.Active;
    }

    public string UserName { get; private set; } = null!;
    public string NormalizedUserName { get; private set; } = null!;
    public string DisplayName { get; set; } = null!;
    public string PasswordHash { get; set; } = string.Empty;
    public UserStatus Status { get; set; }
    public string PreferredLanguage { get; set; } = "vi";
    public DateTime? LastLoginAt { get; set; }
    public DateTime? PasswordChangedAt { get; set; }
    public IReadOnlyCollection<UserRole> Roles => _roles;

    public static string Normalize(string userName) => userName.Trim().ToUpperInvariant();

    public void SetRoles(IEnumerable<string> roles)
    {
        var target = roles.Distinct().ToList();
        _roles.RemoveAll(r => !target.Contains(r.Role));
        foreach (var role in target.Where(r => _roles.All(x => x.Role != r)))
            _roles.Add(new UserRole { UserId = Id, Role = role });
    }
}

public sealed class UserRole
{
    public Guid UserId { get; set; }
    public string Role { get; set; } = null!;
}

public sealed class RolePermission
{
    public string Role { get; set; } = null!;
    public string Permission { get; set; } = null!;
}

/// <summary>TeamDesktop: strategy-room PC running AMOS Team Desktop, assigned to a team per match (ADR-047).</summary>
public enum DeviceType { StrategyRoom, RefereeStation, ObsStation, AdminStation, Other, TeamDesktop }

public enum DeviceStatus { Pending, Active, Rejected, Disabled, Revoked }

/// <summary>A registered workstation (§18). Never bound to a fixed team.</summary>
public sealed class Device : AggregateRoot
{
    public string Code { get; set; } = null!;
    public string Name { get; set; } = null!;
    public DeviceType DeviceType { get; set; }
    /// <summary>SHA-256 of the device secret. The secret itself is never stored.</summary>
    public string SecretHash { get; set; } = null!;
    /// <summary>Comma separated roles allowed to sign in from this device.</summary>
    public string AllowedRoles { get; set; } = string.Empty;
    public string? AssignedRoom { get; set; }
    public DateTime RegisteredAt { get; set; }
    public Guid? RegisteredBy { get; set; }
    public Guid? ApprovedBy { get; set; }
    public DateTime? ApprovedAt { get; set; }
    public DateTime? LastConnectedAt { get; set; }
    public DeviceStatus Status { get; set; }
    public string? RevokedReason { get; set; }

    /// <summary>
    /// Strategy-room machine (AMOS Team Desktop, ADR-047): the account the machine signs in as, without a password,
    /// set by the referee for one match. Null when the machine waits for an assignment.
    /// </summary>
    public Guid? AssignedUserId { get; set; }
    /// <summary>The match the assignment belongs to; cleared when that match completes or is reset.</summary>
    public Guid? AssignedMatchId { get; set; }
    public DateTime? AssignedAt { get; set; }
    public Guid? AssignedBy { get; set; }

    public IReadOnlyList<string> AllowedRoleList =>
        AllowedRoles.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
}

/// <summary>
/// Settings of the strategy-room desktop app (ADR-047): one PIN shared by the referees unlocks the app settings, exit
/// and emergency release on every machine. Only the hash is stored.
/// </summary>
public sealed class DesktopSettings
{
    public const int SingletonId = 1;
    public int Id { get; set; } = SingletonId;
    public string? PinHash { get; set; }
    public DateTime? PinUpdatedAt { get; set; }
    public Guid? PinUpdatedBy { get; set; }

    /// <summary>
    /// True: once <see cref="LockAfterSeconds"/> have passed since the team got something to do, the machine locks (full
    /// screen on top) until it is done. False: the app only brings the window up and reminds the team.
    /// </summary>
    public bool EnforceLock { get; set; } = true;

    /// <summary>Reminder period before the lock (0 = lock at once).</summary>
    public int LockAfterSeconds { get; set; } = DefaultLockAfterSeconds;

    /// <summary>
    /// True: the app records the whole screen while the team confirms its side / lineup or answers a referee proposal;
    /// the videos stay on the strategy-room machine (ADR-050).
    /// </summary>
    public bool RecordScreen { get; set; } = true;

    public DateTime? PolicyUpdatedAt { get; set; }
    public Guid? PolicyUpdatedBy { get; set; }

    public const int DefaultLockAfterSeconds = 60;
    public const int MaxLockAfterSeconds = 3600;
}

/// <summary>Whether a role must sign in from a registered device (§18.3).</summary>
public sealed class DevicePolicy
{
    public string Role { get; set; } = null!;
    public bool RequireRegisteredDevice { get; set; }
}

public enum ConnectionStatus { Offline, Online }

/// <summary>An independent login session (§38). Revocation is enforced on every request.</summary>
[Amos.BuildingBlocks.Persistence.NotSynchronized]
public sealed class Session : IVersioned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public Guid? DeviceId { get; set; }
    public DateTime LoginAt { get; set; }
    public DateTime LastActivityAt { get; set; }
    public string? IpAddress { get; set; }
    public string? UserAgent { get; set; }
    public ConnectionStatus ConnectionStatus { get; set; }
    public DateTime ExpiresAt { get; set; }
    public DateTime? RevokedAt { get; set; }
    public Guid? RevokedBy { get; set; }
    public string? RevokedReason { get; set; }
    public string RefreshTokenHash { get; set; } = null!;
    public DateTime RefreshTokenExpiresAt { get; set; }
    /// <summary>"Keep me signed in": the session slides — every refresh extends it (JwtOptions.RememberMeDays).</summary>
    public bool RememberMe { get; set; }
    public byte[] RowVersion { get; set; } = Array.Empty<byte>();

    public bool IsActive(DateTime now) => RevokedAt is null && ExpiresAt > now;
}
