using static Amos.TeamDesktop.NativeMethods;

namespace Amos.TeamDesktop;

/// <summary>
/// While the team must confirm, blocks the keys that leave the window: Windows keys, Alt+Tab, Alt+Esc, Ctrl+Esc,
/// Ctrl+Shift+Esc (Task Manager) and Alt+F4. Ctrl+Alt+Del cannot be blocked by any application (Windows security).
/// Ctrl+Shift+F12 raises <see cref="EmergencyRequested"/> (referee PIN releases the machine).
/// </summary>
internal sealed class KeyboardLock : IDisposable
{
    private const int VK_TAB = 0x09, VK_ESCAPE = 0x1B, VK_F4 = 0x73, VK_F12 = 0x7B, VK_LWIN = 0x5B, VK_RWIN = 0x5C,
        VK_CONTROL = 0x11, VK_SHIFT = 0x10;

    private readonly LowLevelKeyboardProc _proc;
    private IntPtr _hook = IntPtr.Zero;

    public event Action? EmergencyRequested;

    public KeyboardLock() => _proc = HookCallback;

    public bool Active => _hook != IntPtr.Zero;

    public void Enable()
    {
        if (_hook != IntPtr.Zero) return;
        _hook = SetWindowsHookEx(WH_KEYBOARD_LL, _proc, CurrentModule(), 0);
    }

    public void Disable()
    {
        if (_hook == IntPtr.Zero) return;
        UnhookWindowsHookEx(_hook);
        _hook = IntPtr.Zero;
    }

    public void Dispose() => Disable();

    private IntPtr HookCallback(int nCode, IntPtr wParam, IntPtr lParam)
    {
        if (nCode == HC_ACTION)
        {
            var info = System.Runtime.InteropServices.Marshal.PtrToStructure<KBDLLHOOKSTRUCT>(lParam);
            var key = (int)info.vkCode;
            var alt = (info.flags & LLKHF_ALTDOWN) != 0;
            var ctrl = (GetAsyncKeyState(VK_CONTROL) & 0x8000) != 0;
            var shift = (GetAsyncKeyState(VK_SHIFT) & 0x8000) != 0;
            var down = wParam == WM_KEYDOWN || wParam == WM_SYSKEYDOWN;

            if (down && ctrl && shift && key == VK_F12)
            {
                EmergencyRequested?.Invoke();
                return 1;
            }

            var block = key is VK_LWIN or VK_RWIN
                        || (alt && key is VK_TAB or VK_ESCAPE or VK_F4)
                        || (ctrl && key == VK_ESCAPE);
            if (block) return 1;
        }
        return CallNextHookEx(_hook, nCode, wParam, lParam);
    }
}
