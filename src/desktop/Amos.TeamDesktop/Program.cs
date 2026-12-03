namespace Amos.TeamDesktop;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        // One instance per Windows user: a second start only brings the running window to the front.
        var name = AppSettings.Profile.Length == 0 ? "AmosTeamDesktop" : $"AmosTeamDesktop-{AppSettings.Profile}";
        using var mutex = new Mutex(true, $@"Local\{name}", out var first);
        using var showSignal = new EventWaitHandle(false, EventResetMode.AutoReset, $@"Local\{name}.Show");
        if (!first)
        {
            showSignal.Set();
            return;
        }

        ApplicationConfiguration.Initialize();
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        Application.ThreadException += (_, e) => Log.Error("UI", e.Exception);
        AppDomain.CurrentDomain.UnhandledException += (_, e) => Log.Write($"FATAL {e.ExceptionObject}");
        Log.Write($"Start {Application.ProductVersion} {string.Join(' ', args)}");
        Application.Run(new TrayContext(args.Contains("--minimized", StringComparer.OrdinalIgnoreCase), showSignal));
        GC.KeepAlive(mutex);
    }
}
