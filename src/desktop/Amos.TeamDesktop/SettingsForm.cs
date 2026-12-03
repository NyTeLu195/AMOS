using System.Text;

namespace Amos.TeamDesktop;

/// <summary>
/// Machine settings (behind the referee PIN once a PIN exists): machine name, AMOS server address, start with Windows,
/// and the one-time registration of the machine (account with Manage devices).
/// </summary>
internal sealed class SettingsForm : DialogBase
{
    private readonly AppSettings _draft;
    private readonly TextBox _name = new() { MaxLength = 120 };
    private readonly TextBox _server = new() { PlaceholderText = "http://192.168.1.10:55555" };
    private readonly CheckBox _autoStart = new() { Text = "Khởi động cùng Windows (chạy ngầm ở khay hệ thống)", AutoSize = true };
    private readonly Label _registration = new() { AutoSize = true, MaximumSize = new Size(420, 0) };
    private readonly Label _check = new() { AutoSize = true, MaximumSize = new Size(420, 0), ForeColor = Color.DimGray };
    private readonly Button _register = new() { AutoSize = true, MinimumSize = new Size(140, 32) };
    private readonly Button _test = new() { Text = "Kiểm tra kết nối", AutoSize = true, MinimumSize = new Size(140, 32) };

    /// <summary>Settings to save when the dialog returns OK.</summary>
    public AppSettings Result => _draft;

    public SettingsForm(AppSettings current) : base("Cài đặt AMOS Team Desktop")
    {
        _draft = current.Clone();
        if (string.IsNullOrWhiteSpace(_draft.MachineName)) _draft.MachineName = Environment.MachineName;
        _name.Text = _draft.MachineName;
        _server.Text = _draft.ServerUrl;
        _autoStart.Checked = _draft.AutoStart;

        AddRow("Tên máy", _name);
        AddFullRow(new Label { Text = "Ví dụ: Phòng chiến thuật 1. Trọng tài thấy tên này khi gán máy cho đội.", AutoSize = true, ForeColor = Color.DimGray, MaximumSize = new Size(420, 0) });
        AddRow("Máy chủ AMOS", _server);
        var testRow = new FlowLayoutPanel { AutoSize = true, Dock = DockStyle.Fill, Margin = new Padding(0, 4, 0, 4) };
        testRow.Controls.Add(_test);
        testRow.Controls.Add(_check);
        AddFullRow(testRow);
        AddFullRow(_autoStart);
        AddFullRow(new Label { Text = "Đăng ký máy", AutoSize = true, Font = new Font(Font, FontStyle.Bold), Margin = new Padding(0, 12, 0, 4) });
        AddFullRow(_registration);
        AddFullRow(_register);
        AddFullRow(new Label
        {
            Text = "Phím khẩn cấp khi máy đang bị khóa: Ctrl + Shift + F12 (cần PIN trọng tài).",
            AutoSize = true, ForeColor = Color.DimGray, MaximumSize = new Size(420, 0), Margin = new Padding(0, 12, 0, 0),
        });
        AddButtons();
        Ok.Text = "Lưu";

        _test.Click += async (_, _) => await TestAsync();
        _register.Click += async (_, _) => await RegisterAsync();
        Ok.Click += (_, _) =>
        {
            if (!Collect(out var error))
            {
                ShowError(error);
                return;
            }
            DialogResult = DialogResult.OK;
            Close();
        };
        RefreshRegistration();
    }

    private bool Collect(out string? error)
    {
        error = null;
        var name = _name.Text.Trim();
        if (name.Length == 0)
        {
            error = "Nhập tên máy.";
            return false;
        }
        var server = _server.Text.Trim().TrimEnd('/');
        var previousOrigin = _draft.ServerUri;
        _draft.ServerUrl = server;
        if (server.Length > 0 && _draft.ServerUri is null)
        {
            error = "Địa chỉ máy chủ phải bắt đầu bằng http:// hoặc https://";
            return false;
        }
        // A registration belongs to one server: changing the server needs a new registration.
        if (_draft.IsRegistered && previousOrigin is not null && _draft.ServerUri is not null && previousOrigin != _draft.ServerUri)
        {
            _draft.ClearRegistration();
            RefreshRegistration();
        }
        _draft.MachineName = name;
        _draft.AutoStart = _autoStart.Checked;
        return true;
    }

    private void RefreshRegistration()
    {
        if (_draft.IsRegistered)
        {
            _registration.Text = $"Đã đăng ký: {_draft.DeviceCode}. Đổi tên hiển thị trên trang Thiết bị của web, hoặc đăng ký lại.";
            _register.Text = "Đăng ký lại…";
        }
        else
        {
            _registration.Text = "Máy chưa đăng ký. Cần một lần đăng ký để máy tự đăng nhập tài khoản đội.";
            _register.Text = "Đăng ký máy…";
        }
    }

    private async Task TestAsync()
    {
        if (!Collect(out var error))
        {
            ShowError(error);
            return;
        }
        if (_draft.ServerUri is not { } server)
        {
            _check.Text = "Chưa nhập địa chỉ máy chủ.";
            return;
        }
        _check.Text = "Đang kiểm tra…";
        using var client = new AmosClient(server);
        try
        {
            var a = await client.GetAssignmentAsync(_draft.DeviceId, _draft.GetSecret());
            _check.Text = !_draft.IsRegistered ? "Kết nối được máy chủ AMOS."
                : a.Valid ? $"Kết nối tốt. Máy đang hoạt động{(a.Assigned ? $", gán cho {a.DisplayName}" : ", chờ trọng tài gán đội")}."
                : "Kết nối được, nhưng máy chủ không nhận đăng ký của máy này (đã thu hồi?). Hãy đăng ký lại.";
        }
        catch (AmosApiException e)
        {
            _check.Text = e.IsNetwork ? $"Không kết nối được: {e.Message}" : e.Code == "NOT_AMOS" ? "Địa chỉ này không phải máy chủ AMOS." : $"Lỗi máy chủ: {e.Message}";
        }
    }

    private async Task RegisterAsync()
    {
        if (!Collect(out var error))
        {
            ShowError(error);
            return;
        }
        if (_draft.ServerUri is not { } server)
        {
            ShowError("Nhập địa chỉ máy chủ trước khi đăng ký.");
            return;
        }
        ShowError(null);
        using var login = new LoginDialog(async (user, password) =>
        {
            if (user.Length == 0 || password.Length == 0) return "Nhập tài khoản và mật khẩu.";
            using var client = new AmosClient(server);
            string? token = null;
            try
            {
                token = await client.LoginAsync(user, password);
                var device = await client.RegisterDeviceAsync(token, NewCode(_draft.MachineName), _draft.MachineName);
                _draft.ClearRegistration();
                _draft.SetRegistration(device.Id, device.Code, device.Secret);
                return null;
            }
            catch (AmosApiException e)
            {
                return e.Code switch
                {
                    "AUTH_INVALID_CREDENTIALS" => "Sai tài khoản hoặc mật khẩu.",
                    "AUTH_FORBIDDEN" or "FORBIDDEN" => "Tài khoản không có quyền Quản lý thiết bị.",
                    "RATE_LIMITED" => "Đăng nhập sai quá nhiều lần, thử lại sau một phút.",
                    _ when e.Status == System.Net.HttpStatusCode.Forbidden => "Tài khoản không có quyền Quản lý thiết bị.",
                    _ when e.IsNetwork => $"Không kết nối được máy chủ: {e.Message}",
                    _ => $"Không đăng ký được: {e.Code ?? e.Message}",
                };
            }
            finally
            {
                if (token is not null) await client.LogoutAsync(token);
            }
        });
        if (login.ShowDialog(this) == DialogResult.OK)
        {
            RefreshRegistration();
            _check.Text = "Đã đăng ký máy. Bấm Lưu để áp dụng.";
        }
    }

    /// <summary>Device code from the machine name, e.g. "Phòng chiến thuật 1" → PCT-PHONG-CHIEN-THUAT-1-7F3A.</summary>
    private static string NewCode(string name)
    {
        var normalized = name.Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder();
        foreach (var ch in normalized)
        {
            var c = ch == 'đ' || ch == 'Đ' ? 'D' : ch;
            if (System.Globalization.CharUnicodeInfo.GetUnicodeCategory(c) == System.Globalization.UnicodeCategory.NonSpacingMark) continue;
            if (char.IsAsciiLetterOrDigit(c)) sb.Append(char.ToUpperInvariant(c));
            else if (sb.Length > 0 && sb[^1] != '-') sb.Append('-');
        }
        var slug = sb.ToString().Trim('-');
        if (slug.Length > 40) slug = slug[..40].Trim('-');
        var suffix = Convert.ToHexString(System.Security.Cryptography.RandomNumberGenerator.GetBytes(2));
        return $"PCT-{(slug.Length > 0 ? slug + "-" : "")}{suffix}";
    }
}
