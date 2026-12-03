# AMOS Team Desktop

Windows app for the two strategy-room machines (ADR-047). It shows only the team workspace of the AMOS server, signs in as
the team account the referee assigns to the machine (no password), and makes the team act when it must confirm
something. Other roles keep using the web.

## Reminder and lock

When the team has something to do (lineup / side confirmation, override answer, mandatory notice):

1. **Reminder** – the window comes up in front (also from the tray or minimized) with a yellow banner: the task, the time
   left and when the machine locks. The team can still minimize or hide it; while it is away the taskbar button flashes
   and a tray balloon reminds it every 30 s.
2. **Lock** (only with "enforce") – once `LockAfterSeconds` have passed since the task started, the window goes full
   screen on top of every window (escape keys blocked, other screens covered, red banner) until the team is done. A
   hidden window is shown again first.

The policy is the same for every machine: **Thiết bị → Nhắc và khóa máy phòng chiến thuật**, or the referee desk
(**Máy phòng chiến thuật → Nhắc và khóa máy**). Default: enforce, 60 s; 0 = lock at once. The referee desk also shows each
app window (locked / reminding / hidden…) and has **Mở khóa** (the current task no longer locks the machine; the reminder
stays) and **Ẩn cửa sổ** (unlock and hide to the tray). Commands reach the machine at once through realtime while a team
is signed in, otherwise with the next poll (≤ 3 s). When the task is done the window goes back to where it was (tray,
minimized).

## Build

```powershell
dotnet build src/desktop/Amos.TeamDesktop
```

Single file for the machines (needs the WebView2 Runtime, built into Windows 11):

```powershell
dotnet publish src/desktop/Amos.TeamDesktop -c Release -r win-x64 --self-contained -p:PublishSingleFile=true -o src/desktop/Amos.TeamDesktop/bin/publish
```

The project is not part of `Amos.sln` and not in the server Docker image.

## Install on a strategy-room machine

1. Copy `AmosTeamDesktop.exe` to the machine (e.g. `C:\AMOS\`) and run it. Settings opens on the first run.
2. Enter the machine name (e.g. "Phòng chiến thuật 1") and the AMOS address, test the connection, then **Đăng ký máy**
   with an account that has `Devices.Manage`. Keep "Khởi động cùng Windows" on.
3. Set the shared referee PIN once in AMOS: **Thiết bị → PIN app phòng chiến thuật**. Settings, Exit and the emergency
   unlock (Ctrl+Shift+F12, 2 minutes) ask for it.

Local data: `%LOCALAPPDATA%\AMOS\TeamDesktop\settings.json` (also the last reminder / lock policy, so it applies
before the page has loaded). For tests, the environment variable `AMOS_TEAMDESKTOP_PROFILE=<name>` runs a separate copy
with its own settings folder (`TeamDesktop-<name>`). The machine secret and the PIN cache are encrypted with
Windows DPAPI for the current user. Diagnostics go to `app.log` in the same folder (start, page loads, WebView2
process failures, lock/unlock; never the secret or the PIN). If the window stays blank, use **Tải lại trang** in the tray
menu and send `app.log`.

## Limits

- Ctrl+Alt+Del and the Windows lock screen cannot be blocked by an app.
- If "Mật khẩu khi đội xác nhận" is on, the team still types its password when confirming.
- Offline, the PIN check falls back to the hash of the last PIN verified on that machine.
