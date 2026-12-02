namespace Amos.BuildingBlocks.Domain;

/// <summary>Base type for persisted entities identified by a GUID.</summary>
public abstract class Entity
{
    public Guid Id { get; protected set; } = Guid.NewGuid();
}

/// <summary>Entities with creation/update timestamps maintained by the DbContext.</summary>
public interface IAuditable
{
    DateTime CreatedAt { get; set; }
    DateTime UpdatedAt { get; set; }
}

/// <summary>Entities protected by SQL Server rowversion optimistic concurrency.</summary>
public interface IVersioned
{
    byte[] RowVersion { get; set; }
}

public abstract class AggregateRoot : Entity, IAuditable, IVersioned
{
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
    public byte[] RowVersion { get; set; } = Array.Empty<byte>();
}
