namespace Amos.TeamDesktop;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        // Self-test of the screen recorder, no UI and no single-instance check:
        //   AmosTeamDesktop.exe --record-test <seconds> <file.mp4>   (result appended to app.log and <file>.txt)
        if (args.Length >= 3 && args[0] == "--record-test" && int.TryParse(args[1], out var seconds))
        {
            ApplicationConfiguration.Initialize();
            var recorder = ScreenRecorder.Start(Path.GetFullPath(args[2]), $"{Environment.MachineName} · TEST");
            Thread.Sleep(TimeSpan.FromSeconds(Math.Clamp(seconds, 1, 3600)));
            var result = recorder.StopAsync().GetAwaiter().GetResult();
            var line = $"{result.Width}x{result.Height} frames={result.Frames} capture={result.Capture} duration={result.Duration.TotalSeconds:0.0}s hardware={result.HardwareTransforms} " +
                $"bytes={(File.Exists(result.Path) ? new FileInfo(result.Path).Length : 0)} error={result.Error ?? "-"}";
            Log.Write($"Record test: {line}");
            File.WriteAllText(Path.GetFullPath(args[2]) + ".txt", line);
            return;
        }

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
