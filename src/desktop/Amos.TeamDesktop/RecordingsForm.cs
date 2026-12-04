using System.Diagnostics;

namespace Amos.TeamDesktop;

/// <summary>
/// Screen recordings of this machine (ADR-050), opened from the tray after a referee-or-above sign-in: list by time,
/// match, game and team; opens a video in the Windows player and checks first that the file is unchanged since it was
/// recorded (SHA-256 kept next to it).
/// </summary>
internal sealed class RecordingsForm : Form
{
    private readonly ListView _list = new()
    {
        Dock = DockStyle.Fill, View = View.Details, FullRowSelect = true, MultiSelect = false, HideSelection = false, GridLines = true,
    };
    private readonly Label _summary = new() { AutoSize = true, Margin = new Padding(8, 10, 8, 0) };
    private readonly Button _open = new() { Text = "Xem", AutoSize = true, MinimumSize = new Size(96, 32), Enabled = false };
    private readonly Button _folder = new() { Text = "Mở thư mục", AutoSize = true, MinimumSize = new Size(110, 32) };
    private readonly Button _refresh = new() { Text = "Làm mới", AutoSize = true, MinimumSize = new Size(96, 32) };
    private readonly Button _close = new() { Text = "Đóng", AutoSize = true, MinimumSize = new Size(96, 32), DialogResult = DialogResult.Cancel };

    public RecordingsForm(string viewer)
    {
        Text = $"AMOS – Bản ghi màn hình ({viewer})";
        Icon = AppIcon.Create();
        Font = new Font("Segoe UI", 10f);
        StartPosition = FormStartPosition.CenterScreen;
        Size = new Size(1100, 640);
        MinimumSize = new Size(800, 400);
        CancelButton = _close;

        foreach (var (title, width) in new[]
                 {
                     ("Bắt đầu", 150), ("Trận", 110), ("Ván", 50), ("Đội", 160), ("Nội dung", 200), ("Thời lượng", 90), ("Dung lượng", 90),
                     ("Trạng thái", 180),
                 })
            _list.Columns.Add(title, width);
        _list.SelectedIndexChanged += (_, _) => _open.Enabled = _list.SelectedItems.Count == 1;
        _list.DoubleClick += async (_, _) => await OpenSelectedAsync();
        _list.KeyDown += async (_, e) =>
        {
            if (e.KeyCode == Keys.Enter) await OpenSelectedAsync();
        };
        _open.Click += async (_, _) => await OpenSelectedAsync();
        _folder.Click += (_, _) => OpenFolder();
        _refresh.Click += (_, _) => Reload();

        var bottom = new FlowLayoutPanel { Dock = DockStyle.Bottom, AutoSize = true, Padding = new Padding(8), FlowDirection = FlowDirection.LeftToRight };
        bottom.Controls.AddRange([_open, _folder, _refresh, _close, _summary]);
        Controls.Add(_list);
        Controls.Add(bottom);
        Reload();
    }

    private void Reload()
    {
        _list.BeginUpdate();
        _list.Items.Clear();
        var items = RecordingManager.List();
        foreach (var (path, info) in items)
        {
            var item = new ListViewItem(info.StartedAt.ToString("yyyy-MM-dd HH:mm:ss")) { Tag = (path, info) };
            item.SubItems.Add(info.MatchCode ?? "");
            item.SubItems.Add(info.GameNumber?.ToString() ?? "");
            item.SubItems.Add(info.Team ?? "");
            item.SubItems.Add(Describe(info));
            item.SubItems.Add(info.DurationSeconds is { } d ? TimeSpan.FromSeconds(d).ToString(@"mm\:ss") : "");
            item.SubItems.Add(info.Bytes is { } b ? $"{b / 1024d / 1024:0.0} MB" : "");
            item.SubItems.Add(info.InProgress ? (File.GetLastWriteTime(path) > DateTime.Now.AddMinutes(-1) ? "Đang ghi" : "Bị ngắt (vẫn xem được)")
                : info.Error is not null ? $"Lỗi: {info.Error}" : "Hoàn tất");
            _list.Items.Add(item);
        }
        _list.EndUpdate();
        var total = items.Sum(x => x.Info.Bytes ?? 0);
        _summary.Text = $"{items.Count} bản ghi · {total / 1024d / 1024:0.0} MB · {RecordingManager.Folder}";
        _open.Enabled = false;
    }

    private static string Describe(RecordingInfo info)
    {
        var what = string.Join(", ", info.Reasons.Select(r => r switch
        {
            "confirmation" => "Xác nhận bên sân / đội hình",
            "override" => "Trả lời đề xuất trọng tài",
            _ => r,
        }));
        return info.Part > 1 ? $"{what} (phần {info.Part})" : what;
    }

    private async Task OpenSelectedAsync()
    {
        if (_list.SelectedItems.Count != 1 || _list.SelectedItems[0].Tag is not (string path, RecordingInfo info)) return;
        if (!File.Exists(path))
        {
            MessageBox.Show(this, "Không còn file này (đã bị xóa).", Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            Reload();
            return;
        }
        if (info.Sha256 is not null)
        {
            UseWaitCursor = true;
            string hash;
            try
            {
                hash = await RecordingManager.HashAsync(path);
            }
            finally
            {
                UseWaitCursor = false;
            }
            if (!string.Equals(hash, info.Sha256, StringComparison.OrdinalIgnoreCase) &&
                MessageBox.Show(this, "File video đã bị thay đổi sau khi ghi (mã kiểm tra không khớp). Vẫn mở?", Text,
                    MessageBoxButtons.YesNo, MessageBoxIcon.Warning) != DialogResult.Yes)
                return;
        }
        Log.Write($"Recording opened: {info.File}");
        try
        {
            Process.Start(new ProcessStartInfo(path) { UseShellExecute = true });
        }
        catch (Exception e)
        {
            MessageBox.Show(this, $"Không mở được video: {e.Message}", Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    private void OpenFolder()
    {
        Directory.CreateDirectory(RecordingManager.Folder);
        var selected = _list.SelectedItems.Count == 1 && _list.SelectedItems[0].Tag is (string path, RecordingInfo _) ? path : null;
        Process.Start(new ProcessStartInfo("explorer.exe", selected is null ? $"\"{RecordingManager.Folder}\"" : $"/select,\"{selected}\"") { UseShellExecute = true });
    }
}
