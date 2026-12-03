using System.Media;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Amos.TeamDesktop;

/// <summary>
/// The team workspace of the AMOS server in WebView2 (page <c>/desktop</c>). Normal window while nothing is pending;
/// full screen, on top of every window, with the escape keys blocked while the page reports that the team must act
/// (confirmation, override answer, mandatory notice). Closing the window only hides it (the app keeps running in the tray).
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
    private readonly Panel _banner = new() { Dock = DockStyle.Top, Height = 44, Visible = false, BackColor = Color.FromArgb(198, 47, 59) };
    private readonly Label _bannerText = new()
    {
        Dock = DockStyle.Fill, ForeColor = Color.White, TextAlign = ContentAlignment.MiddleCenter,
        Font = new Font("Segoe UI", 12f, FontStyle.Bold),
    };
    private readonly System.Windows.Forms.Timer _focusTimer = new() { Interval = 400 };
    private readonly System.Windows.Forms.Timer _releaseTimer = new() { Interval = 1000 };
    private readonly KeyboardLock _keys = new();
    private readonly List<Form> _shields = [];

    private bool _ready;
    private bool _exiting;
    private bool _attention;
    private string[] _reasons = [];
    private bool _locked;
    private DateTime _releasedUntil = DateTime.MinValue;
    private (bool Visible, FormWindowState State, Rectangle Bounds) _before;

    /// <summary>Team / machine reported by the page (tray tooltip).</summary>
    public event Action<string?, string?>? StateChanged;
    /// <summary>Ctrl+Shift+F12 while locked: the tray asks for the referee PIN.</summary>
    public event Action? EmergencyRequested;

    public bool IsLocked => _locked;

    public MainForm(AppSettings settings)
    {
        _settings = settings;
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
        _releaseTimer.Tick += (_, _) =>
        {
            if (DateTime.UtcNow < _releasedUntil) return;
            _releaseTimer.Stop();
            ApplyLock();
        };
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
        ApplyAttention(false, []);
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
                Log.Write(required ? $"Attention required: {string.Join(",", reasons)}" : "Attention cleared");
                ApplyAttention(required, reasons);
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

    // ------------------------------------------------------------------ forced full screen

    private void ApplyAttention(bool required, string[] reasons)
    {
        _attention = required;
        _reasons = reasons;
        ApplyLock();
    }

    /// <summary>Referee PIN accepted: the machine is free for a while even if the team still has to act.</summary>
    public void ReleaseFor(TimeSpan duration)
    {
        _releasedUntil = DateTime.UtcNow + duration;
        ApplyLock();
        _releaseTimer.Start();
    }

    private void ApplyLock()
    {
        var shouldLock = _attention && DateTime.UtcNow >= _releasedUntil;
        if (shouldLock) Lock();
        else Unlock();
    }

    private void Lock()
    {
        _bannerText.Text = BannerText();
        if (_locked) return;
        _locked = true;
        _before = (Visible, WindowState, WindowState == FormWindowState.Normal ? Bounds : RestoreBounds);
        if (!Visible) Show();
        WindowState = FormWindowState.Normal;
        FormBorderStyle = FormBorderStyle.None;
        Bounds = Screen.PrimaryScreen?.Bounds ?? Bounds;
        TopMost = true;
        _banner.Visible = true;
        CoverOtherScreens();
        _keys.Enable();
        _focusTimer.Start();
        NativeMethods.ForceForeground(Handle);
        Activate();
        SystemSounds.Exclamation.Play();
    }

    private void Unlock()
    {
        if (!_locked) return;
        _locked = false;
        _focusTimer.Stop();
        _keys.Disable();
        foreach (var s in _shields) s.Close();
        _shields.Clear();
        _banner.Visible = false;
        TopMost = false;
        FormBorderStyle = FormBorderStyle.Sizable;
        Bounds = _before.Bounds;
        // Back to what the team was doing: hidden / minimized windows go back to the tray / taskbar.
        if (!_before.Visible) Hide();
        else WindowState = _before.State == FormWindowState.Minimized ? FormWindowState.Minimized : _before.State;
    }

    private string BannerText()
    {
        var parts = _reasons.Select(r => r switch
        {
            "confirmation" => "xác nhận đội hình / bên sân",
            "override" => "trả lời đề xuất điều chỉnh của trọng tài",
            "notice" => "xác nhận thông báo",
            _ => r,
        });
        var what = string.Join(", ", parts);
        return string.IsNullOrEmpty(what) ? "Đội cần thao tác trước khi tiếp tục dùng máy" : $"Đội cần {what} trước khi tiếp tục dùng máy";
    }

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
                Font = new Font("Segoe UI", 20f, FontStyle.Bold), Text = "Đội cần thao tác trên màn hình chính",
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
            if (!_locked) Hide(); // Locked: nothing happens until the team has acted.
            return;
        }
        _keys.Dispose();
        base.OnFormClosing(e);
    }

    protected override void OnResize(EventArgs e)
    {
        base.OnResize(e);
        if (_locked && WindowState == FormWindowState.Minimized) BeginInvoke(KeepInFront);
    }
}
