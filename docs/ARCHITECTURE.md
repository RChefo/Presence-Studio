# Architecture

Presence Studio is three small programs instead of one large one.

| Program | Runs | Job |
|---|---|---|
| `presence-engine` | all day, no window | Tray, Discord connection, detection, rules, storage |
| `presence-studio` | only while its window is open | The interface (Tauri 2 and the system's WebView) |
| `presence-bridge` | only while a browser with the extension asks for it | Passes messages between the browser and the engine |

```
 Discord  <── IPC ──  presence-engine  <── local pipe or socket ──  presence-studio (window)
                          │   ▲                                  ├─  editor extension
                     tray, system events                         └─  presence-bridge  <──  browser extension
```

## Why two processes

A WebView costs far more than everything else in this app. We measured four designs on the same machine (`bench/results/architectures.json`): a native process, Tauri without a window, Tauri with a hidden window, and Tauri with an open one. The hidden window needed seven processes and about 330 MB of working set, just to do nothing. The native process needed one process and about 10 MB.

So the part that runs all day contains no WebView, and the part that draws the window ends together with it. An open window is not needed for anything: the engine holds all state, and the interface is a view on it.

## Crates

| Path | Contents |
|---|---|
| `crates/core` | All decisions, with no input or output: activity model and limits, variables, rules, arbiter, settings, privacy. Time is passed in, so tests are exact |
| `crates/discord` | Client for Discord's local IPC: handshake, reconnect, rate limit, deduplication |
| `crates/platform` | What differs per system: active window, starting and ending programs, idle time, lock, media |
| `crates/link` | The [local protocol](PROTOCOL.md), data folder, single instance |
| `crates/engine` | The event loop that connects all of the above, plus tray and startup |
| `crates/bridge` | Native messaging host for browsers |
| `app` | React interface, and `app/src-tauri` around it |
| `extensions` | Editor and browser extensions |

TypeScript types are generated from the Rust types (`cargo test -p presence-core --features ts` writes `crates/core/bindings`), so the two sides cannot drift apart.

## The engine

One thread owns all state and sleeps in a channel until something happens. Other threads only wait for one source each (Discord, the system, the pipe) and send messages. The arbiter returns the next moment at which anything could change, and the thread sleeps until then or until a message comes.

Two things have no event to wait for and are checked at a slow pace instead: whether a closed Discord has started (every 5 seconds, after ten minutes every 20), and, only while an idle setting or idle rule is hiding or showing something, whether the user is back (every 4 seconds). A rule that also has another condition, such as the locked screen, waits for that one first.

When anything changes, the arbiter decides again from the start which profile wins:

1. Private mode, then pause: nothing is shown. In private mode the engine also stops looking: no detection, no media, and integrations are told to stop.
2. Away or locked, if the user asked to hide then.
3. A profile picked by hand while automations are running, for as long as the user chose.
4. Rules, in list order.
5. Linked apps, by foreground or by the user's order.
6. The profile picked by hand.
7. The fallback.

Because it is a pure function of the current situation, "what was shown before" needs no special case: when a rule ends, the next decision simply comes out as before. Delays against flicker sit in front of it.

## Discord

Only the documented local RPC is used, with `SET_ACTIVITY`. No password, no user token, no changes to the client. Discord accepts five updates in 20 seconds; the client keeps only the newest activity and sends it when the next slot is free. An unchanged activity is not sent again. Limits and their sources are in [research/discord.md](research/discord.md).

The interface always separates two things: what we sent, and what Discord confirmed. The preview is a drawing of ours and says so.

## Storage

JSON files in the data folder, written to a temporary file first and then moved into place. The previous version stays beside it. If a file is damaged, the previous version is used; if both are, the file is set aside for repair and the app starts with defaults. A file that cannot be read at the moment is left alone and not written over.

Changes to profiles and rules are written one second after the first of them, so quick edits become one write; a power cut within that second loses them. Private mode, pausing, settings and hiding an app do not wait.

Every such start is careful, because an older file could show something the user had hidden since. If the library or the settings are not the last ones, sharing starts paused, and older settings lose their permissions. If it is not known whether private mode was on, it is on. The user is told each time.

SQLite was considered. It adds about 1.1 MB to a 1.6 MB program, and a library of 2,000 profiles loads in about 20 ms without it.

## Diagnostics

There are no log files. The only thing a user can send is the problem report in **Settings → Your data**, which they see and copy themselves. It is built from states and counts: no profile names, texts, app names, file names or addresses. A test fills all of those with marker words and checks that none appears.

## Updates

Official builds look for updates in the releases of the GitHub repository. A workflow keeps two small files in a release called `updates`: `stable.json` names the newest full release, `beta.json` the newest of all. Both say which package belongs to which system, with its signature.

**Looking.** The engine has no network code. 20 seconds after it starts, and then every six hours, it starts `presence-studio --check-updates`, which reads one file, tells the engine and ends before any window or WebView exists. Without an answer the engine tries again after ten minutes, then less and less often. A found update is part of the engine's state, so the tray and every window show it.

**Downloading.** The window downloads the package itself. A connection that breaks is taken up where it ended. The signature covers the package and its version number, so neither a changed package nor an old one under a new number is accepted. Nothing is replaced before that check.

**Installing on Windows.** A running program cannot be replaced, so a copy of the engine in the data folder does it, the *updater* (`crates/engine/src/update.rs`):

1. It holds a lock. As long as it does, no program of Presence Studio starts.
2. The running engine saves and ends. The old programs and the user's files are copied.
3. The installer runs without questions.
4. All three programs have to give the new version number, and the new engine has to answer.
5. If any of that fails, the copies are put back and the old version starts and says so.
6. The window opens again if it was open. The engine deletes the update folder.

The plan stays on disk until the end. After a crash or a power cut, whichever program starts first sees it and starts the updater again, which also happens at the next sign-in. After three attempts it goes back to the old version. If even the updater cannot start, for example because security software blocks it, a second copy is tried, and after that the app starts as it is instead of staying locked. Installing by hand drops an old plan.

**Installing elsewhere.** An AppImage has to give its version number before it takes the place of the old one in a single step, and it is put back if its engine does not answer. A macOS app is swapped as a whole, `deb` and `rpm` go through the system's package manager, which asks for the password. For these three there is no way back by itself: if the new version does not work, the window says so. The library that installs `deb` and `rpm` writes the checked package into a temporary folder of the user while the system asks for the password. A program that already runs as the same user could exchange it there, a limit shared by apps built with that library.

After an update the engine shows the same activity with the time it had, even if it is set to start with nothing. Copies built from source, portable copies and packages from other places do not update themselves.

## Security boundaries

- The pipe or socket accepts only the current user. On Windows its name is new on every start, and the window and the browser bridge check who owns it (the VS Code extension cannot, because Node.js offers no way to ask). Connections of integrations can report and nothing else.
- Hiding an application also silences its extension, whichever window is in front.
- The interface can call only the commands listed in `app/src-tauri/src/main.rs`. It has no general file, shell or network access.
- Pictures are uploaded only by `app/src-tauri/src/pictures.rs`, only to two fixed hosts, and only after the user agreed to that host. Which hosts and why: [research](research/image-hosting.md). The key that deletes a picture at Pixhost is never given to the page.
- Templates and shared profiles are data. Every value is checked, sizes are limited, and what this version does not know is left out. Added profiles bring no shortcuts and no links to apps, their rules arrive switched off, and names of apps from the file are not shown until the user allows it. Replacing the library restores a backup completely, but pauses sharing.
- Updates install only with a valid signature of the project's key.

## Languages

All texts are in `app/src/i18n/en.ts`, typed, so a missing translation is a build error. Layout uses logical CSS properties. Open the development version with `?dir=rtl` to see it mirrored; the tests check both directions.
