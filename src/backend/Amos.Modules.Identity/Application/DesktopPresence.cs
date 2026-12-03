using System.Collections.Concurrent;

namespace Amos.Modules.Identity.Application;

/// <summary>
/// When each strategy-room app last polled its assignment (ADR-047). The open app polls every few seconds even while no
/// team is assigned (no session yet), so this is how the referee desk knows the app is running. Memory only: a server
/// restart forgets it until the next poll.
/// </summary>
public sealed class DesktopPresence
{
    /// <summary>The app counts as open while it polled within this window (it polls every 3 s).</summary>
    public static readonly TimeSpan Window = TimeSpan.FromSeconds(15);

    private readonly ConcurrentDictionary<Guid, DateTime> _seen = new();

    public void Seen(Guid deviceId, DateTime at) => _seen[deviceId] = at;

    public DateTime? LastSeen(Guid deviceId) => _seen.TryGetValue(deviceId, out var at) ? at : null;

    public bool IsOpen(Guid deviceId, DateTime now) => LastSeen(deviceId) is { } at && now - at <= Window;
}
