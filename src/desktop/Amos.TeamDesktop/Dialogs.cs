using System.Drawing.Drawing2D;
using Microsoft.Win32;

namespace Amos.TeamDesktop;

/// <summary>App icon drawn in code (no binary resource in the repository).</summary>
internal static class AppIcon
{
    private static Icon? _icon;

    public static Icon Create()
    {
        if (_icon is not null) return _icon;
        using var bmp = new Bitmap(64, 64);
        using (var g = Graphics.FromImage(bmp))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.Clear(Color.Transparent);
            using var path = RoundedRect(new Rectangle(2, 2, 60, 60), 14);
            using var brush = new LinearGradientBrush(new Rectangle(0, 0, 64, 64), Color.FromArgb(31, 79, 209), Color.FromArgb(198, 47, 59), 45f);
            g.FillPath(brush, path);
            using var font = new Font("Segoe UI", 30f, FontStyle.Bold, GraphicsUnit.Pixel);
            var size = g.MeasureString("A", font);
            g.DrawString("A", font, Brushes.White, (64 - size.Width) / 2, (64 - size.Height) / 2);
        }
        _icon = Icon.FromHandle(bmp.GetHicon());
        return _icon;
    }

    private static GraphicsPath RoundedRect(Rectangle r, int radius)
    {
        var p = new GraphicsPath();
        var d = radius * 2;
        p.AddArc(r.X, r.Y, d, d, 180, 90);
        p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
        p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        p.CloseFigure();
        return p;
    }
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

/// <summary>Account with the Manage devices permission, used once to register the machine.</summary>
internal sealed class LoginDialog : DialogBase
{
    public TextBox UserName { get; } = new();
    public TextBox Password { get; } = new() { UseSystemPasswordChar = true };
    private readonly Func<string, string, Task<string?>> _submit;

    public LoginDialog(Func<string, string, Task<string?>> submit) : base("Đăng ký máy với máy chủ AMOS")
    {
        _submit = submit;
        AddFullRow(new Label
        {
            Text = "Đăng nhập bằng tài khoản có quyền Quản lý thiết bị (Trọng tài trưởng / Quản trị). Tài khoản chỉ dùng để đăng ký máy, không lưu lại.",
            AutoSize = true, MaximumSize = new Size(420, 0), Margin = new Padding(0, 0, 0, 8),
        });
        AddRow("Tài khoản", UserName);
        AddRow("Mật khẩu", Password);
        AddButtons();
        Ok.Text = "Đăng ký";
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
