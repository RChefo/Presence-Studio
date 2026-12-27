# How the app uses each system

Which interfaces of Windows, macOS and Linux the engine uses, with which libraries, and what is not possible. The code is in `crates/platform`. What was really tested on each system is in [SYSTEMS.md](../SYSTEMS.md).

## Libraries

| Job | Used | Notes |
|---|---|---|
| Tray | [tray-icon](https://crates.io/crates/tray-icon) | On Linux with its `ksni` backend, which speaks D-Bus and needs no GTK |
| Shortcuts | [global-hotkey](https://crates.io/crates/global-hotkey) | Windows, macOS and X11. It has no support for Wayland |
| Start with the system | [auto-launch](https://crates.io/crates/auto-launch) | Entry of the current user on Windows, a launch agent on macOS, an autostart file on Linux |
| Local connection | [interprocess](https://crates.io/crates/interprocess) | Pipes on Windows, sockets elsewhere. Only the current user may connect |
| Windows | [windows-sys](https://crates.io/crates/windows-sys), and [windows](https://crates.io/crates/windows) for media only | |
| macOS | [objc2](https://crates.io/crates/objc2) and its framework crates | |
| Linux | [x11rb](https://crates.io/crates/x11rb), [wayland-client](https://crates.io/crates/wayland-client), [zbus](https://crates.io/crates/zbus), [rustix](https://crates.io/crates/rustix) | |
| Icons of apps | [file_icon_provider](https://crates.io/crates/file_icon_provider) | Only in the window. Asking Windows for an icon can load extensions of other programs, which the engine should not do |
| Updates | [tauri-plugin-updater](https://crates.io/crates/tauri-plugin-updater) | `requireSignedVersion` is on, so an old package cannot be offered under a new number |

Check the licence of a new library and of everything it brings along, on every system. The licence of the library itself is not enough: some have a GPL dependency on Linux only.

## Which app is in front

The engine waits for events and does not ask again and again.

| System | How |
|---|---|
| Windows | `SetWinEventHook` for the window in front and for new windows. A wait on each watched process tells when it ends |
| macOS | Notifications of `NSWorkspace` when an app is activated, launched or ended |
| Linux, X11 | `_NET_ACTIVE_WINDOW`, and `pidfd` for the end of a process |
| Linux, Wayland | The protocol `wlr-foreign-toplevel-management`, where the desktop offers it |

Wayland has no common way to ask which window is in front. As of December 2026, following the [Wayland Explorer](https://github.com/vially/wayland-explorer):

| Desktop | Window in front | What it would take |
|---|---|---|
| Sway, Hyprland, niri, labwc, river, Wayfire | offered through the wlr protocol | |
| COSMIC | not supported by the app | a protocol of its own |
| KDE Plasma | not supported by the app | a KWin script that reports over D-Bus |
| GNOME | not supported by the app | an extension for GNOME Shell |

`ext-foreign-toplevel-list` cannot replace it, because it does not say which window has the [focus](https://wayland.app/protocols/ext-foreign-toplevel-list-v1). Of the desktops in this table, only Sway and Hyprland were tested.

On macOS, the title of a window needs the permission for screen recording or accessibility. The app does not ask for either.

## Away, locked and asleep

| System | Away | Locked, asleep |
|---|---|---|
| Windows | `GetLastInputInfo` | Messages for power and session |
| macOS | `CGEventSource` | Notifications of the system |
| Linux, X11 | The `IDLETIME` counter | `logind` over D-Bus |
| Linux, Wayland | `ext-idle-notify-v1`, or the idle monitor of GNOME | `logind` over D-Bus |

Windows and macOS have no event for "away". The engine works out when the limit could be reached at the earliest, and sleeps until then.

## Media

- **Windows:** the media controls of the system (GSMTC). They work without any permission. Showing media adds about 0.7 MB private memory while it is on.
- **Linux:** MPRIS over D-Bus. It sends events.
- **macOS:** no supported interface tells what other apps play. The app does not offer it there.

Browsers appear in these controls too, so they are left out until the user allows them.

## Storage

| | Program grows by | Library of 5,000 made-up profiles, private memory |
|---|---|---|
| JSON, all in memory | 0.07 MB | 9.7 MB |
| SQLite, included | 1.1 MB | 3.3 MB |

Measured with a small test program on Windows 11. JSON was chosen, because a library of 2,000 profiles loads in about 20 ms and SQLite gained nothing we could measure at that size. Files are written beside the old one, flushed, and then moved into place.

## Installing and updating

- The installer of Tauri looks only for the main program. The hooks in `app/src-tauri/installer/hooks.nsh` also end the engine and the bridge, because Windows cannot replace a running program.
- An AppImage runs from a temporary folder. So the entry for starting with the system names the AppImage file itself.
- On Linux and macOS a running engine keeps working after its file was replaced. It has to be started again on purpose, and the app checks the version afterwards.

How updates work in detail: [ARCHITECTURE.md](../ARCHITECTURE.md#updates).

## Memory

- **A hidden window is not free.** Tauri with a hidden window kept seven processes and about 330 MB working set. That is why the window is a program of its own. The comparison is in [PERFORMANCE.md](../PERFORMANCE.md#why-there-are-two-programs).
- **More threads cost memory.** The engine uses a few plain threads that sleep, and no async runtime of its own.
- **Never trim the working set to look small.** `EmptyWorkingSet` on a test program brought it from 16 MB to 0 while the private memory stayed at 9.25 MB. The pages come back when they are used.
