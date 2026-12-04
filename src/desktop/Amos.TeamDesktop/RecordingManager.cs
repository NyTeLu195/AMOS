using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Amos.TeamDesktop;

/// <summary>Which match / game / team a recording belongs to (from the page; any part may be missing).</summary>
internal sealed record RecordingContext(string? Tournament, string? MatchCode, int? GameNumber, string? Team);

/// <summary>
/// Description saved next to each video (<c>same name.json</c>): what was recorded, when, and the SHA-256 of the
/// finished file so the viewer can tell when a video was changed afterwards.
/// </summary>
internal sealed class RecordingInfo
{
    public string File { get; set; } = "";
    public DateTime StartedAt { get; set; }
    public DateTime? EndedAt { get; set; }
    public double? DurationSeconds { get; set; }
    public string Machine { get; set; } = "";
    public string? DeviceCode { get; set; }
    public string? Tournament { get; set; }
    public string? MatchCode { get; set; }
    public int? GameNumber { get; set; }
    public string? Team { get; set; }
    public List<string> Reasons { get; set; } = [];
    public int Part { get; set; } = 1;
    public string? Capture { get; set; }
    public int? Width { get; set; }
    public int? Height { get; set; }
    public int? Frames { get; set; }
    public long? Bytes { get; set; }
    public string? Sha256 { get; set; }
    public string? Error { get; set; }

    [JsonIgnore]
    public bool InProgress => EndedAt is null;
}

/// <summary>
/// Screen recording of the team's actions (ADR-050), on the strategy-room machine only (nothing is uploaded):
/// <list type="bullet">
/// <item>Starts when the page reports a confirmation (side / lineup) or a referee proposal to answer — before the
/// team can act. Mandatory notices alone are not recorded.</item>
/// <item>Stops <see cref="Tail"/> after the team is done (the result stays on screen in the video); a new task within
/// that time continues the same file. A file never exceeds <see cref="MaxPart"/>: the recording goes on in a new part.</item>
/// <item>Files in <see cref="Folder"/> (per day); old ones are removed after <c>RecordingRetentionDays</c> days or above
/// <c>RecordingMaxGb</c> GB (oldest first).</item>
/// </list>
/// Used from the UI thread.
/// </summary>
internal sealed class RecordingManager
{
    public static readonly TimeSpan Tail = TimeSpan.FromSeconds(8);
    public static readonly TimeSpan MaxPart = TimeSpan.FromMinutes(15);
    private static readonly JsonSerializerOptions Json = new() { WriteIndented = true, DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull };

    /// <summary>%ProgramData%\AMOS\TeamDesktop\Recordings (not in the team's Windows profile).</summary>
    public static string Folder { get; } = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "AMOS",
        AppSettings.Profile.Length == 0 ? "TeamDesktop" : $"TeamDesktop-{AppSettings.Profile}", "Recordings");

    private readonly AppSettings _settings;
    private ScreenRecorder? _recorder;
    private RecordingInfo? _info;
    private RecordingContext? _context;
    private string[] _reasons = [];
    private DateTime? _stopAt;
    private bool _wanted;
    private readonly List<Task> _finishing = [];

    public RecordingManager(AppSettings settings)
    {
        _settings = settings;
        _ = Task.Run(Cleanup);
    }

    public bool IsRecording => _recorder is not null;

    /// <summary>Reasons that are recorded (the page's attention reasons).</summary>
    public static bool Recorded(IEnumerable<string> reasons) => reasons.Any(r => r is "confirmation" or "override");

    /// <summary>The page's pending tasks changed (or the policy): start, continue or schedule the stop.</summary>
    public void Update(bool required, string[] reasons, RecordingContext? context)
    {
        _wanted = _settings.RecordScreen && required && Recorded(reasons);
        if (context is not null) _context = context;
        if (_wanted)
        {
            _reasons = reasons.Where(r => r is "confirmation" or "override").ToArray();
            _stopAt = null;
            if (_recorder is null) Start(part: 1);
            else if (_info is not null) _info.Reasons = _info.Reasons.Union(_reasons).ToList();
        }
        else if (_recorder is not null && _stopAt is null)
        {
            _stopAt = _settings.RecordScreen ? DateTime.UtcNow + Tail : DateTime.UtcNow;
        }
    }

    /// <summary>Every second: stop after the tail, split long recordings.</summary>
    public void Tick()
    {
        if (_recorder is null) return;
        var now = DateTime.UtcNow;
        if (_stopAt is { } at && now >= at)
        {
            Stop();
            return;
        }
        if (DateTime.Now - _recorder.StartedAt >= MaxPart)
        {
            var part = (_info?.Part ?? 1) + 1;
            Stop();
            if (_wanted) Start(part);
        }
    }

    /// <summary>App exit: finishes the current file (waits a few seconds at most).</summary>
    public void Shutdown()
    {
        Stop();
        try
        {
            Task.WaitAll([.. _finishing], TimeSpan.FromSeconds(8));
        }
        catch
        {
            /* the fragments written so far stay playable */
        }
    }

    private void Start(int part)
    {
        var now = DateTime.Now;
        var c = _context;
        var name = string.Join("_", new[]
        {
            now.ToString("yyyyMMdd-HHmmss"), c?.MatchCode, c?.GameNumber is { } g ? $"G{g}" : null, c?.Team,
            string.Join("-", _reasons), part > 1 ? $"p{part}" : null,
        }.Where(x => !string.IsNullOrWhiteSpace(x)).Select(x => Safe(x!)));
        var path = Path.Combine(Folder, now.ToString("yyyy-MM-dd"), name + ".mp4");
        var label = string.Join(" · ", new[]
        {
            _settings.MachineName, c?.MatchCode, c?.GameNumber is { } n ? $"Ván {n}" : null, c?.Team,
        }.Where(x => !string.IsNullOrWhiteSpace(x)));
        _info = new RecordingInfo
        {
            File = Path.GetFileName(path), StartedAt = now, Machine = _settings.MachineName, DeviceCode = _settings.DeviceCode,
            Tournament = c?.Tournament, MatchCode = c?.MatchCode, GameNumber = c?.GameNumber, Team = c?.Team,
            Reasons = [.. _reasons], Part = part,
        };
        try
        {
            _recorder = ScreenRecorder.Start(path, label);
            SaveInfo(_info, path);
            Log.Write($"Recording started: {_info.File}");
        }
        catch (Exception e)
        {
            Log.Error("Recording start", e);
            _recorder = null;
            _info = null;
        }
        _stopAt = null;
    }

    private void Stop()
    {
        var recorder = _recorder;
        var info = _info;
        _recorder = null;
        _info = null;
        _stopAt = null;
        if (recorder is null || info is null) return;
        var task = Task.Run(async () =>
        {
            var result = await recorder.StopAsync();
            info.EndedAt = DateTime.Now;
            info.DurationSeconds = Math.Round(result.Duration.TotalSeconds, 1);
            info.Capture = result.Capture;
            info.Width = result.Width;
            info.Height = result.Height;
            info.Frames = result.Frames;
            info.Error = result.Error;
            if (File.Exists(result.Path))
            {
                info.Bytes = new FileInfo(result.Path).Length;
                info.Sha256 = await HashAsync(result.Path);
            }
            SaveInfo(info, result.Path);
            Log.Write($"Recording finished: {info.File} ({info.DurationSeconds}s, {info.Bytes} bytes{(info.Error is null ? "" : $", {info.Error}")})");
            Cleanup();
        });
        lock (_finishing)
        {
            _finishing.RemoveAll(t => t.IsCompleted);
            _finishing.Add(task);
        }
    }

    // ------------------------------------------------------------------ files

    public static async Task<string> HashAsync(string path)
    {
        await using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite, 1 << 16, useAsync: true);
        return Convert.ToHexString(await SHA256.HashDataAsync(stream)).ToLowerInvariant();
    }

    private static void SaveInfo(RecordingInfo info, string videoPath)
    {
        try
        {
            File.WriteAllText(Path.ChangeExtension(videoPath, ".json"), JsonSerializer.Serialize(info, Json), Encoding.UTF8);
        }
        catch (Exception e)
        {
            Log.Error("Recording info", e);
        }
    }

    /// <summary>Every video of the folder (newest first), with its description when there is one.</summary>
    public static List<(string Path, RecordingInfo Info)> List()
    {
        var items = new List<(string, RecordingInfo)>();
        if (!Directory.Exists(Folder)) return items;
        foreach (var video in Directory.EnumerateFiles(Folder, "*.mp4", SearchOption.AllDirectories))
        {
            RecordingInfo? info = null;
            var json = Path.ChangeExtension(video, ".json");
            try
            {
                if (File.Exists(json)) info = JsonSerializer.Deserialize<RecordingInfo>(File.ReadAllText(json));
            }
            catch
            {
                /* unreadable description: listed with the file data only */
            }
            var file = new FileInfo(video);
            info ??= new RecordingInfo { File = file.Name, StartedAt = file.CreationTime, EndedAt = file.LastWriteTime };
            info.Bytes ??= file.Length;
            items.Add((video, info));
        }
        return items.OrderByDescending(x => x.Item2.StartedAt).ToList();
    }

    /// <summary>Removes videos older than the retention period, then the oldest ones while the folder is too large.</summary>
    private void Cleanup()
    {
        try
        {
            if (!Directory.Exists(Folder)) return;
            var files = new DirectoryInfo(Folder).EnumerateFiles("*.mp4", SearchOption.AllDirectories).OrderBy(f => f.LastWriteTimeUtc).ToList();
            var current = _recorder?.FilePath;
            var limit = DateTime.UtcNow.AddDays(-Math.Max(1, _settings.RecordingRetentionDays));
            var maxBytes = (long)(Math.Max(1, _settings.RecordingMaxGb) * 1024L * 1024 * 1024);
            var total = files.Sum(f => f.Length);
            foreach (var f in files)
            {
                if (string.Equals(f.FullName, current, StringComparison.OrdinalIgnoreCase)) continue;
                if (f.LastWriteTimeUtc >= limit && total <= maxBytes) break;
                total -= f.Length;
                Delete(f.FullName);
                Delete(Path.ChangeExtension(f.FullName, ".json"));
                Log.Write($"Recording removed (retention): {f.Name}");
            }
            foreach (var dir in Directory.EnumerateDirectories(Folder))
                if (!Directory.EnumerateFileSystemEntries(dir).Any()) Directory.Delete(dir);
        }
        catch (Exception e)
        {
            Log.Error("Recording cleanup", e);
        }
    }

    private static void Delete(string path)
    {
        try
        {
            if (File.Exists(path)) File.Delete(path);
        }
        catch
        {
            /* in use (being played): next cleanup */
        }
    }

    private static string Safe(string value)
    {
        var invalid = Path.GetInvalidFileNameChars();
        var chars = value.Trim().Select(ch => invalid.Contains(ch) || ch == '_' ? '-' : ch).ToArray();
        var s = new string(chars);
        return s.Length > 40 ? s[..40] : s;
    }
}
