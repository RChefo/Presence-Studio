# Presence Studio: final report

26 December 2026. The project is in `E:\Tools\Presence-Studio` and, since you asked for it, in the private repository RChefo/Presence-Studio. Nothing was published, registered, signed or bought.

## In short

The app is built and works on Windows and Linux, from installer to tray, and it updates itself. Three things are missing before you can call it finished, and each needs you:

1. **Showing an activity in your real Discord was never tried.** It needs an application ID from your Discord account.
2. **macOS was never run.** Both programs pass the compiler's checks for it, but nobody has linked or started them.
3. **Updates were tested against a stand-in for GitHub**, because nothing is published. They also need an update key, which only you should create. Until then the packages in `dist` never look for updates and say so in Settings.

![Studio](docs/images/studio-dark.png)

## Try it

- Installer: `dist\Presence Studio_0.1.0_x64-setup.exe` (2.8 MB, unsigned, so Windows will warn)
- Without installing: unpack `dist\presence-studio-0.1.0-portable-x86_64.zip` and start `presence-studio.exe`. All data stays in that folder
- Linux: `dist\linux` (deb, rpm, AppImage). Extensions: `dist\extensions`
- Build again: `cd app`, then `node dev/package.mjs --portable`
- Then follow [docs/GUIDE.md](docs/GUIDE.md). It starts with the application ID, about a minute of work

## What was decided, and why

| Decision | Reason |
|---|---|
| Two programs: a native background part, and a window that ends when you close it | Measured: Tauri with a hidden window needs 7 processes and 329 MB working set, the native part 1 process and about 10 MB |
| No fork | The mature projects are GPL, Electron, .NET for Windows only, or have no licence. Comparison in [landscape.md](docs/research/landscape.md) |
| An own small Discord client over the documented local connection | The Social SDK is large and closed. No passwords, no user tokens, no changes to Discord |
| JSON files instead of SQLite | SQLite adds 1.1 MB and gains nothing at 2,000 profiles |
| Tauri 2, React, TypeScript, Vite, Tailwind, Base UI, Motion, components in the style of shadcn/ui | Your list, except React Bits |
| **React Bits left out** | Its licence (MIT with Commons Clause) does not allow passing it on in an open-source project |
| LogVeil looked at, not used | The app writes no log files, so there is nothing to clean |
| Design "Control room": draft on the left, live on the right, one colour that only means "others see this now" | Best fit for the central question of the app. The design agent preferred direction C; all three are in `design/directions` |

Dependencies and licences: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). A few Rust parts are under MPL-2.0. They are used unchanged, which is allowed, and listed.

## What it does

- **Editor** with draft and live side by side, undo, limits checked while you type, own artwork, web images, buttons, timers, party, variables
- **Profiles** with search, categories, favourites, order, shortcuts, import and export
- **App detection**, off until you switch it on, with an ignore list and hiding of names or details for each app
- **Automations** by app, time, weekday, website, media and absence, with delays, rotation, and a test that explains itself
- **Templates** (26 files) with original artwork, and a format for sharing
- **Extensions** for VS Code and for Chromium browsers and Firefox. The first one also works in Chefo IDE, tried in a copy of your own build: project, file and language arrive
- **Tray** with switching, pause and private mode. Startup with the computer only if asked for
- **Updates** by itself, see below
- Light and dark, text from 80 to 200 %, keyboard for everything, prepared for translations and right-to-left
- Website with documentation (`website`), GitHub workflows, all documents you listed

## Updates

The background part looks 20 seconds after it starts and every six hours, and on request from the tray menu or Settings. It has no network code: it starts a short helper without a window (84 ms, 62 ms of processor time, 13.5 MB for that moment). If there is a new version, a line under the title shows both versions, with **What's new**, **Update now** and **Remind me later**. The download runs in the app with real progress and goes on where a broken connection ended. The signature covers the file and its version number.

On Windows a small copy of the background part replaces the programs: it ends the old ones, keeps copies, runs the installer without questions, checks all three programs and that the new one answers, and otherwise puts everything back. After a crash or power cut it continues at the next sign-in. How it works: [ARCHITECTURE.md](docs/ARCHITECTURE.md).

**What the 11 earlier tests covered.** On Windows only, with a debug build, a local web server and a fake installer that only wrote down how it was started: "newest version", server down, a changed file refused, an old version under a new number refused, an installer that cannot start shows an error, app and background part come back, a new version is offered, with its notes, the window closes, the installer is started, and the background part ended before it. **They never installed anything.** So they said nothing about replaced files, the restart, kept data, the activity afterwards, double processes, interruptions, progress, the beta channel, or Linux.

**What is tested now, with real packages of an older and a newer version:**

| Where | What | Result |
|---|---|---|
| Windows 11, a clean test machine | From 0.1.0 to 0.1.1 in the window: server down, changed file, old version, progress, cancel, broken connection, install, restart. 9.6 s with the download | 24 of 24 |
| | Found in the background without a window, beta channel, 0.1.0 to 0.2.0-beta.1 | 13 of 13 |
| | A new version that never answers: the old one comes back | 9 of 9 |
| | **Power cut while the files were being replaced** (one new, two old): finished by itself after signing in | 7 of 7 |
| Linux | deb in Debian 12, rpm in Fedora 43, AppImage; an AppImage that does not start and one that never answers | 59 of 59 |
| Your Windows | The updater with small stand-in installers: 7 kinds of trouble. The update screens in the packaged app | all pass, 13 of 13 |

Each successful update ended with exactly one background part and one window, no old process, the same profiles, automations, settings and startup choice, and the same activity with the time it had.

**Not verified:** macOS, the real GitHub, Windows 10, Windows on ARM, a real password dialog on Linux (a stand-in said yes), security software that blocks the updater (only imitated), and an installer signed with a certificate. On macOS, deb and rpm there is no automatic way back if a new version does not work.

These tests found real mistakes that the 11 did not, for example a window that stayed deaf for five seconds after a failed update, and a version number in Windows' list that was lost in a power cut. All are fixed.

## Performance

| Target | Measured | |
|---|---|---|
| Background under 30 MB | 12 to 14 MB, about 17 MB after the tray menu was used, 21 MB in heavy use | met |
| Idle CPU under 0.5 % | 0.001 to 0.03 % of one core | met |
| Background start under 500 ms | 21 to 22 ms | met |
| Window under 150 MB | 88 to 99 MB as Task Manager counts. **All seven WebView processes added up: 370 to 387 MB**, with shared memory counted several times | met by the first measure only |
| 60 frames per second | On your 180 Hz screen a frame every 5.6 ms, slowest 11.2 ms, also with 2,000 profiles | met |
| Small installer | 2.8 MB | met |

Before and after: a hidden Tauri window, the usual way, 329 MB; this design, about 13 MB.

**Long run, 130 minutes, repeated on the final programs with the update system:** no problem in 389 profile changes, 25 Discord restarts and 9 window openings (with a stand-in for Discord). In heavy use 20.2 MB on average and 0.026 % of one core, with one quiet profile 12.5 MB. Memory did not grow.

Details and how to repeat it: [PERFORMANCE.md](docs/PERFORMANCE.md), [BENCHMARKS.md](docs/BENCHMARKS.md).

## What was tested

| | Result |
|---|---|
| Rust | 261 tests on Windows, 270 on Linux, no warnings |
| Interface | 52 unit tests, 52 end-to-end tests in Edge, 51 in WebKit (1 does not apply there) |
| Extensions | 28 and 15 tests, plus earlier real runs in Chromium, Firefox 153 (Linux) and Chefo IDE |
| Packaged app on your Windows | 17 of 17 |
| Updates | see above |
| The installer in `dist` | installed, opened, ended and removed in a clean Windows 11. In Wine 22 of 22 |
| Linux | deb and AppImage in a clean Debian 12, rpm in Fedora 43, window included |
| Real Discord on your computer | connection, and refusal of an unknown ID. **Nothing more** |

Reviewers who did not write the code examined the engine, the interface and, in two rounds, the update system (21 findings). All are fixed except one, which comes from a library and is listed below. The new screens were designed with Astra, which looked at the running screens three times and approved them. It did not see a copy that cannot update itself, the message after a successful update, or the moving bar of a download of unknown size.

## Not verified, and known limits

- Everything under "In short" and "Not verified" above, and: Windows 10, screen readers, real sleep and wake, battery, slow computers
- Linux under GNOME and KDE with Wayland does not tell apps which window is in front, so detection does not work there
- While Linux asks for the password to install a deb or rpm update, a program that already runs as you could exchange the checked file. The updater library works that way
- macOS has no supported way to read what is playing
- Discord refuses the types Streaming and Custom from local programs, so the app does not offer them
- A program that already runs as you can block new windows of the app by taking all its connections. Your presence and private mode go on
- Three cosmetic remarks on the update screens are left for the next change: a hint that ends with a single word at 200 % text, an error message that wraps too early, and the order of the date in a right-to-left layout
- With text at 100 % in a 1080 px window, the label "Refused · Unsaved" on a profile key is cut slightly
- The browser extension has placeholder store IDs, so it works only as a development version for now

## What happened on your computer

- One test probably opened the Discord Developer Portal once in your browser, one **replaced the text in your clipboard**, and some briefly used rare shortcuts such as F24
- During one mistake of mine the real background program ran for a few minutes with an empty data folder. It was stopped and removed
- Three notes were added to your `ui-engineering` knowledge base, each after a backup
- Docker Desktop was started for the Linux and Windows test machines and still runs. You can close it. The machines and their files are deleted
- Once a test build changed packages in the project's own `node_modules`. I noticed and restored them
- No startup entry, no browser registration and no data folder are left. Your other projects were not changed. For the test with Chefo I copied your built program into `target` and ran the copy with its own settings

**Agents:** all were set to Opus with the effort you asked for (xhigh, and high for research). I could set this but not read back what was applied, so I cannot prove it.

## Your decisions

1. **Name.** At least six projects on GitHub are called "Presence Studio", also for Discord. One is active, under GPL, with a browser extension in the Chrome store. I recommend another name **before** anything is registered; it is set in few places, and `scripts/check-names.mjs` finds the rest
2. **Discord application ID.** With it I can do the missing test with real Discord, and official builds would work without setup
3. **Signing:** the update key (without it there are no updates at all), a certificate for Windows, an Apple account. Losing the update key ends updates for everyone who installed the app
4. **Publishing:** first commit, repository, the `art-1` tag for the template artwork (until then others see no artwork in Discord), website
5. **Browser stores:** accounts and the final extension IDs (`crates/bridge/src/ids.rs`)
6. **Read before publishing:** `docs/research/discord.md` and this report contain internal remarks. The list of websites that the extension never allows is in `extensions/browser/src/hosts.ts`
7. **React Bits:** fine to leave out?
