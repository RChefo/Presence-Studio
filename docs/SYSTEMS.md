# What works where

| | Windows 10, 11 | macOS | Linux X11 | Linux Wayland |
|---|---|---|---|---|
| Presence, profiles, switching by time | yes | yes | yes | yes |
| App in front, app opens or closes | yes | yes | yes | Sway and similar only |
| Away | yes | yes | yes | yes |
| Media | yes | no | yes | yes |
| Shortcuts | yes | yes | yes | no |

The app reads what your system can do and says so where it matters.

## What has been tested

"Works" can mean many things, so here is what was really run, in December 2026.

| | Really run | Not tried |
|---|---|---|
| Windows 11, x64 and ARM64 | 0.2.0 installed, used and removed on clean systems. The real update from 0.1.0 (its x64 package on both). On x64 also 26 checks of the packaged app, 45 states of its window looked at, updates from 0.2.0 to a test version, and, with test versions, a power cut in the middle of an update | A person's own ARM computer |
| Windows 10 | Nothing | Everything |
| macOS, Apple silicon and Intel | 0.2.0 installed, opened, an activity sent and the app quit, on GitHub's Macs. The real update from 0.1.0 | Daily use by a person, and the question macOS asks before the first start |
| Linux, x64 and ARM64 | 0.2.0 as deb in Ubuntu 22.04 and 24.04, AppImage in Ubuntu 24.04 and rpm in Fedora 43: installed, used and removed, under X11. The real update from 0.1.0 with each of the three kinds, on x64. The background part also under Sway and Hyprland | A real desktop |

"The real update" means: 0.1.0 from its release page finds 0.2.0 on GitHub by itself while no window is open, shows the version and its notes, and after one click on "Update now" downloads, checks, installs and starts it. The deb and rpm packages also ask for the administrator password, as every installation of a package does. In the test a small program gave that permission, so the password window itself was not tried. Profiles, rules, settings and the activity on Discord with its time were the same afterwards. The [workflow for it](../.github/workflows/update-test.yml) can be run again by hand after every release.

**Microsoft Defender and 0.1.0.** With definitions 1.467.201.0 of 27 December 2026, Defender blocks the window of **0.1.0** as "Trojan:Win32/Cloxer". The file is the one that GitHub built from this source, and the same definitions find nothing in 0.2.0, so we think that this is a false alarm. A copy of 0.1.0 that still opens can update itself. If Defender has already removed its window, install 0.2.0 from the release page once: your profiles and settings stay. Later updates are automatic again.

- **Discord on Windows:** the packaged app connected to the real Discord app, uploaded two pictures, and Discord accepted the activity with its name, words, picture and moving badge. **How it looks to another person was not checked.** On Linux and macOS, only a stand-in was used that follows the same protocol.
- **Extensions:** tried in Chromium, Firefox and an editor based on VS Code. There are no store listings yet.
- **Starting with the computer:** the entry for it was tried in containers only.
- **Accessibility:** automatic tests, also for use with the keyboard alone. Nobody has used the app with a screen reader yet.
- **Not covered at all:** a real sleep and wake cycle, battery use, slow computers.

If you use the app on a system where something is missing here, a [report](https://github.com/RChefo/Presence-Studio/issues) helps, also when everything works.
