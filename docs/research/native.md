# Native layer research (Rust engine + on-demand Tauri UI)

Date: 2026-12-25. Toolchain checked: Rust/cargo 1.94.1 (Windows 11 26200).

**Evidence labels**

- **[M]** measured or run here on 2026-12-25 (method in [§13](#13-memory-measured)).
- **[S]** read in the published crate source or the upstream repository file.
- **[D]** vendor documentation or an upstream issue, linked.
- **[I]** inference or general API knowledge, not checked against a source in this pass. Needs a test before anyone relies on it.

**Table conventions**

- Version and date come from the crates.io API (`/api/v1/crates/<name>`) on 2026-12-25.
- "Deps W/M/L" is the number of unique transitive normal dependencies for Windows MSVC / macOS arm64 / Linux gnu, from `cargo tree -e normal` with default features unless noted **[M]**. Proc-macro and build-time helpers pulled in by normal edges are counted. It overstates the marginal cost when crates share dependencies.
- "Signal" is GitHub stars, last push, and open issues plus PRs.

## 0. Conclusions that change the plan

1. **The two-process split is not needed to hit the memory goal on Windows.** A Tauri 2.13.1 process whose only window was destroyed fell to 4.5 MB private / 3.1 MB private working set, with every WebView2 process gone and 0 ms CPU in 20 s **[M]**. After 15 open/destroy cycles it sat at 5.0 / 3.6 MB **[M]**. A native tray process is 1.4–1.5 / 1.0–1.1 MB **[M]**. Both are far below 30 MB.
   The split still buys crash isolation, 1–4 threads instead of about 25, and no GTK/WebKit libraries in the Linux background process. It costs IPC, a second binary to sign, and a harder update. **Linux and macOS were not measured, and they should decide this.**
2. **Hiding is not closing.** A hidden Tauri window keeps 7 processes, 150 MB private / 66 MB private working set and measurable CPU **[M]**. The window must be destroyed or the process must exit.
3. **The NSIS template only stops the main binary.** `CheckIfAppIsRunning` is called for `${MAINBINARYNAME}.exe` only; `externalBin` files are then copied with a plain `File` **[S]**. A running engine will be locked. Installer hooks have to stop it (§12).
4. **`active-win-pos-rs` is out**: on Linux it unconditionally depends on `hyprland`, which is GPL-3.0-or-later **[S]** ([#47](https://github.com/dimusic/active-win-pos-rs/issues/47)).
5. **GNOME Wayland has no supported way to read the focused window** without a Shell extension. KWin and COSMIC each need their own backend (§4).
6. **MSRV traps on Rust 1.94.** `sysinfo` 0.40.5 needs 1.95. A fresh `tauri-build` 2.8.1 resolution picks `cargo-platform` 0.3.5, which needs 1.97, and the build fails **[M]**. Setting `resolver.incompatible-rust-versions = "fallback"` (the default under `resolver = "3"` / edition 2024) fixed it **[M]**. Commit `Cargo.lock`.

## 1. Tray

| Candidate | Version (date) | Licence | Signal | Deps W/M/L | Platforms |
|---|---|---|---|---|---|
| [tray-icon](https://crates.io/crates/tray-icon) | 0.29.0 (2026-12-23) | MIT OR Apache-2.0 | 431★, 2026-12-24, 53 | 15/29/70 (Linux with `ksni` feature: 90, no GTK) | W, M, L |
| [muda](https://crates.io/crates/muda) | 0.22.3 (2026-12-17) | Apache-2.0 OR MIT | 438★, 2026-12-23, 38 | 14/26/54 | W, M, L (GTK) |
| [ksni](https://crates.io/crates/ksni) | 0.4.0 (2026-12-24) | Unlicense | 175★, 2026-12-25, 0 | L 37 (tokio), 36 (`zruntime`) | Linux/BSD, pure D-Bus |
| [trayicon](https://crates.io/crates/trayicon) | 0.4.1 (2026-06-02) | MIT | about 8.5k downloads/90 d | not counted | W, M, L |
| [betrayer](https://crates.io/crates/betrayer) | 0.4.1 (2025-04-16) | MIT | 267 downloads/90 d | not counted | W, M, L |
| hand-written `Shell_NotifyIconW` | [windows-sys](https://crates.io/crates/windows-sys) 0.61 or 0.101 | MIT OR Apache-2.0 | Microsoft | 2 | W |

**Event loop**

- Windows: `tray-icon` creates its own hidden tool window and handles `TaskbarCreated`, so it survives an Explorer restart **[S]**. It works with a plain `GetMessageW` loop, without tao or winit **[M]**. The same loop serves `SetWinEventHook`, `RegisterHotKey` and power broadcasts.
- macOS: needs a main-thread `NSApplication` run loop. objc2-app-kit is enough; tao is not required **[I]**.
- Linux: `ksni` needs only an async task or its `blocking` feature. The `libappindicator` backend, still the **default** in tray-icon 0.29 **[S]**, needs GTK3 and a GTK main loop.
- [tao](https://crates.io/crates/tao) 0.38.0 (2026-11-24, Apache-2.0, 60/55/101 deps) and [winit](https://crates.io/crates/winit) 0.30.13 (2026-03-02, Apache-2.0, 13/29/68 deps; 0.31 still beta) are not needed in the engine. tao below 0.37.2 has [RUSTSEC-2026-0717](https://rustsec.org/advisories/RUSTSEC-2026-0717) (null dereference when no X display opens).

**GTK cost.** Tauri on Linux links gtk, webkit2gtk and, by default, libappindicator. The `linux-ksni` feature exists but resolves to tray-icon 0.27 with ksni 0.3.9 on zbus 5 **[M]**, while ksni 0.4 is on zbus 6. Taking `ksni` directly in the engine avoids the version skew.

**Bugs that matter**

- Opening the menu runs a nested modal loop. Framework idle callbacks do not fire while it is open ([#358](https://github.com/tauri-apps/tray-icon/issues/358)). Keep timers and Discord IPC off the UI thread.
- Setters used to panic with `RefCell already borrowed` while a menu was open ([#400](https://github.com/tauri-apps/tray-icon/issues/400), closed). Use 0.29 or newer.
- macOS 26: dropping the last `TrayIcon` off the main thread crashes ([#350](https://github.com/tauri-apps/tray-icon/issues/350), open; the reporter saw 1,109 crashes). Reachable through Tauri's `Send` wrapper, not from safe use of the crate.
- Linux: some hosts only show the icon if a menu is set ([#336](https://github.com/tauri-apps/tray-icon/issues/336)). Flatpak needs `--talk-name=org.kde.StatusNotifierWatcher` ([#376](https://github.com/tauri-apps/tray-icon/issues/376)).
- Stock GNOME has no StatusNotifier host, so the tray needs the AppIndicator extension **[I]**. The app must stay usable without a tray: launching it again opens the UI.
- ksni 0.4.0 is one day old and has breaking changes. It passes the XDG activation token to click callbacks **[S]**. Forward that token to the UI process, or KWin will refuse to raise the window ([#420](https://github.com/tauri-apps/tray-icon/issues/420)).

**Verdict**

- **Use** `tray-icon` 0.29 on Windows and macOS. It cost +0.1 MB private and +139 KB of binary over hand-written code **[M]**, which does not justify owning Win32 and AppKit menus.
- **Use** `ksni` 0.4 directly on Linux behind the same internal trait.
- **Reject** muda on its own (tray-icon re-exports it), tao/winit in the engine, `trayicon` and `betrayer` (low adoption), and the libappindicator backend.

## 2. Autostart

| Candidate | Version (date) | Licence | Signal | Deps W/M/L |
|---|---|---|---|---|
| [auto-launch](https://crates.io/crates/auto-launch) | 0.6.1 (2026-12-04) | MIT | 138★, 2026-12-04, 4 | 11/24/11 |
| [tauri-plugin-autostart](https://crates.io/crates/tauri-plugin-autostart) | 2.7.0 (2026-10-01) | Apache-2.0 OR MIT | plugins-workspace 1,875★, 2026-12-25 | 208/214/242 including tauri |
| [smappservice-rs](https://crates.io/crates/smappservice-rs) | 0.1.3 (2025-05-27) | MIT | 13★, no push since release | 16 (macOS) |

**What auto-launch writes [S]**

| OS | Location | Notes |
|---|---|---|
| Windows | `…\CurrentVersion\Run` value plus an "enabled" blob in `…\Explorer\StartupApproved\Run` | The default mode `Dynamic` tries **HKLM first**, then HKCU. Set `WindowsEnableMode::CurrentUser`. `is_enabled` honours a Task Manager disable, but `enable()` overwrites it. |
| macOS | `~/Library/LaunchAgents/<name>.plist` (default), or AppleScript login item, or SMAppService | SMAppService mode only registers `mainAppService`, i.e. the running app, not a helper agent. |
| Linux | `.desktop` file in the XDG autostart directory, or a systemd user unit | Use 0.6.1 or newer: 0.6.0 did not quote `Exec` paths with spaces. The systemd unit was still unquoted ([#40](https://github.com/zzzgydi/auto-launch/issues/40)). |

`tauri-plugin-autostart` registers the *current* executable **[S]**, which would be the UI, not the engine.

**macOS.** [SMAppService](https://developer.apple.com/documentation/servicemanagement/smappservice) (macOS 13+) is the right API for a helper: put a plist in `Contents/Library/LaunchAgents` with `BundleProgram` pointing at the engine, then register it as an agent ([Apple guide](https://developer.apple.com/documentation/servicemanagement/updating-helper-executables-from-earlier-versions-of-macos)). `smappservice-rs` exposes `ServiceType::Agent` **[S]**. After an update that changes the agent executable, the service may need re-registering ([forum thread](https://developer.apple.com/forums/thread/745412)). Whether deleting the app cleans the entry on macOS 26/27 was not confirmed.

**Flatpak.** Use the [Background portal](https://flatpak.github.io/xdg-desktop-portal/docs/doc-org.freedesktop.portal.Background.html): `RequestBackground` with `autostart=true` and `commandline`. `ashpd` wraps it. Writing to `~/.config/autostart` from the sandbox is not an option.

**Uninstall cleanup**

- Tauri's NSIS uninstaller deletes only the HKCU `Run` value named exactly `${PRODUCTNAME}`, and only when not updating **[S]**. Name our value the same, and delete the `StartupApproved` value ourselves in a hook.
- deb/rpm cannot safely clean per-user files from a package script. Write the `.desktop` file with `TryExec=` so a missing binary is ignored by the session **[I]**.
- macOS drag-to-trash runs no code. Offer an in-app "Remove Presence Studio" action.

**Verdict:** **use** `auto-launch` 0.6.1 on Windows and Linux from the engine, with `CurrentUser` and XDG modes. **Use** `smappservice-rs` on macOS, or 50 lines over `objc2-service-management` if it stays unmaintained. **Reject** the Tauri plugin.

## 3. Global shortcuts

| Candidate | Version (date) | Licence | Signal | Deps W/M/L | Platforms |
|---|---|---|---|---|---|
| [global-hotkey](https://crates.io/crates/global-hotkey) | 0.11.0 (2026-12-03) | Apache-2.0 OR MIT | 267★, 2026-12-23, 61 (many are automated RUSTSEC reports) | 15/18/18 | W, M, **X11 only** |
| [tauri-plugin-global-shortcut](https://crates.io/crates/tauri-plugin-global-shortcut) | 2.4.1 (2026-10-10) | Apache-2.0 OR MIT | as above | needs tauri | same limits |
| [ashpd](https://crates.io/crates/ashpd) (portal) | 0.14.3 (2026-11-21) | MIT | 389★, 2026-12-21, 19 | L 35 | Wayland/Flatpak |

- Wayland is still open after four years ([#28](https://github.com/tauri-apps/global-hotkey/issues/28)). An evdev proposal was closed ([#219](https://github.com/tauri-apps/global-hotkey/issues/219)).
- The [GlobalShortcuts portal](https://flatpak.github.io/xdg-desktop-portal/docs/doc-org.freedesktop.portal.GlobalShortcuts.html) is at version 2. `BindShortcuts` can be attempted once per session and usually shows a dialog, so the **user** picks the key and our setting is only a suggestion. A non-sandboxed app should first call [`host.portal.Registry.Register`](https://github.com/flatpak/xdg-desktop-portal/blob/main/data/org.freedesktop.host.portal.Registry.xml) with an app id that matches an installed `.desktop` file.
- Backends: GNOME has shipped fixes for it through [49 to 51](https://gitlab.gnome.org/GNOME/xdg-desktop-portal-gnome/-/blob/main/NEWS). Hyprland's portal file [lists it](https://github.com/hyprwm/xdg-desktop-portal-hyprland/blob/master/hyprland.portal). COSMIC's portal file [does not](https://github.com/pop-os/xdg-desktop-portal-cosmic/blob/master/data/cosmic.portal). KDE supports it **[I]**.
- On Windows, release detection polls every 50 ms while a key is held (0.8.0 changelog **[S]**). Idle cost is zero.

**Verdict:** **use** `global-hotkey` 0.11 for Windows, macOS and X11, and `ashpd` for Wayland. Make shortcuts off by default and hide the setting when neither backend works.

## 4. Active window, app launch and exit

### Crates

| Candidate | Version (date) | Licence | Signal | Deps W/M/L | Verdict |
|---|---|---|---|---|---|
| [active-win-pos-rs](https://crates.io/crates/active-win-pos-rs) | 0.11.0 (2026-05-26) | MIT OR Apache-2.0, **GPL dependency on Linux** | 156★, 2026-05-26, 8 | 4/17/75 | **Reject**: GPL; polling only; stale result on macOS from a background process ([#49](https://github.com/dimusic/active-win-pos-rs/issues/49)) |
| [x-win](https://crates.io/crates/x-win) | 5.8.1 (2026-12-09) | MIT | 96★, 2026-12-09, 3 | 30/20/117 | **Reject**: no `SetWinEventHook` or observer in the source **[S]**, so polling only; `image` and libxcb on Linux; GNOME needs its own extension, not published ([#68](https://github.com/miniben-90/x-win/issues/68)). Good reference for the GNOME extension |
| `active-window` | not on crates.io | – | – | – | **Reject**: does not exist |
| [windows-sys](https://crates.io/crates/windows-sys) | 0.101.0 (2026-11-30) | MIT OR Apache-2.0 | 13,126★ | 2 | **Use**, pinned to 0.61 to share one copy with muda (`>=0.60, <=0.61`) |
| [windows](https://crates.io/crates/windows) | 0.101.0 (2026-11-30) | MIT OR Apache-2.0 | 13,126★ | 17 | **Use** only for WinRT (§6) |
| [objc2-app-kit](https://crates.io/crates/objc2-app-kit) | 0.3.2 (2025-10-04) | Zlib OR Apache-2.0 OR MIT | 1,119★, 2026-12-10 | M 15 | **Use** |
| [x11rb](https://crates.io/crates/x11rb) | 0.14.0 (2026-07-16) | MIT OR Apache-2.0 | 439★, 2026-12-14 | L 6 | **Use**: pure Rust, no libxcb |
| [wayland-client](https://crates.io/crates/wayland-client) 0.31.15 (2026-07-22) + [-protocols](https://crates.io/crates/wayland-protocols) 0.32.13 + [-wlr](https://crates.io/crates/wayland-protocols-wlr) 0.3.12 | see left | MIT | 1,478★, 2026-12-09 | L 16 | **Use** |

### Event sources

**Windows.** [`SetWinEventHook`](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setwineventhook) for `EVENT_SYSTEM_FOREGROUND`, flags `WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS`. The calling thread needs a message loop; events arrive in order on that thread, and the callback can be re-entered. No measurable memory or idle CPU **[M]**. Then `GetWindowThreadProcessId` → `OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE)` → `QueryFullProcessImageNameW`. For title changes, add a second hook on `EVENT_OBJECT_NAMECHANGE` scoped to the foreground PID only; a global one is noisy. UWP windows resolve to `ApplicationFrameHost.exe`, so look up the child `CoreWindow` **[I]**.

**macOS.** `NSWorkspace` notifications `didActivateApplication`, `didLaunchApplication`, `didTerminateApplication` on the main run loop. Read the app from the notification; `frontmostApplication` is stale without a running run loop (#49 above). Old Apple-list reports say launch/terminate notifications skip `LSUIElement` apps and suggest KVO on `runningApplications` ([2013 thread](https://lists.apple.com/archives/cocoa-dev/2013/Jul/msg00590.html)); test this. The app name and bundle id should need no permission **[I]**. **Window titles do**: `kCGWindowName` is gated by Screen Recording ([forum](https://developer.apple.com/forums/thread/126860)); the alternative is Accessibility. Make titles an explicit opt-in.

**X11.** Select `PropertyChangeMask` on the root window and react to `_NET_ACTIVE_WINDOW`; read `_NET_WM_PID`, `WM_CLASS`, `_NET_WM_NAME`. The PID is client-supplied and may be wrong or namespaced in a sandbox **[I]**.

**Wayland** (compositor data from [wayland-explorer](https://github.com/vially/wayland-explorer/tree/main/src/data/compositors), read 2026-12-25):

| Compositor | wlr-foreign-toplevel | ext-foreign-toplevel-list | ext-idle-notify | Focus route |
|---|---|---|---|---|
| Sway 1.11, Hyprland 0.57, niri 26.04, labwc 0.20, river 0.5 | v3 | v1 | v2 | wlr protocol, `activated` state |
| Wayfire 0.9 | v3 | no | v1 | wlr protocol |
| COSMIC 1.11 | no | v1 | v2 | `zcosmic_toplevel_info_v1` v3 |
| KWin 6.7 | no | no | v2 | KWin script, or restricted protocol |
| Mutter 51 | no | no | **no** | Shell extension only |

- `ext-foreign-toplevel-list` lists title and app id but has **no focus state** ([protocol](https://wayland.app/protocols/ext-foreign-toplevel-list-v1)), so it cannot replace the wlr protocol here.
- KWin: `org_kde_plasma_window_management` is on the restricted list in [`wayland_server.cpp`](https://invent.kde.org/plasma/kwin/-/blob/master/src/wayland_server.cpp) and must be requested through `X-KDE-Wayland-Interfaces` in an installed `.desktop` file ([KWin list](https://mail.kde.org/pipermail/kwin/2024-January/005304.html)). A KWin script with the `windowActivated` signal and [`callDBus`](https://develop.kde.org/docs/plasma/kwin/api/) pushes events without that and also works for an AppImage. Prefer the script.
- GNOME: `org.gnome.Shell.Introspect` admits only the two portal backends or unsafe mode ([introspect.js](https://gitlab.gnome.org/GNOME/gnome-shell/-/blob/main/js/misc/introspect.js)). A small optional extension that emits a D-Bus signal is the only route. It must be published and re-certified for each GNOME release.
- No route: fall back to process-based detection and say so in the UI.

### Process exit and launch without scanning

| OS | Exit | Launch |
|---|---|---|
| Windows | `OpenProcess(SYNCHRONIZE)` + `RegisterWaitForSingleObject`; one handle per *watched* app, no polling. Elevated or protected processes may refuse; then re-check on foreground change **[I]** | Foreground hook covers apps with a window. `EVENT_OBJECT_SHOW` covers ones that open unfocused. WMI process-start and ETW need admin; WMI `__InstanceCreationEvent WITHIN n` is polling in another process **[I]** |
| macOS | `didTerminateApplication`, or a kqueue `EVFILT_PROC`/`NOTE_EXIT` source for a PID **[I]** | `didLaunchApplication` |
| Linux | `pidfd_open` + epoll (`rustix` 1.1.7, 2026-12-22, wraps it) | Toplevel events. The netlink proc connector allows non-root listeners since **6.6**: `NL_CFG_F_NONROOT_RECV` is present in [v6.6 connector.c](https://github.com/torvalds/linux/blob/v6.6/drivers/connector/connector.c) and absent in v6.5 **[S]**. It still requires the initial user and PID namespace, so not inside Flatpak |

- Take one process snapshot at engine start and one after resume, to find apps that were already running. If a rule targets a windowless process on an OS without an event source, use a slow snapshot (15–30 s) only while such a rule is enabled.
- [sysinfo](https://crates.io/crates/sysinfo) 0.40.5 (2026-11-30, MIT, 20/10/3 deps) needs Rust 1.95 and is scan-oriented. **Reject**; call Toolhelp, `/proc` and `NSWorkspace` directly.

**Verdict:** write our own small `detect` crate, one module per backend. This is the largest piece of custom native work in the project.

## 5. Idle and power events

| Candidate | Version (date) | Licence | Signal | Deps W/M/L | Verdict |
|---|---|---|---|---|---|
| [user-idle](https://crates.io/crates/user-idle) | 0.6.0 (2023-10-18) | MIT OR Apache-2.0 | 23★, last push 2024-04 | 4/10/3 | **Reject**: stale; subtracts 32-bit `GetTickCount` values with plain `-`, which panics at the 49.7-day rollover when overflow checks are on **[S]** |
| [user-idle2](https://crates.io/crates/user-idle2) | 0.6.2 (2025-05-28) | MIT OR Apache-2.0 | no repository listed | 4/10/5 | **Reject** |
| [user-idle-time](https://crates.io/crates/user-idle-time) | 0.7.0 (2025-03-27) | MIT OR Apache-2.0 | 0★ | 5/2/4 | **Reject** |
| [system-idle-time](https://crates.io/crates/system-idle-time) | 1.0.4 (2025-11-30) | MIT | 2★ | 3/4/69 | **Reject**: 69 crates on Linux |

Each is a wrapper over one or two calls, and all are "ask now" APIs. **Write it directly** (about 100 lines).

- Windows `GetLastInputInfo` and macOS `CGEventSourceSecondsSinceLastEventType` have no "became idle" event. **Do not poll on a fixed period.** Sleep until `threshold − current_idle`, check, then sleep again. For a 10-minute threshold that is at most one wake-up per 10 minutes while active. Once idle, detecting the return needs a short timer (2–5 s) or, on Windows, a temporary raw-input registration. Use `wrapping_sub` on the 32-bit ticks.
- X11: XScreenSaver extension via x11rb. A SYNC `IDLETIME` counter alarm gives true events in both directions **[I]**.
- Wayland: [`ext-idle-notify-v1`](https://wayland.app/protocols/ext-idle-notify-v1) sends idle and resumed events; present on every compositor in the table above except Mutter. For GNOME use `org.gnome.Mutter.IdleMonitor` (`AddIdleWatch`, `AddUserActiveWatch`) on D-Bus **[I]**.
- Sleep/resume and lock: Windows `WM_POWERBROADCAST` and `WM_WTSSESSION_CHANGE` on the engine window (power broadcasts do not reach message-only windows, so keep it a normal hidden window); macOS `NSWorkspaceWillSleep` / `DidWake`; Linux logind `PrepareForSleep` **[I]**. On resume: reconnect Discord, take a process snapshot, recompute timestamps.

## 6. Media metadata

| Candidate | Version (date) | Licence | Signal | Deps W/M/L | Verdict |
|---|---|---|---|---|---|
| GSMTC via [windows](https://crates.io/crates/windows) | 0.62.2 tested; 0.101.0 latest | MIT OR Apache-2.0 | Microsoft | 17 | **Use** |
| [mpris](https://crates.io/crates/mpris) | 2.1.0 (2026-04-18) | Apache-2.0 | 95★, 2026-04-18, 10 | L 12 | **Reject**: depends on the `dbus` crate, so libdbus **[S]**. zbus is already present through ksni |
| [zbus](https://crates.io/crates/zbus) | 6.8.0 (2026-12-19) | MIT | 61.8M downloads/90 d | L 28 | **Use** for MPRIS, logind and Mutter. Stay on 6.x: `zvariant` and `zbus_names` 5-era crates are flagged unmaintained ([RUSTSEC-2026-0370](https://rustsec.org/advisories/RUSTSEC-2026-0370)) |
| [souvlaki](https://crates.io/crates/souvlaki) | 0.9.3 (2026-10-27) | MIT | 284k downloads/90 d | 16/19/11 | **Reject**: publishes our own media state, does not read others' **[I]** |
| [mediaremote-adapter](https://github.com/ungive/mediaremote-adapter) | v0.9.1 (2026-11-27) | BSD-3-Clause | 332★, 6 open | – (Perl + framework) | **Use**, optional and off by default |
| [media-remote](https://crates.io/crates/media-remote) | 0.5.2 (2026-06-26) | MIT | 24★, 2026-07-23, 0 | M 49 without artwork, 122 with | Reference only: wraps the same adapter and `expect`s on spawn failure **[S]** |

- **Windows.** `GlobalSystemMediaTransportControlsSessionManager` works from an unpackaged exe with no manifest or capability: `RequestAsync`, `GetSessions` and `CurrentSessionChanged` all succeeded **[M]**. The [`globalMediaControl` capability](https://learn.microsoft.com/en-us/uwp/api/windows.media.control.globalsystemmediatransportcontrolssessionmanager) matters for packaged apps. Cost: +0.75 MB private, +3 threads, +56 handles **[M]**. Subscribe to `MediaPropertiesChanged` and `PlaybackInfoChanged` only while a profile uses `{artist}` or `{track}`.
- **macOS.** Since 15.4 direct MediaRemote reads need an Apple entitlement. The adapter runs `/usr/bin/perl`, which is entitled, and streams JSON. Its README badge reports a successful test on macOS 27.0 on 2026-09-04. Costs: a permanent extra Perl process while enabled, a private framework, a workaround Apple can close at any time, and no App Store. Gate it behind the adapter's `test` command. Safer fallback: AppleScript for Music and Spotify, with an Automation prompt per app **[I]**.
- **Linux.** MPRIS over zbus: match `PropertiesChanged` on `/org/mpris/MediaPlayer2` and `NameOwnerChanged`. Pure events.
- **Privacy.** GSMTC and MPRIS also expose browser tabs. Provide a per-app allow-list.

## 7. Icon extraction

| Candidate | Version (date) | Licence | Signal | Deps W/M/L | Verdict |
|---|---|---|---|---|---|
| [file_icon_provider](https://crates.io/crates/file_icon_provider) | 1.0.3 (2026-12-04) | MIT | 18★, 2026-12-04, 0 | 18/18/30 | **Use, in the UI process only**. RGBA at a requested size through `IShellItemImageFactory` / `NSWorkspace`. MSRV 1.92. Linux needs gio and gdk-pixbuf, which the UI already links |
| [windows-icons](https://crates.io/crates/windows-icons) | 0.4.0 (2026-08-06) | MIT | no repository listed on crates.io | 34 | **Reject** as default; keep in mind for UWP and app-execution aliases, which it handles **[S]** |
| [systemicons](https://crates.io/crates/systemicons) | 0.9.13 (2024-11-12) | MIT | stale | 29/19/59 | **Reject** |
| [exeico](https://crates.io/crates/exeico) | 0.1.3 (2025-07-21) | MIT | 129 downloads/90 d | not counted | **Reject** |

Shell icon calls load third-party shell extensions into the calling process **[I]**. That is the main reason to keep them out of the engine. Cache PNGs by path + mtime + size. For Discord, a local icon must still become an asset key or a public URL.

## 8. Storage

Test data: 5,000 synthetic profiles of about 770 bytes each. All figures **[M]**; baseline is the hook + tray process at 1.40 MB private / 0.98 MB private working set / 107 KB exe.

| Option | Version (date) | Licence | Deps | Exe | Private / private WS | File | Startup work |
|---|---|---|---|---|---|---|---|
| JSON, whole library in RAM | serde_json 1 | MIT OR Apache-2.0 | 11 | 177 KB | 9.74 / 8.55 MB | 3.9 MB | 15 ms |
| JSON streamed, index only (id, name, rules) | serde_json 1 | same | 11 | 156 KB | 3.29 / 2.68 MB | 3.9 MB | 17 ms |
| [rusqlite](https://crates.io/crates/rusqlite) bundled, 512 KB cache | 0.44.0 (2026-12-10), SQLite 3.55.0 | MIT; SQLite public domain | 9 | 1,244 KB | 3.32 / 2.82 MB | 4.1 MB | 3.2 ms incl. a `LIKE` scan |
| [redb](https://crates.io/crates/redb), 1 MB cache | 5.0.1 (2026-12-02) | MIT OR Apache-2.0 | 1–2 | 656 KB | 4.37 / 2.91 MB | 4.5 MB | 16 µs point read |
| [fjall](https://crates.io/crates/fjall) | 3.1.13 (2026-10-25) | MIT OR Apache-2.0 | 40–42 | – | – | – | not tested, LSM is oversized here |

Signals: rusqlite 4,631★, 2026-12-23. redb 5,102★, 2026-12-20, 4 open.

- redb notes: file growth after updates ([#1729](https://github.com/cberner/redb/issues/1729), open); a corrupt file could allocate up to 4 GiB before failing ([#1503](https://github.com/cberner/redb/issues/1503), closed). A database can normally be opened by one process at a time **[I]**, which is awkward with a UI and an engine.
- Atomic file writes: [atomic-write-file](https://crates.io/crates/atomic-write-file) 0.3.1 (2026-08-11, **BSD-3-Clause**, 7/9/10 deps, 35★) or [tempfile](https://crates.io/crates/tempfile) 3.27.0 (2026-03-11, MIT OR Apache-2.0, 7/9/9 deps, 336M downloads/90 d). **Use tempfile**: temp file in the same directory, `sync_all`, `persist`. On Unix also fsync the directory. On Windows retry on sharing violations from antivirus.
- [toml_edit](https://crates.io/crates/toml_edit) 0.25.22 (2026-12-17, 8 deps) is worth adding only if people edit files by hand and comments must survive.

**Verdict:** **use rusqlite (bundled)** for the library, history and rules, with **only the engine opening the file** and the UI going through IPC. It gives search, migrations and crash safety for 1.1 MB of binary. Use JSON for import/export/sharing and one small settings file written with tempfile. Keep only active rules in RAM. If the 1.1 MB ever matters, streamed JSON plus an in-memory index is the fallback. **Reject** redb and fjall.

## 9. Local IPC

| Candidate | Version (date) | Licence | Signal | Deps W/M/L |
|---|---|---|---|---|
| [interprocess](https://crates.io/crates/interprocess) | 2.4.11 (2026-11-30) | 0BSD OR Apache-2.0 | 621★, 2026-11-30, 9 | 6/3/3 sync, 18/14/14 tokio |
| Hand-written pipe / Unix socket | windows-sys + std | – | – | 2/0/0 |

**interprocess, relevant facts**

- Good defaults: rejects remote clients, sets `FILE_FLAG_FIRST_PIPE_INSTANCE` on the first instance, offers `security_descriptor()` on Windows, `mode()` on Unix, and `peer_creds()` **[S]**.
- Pipe buffers for local sockets are fixed at 512 bytes, so a writer blocks when the peer is not reading ([#112](https://github.com/kotauskas/interprocess/issues/112), open). A dropped stream with an idle peer delays the close of later ones ([#111](https://github.com/kotauskas/interprocess/issues/111), open). `Ok(0)` is ambiguous on nonblocking reads ([#110](https://github.com/kotauskas/interprocess/issues/110), open).
- `accept` could return with no client before the fix for [#101](https://github.com/kotauskas/interprocess/issues/101). Pin 2.4.11 or newer.
- The client never sets `SECURITY_SQOS_PRESENT` (no such flag in the source **[S]**), so a fake server could impersonate the connecting user token. A claimed security report ([#102](https://github.com/kotauskas/interprocess/issues/102)) was closed because nothing was submitted.

**Verdict:** **use interprocess 2.4.11, sync API, dedicated threads, blocking mode**, behind our own `Transport` trait so a 250-line hand-written pipe can replace it if #111 or #112 bites. Always read continuously and use length-prefixed frames with a size cap (for example 1 MB).

**Security checklist**

- *Windows*: pipe name contains the user SID and session id. Set an explicit protected DACL that grants only the current user SID and SYSTEM; the default pipe DACL also grants read access to Everyone **[I]**. On connect, the client checks that the server PID's image is our engine. The engine runs unelevated and refuses to start elevated.
- *Unix*: put the socket in `$XDG_RUNTIME_DIR` (0700). On macOS use the per-user `$TMPDIR` or Application Support, never plain `/tmp`. Socket mode 0600; verify peer UID with `SO_PEERCRED` / `getpeereid`. Socket paths must stay short (about 104 bytes on macOS) **[I]**.
- *Same-user malware* is outside what this can stop. Do not expose "run command" or arbitrary file writes over IPC.
- *Browser host*: use a separate tiny binary that speaks stdio native messaging and forwards to a second, reduced-privilege endpoint (activity updates only). The host manifest's `allowed_origins` / `allowed_extensions` is the only check on which extension is calling. The host must exit when stdin closes.
- Version the protocol. UI and engine can differ for a few seconds during an update.

## 10. Single instance

| Candidate | Version (date) | Licence | Verdict |
|---|---|---|---|
| [tauri-plugin-single-instance](https://crates.io/crates/tauri-plugin-single-instance) | 2.5.5 (2026-10-28) | Apache-2.0 OR MIT | **Optional**, UI process only. Windows: named mutex + `WM_COPYDATA`. Linux: D-Bus name. macOS: `/tmp/<id>_si.sock` **[S]**, which is shared between users |
| [single-instance](https://crates.io/crates/single-instance) | 0.3.3 (2021-12-16) | MIT | **Reject**: last release 2021; lock only, no message to the first instance |

**Verdict: use the IPC endpoint as the lock.** No extra crate.

- Windows: `Local\` named mutex per user, then create the pipe with the first-instance flag.
- Unix: `flock` on a lock file next to the socket, then remove a stale socket and bind. The lock removes the race that "unlink and bind" has alone.
- macOS: LaunchServices already limits the app bundle to one instance, but not an engine started by launchd or a shell, so keep the lock.
- The UI is started by the engine, or connects to it. If a UI is already registered, the engine asks it to focus and passes `AllowSetForegroundWindow` rights or the Wayland activation token.

## 11. Updates

| Candidate | Version (date) | Licence | Signal | Deps W/M/L | Verdict |
|---|---|---|---|---|---|
| [tauri-plugin-updater](https://crates.io/crates/tauri-plugin-updater) | 2.14.1 (2026-10-28) | Apache-2.0 OR MIT | plugins-workspace 1,875★, 2026-12-25 | 254/259/281 incl. tauri | **Use** |
| [cargo-packager-updater](https://crates.io/crates/cargo-packager-updater) | 0.2.3 (2025-07-21) | Apache-2.0 OR MIT | 529★, repo active, crate 17 months old | 118/125/114 | **Reject**: no signed-version check in its source **[S]** |
| [self_update](https://crates.io/crates/self_update) | 1.4.0 (2026-12-12) | MIT | 973★, 2026-12-12, 5 | 120/123/121; 85 with ureq | **Reject** for installers: replaces files itself, zipsign signatures instead of minisign. Possible later for the portable zip |
| [velopack](https://crates.io/crates/velopack) | 1.2.161 (2026-09-29) | MIT | 2,565★, 2026-12-23, 56 | 115/107/107 | **Reject**: replaces Tauri's installer pipeline; strong option if we ever leave Tauri bundling |
| [minisign-verify](https://crates.io/crates/minisign-verify) | 0.3.2 (2026-12-10) | MIT | 49★, 2026-12-17 | 1 | Already used by the plugin. Usable in the engine |

**Signing**

- Minisign keys from `tauri signer generate`. Signing cannot be disabled, and **losing the private key means installed copies can never update** ([docs source](https://github.com/tauri-apps/tauri-docs/blob/v2/src/content/docs/plugin/updater.mdx)). Keep an offline backup. There is one `pubkey` field, so rotation requires a bridge release signed with the old key.
- Set **`requireSignedVersion: true` from the first release**. `latest.json` is not signed; without the flag an old, validly signed build can be offered under a higher version number **[S]**. Leave `allowDowngrades` at `false`.
- Minisign does not replace Authenticode or Apple notarisation. Both are still needed to avoid SmartScreen and Gatekeeper warnings.

**What happens on install [S]**

- Windows: `on_before_exit` hook → `ShellExecuteW` on the installer with `/UPDATE` → `process::exit(0)`. Default mode is `passive`; `/R` restarts the app.
- macOS: the `.app` is swapped atomically where the file system supports it (2.13.2).
- Linux: AppImage file is replaced; deb/rpm go through `pkexec`, then a graphical password or `sudo` fallback. Flatpak and distro packages must have the updater disabled.

**Replacing the separate engine**

1. The UI downloads and verifies, then sends `PrepareUpdate` over IPC. The engine flushes SQLite, clears the Discord activity, removes the tray icon, replies and **exits**.
2. The UI waits on the engine's process handle (or pidfd), with a timeout, then installs.
3. The NSIS hook (§12) stops any engine that is still running. This also covers manual reinstalls.
4. The new UI starts the new engine. If the update was silent, start the engine directly from `POSTINSTALL` and keep the window closed (`restart_after_install(false)`).
5. macOS and Linux: the running engine keeps its old inode, so a restart is mandatory and forgetting it is silent. Compare versions in the IPC handshake and restart on mismatch. On macOS re-register the SMAppService agent.

The engine should do the periodic *check* itself (one small HTTPS request a day, with jitter), or not at all. Waking a WebView to check would break the memory goal. A TLS client adds about 26 crates (`ureq` 3); launching the UI process headless once a day is the alternative.

**Channels without a server**

- *Stable*: `https://github.com/<owner>/<repo>/releases/latest/download/latest.json`. "Latest" is the newest non-prerelease, non-draft release by the **commit date** ([REST docs](https://docs.github.com/en/rest/releases/releases)), and it applies to the whole repository. Tauri's own repository currently resolves "latest" to `tauri-driver-v3.0.0-alpha.2` **[M]**. Always mark betas as prerelease and publish nothing else in that repository's releases.
- *Beta*: host `beta.json` at a stable URL. Prefer **GitHub Pages** (or a raw file on a `channels` branch) updated by CI. A rolling `beta` release whose asset is overwritten stops working if [immutable releases](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases) are enabled. For symmetry put both `stable.json` and `beta.json` there, pointing at immutable release assets.
- Select the channel at run time with `updater_builder().endpoints(...)`. Beta → stable is a downgrade when the beta is newer: wait for the next stable instead of allowing downgrades.
- SemVer prereleases: `.rpm` bundling of `1.0.0-beta.1` was fixed in tauri-bundler 2.10.x (tilde form). MSI does not accept such versions **[I]**; we do not ship MSI.

## 12. Packaging

Baseline: [tauri](https://crates.io/crates/tauri) 2.13.1 (2026-12-12, Apache-2.0 OR MIT, 114k★, 203/204/237 deps, MSRV 1.92), tauri-bundler 2.11.1. Tauri 3 is at alpha.7; do not build on it. Alternative: [cargo-packager](https://crates.io/crates/cargo-packager) 0.11.8 (2025-11-27, Apache-2.0 OR MIT). **Reject**: no benefit while the UI is Tauri.

**Two ways to ship the engine**

| | A. Separate binary through `bundle.externalBin` | B. Same executable, `--engine` mode |
|---|---|---|
| Windows memory | 1.4–1.5 MB private **[M]** | 1.9 MB private with a Tauri runtime started **[M]**, less if the mode branches before Tauri |
| Linux | No GTK/WebKit linkage | The loader maps libgtk/libwebkit2gtk at start. Not measured, likely the deciding cost |
| NSIS running check | Main binary only, needs a hook | Covered by the built-in check |
| Signing, update | Two files | One file |

Recommendation: **A**, because of Linux and isolation. If Linux measurement shows a small difference, B is much simpler.

**NSIS (primary Windows target)**

- Hooks: `NSIS_HOOK_PREINSTALL`, `POSTINSTALL`, `PREFINISHPAGE`, `PREUNINSTALL`, `POSTUNINSTALL`, set through `bundle.windows.nsis.installerHooks` ([docs source](https://github.com/tauri-apps/tauri-docs/blob/v2/src/content/docs/distribute/windows-installer.mdx)).
- `PREINSTALL` and `PREUNINSTALL` expand *before* the main check **[S]**, so they can reuse the template macro. It uses Restart Manager, which sends `WM_ENDSESSION` for a clean exit; the engine must handle that message:

```nsis
!macro NSIS_HOOK_PREINSTALL
  !insertmacro CheckIfAppIsRunning "$INSTDIR\presence-engine.exe" "${PRODUCTNAME}"
!macroend
!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro CheckIfAppIsRunning "$INSTDIR\presence-engine.exe" "${PRODUCTNAME}"
!macroend
```

- Not compiled here. The macro is internal and its signature has the form `executablePath productName` in bundler 2.11.1 **[S]**; pin the CLI version and test it in CI. Do the same for the browser host binary, which the browser may hold open.
- In `POSTUNINSTALL`, when `$UpdateMode <> 1`: delete the `StartupApproved` value and the native-messaging registry keys (Chrome, Edge, Firefox).
- Stale sidecars: [#15134](https://github.com/tauri-apps/tauri/issues/15134) (open) reports an old cached sidecar being bundled and not replaced on same-version reinstall. CI must build the engine first and compare the hash inside the installer.
- Use `installMode: currentUser` (no UAC, silent updates possible) and `webviewInstallMode: downloadBootstrapper` (0 MB) or `embedBootstrapper` (about 1.8 MB). The offline installer adds about 127 MB.
- Test binary sizes: Tauri exe 3.2 MB, engine with tray 246 KB, with SQLite 1.24 MB, uncompressed **[M]**. An installer in the low single-digit MB range is realistic, excluding frontend assets **[I]**.

**macOS (DMG)**

- Sidecars land in `Contents/MacOS` and are signed with the app. [#16211](https://github.com/tauri-apps/tauri/issues/16211) (sidecars got the app's restricted entitlements and were killed) is closed; [#11992](https://github.com/tauri-apps/tauri/issues/11992) (notarisation fails with `externalBin`) is still open. Prove a signed and notarised build with a sidecar early.
- Universal builds: use `externalBin` rather than a second `[[bin]]` ([#16460](https://github.com/tauri-apps/tauri/issues/16460), closed), and `lipo` the engine ourselves.
- The engine needs no Dock icon: set the activation policy to Accessory. Put the agent plist into the bundle through `bundle.macOS.files`.

**Linux**

- deb/rpm install sidecars to `/usr/bin`, so use a specific name such as `presence-studio-engine`. Bundler 2.11 also adds a `pacman` target.
- AppImage: linuxdeploy patches and strips sidecar ELF files ([#11898](https://github.com/tauri-apps/tauri/issues/11898), open), which is harmless for a Rust binary. The larger problem: the engine would run from the FUSE mount owned by the UI's AppImage process **[I]**. Start it as its own instance, `"$APPIMAGE" --engine`, and use `$APPIMAGE` in the autostart entry.
- Tauri declined to add a portable Linux target ([#15894](https://github.com/tauri-apps/tauri/issues/15894)).

**Portable Windows zip**

- No Tauri target exists ([#12937](https://github.com/tauri-apps/tauri/issues/12937) asks for a "directory" bundle). Zip the UI, engine and host in CI.
- A `portable` marker file next to the exe selects data in that folder, and the WebView2 user-data directory must be redirected there too. Disable autostart by default. Updater: notify and open the release page only, because the plugin would launch the NSIS installer. WebView2 must already be installed.

## 13. Memory: measured

**Method.** Windows 11 Pro 26200, release builds (`opt-level="s"`, fat LTO, `codegen-units=1`, `panic="abort"`, stripped). Each process ran 12 s (native) or 25 s (Tauri) before sampling, then CPU was sampled over 20 s. *Private* is commit; *private WS* is resident private memory, which Task Manager shows by default. One run per row on one machine, blank test page, no soak test. CPU resolution is 15.6 ms.

**Native**

| Process | Private | Private WS | Total WS | Threads | CPU/20 s |
|---|---|---|---|---|---|
| Message loop only | 0.82 MB | 0.52 MB | 5.4 MB | 1 | 0 |
| + `Shell_NotifyIcon` | 1.39 | 0.98 | 9.8 | 1 | 0 |
| + `SetWinEventHook` | 1.40 | 0.98 | 9.8 | 1 | 0 |
| `tray-icon` + 8-item menu + hook | 1.52 | 1.09 | 10.4 | 1 | 0 |
| + tokio current-thread, 256 KB stack | 1.51 | 1.07 | 10.1 | 2 | 0 |
| + tokio multi-thread default | 2.32 | 1.46 | 10.5 | 17 | 0 |
| + GSMTC subscription | 2.15 | 1.37 | 17.7 | 4 | 0 |
| JSON 5,000 profiles, system allocator | 9.74 | 8.55 | 17.4 | 4 | 0 |
| Same with mimalloc 3.7.3 | **13.41** | **11.22** | 20.4 | 1 | 0 |

The tokio, GSMTC and JSON rows use the hand-written tray, not `tray-icon`.

**Tauri 2.13.1**

| State | Main private / private WS | Whole tree: processes, private / private WS | Tree CPU/20 s |
|---|---|---|---|
| No window ever created | 1.9 / 1.5 MB | 1, same | 0 |
| Tray, no window | 2.1 / 1.6 | 1, same | 0 |
| Window created hidden | 4.8 / 3.5 | 7, **149.7 / 66.4** | 94 ms |
| Window visible | 4.4 / 3.1 | 7, 147.4 / 65.4 | 31 ms |
| Window destroyed after 5 s | 4.5 / 3.1 | 1, same | 0 |
| After 15 create/destroy cycles | 5.0 / 3.6 | 1, same (22 threads) | 0 |

Staying alive with no window needs `RunEvent::ExitRequested` + `api.prevent_exit()` when `code` is `None`.

**Reported elsewhere**

- [tauri#16618](https://github.com/tauri-apps/tauri/issues/16618) measured 72.6 MB private WS for a hidden webview tree, consistent with the figures above, and shows `hide()` frees nothing. `TrySuspend` and `MemoryUsageTargetLevel` are not reachable through Tauri's API.
- Linux, older: [tauri#5889](https://github.com/tauri-apps/tauri/issues/5889) reports about 185 MB PSS for the default app with a window.
- macOS: one [blog post](https://dev.to/tinyforge/tauri-cold-launch-was-1s-heres-how-i-got-it-to-feel-instant-32lh) reports about 159 MB RSS across processes with the window hidden. Anecdotal.
- **Not found and not measured:** Tauri with no window on Linux or macOS, and ksni versus GTK resident size.

**How light tray apps stay small.** They use the OS message loop, one or two threads, no UI toolkit or GPU context until a window opens, and load data on demand. The table shows that data held in RAM, not the tray or hooks, dominates our budget.

**Trimming hides cost, it does not remove it.** [`EmptyWorkingSet`](https://learn.microsoft.com/en-us/windows/win32/api/psapi/nf-psapi-emptyworkingset) (the same as `SetProcessWorkingSetSize(-1, -1)`) on the JSON process **[M]**:

| | Private commit | Private WS | Total WS |
|---|---|---|---|
| Before | 9.25 MB | 8.09 MB | 16.31 MB |
| After | 9.25 MB | 0.00 MB | 0.00 MB |
| 20 s later | 9.25 MB | 0.04 MB | 0.08 MB |

Commit is unchanged. The pages went to the standby or modified list and come back as page faults on next use. Never call it on a timer. **Report private commit and private WS in our benchmarks, never a trimmed total WS.** One honest use: a single call after the start-up burst, if disclosed.

**Techniques worth using**

- *Allocator*: keep the system allocator; mimalloc cost +3.7 MB private here. On Linux glibc, limit arenas (`M_ARENA_MAX`) or call `malloc_trim(0)` after imports **[I]**.
- *Threads*: tokio `current_thread` or plain blocking threads. The multi-thread default created one worker per core for +0.8 MB. Give threads explicit small stacks (128–256 KB). The stack is reserved, not committed, so this mainly saves address space **[I]**.
- *Power*: [`ProcessPowerThrottling` / `EXECUTION_SPEED`](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-setprocessinformation) marks the engine EcoQoS; `ProcessMemoryPriority` low makes its pages the first to be trimmed when the system needs memory. Use both for the engine, never for the UI. EcoQoS saves energy, not RAM.
- *Timers*: one timer wheel that sleeps to the next real deadline, with coalescing (`SetCoalescableTimer`). No fixed ticks.
- *Discord*: send elapsed time as a start timestamp so Discord counts; no per-second updates.

**Budget proposal (Windows, CI-enforced):** engine ≤ 6 MB private and ≤ 4 MB private WS with 5,000 profiles after 60 s; 0 processes named `msedgewebview2` in our tree with the window closed; ≤ 50 ms CPU per 10 idle minutes.

## 14. Notifications

| Candidate | Version (date) | Licence | Signal | Deps W/M/L | Verdict |
|---|---|---|---|---|---|
| [notify-rust](https://crates.io/crates/notify-rust) | 4.19.1 (2026-12-20) | MIT OR Apache-2.0 | 1,445★, 2026-12-23, 27 | 22/18/30 | **Use on Linux**. Consider for macOS |
| [tauri-winrt-notification](https://crates.io/crates/tauri-winrt-notification) | 0.9.0 (2026-12-23) | MIT OR Apache-2.0 | 24★, 2026-12-23, 2 | 20 | **Use on Windows, directly** |
| [mac-notification-sys](https://crates.io/crates/mac-notification-sys) | 0.6.16 (2026-12-07) | MIT/Apache-2.0 | 6.5M downloads/90 d | M 17 | Through notify-rust |
| [mac-usernotifications](https://crates.io/crates/mac-usernotifications) | 0.3.1 (2026-06-12) | MIT OR Apache-2.0 | 108k downloads/90 d | not counted | Modern `UNUserNotificationCenter` route; needs a signed bundle. Evaluate |

- **Handle leak**: since notify-rust 4.18.0 every Windows toast leaves about 3 handles open, because it always registers handlers ([#300](https://github.com/hoodie/notify-rust/issues/300), open 2026-12-24; the plugin issue is [open too](https://github.com/tauri-apps/plugins-workspace/issues/3850)). Calling tauri-winrt-notification 0.8.1 **without** handlers leaks nothing according to the same report. Check that 0.9.0 behaves the same. Prefer toasts without click handlers and use protocol activation for clicks.
- Both default to the PowerShell app id, so the toast says "Windows PowerShell" **[S]**. Set our own AppUserModelID; it must match the Start-menu shortcut that the installer creates. The portable zip has no shortcut, so register the id under `HKCU\Software\Classes\AppUserModelId` **[I]**.
- notify-rust has no portal support ([#251](https://github.com/hoodie/notify-rust/issues/251), open); in Flatpak use `ashpd`.
- Keep notifications rare: Discord connection lost, update ready. The tray icon state covers the rest.

## 15. Suggested engine dependency set

- Windows: `windows-sys` 0.61, `windows` 0.62 (Media only), `tray-icon` 0.29 (`default-features = false`), `global-hotkey` 0.11, `auto-launch` 0.6.1, `tauri-winrt-notification` 0.9.
- macOS: `objc2` 0.6.5, `objc2-app-kit` 0.3.2, `tray-icon`, `global-hotkey`, `smappservice-rs`.
- Linux: `ksni` 0.4, `zbus` 6.8, `x11rb` 0.14, `wayland-client` 0.31, `ashpd` 0.14, `rustix` 1.1.7, `auto-launch`, `notify-rust`.
- All: `rusqlite` 0.44 bundled, `serde_json`, `interprocess` 2.4.11, `tempfile` 3.27.

Run `cargo deny` with a licence allow-list (MIT, Apache-2.0, BSD, ISC, Zlib, Unlicense, 0BSD, Unicode-3.0) from the first commit. The hyprland case shows a crate's own licence field is not enough. zbus 5 will still arrive through Tauri's `linux-ksni` or other crates, so expect RUSTSEC "unmaintained" notices for `zvariant` until they move to zbus 6.

## 16. Risks and open tests

| # | Risk or unknown | Next step |
|---|---|---|
| 1 | Linux and macOS memory unmeasured; decides one or two processes | Same prototypes on Ubuntu GNOME, Fedora KDE and an Apple silicon Mac, using PSS / `footprint` |
| 2 | Engine locked or left stale after an update | Hook + IPC handshake + CI upgrade test N−1 → N with the engine running |
| 3 | GNOME Wayland detection needs an extension | Ship process-based fallback first; decide on the extension later |
| 4 | macOS media depends on a workaround | Optional feature, health check, no promise in marketing |
| 5 | Notarisation with a sidecar (#11992 open) | Signed test build in week one |
| 6 | Updater key loss; unsigned `latest.json` | Offline backup, `requireSignedVersion` from v1 |
| 7 | ksni 0.4.0 and tray-icon 0.29.0 are days old | Pin exact versions; thin wrapper trait |
| 8 | interprocess pipe issues #111 and #112 | Transport trait; stress test with an idle peer |
| 9 | No soak test done | 24 h run watching private bytes, handles and GDI objects |
