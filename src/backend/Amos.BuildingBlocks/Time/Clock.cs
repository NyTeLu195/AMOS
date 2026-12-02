namespace Amos.BuildingBlocks.Time;

/// <summary>Server clock. The server is the only time authority (§26).</summary>
public interface IClock
{
    DateTime UtcNow { get; }
}

public sealed class SystemClock : IClock
{
    public DateTime UtcNow => DateTime.UtcNow;
}
