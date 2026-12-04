using System.Diagnostics;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.Runtime.InteropServices;
using Vortice.Direct3D;
using Vortice.Direct3D11;
using Vortice.DXGI;
using Vortice.MediaFoundation;

namespace Amos.TeamDesktop;

/// <summary>Result of one recording (written next to the video as JSON by <see cref="RecordingManager"/>).</summary>
internal sealed record RecordingResult(string Path, TimeSpan Duration, int Frames, int Width, int Height, string Capture, bool HardwareTransforms, string? Error);

/// <summary>
/// Records the whole primary screen (not a window) to an H.264 MP4 (ADR-050), on its own thread:
/// <list type="bullet">
/// <item>DXGI Desktop Duplication: Windows hands over a frame only when the screen changed, so a still screen costs
/// almost nothing; no yellow capture border.</item>
/// <item>At most <see cref="MaxFps"/> frames per second, and one frame per second while nothing changes (the clock of the
/// overlay keeps moving, the video length matches the real time).</item>
/// <item>Media Foundation sink writer, hardware encoder when the GPU has one, fragmented MP4: a crash or a power cut
/// keeps everything written so far playable.</item>
/// <item>The mouse pointer and a small label (machine, match, game, team, date and time) are drawn into each frame.</item>
/// </list>
/// </summary>
internal sealed class ScreenRecorder
{
    public const int MaxFps = 15;
    private static readonly long FrameTicks = TimeSpan.TicksPerSecond / MaxFps;
    private static readonly long KeepAliveTicks = TimeSpan.TicksPerSecond;
    private static int _mediaFoundation;

    private readonly string _label;
    private readonly Thread _thread;
    private readonly ManualResetEventSlim _stop = new();
    private readonly TaskCompletionSource<RecordingResult> _done = new(TaskCreationOptions.RunContinuationsAsynchronously);

    public string FilePath { get; }
    public DateTime StartedAt { get; } = DateTime.Now;
    public Task<RecordingResult> Completion => _done.Task;

    private ScreenRecorder(string path, string label)
    {
        FilePath = path;
        _label = label;
        _thread = new Thread(Run) { IsBackground = true, Name = "ScreenRecorder", Priority = ThreadPriority.BelowNormal };
    }

    /// <summary>Starts recording to <paramref name="path"/> (.mp4). <paramref name="label"/>: text of the overlay.</summary>
    public static ScreenRecorder Start(string path, string label)
    {
        Directory.CreateDirectory(System.IO.Path.GetDirectoryName(path)!);
        var recorder = new ScreenRecorder(path, label);
        recorder._thread.Start();
        return recorder;
    }

    /// <summary>Stops and finishes the file (a last frame at the stop time, then the MP4 index).</summary>
    public Task<RecordingResult> StopAsync()
    {
        _stop.Set();
        return _done.Task;
    }

    private void Run()
    {
        var clock = Stopwatch.StartNew();
        var frames = 0;
        var hardware = false;
        int width = 0, height = 0;
        string? error = null;
        IScreenCapture? capture = null;
        IMFSinkWriter? writer = null;
        try
        {
            if (Interlocked.Exchange(ref _mediaFoundation, 1) == 0) MediaFactory.MFStartup(true).CheckError();
            capture = OpenCapture();
            width = capture.Width & ~1;
            height = capture.Height & ~1;
            (writer, hardware) = CreateWriter(FilePath, width, height);
            unsafe { _frame = (IntPtr)NativeMemory.Alloc((nuint)(width * (long)height * 4)); }
            Log.Write($"Recording {System.IO.Path.GetFileName(FilePath)}: {width}x{height}, capture {capture.Kind}, hardware transforms {hardware}");

            // A frame is written once the next one exists, with its real duration: encoders (NVENC) otherwise stretch
            // or squeeze the timeline of a variable frame rate to the nominal one.
            IMFSample? pending = null;
            var lastWrite = long.MinValue / 2;
            var dirty = true;
            try
            {
                while (true)
                {
                    var stopping = _stop.IsSet;
                    if (!stopping && capture.Acquire(50)) dirty = true;
                    var now = clock.Elapsed.Ticks;
                    if (stopping || (dirty && now - lastWrite >= FrameTicks) || now - lastWrite >= KeepAliveTicks)
                    {
                        var sample = PrepareFrame(capture, width, height, now);
                        if (pending is not null) Write(writer, pending, now - lastWrite);
                        pending = sample;
                        frames++;
                        lastWrite = now;
                        dirty = false;
                    }
                    if (stopping) break;
                }
                if (pending is not null) Write(writer, pending, FrameTicks);
            }
            finally
            {
                pending?.Dispose();
            }
            writer.Finalize();
            Log.Write($"Recording stats: {frames} frames, capture {capture.BusyMs / Math.Max(1, clock.Elapsed.TotalSeconds):0} ms/s, " +
                $"prepare {_prepareMs / Math.Max(1, frames):0.0} ms/frame, encode {_encodeMs / Math.Max(1, frames):0.0} ms/frame");
        }
        catch (Exception e)
        {
            error = $"{e.GetType().Name}: {e.Message}";
            Log.Error("Recording", e);
            try
            {
                if (frames > 0) writer?.Finalize();
            }
            catch
            {
                /* the fragments written so far stay playable */
            }
        }
        finally
        {
            writer?.Dispose();
            capture?.Dispose();
            _font?.Dispose();
            if (_frame != IntPtr.Zero) unsafe { NativeMemory.Free((void*)_frame); }
            _frame = IntPtr.Zero;
            _done.TrySetResult(new RecordingResult(FilePath, clock.Elapsed, frames, width, height, capture?.Kind ?? "-", hardware, error));
        }
    }

    private static (IMFSinkWriter Writer, bool Hardware) CreateWriter(string path, int width, int height)
    {
        try
        {
            return (CreateWriter(path, width, height, hardware: true), true);
        }
        catch (Exception e)
        {
            Log.Write($"Hardware encoder unavailable ({e.Message}): software encoder");
            return (CreateWriter(path, width, height, hardware: false), false);
        }
    }

    private static IMFSinkWriter CreateWriter(string path, int width, int height, bool hardware)
    {
        using var attributes = MediaFactory.MFCreateAttributes(2);
        attributes.Set(SinkWriterAttributeKeys.ReadwriteEnableHardwareTransforms, hardware ? 1u : 0u);
        attributes.Set(TranscodeAttributeKeys.TranscodeContainertype, TranscodeContainerTypeGuids.Fmpeg4);
        var writer = MediaFactory.MFCreateSinkWriterFromURL(path, null!, attributes);
        try
        {
            // Screen content compresses well: ~1.5 Mbit/s at 1080p while things move, far less while the screen is still.
            var bitrate = (uint)Math.Clamp(width * (long)height * MaxFps / 20, 500_000, 6_000_000);
            using var output = MediaFactory.MFCreateMediaType();
            output.Set(MediaTypeAttributeKeys.MajorType, MediaTypeGuids.Video);
            output.Set(MediaTypeAttributeKeys.Subtype, VideoFormatGuids.H264);
            output.Set(MediaTypeAttributeKeys.AvgBitrate, bitrate);
            output.Set(MediaTypeAttributeKeys.Mpeg2Profile, 77u); // H.264 Main
            output.Set(MediaTypeAttributeKeys.MaxKeyframeSpacing, (uint)(MaxFps * 2));
            SetVideoFormat(output, width, height);
            var stream = writer.AddStream(output);

            // NV12 converted here (see ToNv12): the RGB converter Media Foundation would insert costs far more CPU.
            using var input = MediaFactory.MFCreateMediaType();
            input.Set(MediaTypeAttributeKeys.MajorType, MediaTypeGuids.Video);
            input.Set(MediaTypeAttributeKeys.Subtype, VideoFormatGuids.NV12);
            input.Set(MediaTypeAttributeKeys.DefaultStride, (uint)width);
            SetVideoFormat(input, width, height);
            writer.SetInputMediaType(stream, input, null!);
            writer.BeginWriting();
            return writer;
        }
        catch
        {
            writer.Dispose();
            try
            {
                File.Delete(path);
            }
            catch
            {
                /* retried by the next writer */
            }
            throw;
        }
    }

    private static void SetVideoFormat(IMFMediaType type, int width, int height)
    {
        type.Set(MediaTypeAttributeKeys.InterlaceMode, 2u); // progressive
        type.Set(MediaTypeAttributeKeys.FrameSize, Pack(width, height));
        type.Set(MediaTypeAttributeKeys.FrameRate, Pack(MaxFps, 1));
        type.Set(MediaTypeAttributeKeys.PixelAspectRatio, Pack(1, 1));
        type.Set(MediaTypeAttributeKeys.YuvMatrix, 1u); // BT.709
        type.Set(MediaTypeAttributeKeys.VideoNominalRange, 2u); // 16–235
    }

    private static ulong Pack(int high, int low) => ((ulong)(uint)high << 32) | (uint)low;

    /// <summary>BGRA image of the frame being written (screen + pointer + label).</summary>
    private IntPtr _frame;
    private double _prepareMs;
    private double _encodeMs;

    /// <summary>Screen + pointer + label of this moment, as an NV12 sample stamped <paramref name="time"/>.</summary>
    private IMFSample PrepareFrame(IScreenCapture capture, int width, int height, long time)
    {
        var started = Stopwatch.GetTimestamp();
        capture.CopyTo(_frame, width, height);
        DrawOverlay(_frame, width, height, capture.Origin);
        var size = width * height * 3 / 2;
        using var buffer = MediaFactory.MFCreateMemoryBuffer(size);
        buffer.Lock(out var data, out _, out _);
        try
        {
            ToNv12(_frame, data, width, height);
        }
        finally
        {
            buffer.Unlock();
        }
        buffer.CurrentLength = size;
        var sample = MediaFactory.MFCreateSample();
        sample.AddBuffer(buffer);
        sample.SampleTime = time;
        _prepareMs += Stopwatch.GetElapsedTime(started).TotalMilliseconds;
        return sample;
    }

    private void Write(IMFSinkWriter writer, IMFSample sample, long duration)
    {
        var started = Stopwatch.GetTimestamp();
        try
        {
            sample.SampleDuration = Math.Max(1, duration);
            writer.WriteSample(0, sample);
        }
        finally
        {
            sample.Dispose();
            _encodeMs += Stopwatch.GetElapsedTime(started).TotalMilliseconds;
        }
    }

    /// <summary>
    /// BGRA (top-down) → NV12, BT.709 limited range: one Y per pixel, one Cb/Cr pair per 2×2 block (average colour).
    /// Width and height are even.
    /// </summary>
    private static unsafe void ToNv12(IntPtr source, IntPtr destination, int width, int height)
    {
        var src = (byte*)source;
        var yPlane = (byte*)destination;
        var uvPlane = yPlane + width * (long)height;
        var stride = width * 4L;
        for (var y = 0; y < height; y += 2)
        {
            var row0 = src + y * stride;
            var row1 = row0 + stride;
            var y0 = yPlane + y * (long)width;
            var y1 = y0 + width;
            var uv = uvPlane + (y / 2) * (long)width;
            for (var x = 0; x < width; x += 2)
            {
                var p00 = row0 + x * 4;
                var p01 = p00 + 4;
                var p10 = row1 + x * 4;
                var p11 = p10 + 4;
                y0[x] = Luma(p00);
                y0[x + 1] = Luma(p01);
                y1[x] = Luma(p10);
                y1[x + 1] = Luma(p11);
                int b = p00[0] + p01[0] + p10[0] + p11[0];
                int g = p00[1] + p01[1] + p10[1] + p11[1];
                int r = p00[2] + p01[2] + p10[2] + p11[2];
                uv[x] = (byte)(((-26 * r - 87 * g + 112 * b + 512) >> 10) + 128);
                uv[x + 1] = (byte)(((112 * r - 102 * g - 10 * b + 512) >> 10) + 128);
            }
        }

        static byte Luma(byte* p) => (byte)(((47 * p[2] + 157 * p[1] + 16 * p[0] + 128) >> 8) + 16);
    }

    // ------------------------------------------------------------------ pointer and label

    private Font? _font;

    private void DrawOverlay(IntPtr data, int width, int height, Point origin)
    {
        using var bitmap = new Bitmap(width, height, width * 4, PixelFormat.Format32bppRgb, data);
        using var g = Graphics.FromImage(bitmap);
        DrawPointer(g, origin);

        var text = $"● REC  {_label}  {DateTime.Now:yyyy-MM-dd HH:mm:ss}";
        var fontSize = Math.Max(9f, height / 90f);
        var font = _font ??= new Font("Segoe UI", fontSize, FontStyle.Bold, GraphicsUnit.Pixel);
        g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
        g.SmoothingMode = SmoothingMode.None;
        var measured = g.MeasureString(text, font);
        var pad = fontSize * 0.4f;
        var box = new RectangleF(width - measured.Width - pad * 3, height - measured.Height - pad * 3, measured.Width + pad * 2, measured.Height + pad);
        using var background = new SolidBrush(Color.FromArgb(170, 0, 0, 0));
        g.FillRectangle(background, box);
        g.DrawString(text, font, Brushes.White, box.X + pad, box.Y + pad / 2);
    }

    private static void DrawPointer(Graphics g, Point origin)
    {
        var info = new CURSORINFO { cbSize = Marshal.SizeOf<CURSORINFO>() };
        if (!GetCursorInfo(ref info) || (info.flags & CURSOR_SHOWING) == 0 || info.hCursor == IntPtr.Zero) return;
        if (!GetIconInfo(info.hCursor, out var icon)) return;
        try
        {
            var hdc = g.GetHdc();
            try
            {
                DrawIconEx(hdc, info.ptScreenPos.X - icon.xHotspot - origin.X, info.ptScreenPos.Y - icon.yHotspot - origin.Y, info.hCursor, 0, 0, 0, IntPtr.Zero, DI_NORMAL);
            }
            finally
            {
                g.ReleaseHdc(hdc);
            }
        }
        finally
        {
            if (icon.hbmMask != IntPtr.Zero) DeleteObject(icon.hbmMask);
            if (icon.hbmColor != IntPtr.Zero) DeleteObject(icon.hbmColor);
        }
    }

    private const int CURSOR_SHOWING = 1;
    private const int DI_NORMAL = 3;

    [StructLayout(LayoutKind.Sequential)]
    private struct POINT
    {
        public int X;
        public int Y;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct CURSORINFO
    {
        public int cbSize;
        public int flags;
        public IntPtr hCursor;
        public POINT ptScreenPos;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct ICONINFO
    {
        public int fIcon;
        public int xHotspot;
        public int yHotspot;
        public IntPtr hbmMask;
        public IntPtr hbmColor;
    }

    [DllImport("user32.dll")]
    private static extern bool GetCursorInfo(ref CURSORINFO pci);

    [DllImport("user32.dll")]
    private static extern bool GetIconInfo(IntPtr hIcon, out ICONINFO piconinfo);

    [DllImport("user32.dll")]
    private static extern bool DrawIconEx(IntPtr hdc, int x, int y, IntPtr hIcon, int cx, int cy, int step, IntPtr brush, int flags);

    [DllImport("gdi32.dll")]
    private static extern bool DeleteObject(IntPtr obj);

    [DllImport("user32.dll")]
    private static extern IntPtr MonitorFromPoint(POINT pt, int flags);

    // ------------------------------------------------------------------ capture sources

    /// <summary>Latest image of the primary screen.</summary>
    private interface IScreenCapture : IDisposable
    {
        int Width { get; }
        int Height { get; }
        /// <summary>Top-left of the screen in desktop coordinates (pointer position).</summary>
        Point Origin { get; }
        string Kind { get; }
        /// <summary>Time spent capturing / comparing (ms, diagnostics).</summary>
        double BusyMs { get; }
        /// <summary>Waits up to <paramref name="timeoutMs"/> for a change; true when the screen or the pointer changed.</summary>
        bool Acquire(int timeoutMs);
        /// <summary>Copies the latest image (top-down BGRA rows) into a <paramref name="width"/> × <paramref name="height"/> buffer.</summary>
        void CopyTo(IntPtr destination, int width, int height);
    }

    /// <summary>Desktop Duplication when Windows offers it, else GDI (virtual / remote displays, some multi-GPU machines).</summary>
    private static IScreenCapture OpenCapture()
    {
        try
        {
            return DesktopCapture.OpenPrimary();
        }
        catch (Exception e)
        {
            Log.Write($"Desktop duplication unavailable ({e.Message.Split('\n')[0].Trim()}): GDI capture");
            return new GdiCapture();
        }
    }

    /// <summary>
    /// Fallback: copies the composed screen with GDI <see cref="GdiCapture.FramesPerSecond"/> times per second (about
    /// 10 ms CPU each at 1080p) and compares with the previous image, so unchanged frames are not encoded again.
    /// </summary>
    private sealed class GdiCapture : IScreenCapture
    {
        public const int FramesPerSecond = 8;
        private readonly IntPtr _screen;
        private readonly IntPtr _memory;
        private readonly IntPtr _bitmap;
        private readonly IntPtr _old;
        private readonly IntPtr _bits;
        private byte[] _previous;
        private long _next;
        private POINT _pointer;

        public int Width { get; }
        public int Height { get; }
        public Point Origin { get; }
        public string Kind => "GDI";
        public double BusyMs { get; private set; }

        public GdiCapture()
        {
            var bounds = Screen.PrimaryScreen?.Bounds ?? throw new InvalidOperationException("No screen");
            Width = bounds.Width;
            Height = bounds.Height;
            Origin = bounds.Location;
            _screen = GetDC(IntPtr.Zero);
            _memory = CreateCompatibleDC(_screen);
            var header = new BITMAPINFOHEADER
            {
                biSize = Marshal.SizeOf<BITMAPINFOHEADER>(), biWidth = Width, biHeight = -Height, // top-down
                biPlanes = 1, biBitCount = 32,
            };
            _bitmap = CreateDIBSection(_screen, ref header, 0, out _bits, IntPtr.Zero, 0);
            if (_bitmap == IntPtr.Zero) throw new InvalidOperationException("CreateDIBSection failed");
            _old = SelectObject(_memory, _bitmap);
            _previous = new byte[Width * Height * 4];
        }

        public unsafe bool Acquire(int timeoutMs)
        {
            var wait = _next - Environment.TickCount64;
            if (wait > 0)
            {
                Thread.Sleep((int)Math.Min(wait, timeoutMs));
                if (_next > Environment.TickCount64) return false;
            }
            _next = Environment.TickCount64 + 1000 / FramesPerSecond;
            var started = Stopwatch.GetTimestamp();
            try
            {
                return Capture();
            }
            finally
            {
                BusyMs += Stopwatch.GetElapsedTime(started).TotalMilliseconds;
            }
        }

        private unsafe bool Capture()
        {
            GetCursorPos(out var pointer);
            var moved = pointer.X != _pointer.X || pointer.Y != _pointer.Y;
            _pointer = pointer;
            if (!BitBlt(_memory, 0, 0, Width, Height, _screen, Origin.X, Origin.Y, SRCCOPY)) return moved;
            var current = new ReadOnlySpan<byte>((void*)_bits, _previous.Length);
            if (current.SequenceEqual(_previous)) return moved;
            current.CopyTo(_previous);
            return true;
        }

        public unsafe void CopyTo(IntPtr destination, int width, int height)
        {
            var rows = Math.Min(height, Height);
            var rowBytes = Math.Min(width, Width) * 4;
            for (var y = 0; y < rows; y++)
                Buffer.MemoryCopy((byte*)_bits + y * (long)Width * 4, (byte*)destination + y * (long)width * 4, rowBytes, rowBytes);
        }

        public void Dispose()
        {
            SelectObject(_memory, _old);
            DeleteObject(_bitmap);
            DeleteDC(_memory);
            ReleaseDC(IntPtr.Zero, _screen);
        }

        private const int SRCCOPY = 0x00CC0020;

        [StructLayout(LayoutKind.Sequential)]
        private struct BITMAPINFOHEADER
        {
            public int biSize;
            public int biWidth;
            public int biHeight;
            public short biPlanes;
            public short biBitCount;
            public int biCompression;
            public int biSizeImage;
            public int biXPelsPerMeter;
            public int biYPelsPerMeter;
            public int biClrUsed;
            public int biClrImportant;
        }

        [DllImport("user32.dll")]
        private static extern IntPtr GetDC(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern int ReleaseDC(IntPtr hWnd, IntPtr hdc);

        [DllImport("user32.dll")]
        private static extern bool GetCursorPos(out POINT point);

        [DllImport("gdi32.dll")]
        private static extern IntPtr CreateCompatibleDC(IntPtr hdc);

        [DllImport("gdi32.dll")]
        private static extern bool DeleteDC(IntPtr hdc);

        [DllImport("gdi32.dll")]
        private static extern IntPtr CreateDIBSection(IntPtr hdc, ref BITMAPINFOHEADER info, uint usage, out IntPtr bits, IntPtr section, uint offset);

        [DllImport("gdi32.dll")]
        private static extern IntPtr SelectObject(IntPtr hdc, IntPtr obj);

        [DllImport("gdi32.dll")]
        private static extern bool BitBlt(IntPtr dest, int x, int y, int width, int height, IntPtr source, int sx, int sy, int rop);
    }

    /// <summary>DXGI Desktop Duplication: latest image of the primary screen in a CPU-readable texture.</summary>
    private sealed class DesktopCapture : IScreenCapture
    {
        private readonly ID3D11Device _device;
        private readonly ID3D11DeviceContext _context;
        private readonly IDXGIOutput1 _output;
        private IDXGIOutputDuplication? _duplication;
        private ID3D11Texture2D? _staging;
        private bool _hasFrame;
        private long _nextRetry;

        public int Width { get; private set; }
        public int Height { get; private set; }
        public Point Origin { get; private set; }
        public string Kind => "DXGI";
        public double BusyMs { get; private set; }

        private DesktopCapture(ID3D11Device device, ID3D11DeviceContext context, IDXGIOutput1 output)
        {
            _device = device;
            _context = context;
            _output = output;
            Duplicate();
            if (_duplication is null)
            {
                Dispose();
                throw new InvalidOperationException("Desktop duplication unavailable");
            }
        }

        public static DesktopCapture OpenPrimary()
        {
            const int MONITOR_DEFAULTTOPRIMARY = 1;
            var primary = MonitorFromPoint(default, MONITOR_DEFAULTTOPRIMARY);
            using var factory = DXGI.CreateDXGIFactory1<IDXGIFactory1>();
            for (uint a = 0; factory.EnumAdapters1(a, out var adapter).Success; a++)
            {
                using (adapter)
                {
                    for (uint o = 0; adapter.EnumOutputs(o, out var output).Success; o++)
                    {
                        using (output)
                        {
                            if (output.Description.Monitor != primary) continue;
                            D3D11.D3D11CreateDevice(adapter, DriverType.Unknown, DeviceCreationFlags.BgraSupport,
                                [FeatureLevel.Level_11_0, FeatureLevel.Level_10_1, FeatureLevel.Level_10_0], out ID3D11Device device, out ID3D11DeviceContext context).CheckError();
                            return new DesktopCapture(device!, context!, output.QueryInterface<IDXGIOutput1>());
                        }
                    }
                }
            }
            throw new InvalidOperationException("Primary screen not found");
        }

        private void Duplicate()
        {
            try
            {
                _duplication = _output.DuplicateOutput(_device);
            }
            catch (SharpGen.Runtime.SharpGenException e)
            {
                // Secure desktop (UAC, Ctrl+Alt+Del, lock screen), mode change: retried shortly.
                _duplication = null;
                _nextRetry = Environment.TickCount64 + 250;
                Log.Write($"Desktop duplication unavailable: {e.ResultCode}");
                return;
            }
            var mode = _duplication.Description.ModeDescription;
            var bounds = _output.Description.DesktopCoordinates;
            Origin = new Point(bounds.Left, bounds.Top);
            if (_staging is null || mode.Width != Width || mode.Height != Height)
            {
                _staging?.Dispose();
                Width = (int)mode.Width;
                Height = (int)mode.Height;
                _staging = _device.CreateTexture2D(new Texture2DDescription
                {
                    Width = mode.Width,
                    Height = mode.Height,
                    MipLevels = 1,
                    ArraySize = 1,
                    Format = Format.B8G8R8A8_UNorm,
                    SampleDescription = new SampleDescription(1, 0),
                    Usage = ResourceUsage.Staging,
                    CPUAccessFlags = CpuAccessFlags.Read,
                    BindFlags = BindFlags.None,
                });
                _hasFrame = false;
            }
        }

        public bool Acquire(int timeoutMs)
        {
            if (_duplication is null)
            {
                if (Environment.TickCount64 < _nextRetry)
                {
                    Thread.Sleep(timeoutMs);
                    return false;
                }
                Duplicate();
                if (_duplication is null) return false;
            }
            var result = _duplication.AcquireNextFrame((uint)timeoutMs, out var info, out var resource);
            if (result.Code == Vortice.DXGI.ResultCode.WaitTimeout.Code) return false;
            if (result.Failure)
            {
                _duplication.Dispose();
                _duplication = null;
                _nextRetry = 0;
                return false;
            }
            try
            {
                if (info.LastPresentTime != 0)
                {
                    var started = Stopwatch.GetTimestamp();
                    using var texture = resource.QueryInterface<ID3D11Texture2D>();
                    _context.CopyResource(_staging!, texture);
                    _hasFrame = true;
                    BusyMs += Stopwatch.GetElapsedTime(started).TotalMilliseconds;
                    return true;
                }
                return info.LastMouseUpdateTime != 0;
            }
            finally
            {
                resource.Dispose();
                _duplication.ReleaseFrame();
            }
        }

        public unsafe void CopyTo(IntPtr destination, int width, int height)
        {
            var bytes = (nuint)(width * (long)height * 4);
            if (!_hasFrame || _staging is null)
            {
                NativeMemory.Clear((void*)destination, bytes);
                return;
            }
            var map = _context.Map(_staging, 0, MapMode.Read, Vortice.Direct3D11.MapFlags.None);
            try
            {
                var rows = Math.Min(height, Height);
                var rowBytes = Math.Min(width, Width) * 4;
                if (rows < height || rowBytes < width * 4) NativeMemory.Clear((void*)destination, bytes);
                for (var y = 0; y < rows; y++)
                    Buffer.MemoryCopy((byte*)map.DataPointer + y * (long)map.RowPitch, (byte*)destination + y * (long)width * 4, rowBytes, rowBytes);
            }
            finally
            {
                _context.Unmap(_staging, 0);
            }
        }

        public void Dispose()
        {
            _duplication?.Dispose();
            _staging?.Dispose();
            _output.Dispose();
            _context.Dispose();
            _device.Dispose();
        }
    }
}
