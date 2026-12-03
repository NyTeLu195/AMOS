using System.Collections.Concurrent;

namespace Amos.Modules.Identity.Application;

/// <summary>Window of a strategy-room app as the app reports it: locked, reminding the team, shown, minimized or hidden.</summary>
public static class DesktopWindowStates
{
    public const string Locked = "locked";
    public const string Reminding = "reminding";
    public const string Shown = "shown";
    public const string Minimized = "minimized";
    public const string Hidden = "hidden";

    public static readonly IReadOnlySet<string> All = new HashSet<string> { Locked, Reminding, Shown, Minimized, Hidden };
}

/// <summary>Remote commands of the referee desk to a strategy-room app.</summary>
public static class DesktopCommands
{
    /// <summary>Unlock: the current task stops locking the machine (the app keeps reminding the team).</summary>
    public const string Release = "release";
    /// <summary>Unlock and hide the window to the notification area.</summary>
    public const string Hide = "hide";

    public static readonly IReadOnlySet<string> All = new HashSet<string> { Release, Hide };
}

/// <summary>A command waiting for the app (also pushed in realtime to the team session on the machine).</summary>
public sealed record DesktopCommandDto(Guid Id, string Action, DateTime IssuedAt);

/// <summary>
/// When each strategy-room app last polled its assignment (ADR-047), the window state it reported, and the last command
/// of the referee desk. The open app polls every few seconds even while no team is assigned (no session yet), so this
/// is how the referee desk knows the app is running. Memory only: a server restart forgets it until the next poll.
/// </summary>
public sealed class DesktopPresence
{
    /// <summary>The app counts as open while it polled within this window (it polls every 3 s).</summary>
    public static readonly TimeSpan Window = TimeSpan.FromSeconds(15);

    /// <summary>How long a command is handed out by the poll (the app ignores a command id it already ran).</summary>
    public static readonly TimeSpan CommandLifetime = TimeSpan.FromSeconds(30);

    private readonly ConcurrentDictionary<Guid, (DateTime At, string? Window)> _seen = new();
    private readonly ConcurrentDictionary<Guid, DesktopCommandDto> _commands = new();

    public void Seen(Guid deviceId, DateTime at, string? window = null) =>
        _seen[deviceId] = (at, window is not null && DesktopWindowStates.All.Contains(window) ? window : null);

    public DateTime? LastSeen(Guid deviceId) => _seen.TryGetValue(deviceId, out var s) ? s.At : null;

    public bool IsOpen(Guid deviceId, DateTime now) => LastSeen(deviceId) is { } at && now - at <= Window;

    /// <summary>Window state reported by the open app; null when the app is closed or did not report it.</summary>
    public string? WindowState(Guid deviceId, DateTime now) =>
        _seen.TryGetValue(deviceId, out var s) && now - s.At <= Window ? s.Window : null;

    public DesktopCommandDto Issue(Guid deviceId, string action, DateTime now) =>
        _commands[deviceId] = new DesktopCommandDto(Guid.NewGuid(), action, now);

    public DesktopCommandDto? PendingCommand(Guid deviceId, DateTime now) =>
        _commands.TryGetValue(deviceId, out var c) && now - c.IssuedAt <= CommandLifetime ? c : null;
}
