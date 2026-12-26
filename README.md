<p align="center"><img src="docs/images/hero.png" alt="Presence Studio. Decide what your Discord profile says you are doing." width="100%"></p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#what-it-does">What it does</a> ·
  <a href="docs/GUIDE.md">Guide</a> ·
  <a href="PRIVACY.md">Privacy</a> ·
  <a href="docs/PERFORMANCE.md">Performance</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

Presence Studio is a desktop app for Discord Rich Presence. Write what your profile shows, see it before others do, and let your apps and rules switch it for you. It is free, open source, and needs no account.

> **Status:** in development, no release yet. See [what has been verified](#what-has-been-verified).

![Changing one line in the draft and putting it live](docs/images/demo.gif)

## What it does

- **Draft and Live, side by side.** You edit on the left. Others see only what is on the right, and it changes when you say so.
- **Everything Discord allows.** Playing, Listening, Watching and Competing, two images with hover texts and links, two buttons, party size, timers and countdowns. Limits are checked while you type.
- **Profiles.** One for each thing you do, with shortcuts, favourites, categories, search, import and export.
- **Your apps decide, if you want.** Link a profile to an app and it appears while you use it. Off until you switch it on.
- **Automations.** "On weekdays from 9 to 17, while my editor is in front, show Coding." With delays, cooldowns, rotation, and a test that tells you why a rule would or would not run.
- **Variables.** `{project}`, `{track}`, `{time}` and more, with a text of your choice for when there is no value.
- **Templates** with original artwork, and a simple file format to [share your own](docs/TEMPLATES.md).
- **Private mode, pause and quick switching** in the tray.
- **Small in the background.** The part that runs all day is a native program without a browser inside. [Numbers](docs/PERFORMANCE.md).

| | |
|---|---|
| ![Studio in the light theme](docs/images/studio-light.png) | ![Templates](docs/images/templates.png) |
| ![Automations](docs/images/automations.png) | ![Apps](docs/images/apps.png) |

## Install

There is no release yet. When there is one, it will be on the [releases page](https://github.com/RChefo/Presence-Studio/releases): an installer and a portable copy for Windows, disk images for macOS, and AppImage, deb and rpm for Linux.

Until then, [build it yourself](CONTRIBUTING.md#set-up). `node app/dev/package.mjs` makes the packages for the system you are on.

### You need a Discord application ID

Discord shows every activity under an application, and its name is what follows "Playing" unless a profile sets its own. The app guides you: create an application in the [Developer Portal](https://discord.com/developers/applications), copy its ID, paste it once. It takes about a minute and is free.

## Integrations

| | Shows | |
|---|---|---|
| VS Code and editors based on it | Language, and with your permission project, file and line | [extension](extensions/vscode) |
| Chrome, Edge, Brave, Opera, Vivaldi, Firefox | Pages and media, on sites you switch on one by one | [extension](extensions/browser) |
| Media players | Track and artist, through the controls of the system (Windows, Linux) | built in |
| Other tools | Anything that can write a line of JSON to a pipe | [protocol](docs/PROTOCOL.md) |

## Systems

| | Windows 10, 11 | macOS | Linux X11 | Linux Wayland |
|---|---|---|---|---|
| Presence, profiles, automations by time | yes | yes | yes | yes |
| App in front, app opens or closes | yes | yes | yes | Sway and similar only |
| Away | yes | yes | yes | yes |
| Media | yes | no | yes | yes |
| Shortcuts | yes | yes | yes | no |

The app reads what your system can do and says so where it matters.

### What has been verified

Honesty first, because "works" can mean many things:

- **Windows 11:** run and tested as a packaged app. Windows 10 was not tried. The installer was tested in Wine, not yet on a clean Windows.
- **Linux:** the deb package and the AppImage were installed and used, window included, in a Debian 12 container under X11. The background part was also tested under Sway and Hyprland. The rpm package was built but not installed.
- **macOS:** the background part passes the compiler's checks. The window has not been compiled there, and nobody has run any of it.
- **Discord:** connection and refusal of a wrong application ID were tried with the real app. Showing an activity was tested only against a stand-in that follows the same protocol.

## Good to know

- You cannot see your own buttons on Discord. Others can.
- If friends see nothing, look at Discord settings, Activity Privacy.
- Discord allows five changes in 20 seconds. Faster changes are combined.

## Licence

MIT or Apache 2.0, whichever you prefer. [Third-party software](THIRD_PARTY_NOTICES.md).

Presence Studio is not affiliated with, endorsed by or sponsored by Discord Inc.
