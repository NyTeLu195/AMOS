using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Identity.Domain;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.DependencyInjection;

namespace Amos.Modules.Identity.Application;

public sealed record CreateUserRequest(string UserName, string DisplayName, string Password, IReadOnlyList<string> Roles, string? PreferredLanguage);
public sealed record UpdateUserRequest(string DisplayName, IReadOnlyList<string> Roles, string Status, string? PreferredLanguage);
public sealed record ResetPasswordRequest(string NewPassword, string Reason);
public sealed record UserDto(Guid Id, string UserName, string DisplayName, IReadOnlyList<string> Roles, string Status,
    string PreferredLanguage, DateTime? LastLoginAt, DateTime CreatedAt);

public sealed class UserService(
    AmosDbContext db,
    IPasswordHasher<User> hasher,
    SessionService sessions,
    IAuditLogger audit,
    IClock clock) : IUserDirectory
{
    public async Task<PagedResult<UserDto>> ListAsync(string? search, string? role, PageQuery page, CancellationToken ct)
    {
        var query = db.Set<User>().AsNoTracking();
        if (!string.IsNullOrWhiteSpace(search))
        {
            var s = search.Trim();
            query = query.Where(u => u.UserName.Contains(s) || u.DisplayName.Contains(s));
        }
        if (!string.IsNullOrWhiteSpace(role)) query = query.Where(u => u.Roles.Any(r => r.Role == role));
        var total = await query.CountAsync(ct);
        var sort = SortMap.For(query, x => x.OrderBy(u => u.UserName), x => x.ThenBy(u => u.Id))
            .Add("userName", u => u.UserName).Add("displayName", u => u.DisplayName).Add("status", u => u.Status)
            .Add("language", u => u.PreferredLanguage).Add("lastLogin", u => u.LastLoginAt).Add("createdAt", u => u.CreatedAt);
        var users = await sort.Apply(query, page, db).Skip(page.Skip).Take(page.SafePageSize).ToListAsync(ct);
        return new PagedResult<UserDto>(users.Select(ToDto).ToList(), page.SafePage, page.SafePageSize, total);
    }

    public async Task<UserDto> GetAsync(Guid id, CancellationToken ct) => ToDto(await GetUserAsync(id, ct));

    public async Task<UserDto> CreateAsync(CreateUserRequest request, CancellationToken ct)
    {
        var userName = Guard.NotBlank(request.UserName, "userName", 64);
        var displayName = Guard.NotBlank(request.DisplayName, "displayName", 128);
        var roles = ValidateRoles(request.Roles);
        var language = request.PreferredLanguage ?? Languages.Vietnamese;
        if (!Languages.IsSupported(language)) throw new ValidationException(IdentityErrors.LanguageInvalid);
        PasswordRules.Validate(request.Password);
        if (await db.Set<User>().AnyAsync(u => u.NormalizedUserName == User.Normalize(userName), ct))
            throw new ConflictException(IdentityErrors.UserNameTaken);

        var user = new User(userName, displayName, language);
        user.PasswordHash = hasher.HashPassword(user, request.Password);
        user.PasswordChangedAt = clock.UtcNow;
        user.SetRoles(roles);
        db.Set<User>().Add(user);
        audit.Log(AuditActions.UserCreated, nameof(User), user.Id, newValue: new { userName, displayName, roles });
        await db.SaveChangesAsync(ct);
        return ToDto(user);
    }

    public async Task<UserDto> UpdateAsync(Guid id, UpdateUserRequest request, CancellationToken ct)
    {
        var user = await GetUserAsync(id, ct);
        var old = ToDto(user);
        var roles = ValidateRoles(request.Roles);
        if (!Enum.TryParse<UserStatus>(request.Status, out var status)) throw new ValidationException(ErrorCodes.FieldInvalid, new Dictionary<string, object?> { ["field"] = "status" });
        var language = request.PreferredLanguage ?? user.PreferredLanguage;
        if (!Languages.IsSupported(language)) throw new ValidationException(IdentityErrors.LanguageInvalid);

        var losingAdmin = old.Roles.Contains(Roles.Admin) && (!roles.Contains(Roles.Admin) || status != UserStatus.Active);
        if (losingAdmin)
        {
            var otherAdmins = await db.Set<User>().CountAsync(u => u.Id != id && u.Status == UserStatus.Active && u.Roles.Any(r => r.Role == Roles.Admin), ct);
            if (otherAdmins == 0) throw new BusinessRuleException(IdentityErrors.CannotRemoveLastAdmin);
        }

        user.DisplayName = Guard.NotBlank(request.DisplayName, "displayName", 128);
        user.SetRoles(roles);
        user.Status = status;
        user.PreferredLanguage = language;
        audit.Log(AuditActions.UserUpdated, nameof(User), user.Id, old, ToDto(user));
        // Role or status changes take effect immediately (existing tokens carry stale roles): same transaction.
        await db.InTransactionAsync(async () =>
        {
            await db.SaveChangesAsync(ct);
            if (status != UserStatus.Active || !old.Roles.OrderBy(r => r).SequenceEqual(roles.OrderBy(r => r)))
                await sessions.RevokeAllForUsersAsync([user.Id], "User roles or status changed", ct);
        }, ct);
        return ToDto(user);
    }

    public async Task ResetPasswordAsync(Guid id, ResetPasswordRequest request, CancellationToken ct)
    {
        var reason = Guard.Reason(request.Reason);
        PasswordRules.Validate(request.NewPassword);
        var user = await GetUserAsync(id, ct);
        user.PasswordHash = hasher.HashPassword(user, request.NewPassword);
        user.PasswordChangedAt = clock.UtcNow;
        audit.Log(AuditActions.PasswordReset, nameof(User), user.Id, reason: reason);
        await db.InTransactionAsync(async () =>
        {
            await db.SaveChangesAsync(ct);
            await sessions.RevokeAllForUsersAsync([user.Id], "Password reset", ct);
        }, ct);
    }

    public async Task<UserSummary?> FindAsync(Guid userId, CancellationToken ct)
    {
        var u = await db.Set<User>().AsNoTracking().FirstOrDefaultAsync(x => x.Id == userId, ct);
        return u is null ? null : ToSummary(u);
    }

    public async Task<IReadOnlyList<UserSummary>> FindManyAsync(IReadOnlyCollection<Guid> userIds, CancellationToken ct)
    {
        var users = await db.Set<User>().AsNoTracking().Where(u => userIds.Contains(u.Id)).ToListAsync(ct);
        return users.Select(ToSummary).ToList();
    }

    public async Task<IReadOnlyList<Guid>> UsersInRoleAsync(string role, CancellationToken ct) =>
        await db.Set<User>().AsNoTracking().Where(u => u.Status == UserStatus.Active && u.Roles.Any(r => r.Role == role))
            .Select(u => u.Id).ToListAsync(ct);

    private async Task<User> GetUserAsync(Guid id, CancellationToken ct) =>
        await db.Set<User>().FirstOrDefaultAsync(u => u.Id == id, ct) ?? throw new NotFoundException(IdentityErrors.UserNotFound);

    private static List<string> ValidateRoles(IReadOnlyList<string>? roles)
    {
        var list = (roles ?? []).Distinct().ToList();
        if (list.Count == 0 || list.Any(r => !Roles.IsValid(r))) throw new ValidationException(IdentityErrors.RoleInvalid);
        return list;
    }

    private static UserSummary ToSummary(User u) => new(u.Id, u.UserName, u.DisplayName, u.Roles.Select(r => r.Role).ToList(), u.Status.ToString());

    private static UserDto ToDto(User u) => new(u.Id, u.UserName, u.DisplayName, u.Roles.Select(r => r.Role).OrderBy(r => r).ToList(),
        u.Status.ToString(), u.PreferredLanguage, u.LastLoginAt, u.CreatedAt);
}

public sealed record RolePermissionsDto(string Role, IReadOnlyList<string> Permissions);

/// <summary>Role → permission map stored in the database (editable by Admin), cached for one minute.</summary>
public sealed class PermissionService(IServiceScopeFactory scopeFactory, IMemoryCache cache) : IPermissionResolver, IReplicatedChangeObserver
{
    /// <summary>Role permissions changed on the other server (Local / Cloud) take effect immediately here.</summary>
    public void OnReplicatedChanges(IReadOnlySet<string> entityTypes)
    {
        if (entityTypes.Contains(nameof(RolePermission))) InvalidateCache();
    }

    private const string CacheKey = "role-permissions";

    public async Task<IReadOnlySet<string>> GetPermissionsAsync(IReadOnlyCollection<string> roles, CancellationToken ct)
    {
        var map = await GetMapAsync(ct);
        var result = new HashSet<string>();
        foreach (var role in roles)
            if (map.TryGetValue(role, out var perms)) result.UnionWith(perms);
        return result;
    }

    public void InvalidateCache() => cache.Remove(CacheKey);

    public async Task<IReadOnlyList<RolePermissionsDto>> ListAsync(CancellationToken ct)
    {
        var map = await GetMapAsync(ct);
        return Roles.All.Select(r => new RolePermissionsDto(r, map.TryGetValue(r, out var p) ? p.OrderBy(x => x).ToList() : [])).ToList();
    }

    public async Task SetRolePermissionsAsync(string role, IReadOnlyList<string> permissions, string reason, CancellationToken ct)
    {
        if (!Roles.IsValid(role)) throw new ValidationException(IdentityErrors.RoleInvalid);
        reason = Guard.Reason(reason);
        if (permissions.Any(p => !Permissions.All.Contains(p))) throw new ValidationException(IdentityErrors.PermissionInvalid);
        using var scope = scopeFactory.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AmosDbContext>();
        var audit = scope.ServiceProvider.GetRequiredService<IAuditLogger>();
        var existing = await db.Set<RolePermission>().Where(x => x.Role == role).ToListAsync(ct);
        var old = existing.Select(x => x.Permission).OrderBy(x => x).ToList();
        db.Set<RolePermission>().RemoveRange(existing.Where(e => !permissions.Contains(e.Permission)));
        foreach (var p in permissions.Distinct().Where(p => existing.All(e => e.Permission != p)))
            db.Set<RolePermission>().Add(new RolePermission { Role = role, Permission = p });
        audit.Log(AuditActions.RolePermissionsChanged, "Role", role, old, permissions.OrderBy(x => x), reason);
        await db.SaveChangesAsync(ct);
        InvalidateCache();
    }

    private async Task<Dictionary<string, HashSet<string>>> GetMapAsync(CancellationToken ct)
    {
        if (cache.TryGetValue(CacheKey, out Dictionary<string, HashSet<string>>? map) && map is not null) return map;
        using var scope = scopeFactory.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AmosDbContext>();
        var rows = await db.Set<RolePermission>().AsNoTracking().ToListAsync(ct);
        map = rows.GroupBy(r => r.Role).ToDictionary(g => g.Key, g => g.Select(x => x.Permission).ToHashSet());
        cache.Set(CacheKey, map, TimeSpan.FromMinutes(1));
        return map;
    }
}
