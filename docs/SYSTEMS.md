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
| Windows 11 | The redesigned app, packaged: 26 checks, and 45 states of its window looked at. With the packages of 0.1.0: the installer on a clean system, and updates to and from 0.1.0, also with a power cut in the middle | Windows on ARM |
| Windows 10 | Nothing | Everything |
| Linux | With the packages of 0.1.0: deb and AppImage in Debian 12, rpm in Fedora 43, installed, used and updated in containers under X11. The background part also under Sway and Hyprland | A real desktop |
| macOS | Built and tested automatically on GitHub's machines | Opening the app, and updates. **Nobody has done either yet** |

- **Discord on Windows:** the packaged app connected to the real Discord app, uploaded two pictures, and Discord accepted the activity with its name, words, picture and moving badge. **How it looks to another person was not checked.** On Linux and macOS, only a stand-in was used that follows the same protocol.
- **Extensions:** tried in Chromium, Firefox and an editor based on VS Code. There are no store listings yet.
- **Starting with the computer:** the entry for it was tried in containers only.
- **Accessibility:** automatic tests, also for use with the keyboard alone. Nobody has used the app with a screen reader yet.
- **Not covered at all:** a real sleep and wake cycle, battery use, slow computers.

If you use the app on a system where something is missing here, a [report](https://github.com/RChefo/Presence-Studio/issues) helps, also when everything works.
