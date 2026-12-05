using System.Media;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Amos.TeamDesktop;

/// <summary>
/// The team workspace of the AMOS server in WebView2 (page <c>/desktop</c>). When the page reports that the team must act
/// (confirmation, override answer, mandatory notice) the window comes up with a reminder banner; the team can still
/// minimize or hide it. With the server policy "enforce", once the reminder period is over the machine locks: full screen,
/// on top of every window, escape keys blocked, until the team is done (or the referee desk / PIN releases it). Closing
/// the window only hides it (the app keeps running in the tray). While the team confirms / answers a referee proposal the
/// whole screen is recorded on this machine (<see cref="RecordingManager"/>, ADR-050).
/// </summary>
internal sealed class MainForm : Form
{
    private static readonly string BrowserArgs =
        // Keep the page live while the window is hidden / minimized: assignment polling and realtime must not be throttled.
        "--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows";

    private readonly AppSettings _settings;
    /// <summary>Background of the AMOS pages: shown instead of black while WebView2 has not painted yet.</summary>
    private static readonly Color PageBackground = Color.FromArgb(244, 246, 251);

    private readonly WebView2 _web = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = PageBackground };
    private static readonly Color LockColor = Color.FromArgb(198, 47, 59);
    private static readonly Color RemindColor = Color.FromArgb(245, 180, 0);
    /// <summary>While reminding with the window minimized / hidden: taskbar flash + tray balloon this often.</summary>
    private static readonly TimeSpan NudgeEvery = TimeSpan.FromSeconds(30);

    // Two lines: Vietnamese, then English (teams from other countries use the same machines).
    private readonly Panel _banner = new() { Dock = DockStyle.Top, Height = 58, Visible = false, BackColor = LockColor };
    private readonly Label _bannerText = new()
    {
        Dock = DockStyle.Fill, ForeColor = Color.White, TextAlign = ContentAlignment.MiddleCenter,
        Font = new Font("Segoe UI", 11.5f, FontStyle.Bold),
    };
    private readonly System.Windows.Forms.Timer _focusTimer = new() { Interval = 400 };
    private readonly System.Windows.Forms.Timer _tick = new() { Interval = 1000 };
    private readonly KeyboardLock _keys = new();
    private readonly List<Form> _shields = [];
    private readonly Queue<string> _commandIds = new();
    private readonly RecordingManager _recording;

    private bool _ready;
    private bool _exiting;
    private bool _attention;
    private string[] _reasons = [];
    /// <summary>Start of the pending tasks (UTC; the page's value, else when the app first heard of them).</summary>
    private DateTime _since;
    private DateTime? _deadline;
    /// <summary>Identifies the pending tasks: a new task (other reasons / start) reminds and may lock again.</summary>
    private string _taskKey = "";
    /// <summary>Task released by the referee desk: it no longer locks the machine.</summary>
    private string? _releasedTask;
    private bool _locked;
    private DateTime _releasedUntil = DateTime.MinValue;
    private DateTime _lastNudge = DateTime.MinValue;
    /// <summary>Window before the tasks brought it up (restored when they are done).</summary>
    private (bool Visible, FormWindowState State)? _beforeTask;
    /// <summary>Window bounds before the lock (full screen).</summary>
    private Rectangle _beforeLockBounds;
    private string? _reportedWindow;

    /// <summary>Team / machine reported by the page (tray tooltip).</summary>
    public event Action<string?, string?>? StateChanged;
    /// <summary>Ctrl+Shift+F12 while locked: the tray asks for the referee PIN.</summary>
    public event Action? EmergencyRequested;
    /// <summary>Reminder while the window is minimized / hidden (tray balloon text).</summary>
    public event Action<string>? Nudge;

    public bool IsLocked => _locked;

    public MainForm(AppSettings settings)
    {
        _settings = settings;
        _recording = new RecordingManager(settings);
        Text = "AMOS Team Desktop";
        Icon = AppIcon.Create();
        StartPosition = FormStartPosition.CenterScreen;
        Size = new Size(1280, 800);
        MinimumSize = new Size(900, 600);
        BackColor = PageBackground;
        _banner.Controls.Add(_bannerText);
        Controls.Add(_web);
        Controls.Add(_banner);
        _focusTimer.Tick += (_, _) => KeepInFront();
        _tick.Tick += (_, _) => Evaluate();
        _tick.Start();
        _keys.EmergencyRequested += () => BeginInvoke(() => EmergencyRequested?.Invoke());
    }

    // ------------------------------------------------------------------ WebView2

    public async Task InitializeAsync()
    {
        var dataFolder = Path.Combine(AppSettings.Folder, "WebView2");
        var env = await CoreWebView2Environment.CreateAsync(null, dataFolder, new CoreWebView2EnvironmentOptions(BrowserArgs));
        await _web.EnsureCoreWebView2Async(env);
        Log.Write($"WebView2 ready (runtime {env.BrowserVersionString})");
        var core = _web.CoreWebView2;
        var s = core.Settings;
        s.UserAgent += " AmosTeamDesktop/1.0";
        s.AreDevToolsEnabled = false;
        s.AreDefaultContextMenusEnabled = false;
        s.IsStatusBarEnabled = false;
        s.IsPasswordAutosaveEnabled = false;
        s.IsGeneralAutofillEnabled = false;
        core.WebMessageReceived += OnWebMessage;
        core.NavigationStarting += (_, e) =>
        {
            // Only the AMOS server (and the local offline page): no other site inside the app.
            if (!IsServer(e.Uri) && !e.Uri.StartsWith("data:", StringComparison.OrdinalIgnoreCase) && e.Uri != "about:blank") e.Cancel = true;
            if (!e.Uri.StartsWith("data:", StringComparison.OrdinalIgnoreCase)) Log.Write($"Navigate {e.Uri}{(e.Cancel ? " (blocked)" : "")}");
        };
        core.NewWindowRequested += (_, e) => e.Handled = true;
        core.NavigationCompleted += (_, e) =>
        {
            if (e.IsSuccess) return;
            Log.Write($"Navigation failed: {e.WebErrorStatus} (HTTP {e.HttpStatusCode})");
            if (e.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled) ShowOffline();
        };
        // A crashed or hung page / renderer leaves a black or frozen view: load the page again.
        core.ProcessFailed += (_, e) =>
        {
            Log.Write($"WebView2 process failed: {e.ProcessFailedKind} ({e.Reason}, exit {e.ExitCode})");
            if (e.ProcessFailedKind is CoreWebView2ProcessFailedKind.RenderProcessExited
                or CoreWebView2ProcessFailedKind.RenderProcessUnresponsive
                or CoreWebView2ProcessFailedKind.FrameRenderProcessExited)
                BeginInvoke(Reload);
        };
        _ready = true;
        Reload();
    }

    /// <summary>(Re)opens <c>/desktop</c> on the configured server.</summary>
    public void Reload()
    {
        if (!_ready) return;
        ApplyAttention(false, [], null, null, null);
        var server = _settings.ServerUri;
        if (server is null)
        {
            ShowMessage("Chưa cấu hình máy chủ", "Mở Cài đặt (biểu tượng AMOS ở khay hệ thống) để nhập địa chỉ máy chủ AMOS.");
            return;
        }
        _web.CoreWebView2.Navigate(new Uri(server, "desktop").ToString());
    }

    private bool IsServer(string? uri) =>
        uri is not null && _settings.ServerUri is { } server && Uri.TryCreate(uri, UriKind.Absolute, out var u) &&
        string.Equals(u.GetLeftPart(UriPartial.Authority), server.GetLeftPart(UriPartial.Authority), StringComparison.OrdinalIgnoreCase);

    private void ShowOffline()
    {
        var target = _settings.ServerUri is { } s ? new Uri(s, "desktop").ToString() : "";
        ShowMessage("Không kết nối được máy chủ AMOS", $"{_settings.ServerUri} – tự thử lại sau 5 giây.",
            target.Length > 0 ? $"setTimeout(function(){{location.href={JsonSerializer.Serialize(target)};}},5000);" : "");
    }

    private void ShowMessage(string title, string text, string script = "")
    {
        static string H(string v) => System.Net.WebUtility.HtmlEncode(v);
        var html = $$"""
            <!doctype html><html><head><meta charset="utf-8"><style>
            body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;font-family:'Segoe UI',sans-serif;background:#f4f6fb;color:#1c2333}
            .c{max-width:560px;padding:32px;border-radius:16px;background:#fff;box-shadow:0 10px 30px rgba(0,0,0,.08);text-align:center}
            h1{font-size:24px;margin:0 0 8px}p{color:#5b6475;margin:0}.m{font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#8a93a5;margin-bottom:12px}
            </style></head><body><div class="c"><div class="m">{{H(_settings.MachineName)}}</div><h1>{{H(title)}}</h1><p>{{H(text)}}</p></div>
            <script>{{script}}</script></body></html>
            """;
        _web.CoreWebView2.NavigateToString(html);
    }

    private void OnWebMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!IsServer(e.Source)) return;
        JsonElement msg;
        try
        {
            msg = JsonDocument.Parse(e.WebMessageAsJson).RootElement;
        }
        catch (JsonException)
        {
            return;
        }
        var type = msg.TryGetProperty("type", out var t) ? t.GetString() : null;
        switch (type)
        {
            case "credential.request":
                var secret = _settings.GetSecret();
                var reply = _settings.IsRegistered && secret is not null
                    ? (object)new { type = "credential", deviceId = _settings.DeviceId, deviceSecret = secret, machineName = _settings.MachineName }
                    : new { type = "credential", machineName = _settings.MachineName };
                _web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(reply));
                break;
            case "attention":
                var required = msg.TryGetProperty("required", out var r) && r.ValueKind == JsonValueKind.True;
                var reasons = msg.TryGetProperty("reasons", out var rs) && rs.ValueKind == JsonValueKind.Array
                    ? rs.EnumerateArray().Select(x => x.GetString() ?? "").Where(x => x.Length > 0).ToArray()
                    : [];
                var since = EpochMs(msg, "since");
                var deadline = EpochMs(msg, "deadline");
                var context = msg.TryGetProperty("context", out var cx) && cx.ValueKind == JsonValueKind.Object
                    ? new RecordingContext(Str(cx, "tournament"), Str(cx, "matchCode"),
                        cx.TryGetProperty("gameNumber", out var gn) && gn.TryGetInt32(out var gameNumber) ? gameNumber : null, Str(cx, "team"))
                    : null;
                Log.Write(required ? $"Attention required: {string.Join(",", reasons)} (since {since:HH:mm:ss}, deadline {deadline:HH:mm:ss})" : "Attention cleared");
                ApplyAttention(required, reasons, since, deadline, context);
                break;
            case "policy":
                var enforce = !msg.TryGetProperty("enforceLock", out var en) || en.ValueKind != JsonValueKind.False;
                var after = msg.TryGetProperty("lockAfterSeconds", out var la) && la.TryGetInt32(out var sec) ? Math.Clamp(sec, 0, 3600) : 60;
                var record = !msg.TryGetProperty("recordScreen", out var rsc) || rsc.ValueKind != JsonValueKind.False;
                if (enforce != _settings.EnforceLock || after != _settings.LockAfterSeconds || record != _settings.RecordScreen)
                {
                    Log.Write($"Policy: enforce {enforce}, lock after {after}s, record screen {record}");
                    _settings.EnforceLock = enforce;
                    _settings.LockAfterSeconds = after;
                    _settings.RecordScreen = record;
                    _recording.Update(_attention, _reasons, null);
                    try
                    {
                        _settings.Save();
                    }
                    catch (Exception ex)
                    {
                        Log.Error("Save policy", ex);
                    }
                    Evaluate();
                }
                break;
            case "command":
                var id = msg.TryGetProperty("id", out var ci) ? ci.GetString() : null;
                var action = msg.TryGetProperty("action", out var ca) ? ca.GetString() : null;
                if (id is null || _commandIds.Contains(id)) break;
                _commandIds.Enqueue(id);
                while (_commandIds.Count > 32) _commandIds.Dequeue();
                Log.Write($"Command from the referee desk: {action}");
                RunCommand(action);
                break;
            case "window.request":
                _reportedWindow = null;
                ReportWindow();
                break;
            case "state":
                var team = msg.TryGetProperty("team", out var tm) && tm.ValueKind == JsonValueKind.String ? tm.GetString() : null;
                var machine = msg.TryGetProperty("machine", out var mc) && mc.ValueKind == JsonValueKind.String ? mc.GetString() : null;
                Log.Write($"State: machine={machine ?? "-"} team={team ?? "-"}");
                Text = team is null ? $"AMOS – {machine ?? _settings.MachineName}" : $"AMOS – {machine ?? _settings.MachineName} – {team}";
                StateChanged?.Invoke(team, machine);
                break;
        }
    }

    // ------------------------------------------------------------------ reminder and lock

    private static string? Str(JsonElement e, string name) =>
        e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(v.GetString()) ? v.GetString() : null;

    private static DateTime? EpochMs(JsonElement msg, string name) =>
        msg.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt64(out var ms) && ms > 0
            ? DateTimeOffset.FromUnixTimeMilliseconds(ms).UtcDateTime
            : null;

    private void ApplyAttention(bool required, string[] reasons, DateTime? since, DateTime? deadline, RecordingContext? context)
    {
        _recording.Update(required, reasons, context);
        if (!required)
        {
            var had = _attention;
            _attention = false;
            _reasons = [];
            _taskKey = "";
            _releasedTask = null;
            _deadline = null;
            Evaluate();
            if (had) RestoreAfterTask();
            return;
        }
        var key = $"{string.Join(",", reasons)}|{since?.Ticks}";
        var isNew = !_attention || key != _taskKey;
        _attention = true;
        _reasons = reasons;
        _deadline = deadline;
        if (isNew)
        {
            _taskKey = key;
            _since = since ?? DateTime.UtcNow;
            _beforeTask ??= (Visible, WindowState);
            if (!_locked) BringUp();
        }
        Evaluate();
    }

    /// <summary>Window up in front (from the tray or minimized), not full screen: the team can still minimize it.</summary>
    private void BringUp()
    {
        Log.Write($"Reminder: window up (visible {Visible}, state {WindowState})");
        if (!Visible) Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        NativeMethods.ForceForeground(Handle);
        Activate();
        _lastNudge = DateTime.UtcNow;
        SystemSounds.Exclamation.Play();
    }

    /// <summary>Tasks done: back to what the team had (tray / minimized) when the reminder brought the window up.</summary>
    private void RestoreAfterTask()
    {
        if (_beforeTask is not { } before) return;
        _beforeTask = null;
        if (!before.Visible) Hide();
        else if (before.State == FormWindowState.Minimized) WindowState = FormWindowState.Minimized;
        ReportWindow();
    }

    /// <summary>Referee PIN accepted: the machine is free for a while even if the team still has to act.</summary>
    public void ReleaseFor(TimeSpan duration)
    {
        _releasedUntil = DateTime.UtcNow + duration;
        Evaluate();
    }

    /// <summary>Referee desk command: <c>release</c> = the current tasks stop locking; <c>hide</c> = also hide the window.</summary>
    private void RunCommand(string? action)
    {
        if (action is not ("release" or "hide")) return;
        if (_attention) _releasedTask = _taskKey;
        Evaluate();
        if (action == "hide")
        {
            _beforeTask = null;
            Hide();
            ReportWindow();
        }
    }

    /// <summary>When the pending tasks lock the machine; null when they never do (policy off, released by the desk).</summary>
    private DateTime? LockAt =>
        _attention && _settings.EnforceLock && _releasedTask != _taskKey
            ? Max(_since + TimeSpan.FromSeconds(_settings.LockAfterSeconds), _releasedUntil)
            : null;

    private static DateTime Max(DateTime a, DateTime b) => a > b ? a : b;

    /// <summary>Every second and on every change: lock / unlock, banner, reminders, window state for the referee desk.</summary>
    private void Evaluate()
    {
        if (_exiting) return;
        _recording.Tick();
        var now = DateTime.UtcNow;
        if (LockAt is { } at && now >= at) Lock();
        else Unlock();

        if (_attention)
        {
            var text = BannerText(now);
            if (_recording.IsRecording)
            {
                // The team sees that its screen is being recorded.
                var lines = text.Split('\n');
                text = $"● Đang ghi màn hình · {lines[0]}\n● Screen recording · {lines[^1]}";
            }
            _bannerText.Text = text;
            _banner.BackColor = _locked ? LockColor : RemindColor;
            _bannerText.ForeColor = _locked ? Color.White : Color.FromArgb(28, 35, 51);
            _banner.Visible = true;
            var away = !Visible || WindowState == FormWindowState.Minimized;
            if (!_locked && away && now - _lastNudge >= NudgeEvery)
            {
                _lastNudge = now;
                if (Visible) NativeMethods.Flash(Handle);
                Nudge?.Invoke(BannerText(now));
            }
        }
        else
        {
            _banner.Visible = false;
        }
        ReportWindow();
    }

    private void Lock()
    {
        if (_locked) return;
        _locked = true;
        Log.Write("Lock");
        if (!Visible) Show();
        if (WindowState != FormWindowState.Normal) WindowState = FormWindowState.Normal;
        _beforeLockBounds = Bounds;
        FormBorderStyle = FormBorderStyle.None;
        Bounds = Screen.PrimaryScreen?.Bounds ?? Bounds;
        TopMost = true;
        // Bringing the window to the front must not depend on the steps that can fail (a failed keyboard hook once
        // skipped it: the lock then stayed behind a full-screen video until the team clicked the taskbar button).
        _focusTimer.Start();
        TryLockStep("cover other screens", CoverOtherScreens);
        TryLockStep("keyboard lock", _keys.Enable);
        TryLockStep("foreground", () => NativeMethods.ForceForeground(Handle));
        Activate();
        SystemSounds.Exclamation.Play();
        Log.Write($"Locked: keyboard {(_keys.Active ? "on" : "OFF")}, in front {NativeMethods.ForegroundIsOurs()}");
    }

    private static void TryLockStep(string what, Action step)
    {
        try
        {
            step();
        }
        catch (Exception e)
        {
            Log.Error("Lock " + what, e);
        }
    }

    private void Unlock()
    {
        if (!_locked) return;
        _locked = false;
        Log.Write("Unlock");
        _focusTimer.Stop();
        _keys.Disable();
        foreach (var s in _shields) s.Close();
        _shields.Clear();
        TopMost = false;
        FormBorderStyle = FormBorderStyle.Sizable;
        Bounds = _beforeLockBounds;
    }

    /// <summary>Tells the page the window state (sent with the assignment poll, shown on the referee desk).</summary>
    private void ReportWindow()
    {
        if (!_ready || _web.CoreWebView2 is null) return;
        var state = _locked ? "locked"
            : !Visible ? "hidden"
            : WindowState == FormWindowState.Minimized ? "minimized"
            : _attention ? "reminding"
            : "shown";
        if (state == _reportedWindow) return;
        _reportedWindow = state;
        try
        {
            _web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new { type = "window", state }));
        }
        catch (Exception e) when (e is InvalidOperationException or System.Runtime.InteropServices.COMException)
        {
            _reportedWindow = null; // page not ready: sent again on the next tick
        }
    }

    /// <summary>Banner / tray text: a Vietnamese line, then the same in English.</summary>
    private string BannerText(DateTime now) => BannerLine(now, english: false) + "\n" + BannerLine(now, english: true);

    private string BannerLine(DateTime now, bool english)
    {
        var parts = _reasons.Select(r => (r, english) switch
        {
            ("confirmation", false) => "xác nhận bên sân và đội hình",
            ("confirmation", true) => "confirm side and lineup",
            ("override", false) => "trả lời đề xuất của trọng tài",
            ("override", true) => "answer the referee's proposal",
            ("notice", false) => "xác nhận đã đọc thông báo",
            ("notice", true) => "acknowledge the notice",
            _ => r,
        });
        var what = string.Join(", ", parts);
        var head = english
            ? (string.IsNullOrEmpty(what) ? "Your team has something to do" : $"Your team must {what}")
            : (string.IsNullOrEmpty(what) ? "Đội cần thao tác" : $"Đội cần {what}");
        if (_locked) head += english ? " to use this computer again" : " để dùng lại máy";
        var text = new List<string> { head };
        if (_deadline is { } d && d > now) text.Add(english ? $"{Clock(d - now)} left" : $"còn {Clock(d - now)}");
        if (!_locked && LockAt is { } at && at > now)
            text.Add(english ? $"computer locks in {Clock(at - now)}" : $"máy khóa sau {Clock(at - now)}");
        return string.Join(" · ", text);
    }

    private static string Clock(TimeSpan t) => t.TotalHours >= 1 ? t.ToString(@"h\:mm\:ss") : t.ToString(@"mm\:ss");

    private void KeepInFront()
    {
        if (!_locked) return;
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        if (!NativeMethods.ForegroundIsOurs()) NativeMethods.ForceForeground(Handle);
    }

    /// <summary>Other monitors get a dark cover so the team cannot keep working there.</summary>
    private void CoverOtherScreens()
    {
        foreach (var screen in Screen.AllScreens.Where(s => !s.Primary))
        {
            var shield = new Form
            {
                FormBorderStyle = FormBorderStyle.None, StartPosition = FormStartPosition.Manual, Bounds = screen.Bounds, TopMost = true,
                ShowInTaskbar = false, BackColor = Color.FromArgb(20, 24, 33),
            };
            shield.Controls.Add(new Label
            {
                Dock = DockStyle.Fill, ForeColor = Color.White, TextAlign = ContentAlignment.MiddleCenter,
                Font = new Font("Segoe UI", 20f, FontStyle.Bold), Text = "Đội cần thao tác trên màn hình chính\nYour team must act on the main screen",
            });
            shield.Show();
            _shields.Add(shield);
        }
    }

    // ------------------------------------------------------------------ window lifetime

    public void ShowFromTray()
    {
        Log.Write($"Show window (visible {Visible}, state {WindowState})");
        if (!Visible) Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        NativeMethods.ForceForeground(Handle);
        Activate();
    }

    public void ExitApp()
    {
        _exiting = true;
        _tick.Stop();
        Unlock();
        Close();
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        // Only Exit (PIN), Windows shutdown or Task Manager end the app; any other close (X, Alt+F4, taskbar, WM_CLOSE)
        // only hides the window, so the app keeps watching for confirmations.
        if (!_exiting && e.CloseReason is not (CloseReason.WindowsShutDown or CloseReason.TaskManagerClosing))
        {
            e.Cancel = true;
            if (!_locked)
            {
                Hide(); // Locked: nothing happens until the team has acted.
                ReportWindow();
            }
            return;
        }
        _keys.Dispose();
        _recording.Shutdown();
        base.OnFormClosing(e);
    }

    protected override void OnResize(EventArgs e)
    {
        base.OnResize(e);
        if (_locked && WindowState == FormWindowState.Minimized) BeginInvoke(KeepInFront);
    }
}
