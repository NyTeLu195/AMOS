using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Security;
using Amos.Modules.Identity.Domain;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Amos.Modules.Identity.Application;

public sealed class BootstrapOptions
{
    public const string Section = "Bootstrap";
    /// <summary>Initial Admin, created only when the database has no user. Supplied via secret configuration.</summary>
    public string? AdminUserName { get; set; }
    public string? AdminPassword { get; set; }
}

/// <summary>
/// Idempotent seeding: default role permissions for roles that have none, default device policy,
/// and a bootstrap Admin when no user exists. Never overwrites Admin-edited data.
/// </summary>
public sealed class IdentitySeeder(AmosDbContext db, IPasswordHasher<User> hasher, IOptions<BootstrapOptions> bootstrap,
    IPermissionResolver permissions, ILogger<IdentitySeeder> logger) : IDataSeeder
{
    public int Order => 0;

    public async Task SeedAsync(CancellationToken ct)
    {
        var rolesWithPermissions = await db.Set<RolePermission>().Select(r => r.Role).Distinct().ToListAsync(ct);
        foreach (var (role, perms) in Permissions.DefaultRolePermissions)
        {
            if (rolesWithPermissions.Contains(role)) continue;
            foreach (var p in perms) db.Set<RolePermission>().Add(new RolePermission { Role = role, Permission = p });
        }

        var policies = await db.Set<DevicePolicy>().Select(p => p.Role).ToListAsync(ct);
        foreach (var role in Roles.All.Where(r => !policies.Contains(r)))
            db.Set<DevicePolicy>().Add(new DevicePolicy { Role = role, RequireRegisteredDevice = role == Roles.Team });

        if (!await db.Set<User>().AnyAsync(ct))
        {
            var options = bootstrap.Value;
            if (!string.IsNullOrWhiteSpace(options.AdminUserName) && !string.IsNullOrWhiteSpace(options.AdminPassword))
            {
                PasswordRules.Validate(options.AdminPassword);
                var admin = new User(options.AdminUserName.Trim(), "Administrator", Languages.Vietnamese);
                admin.PasswordHash = hasher.HashPassword(admin, options.AdminPassword);
                admin.SetRoles([Roles.Admin]);
                db.Set<User>().Add(admin);
                logger.LogInformation("Bootstrap Admin account {UserName} created", admin.UserName);
            }
            else
            {
                logger.LogWarning("No user exists and Bootstrap:AdminUserName/AdminPassword are not configured");
            }
        }

        await db.SaveChangesAsync(ct);
        permissions.InvalidateCache();
    }
}
