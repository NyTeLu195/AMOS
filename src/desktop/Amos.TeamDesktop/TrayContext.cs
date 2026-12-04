namespace Amos.TeamDesktop;

/// <summary>
/// Runs in the background (notification area). Menu: open AMOS, reload, screen recordings (AMOS account, referee or above),
/// settings (PIN), exit (PIN). First start without a server or registration opens the settings at once.
/// </summary>
internal sealed class TrayContext : ApplicationContext
{
    /// <summary>How long the referee PIN frees a locked machine (Ctrl+Shift+F12).</summary>
    private static readonly TimeSpan EmergencyRelease = TimeSpan.FromMinutes(2);

    private AppSettings _settings;
    private readonly NotifyIcon _tray;
    private MainForm _main;
    private readonly EventWaitHandle _showSignal;
    private bool _dialogOpen;
    private string? _team;

    public TrayContext(bool startMinimized, EventWaitHandle showSignal)
    {
        _settings = AppSettings.Load();
        _showSignal = showSignal;
        _main = CreateMain();

        var menu = new ContextMenuStrip();
        menu.Items.Add("Mở AMOS", null, (_, _) => _main.ShowFromTray());
        menu.Items.Add("Tải lại trang", null, (_, _) => _main.Reload());
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Xem bản ghi màn hình…", null, async (_, _) => await OpenRecordingsAsync());
        menu.Items.Add("Cài đặt…", null, async (_, _) => await OpenSettingsAsync());
        menu.Items.Add("Thoát", null, async (_, _) => await ExitAsync());
        _tray = new NotifyIcon { Icon = AppIcon.Small(), Text = "AMOS Team Desktop", ContextMenuStrip = menu, Visible = true };
        _tray.DoubleClick += (_, _) => _main.ShowFromTray();

        // A second start of the app (shortcut, auto start) only shows this window. The window handle lives as long as the
        // app (closing only hides it); the guard keeps a late signal during exit from crashing the app.
        ThreadPool.RegisterWaitForSingleObject(_showSignal, (_, _) =>
        {
            try
            {
                Log.Write($"Show signal (handle {_main.IsHandleCreated}, disposed {_main.IsDisposed})");
                if (_main.IsHandleCreated && !_main.IsDisposed) _main.BeginInvoke(_main.ShowFromTray);
            }
            catch (Exception e) when (e is InvalidOperationException or ObjectDisposedException)
            {
                Log.Error("Show signal", e);
            }
        }, null, Timeout.Infinite, false);

        _main.Load += async (_, _) =>
        {
            try
            {
                await _main.InitializeAsync();
            }
            catch (Exception e)
            {
                Log.Error("WebView2 start", e);
                MessageBox.Show($"Không khởi động được WebView2 (Microsoft Edge WebView2 Runtime): {e.Message}", "AMOS Team Desktop",
                    MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
            if (_settings.ServerUri is null || !_settings.IsRegistered) await OpenSettingsAsync(skipPin: true);
        };
        // The form must be created (handle) even when starting in the tray: show then hide.
        _main.Show();
        if (startMinimized && _settings.IsRegistered) _main.Hide();
    }

    private MainForm CreateMain()
    {
        var form = new MainForm(_settings);
        form.StateChanged += (team, machine) =>
        {
            var label = $"AMOS – {machine ?? _settings.MachineName}{(team is null ? " – chờ gán đội" : $" – {team}")}";
            _tray.Text = label.Length > 63 ? label[..63] : label;
            if (team is not null && team != _team) _tray.ShowBalloonTip(4000, "AMOS", $"Máy đã đăng nhập: {team}", ToolTipIcon.Info);
            _team = team;
        };
        form.Nudge += text => _tray.ShowBalloonTip(6000, "AMOS – đội cần thao tác / action needed", text, ToolTipIcon.Warning);
        form.EmergencyRequested += async () =>
        {
            if (await RequirePinAsync("Mở khóa máy trong 2 phút (đội vẫn còn việc cần xác nhận).")) _main.ReleaseFor(EmergencyRelease);
        };
        return form;
    }

    // ------------------------------------------------------------------ settings / exit

    private async Task OpenSettingsAsync(bool skipPin = false)
    {
        if (_dialogOpen) return;
        if (!skipPin && !await RequirePinAsync("Nhập PIN trọng tài để mở Cài đặt.")) return;
        _dialogOpen = true;
        try
        {
            using var form = new SettingsForm(_settings);
            if (form.ShowDialog() != DialogResult.OK) return;
            var previous = (_settings.ServerUri, _settings.DeviceId);
            _settings.ServerUrl = form.Result.ServerUrl;
            _settings.MachineName = form.Result.MachineName;
            _settings.AutoStart = form.Result.AutoStart;
            _settings.DeviceId = form.Result.DeviceId;
            _settings.DeviceCode = form.Result.DeviceCode;
            _settings.ProtectedSecret = form.Result.ProtectedSecret;
            _settings.ProtectedPinHash = form.Result.ProtectedPinHash;
            _settings.Save();
            try
            {
                AutoStart.Apply(_settings.AutoStart);
            }
            catch
            {
                /* policy may forbid the Run key: the app still works when started by hand */
            }
            if (previous != (_settings.ServerUri, _settings.DeviceId)) _main.Reload();
            // Cache the PIN right away (works offline later) when the server has one.
            if (_settings.IsRegistered && _settings.ProtectedPinHash is null && await PinConfiguredAsync() == true)
                await RequirePinAsync("Nhập PIN trọng tài một lần để máy dùng được PIN cả khi mất kết nối.");
        }
        finally
        {
            _dialogOpen = false;
        }
    }

    /// <summary>Roles that may watch the recordings of the strategy-room machine.</summary>
    private static readonly string[] RecordingViewerRoles = ["Referee", "RefereeLead", "Admin"];

    /// <summary>
    /// Screen recordings of this machine (ADR-050): sign in with an AMOS account of a referee or above (checked by the
    /// server, signed out at once, never stored), then the list opens.
    /// </summary>
    private async Task OpenRecordingsAsync()
    {
        if (_dialogOpen) return;
        if (_settings.ServerUri is not { } server)
        {
            MessageBox.Show("Chưa cấu hình máy chủ AMOS: không đăng nhập được để xem bản ghi.", "AMOS Team Desktop", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return;
        }
        _dialogOpen = true;
        try
        {
            string? viewer = null;
            using (var login = new LoginDialog("Xem bản ghi màn hình",
                       "Đăng nhập bằng tài khoản AMOS từ Trọng tài trở lên (Trọng tài, Trọng tài trưởng, Quản trị). Tài khoản không được lưu lại.",
                       "Đăng nhập", async (user, password) =>
                       {
                           if (user.Length == 0 || password.Length == 0) return "Nhập tài khoản và mật khẩu.";
                           using var client = new AmosClient(server);
                           SignedInUser? signedIn = null;
                           try
                           {
                               signedIn = await client.SignInAsync(user, password);
                               if (!signedIn.Roles.Any(r => RecordingViewerRoles.Contains(r, StringComparer.OrdinalIgnoreCase)))
                               {
                                   Log.Write($"Recordings refused: {signedIn.UserName} ({string.Join(",", signedIn.Roles)})");
                                   return "Tài khoản này không phải Trọng tài / Trọng tài trưởng / Quản trị.";
                               }
                               viewer = signedIn.DisplayName;
                               Log.Write($"Recordings opened by {signedIn.UserName}");
                               return null;
                           }
                           catch (AmosApiException e)
                           {
                               return e.Code switch
                               {
                                   "AUTH_INVALID_CREDENTIALS" => "Sai tài khoản hoặc mật khẩu.",
                                   "AUTH_USER_DISABLED" => "Tài khoản đã bị khóa.",
                                   "AUTH_DEVICE_REQUIRED" or "AUTH_DEVICE_ROLE_NOT_ALLOWED" =>
                                       "Tài khoản này chỉ được đăng nhập từ máy đã đăng ký cho vai trò của nó (chính sách thiết bị).",
                                   "RATE_LIMITED" => "Đăng nhập sai quá nhiều lần, thử lại sau một phút.",
                                   _ when e.IsNetwork => $"Không kết nối được máy chủ AMOS (cần kết nối để kiểm tra tài khoản): {e.Message}",
                                   _ => $"Không đăng nhập được: {e.Code ?? e.Message}",
                               };
                           }
                           finally
                           {
                               if (signedIn is not null) await client.LogoutAsync(signedIn.AccessToken);
                           }
                       }))
            {
                if (login.ShowDialog() != DialogResult.OK || viewer is null) return;
            }
            using var form = new RecordingsForm(viewer);
            form.ShowDialog();
        }
        finally
        {
            _dialogOpen = false;
        }
    }

    private async Task ExitAsync()
    {
        if (!await RequirePinAsync("Nhập PIN trọng tài để thoát app. Máy sẽ không tự bật khi đội cần xác nhận cho tới khi app chạy lại.")) return;
        _tray.Visible = false;
        _main.ExitApp();
        ExitThread();
    }

    // ------------------------------------------------------------------ referee PIN

    /// <summary>
    /// True when the referee PIN is accepted, or when no PIN applies: machine not registered yet, server without PIN, or
    /// server unreachable before any PIN was ever cached (so a wrong server address can always be fixed).
    /// </summary>
    private async Task<bool> RequirePinAsync(string purpose)
    {
        if (!_settings.IsRegistered || _settings.ServerUri is null) return true;
        var configured = await PinConfiguredAsync();
        if (configured == false)
        {
            if (_settings.ProtectedPinHash is not null)
            {
                _settings.ProtectedPinHash = null;
                _settings.Save();
            }
            return true;
        }
        if (configured is null && _settings.ProtectedPinHash is null) return true;

        using var dialog = new PinDialog(purpose, VerifyAsync);
        return dialog.ShowDialog() == DialogResult.OK;
    }

    /// <summary>Null when the PIN is accepted, otherwise the message to show.</summary>
    private async Task<string?> VerifyAsync(string pin)
    {
        if (pin.Length < 4) return "PIN gồm 4–8 chữ số.";
        var secret = _settings.GetSecret();
        if (_settings.ServerUri is not { } server || secret is null) return null;
        using var client = new AmosClient(server);
        switch (await client.VerifyPinAsync(_settings.DeviceId!, secret, pin))
        {
            case PinCheck.Ok:
                _settings.CachePin(pin);
                _settings.Save();
                return null;
            case PinCheck.Wrong:
                return "PIN không đúng.";
            case PinCheck.DeviceInvalid:
                // Revoked on the server: the cached PIN still opens the settings to register again.
                return _settings.CheckCachedPin(pin) == false ? "PIN không đúng." : null;
            default:
                return _settings.CheckCachedPin(pin) switch
                {
                    true => null,
                    false => "PIN không đúng (đang mất kết nối máy chủ, kiểm tra bằng PIN đã lưu).",
                    null => null,
                };
        }
    }

    private async Task<bool?> PinConfiguredAsync()
    {
        if (_settings.ServerUri is not { } server) return null;
        using var client = new AmosClient(server);
        try
        {
            return (await client.GetAssignmentAsync(_settings.DeviceId, _settings.GetSecret())).PinConfigured;
        }
        catch (AmosApiException)
        {
            return null;
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _tray.Dispose();
            _main.Dispose();
        }
        base.Dispose(disposing);
    }
}
