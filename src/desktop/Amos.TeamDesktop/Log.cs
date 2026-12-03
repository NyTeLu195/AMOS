namespace Amos.TeamDesktop;

/// <summary>
/// Small diagnostic log next to the settings (<c>%LOCALAPPDATA%\AMOS\TeamDesktop\app.log</c>, about 1 MB, one old file kept).
/// Never write the machine secret, a PIN or a token here.
/// </summary>
internal static class Log
{
    private const long MaxBytes = 1024 * 1024;
    private static readonly object Gate = new();

    public static string FilePath => Path.Combine(AppSettings.Folder, "app.log");

    public static void Write(string message)
    {
        try
        {
            lock (Gate)
            {
                Directory.CreateDirectory(AppSettings.Folder);
                var file = new FileInfo(FilePath);
                if (file.Exists && file.Length > MaxBytes) File.Move(FilePath, FilePath + ".1", overwrite: true);
                File.AppendAllText(FilePath, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss.fff} {message}{Environment.NewLine}");
            }
        }
        catch
        {
            /* logging must never break the app */
        }
    }

    public static void Error(string where, Exception e) => Write($"ERROR {where}: {e.GetType().Name}: {e.Message}");
}
