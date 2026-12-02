using System.Reflection;
using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Domain;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Realtime;
using Amos.BuildingBlocks.Time;
using Microsoft.EntityFrameworkCore;

namespace Amos.BuildingBlocks.Persistence;

/// <summary>Assemblies whose <see cref="IEntityTypeConfiguration{TEntity}"/> types form the model.</summary>
public sealed class ModelAssemblies(IEnumerable<Assembly> assemblies)
{
    public IReadOnlyList<Assembly> Assemblies { get; } = assemblies.Distinct().ToList();
}

/// <summary>
/// Single database context shared by all modules (ADR-003). Each module contributes its own
/// entity configurations and SQL schema. Modules access their tables via <see cref="DbContext.Set{TEntity}()"/>.
/// </summary>
public class AmosDbContext(DbContextOptions<AmosDbContext> options, ModelAssemblies modelAssemblies, IClock clock)
    : DbContext(options)
{
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();
    public DbSet<OutboxMessage> OutboxMessages => Set<OutboxMessage>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(AmosDbContext).Assembly);
        foreach (var assembly in modelAssemblies.Assemblies)
            modelBuilder.ApplyConfigurationsFromAssembly(assembly);

        foreach (var entityType in modelBuilder.Model.GetEntityTypes())
        {
            if (typeof(IVersioned).IsAssignableFrom(entityType.ClrType))
                modelBuilder.Entity(entityType.ClrType).Property(nameof(IVersioned.RowVersion)).IsRowVersion();

            foreach (var property in entityType.GetProperties())
            {
                if (property.ClrType == typeof(DateTime) || property.ClrType == typeof(DateTime?))
                    property.SetColumnType("datetime2(3)");
                if (property.ClrType == typeof(decimal) || property.ClrType == typeof(decimal?))
                {
                    property.SetPrecision(18);
                    property.SetScale(4);
                }
            }
        }
    }

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Properties<string>().HaveMaxLength(256);
        configurationBuilder.Properties<Enum>().HaveConversion<string>().HaveMaxLength(64);
    }

    public override async Task<int> SaveChangesAsync(CancellationToken cancellationToken = default)
    {
        var now = clock.UtcNow;
        foreach (var entry in ChangeTracker.Entries<IAuditable>())
        {
            if (entry.State == EntityState.Added)
            {
                entry.Entity.CreatedAt = now;
                entry.Entity.UpdatedAt = now;
            }
            else if (entry.State == EntityState.Modified)
            {
                entry.Entity.UpdatedAt = now;
            }
        }

        try
        {
            return await base.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateConcurrencyException ex)
        {
            throw new ConflictException(ErrorCodes.ConcurrencyConflict, new Dictionary<string, object?>
            {
                ["entity"] = ex.Entries.FirstOrDefault()?.Metadata.ClrType.Name,
            });
        }
    }
}

public static class DbExceptionExtensions
{
    /// <summary>True when SQL Server rejected the write because of a unique index/constraint (2601/2627).</summary>
    public static bool IsUniqueViolation(this DbUpdateException ex) =>
        ex.InnerException is Microsoft.Data.SqlClient.SqlException sql && (sql.Number == 2601 || sql.Number == 2627);

    public static bool IsUniqueViolation(this DbUpdateException ex, string indexName) =>
        ex.IsUniqueViolation() && ex.InnerException!.Message.Contains(indexName, StringComparison.OrdinalIgnoreCase);
}
