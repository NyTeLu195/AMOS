using Microsoft.Win32;

namespace Amos.TeamDesktop;

/// <summary>App icon: the AMOS logo embedded from app.ico (same file as the exe icon).</summary>
internal static class AppIcon
{
    private static Icon? _icon;
    private static Icon? _small;

    /// <summary>The AMOS icon (app.ico, all sizes): windows pick the size they need.</summary>
    public static Icon Create()
    {
        if (_icon is not null) return _icon;
        using var stream = typeof(AppIcon).Assembly.GetManifestResourceStream("Amos.TeamDesktop.app.ico")
                           ?? throw new InvalidOperationException("Icon resource missing");
        _icon = new Icon(stream);
        return _icon;
    }

    /// <summary>The small size (notification area), crisp at the current DPI.</summary>
    public static Icon Small() => _small ??= new Icon(Create(), SystemInformation.SmallIconSize);
}

/// <summary>Start with Windows for the current user (HKCU Run key, no admin rights).</summary>
internal static class AutoStart
{
    private const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private const string Name = "AmosTeamDesktop";

    public static void Apply(bool enabled)
    {
        using var key = Registry.CurrentUser.OpenSubKey(RunKey, writable: true) ?? Registry.CurrentUser.CreateSubKey(RunKey);
        if (enabled) key.SetValue(Name, $"\"{Environment.ProcessPath}\" --minimized");
        else key.DeleteValue(Name, throwOnMissingValue: false);
    }
}

/// <summary>Small modal form built in code: a title, rows of controls and OK / Cancel.</summary>
internal class DialogBase : Form
{
    protected readonly TableLayoutPanel Body = new()
    {
        Dock = DockStyle.Fill, ColumnCount = 2, Padding = new Padding(16), AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink,
    };
    protected readonly Label Error = new() { ForeColor = Color.FromArgb(198, 47, 59), AutoSize = true, MaximumSize = new Size(420, 0), Visible = false };
    protected readonly Button Ok = new() { Text = "OK", AutoSize = true, MinimumSize = new Size(96, 32) };
    protected readonly Button Cancel = new() { Text = "Hủy", AutoSize = true, MinimumSize = new Size(96, 32), DialogResult = DialogResult.Cancel };

    protected DialogBase(string title)
    {
        Text = title;
        Icon = AppIcon.Create();
        Font = new Font("Segoe UI", 10f);
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = MinimizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        AutoSize = true;
        AutoSizeMode = AutoSizeMode.GrowAndShrink;
        ShowInTaskbar = true;
        TopMost = true; // Above the locked full-screen window.
        Body.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        Body.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 300));
        Controls.Add(Body);
        AcceptButton = Ok;
        CancelButton = Cancel;
    }

    protected void AddRow(string label, Control control)
    {
        control.Dock = DockStyle.Fill;
        Body.Controls.Add(new Label { Text = label, AutoSize = true, Anchor = AnchorStyles.Left, Margin = new Padding(0, 8, 12, 4) });
        Body.Controls.Add(control);
    }

    protected void AddFullRow(Control control)
    {
        Body.Controls.Add(control);
        Body.SetColumnSpan(control, 2);
    }

    protected void AddButtons()
    {
        AddFullRow(Error);
        var buttons = new FlowLayoutPanel { FlowDirection = FlowDirection.RightToLeft, Dock = DockStyle.Fill, AutoSize = true, Margin = new Padding(0, 12, 0, 0) };
        buttons.Controls.Add(Cancel);
        buttons.Controls.Add(Ok);
        AddFullRow(buttons);
    }

    protected void ShowError(string? text)
    {
        Error.Text = text ?? string.Empty;
        Error.Visible = !string.IsNullOrEmpty(text);
    }

    protected override void OnShown(EventArgs e)
    {
        base.OnShown(e);
        NativeMethods.ForceForeground(Handle);
        Activate();
    }
}

/// <summary>Referee PIN (settings, exit, emergency release). The check itself is done by the caller.</summary>
internal sealed class PinDialog : DialogBase
{
    private readonly TextBox _pin = new() { UseSystemPasswordChar = true, MaxLength = 8 };
    private readonly Func<string, Task<string?>> _verify;

    public PinDialog(string purpose, Func<string, Task<string?>> verify) : base("PIN trọng tài")
    {
        _verify = verify;
        AddFullRow(new Label { Text = purpose, AutoSize = true, MaximumSize = new Size(420, 0), Margin = new Padding(0, 0, 0, 8) });
        AddRow("PIN", _pin);
        AddButtons();
        _pin.KeyPress += (_, e) => e.Handled = !char.IsControl(e.KeyChar) && !char.IsDigit(e.KeyChar);
        Ok.Click += async (_, _) =>
        {
            Ok.Enabled = false;
            var error = await _verify(_pin.Text);
            Ok.Enabled = true;
            if (error is null)
            {
                DialogResult = DialogResult.OK;
                Close();
                return;
            }
            ShowError(error);
            _pin.SelectAll();
            _pin.Focus();
        };
    }
}

/// <summary>
/// AMOS account sign-in: once to register the machine (Manage devices), and to open the screen recordings (referee or
/// above). The account is never stored.
/// </summary>
internal sealed class LoginDialog : DialogBase
{
    public TextBox UserName { get; } = new();
    public TextBox Password { get; } = new() { UseSystemPasswordChar = true };
    private readonly Func<string, string, Task<string?>> _submit;

    public LoginDialog(Func<string, string, Task<string?>> submit)
        : this("Đăng ký máy với máy chủ AMOS",
            "Đăng nhập bằng tài khoản có quyền Quản lý thiết bị (Trọng tài trưởng / Quản trị). Tài khoản chỉ dùng để đăng ký máy, không lưu lại.",
            "Đăng ký", submit)
    {
    }

    public LoginDialog(string title, string description, string okText, Func<string, string, Task<string?>> submit) : base(title)
    {
        _submit = submit;
        AddFullRow(new Label
        {
            Text = description,
            AutoSize = true, MaximumSize = new Size(420, 0), Margin = new Padding(0, 0, 0, 8),
        });
        AddRow("Tài khoản", UserName);
        AddRow("Mật khẩu", Password);
        AddButtons();
        Ok.Text = okText;
        Ok.Click += async (_, _) =>
        {
            Ok.Enabled = false;
            ShowError(null);
            var error = await _submit(UserName.Text.Trim(), Password.Text);
            Ok.Enabled = true;
            if (error is null)
            {
                DialogResult = DialogResult.OK;
                Close();
                return;
            }
            ShowError(error);
        };
    }
}
