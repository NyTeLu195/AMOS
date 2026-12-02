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

    /// <summary>Shadow alternate key of identity-keyed replicated rows (identity values differ between servers).</summary>
    public const string SyncIdProperty = "SyncId";

    /// <summary>
    /// Set while applying changes received from another server: CreatedAt/UpdatedAt keep the values of the origin
    /// instead of being stamped with the local clock.
    /// </summary>
    public bool PreserveAuditTimestamps { get; set; }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(AmosDbContext).Assembly);
        foreach (var assembly in modelAssemblies.Assemblies)
            modelBuilder.ApplyConfigurationsFromAssembly(assembly);

        foreach (var entityType in modelBuilder.Model.GetEntityTypes())
        {
            if (typeof(IVersioned).IsAssignableFrom(entityType.ClrType))
                modelBuilder.Entity(entityType.ClrType).Property(nameof(IVersioned.RowVersion)).IsRowVersion();

            // Identity-keyed replicated rows get a client-generated GUID used as replication key (§41.2).
            var key = entityType.FindPrimaryKey();
            if (!entityType.IsOwned() && key is { Properties.Count: 1 } && key.Properties[0].ClrType == typeof(long) &&
                key.Properties[0].ValueGenerated == Microsoft.EntityFrameworkCore.Metadata.ValueGenerated.OnAdd &&
                !Attribute.IsDefined(entityType.ClrType, typeof(NotSynchronizedAttribute)))
            {
                var sync = modelBuilder.Entity(entityType.ClrType).Property<Guid>(SyncIdProperty)
                    .HasValueGenerator<Microsoft.EntityFrameworkCore.ValueGeneration.SequentialGuidValueGenerator>();
                if (Database.IsSqlServer()) sync.HasDefaultValueSql("NEWID()");
                modelBuilder.Entity(entityType.ClrType).HasIndex(SyncIdProperty).IsUnique();
            }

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
        foreach (var entry in PreserveAuditTimestamps ? [] : ChangeTracker.Entries<IAuditable>())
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
