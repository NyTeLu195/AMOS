using Amos.Modules.Identity.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Amos.Modules.Identity.Persistence;

internal static class Schema
{
    public const string Name = "iam";
}

internal sealed class UserConfiguration : IEntityTypeConfiguration<User>
{
    public void Configure(EntityTypeBuilder<User> b)
    {
        b.ToTable("Users", Schema.Name);
        b.HasKey(x => x.Id);
        b.Property(x => x.UserName).HasMaxLength(64);
        b.Property(x => x.NormalizedUserName).HasMaxLength(64);
        b.HasIndex(x => x.NormalizedUserName).IsUnique();
        b.Property(x => x.DisplayName).HasMaxLength(128);
        b.Property(x => x.PasswordHash).HasMaxLength(512);
        b.Property(x => x.PreferredLanguage).HasMaxLength(16);
        b.HasMany(x => x.Roles).WithOne().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        b.Navigation(x => x.Roles).UsePropertyAccessMode(PropertyAccessMode.Field).AutoInclude();
    }
}

internal sealed class UserRoleConfiguration : IEntityTypeConfiguration<UserRole>
{
    public void Configure(EntityTypeBuilder<UserRole> b)
    {
        b.ToTable("UserRoles", Schema.Name, t => t.HasCheckConstraint("CK_UserRoles_Role",
            "[Role] IN ('Team','OBS','Referee','RefereeLead','Admin')"));
        b.HasKey(x => new { x.UserId, x.Role });
        b.Property(x => x.Role).HasMaxLength(32);
    }
}

internal sealed class RolePermissionConfiguration : IEntityTypeConfiguration<RolePermission>
{
    public void Configure(EntityTypeBuilder<RolePermission> b)
    {
        b.ToTable("RolePermissions", Schema.Name);
        b.HasKey(x => new { x.Role, x.Permission });
        b.Property(x => x.Role).HasMaxLength(32);
        b.Property(x => x.Permission).HasMaxLength(128);
    }
}

internal sealed class DeviceConfiguration : IEntityTypeConfiguration<Device>
{
    public void Configure(EntityTypeBuilder<Device> b)
    {
        b.ToTable("Devices", Schema.Name);
        b.HasKey(x => x.Id);
        b.Property(x => x.Code).HasMaxLength(64);
        b.HasIndex(x => x.Code).IsUnique();
        b.Property(x => x.Name).HasMaxLength(128);
        b.Property(x => x.SecretHash).HasMaxLength(128);
        b.Property(x => x.AllowedRoles).HasMaxLength(256);
        b.Property(x => x.AssignedRoom).HasMaxLength(128);
        b.Property(x => x.RevokedReason).HasMaxLength(1000);
        b.Ignore(x => x.AllowedRoleList);
        b.HasIndex(x => x.AssignedUserId);
    }
}

internal sealed class DesktopSettingsConfiguration : IEntityTypeConfiguration<DesktopSettings>
{
    public void Configure(EntityTypeBuilder<DesktopSettings> b)
    {
        b.ToTable("DesktopSettings", Schema.Name);
        b.HasKey(x => x.Id);
        b.Property(x => x.Id).ValueGeneratedNever();
        b.Property(x => x.PinHash).HasMaxLength(256);
        // Defaults fill the existing row. Sentinel = the default itself, so an explicit false / 0 is still written on insert.
        b.Property(x => x.EnforceLock).HasDefaultValue(true).HasSentinel(true);
        b.Property(x => x.LockAfterSeconds).HasDefaultValue(DesktopSettings.DefaultLockAfterSeconds).HasSentinel(DesktopSettings.DefaultLockAfterSeconds);
        b.Property(x => x.RecordScreen).HasDefaultValue(true).HasSentinel(true);
    }
}

internal sealed class DevicePolicyConfiguration : IEntityTypeConfiguration<DevicePolicy>
{
    public void Configure(EntityTypeBuilder<DevicePolicy> b)
    {
        b.ToTable("DevicePolicies", Schema.Name);
        b.HasKey(x => x.Role);
        b.Property(x => x.Role).HasMaxLength(32);
    }
}

internal sealed class SessionConfiguration : IEntityTypeConfiguration<Session>
{
    public void Configure(EntityTypeBuilder<Session> b)
    {
        b.ToTable("Sessions", Schema.Name);
        b.HasKey(x => x.Id);
        b.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Device>().WithMany().HasForeignKey(x => x.DeviceId).OnDelete(DeleteBehavior.Restrict);
        b.Property(x => x.IpAddress).HasMaxLength(64);
        b.Property(x => x.UserAgent).HasMaxLength(512);
        b.Property(x => x.RevokedReason).HasMaxLength(1000);
        b.Property(x => x.RefreshTokenHash).HasMaxLength(128);
        b.HasIndex(x => x.RefreshTokenHash).IsUnique();
        b.HasIndex(x => new { x.UserId, x.RevokedAt });
    }
}
