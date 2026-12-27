<p align="center">
  <picture>
    <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/images/hero-phone-dark.webp">
    <source media="(max-width: 600px)" srcset="docs/images/hero-phone-light.webp">
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.webp">
    <img src="docs/images/hero-light.webp" width="100%" alt="Presence Studio. Design your Discord activity. The editor shows the Designing profile with its picture, text, timer and button.">
  </picture>
</p>

<p align="center">
  <b>Edit your Discord Rich Presence with a free, open-source desktop app.</b>
</p>

<p align="center">
  <a href="https://github.com/RChefo/Presence-Studio/releases/download/v0.2.0/Presence.Studio_0.2.0_x64-setup.exe"><img src="docs/images/get-windows.svg" width="112" alt="Download for Windows, x64 installer"></a>
  <a href="https://github.com/RChefo/Presence-Studio/releases/download/v0.2.0/Presence.Studio_0.2.0_aarch64.dmg"><img src="docs/images/get-macos.svg" width="103" alt="Download for macOS, Apple silicon"></a>
  <a href="https://github.com/RChefo/Presence-Studio/releases/download/v0.2.0/Presence.Studio_0.2.0_amd64.AppImage"><img src="docs/images/get-linux.svg" width="111" alt="Download for Linux, x64 AppImage"></a>
</p>

<p align="center">
  <a href="https://github.com/RChefo/Presence-Studio/releases"><img height="18" alt="Latest release" src="https://img.shields.io/github/v/release/RChefo/Presence-Studio?label=release&amp;labelColor=302743&amp;color=ffcf62"></a>
  <a href="https://github.com/RChefo/Presence-Studio/actions/workflows/ci.yml"><img height="18" alt="CI status on main" src="https://img.shields.io/github/actions/workflow/status/RChefo/Presence-Studio/ci.yml?branch=main&amp;label=CI&amp;labelColor=302743"></a>
  <a href="https://github.com/RChefo/Presence-Studio/releases"><img height="18" alt="Total downloads" src="https://img.shields.io/github/downloads/RChefo/Presence-Studio/total?labelColor=302743&amp;color=72d3b6"></a>
  <a href="#contribute"><img height="18" alt="Licensed under MIT or Apache 2.0" src="https://img.shields.io/badge/MIT%20or%20Apache%202.0-ff7952"></a>
</p>

<p align="center">
  <a href="#install">All downloads and installation</a> · <a href="docs/GUIDE.md">Guide</a> · <a href="#privacy">Privacy</a>
</p>

## From an app name to your project

<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/images/before-after-phone-dark.webp">
  <source media="(max-width: 600px)" srcset="docs/images/before-after-phone-light.webp">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/before-after-dark.webp">
  <img src="docs/images/before-after-light.webp" width="100%" alt="Before, Playing Visual Studio Code with a timer. After, the Coding picture, Atlas, Refactoring the parser, Two tests to go, a timer and a View repository button.">
</picture>

<sub>Presence Studio’s preview follows Discord’s layout. We haven’t compared it with a second signed-in account.</sub>

## Make your first activity

Pick a template. Click the preview to edit the words and picture. Your Discord activity changes when you press **Apply**.

<details open>
<summary><b>Watch the demo</b> · 18 seconds</summary>

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/studio-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/studio-light.webp">
    <img src="docs/images/demo.gif" width="960" alt="The editor lets you choose a template, edit the activity text, change the picture and press Apply.">
  </picture>
</p>

[Open the animation](docs/images/demo.gif)

</details>

## What you can do

- **Save a profile** for coding, studying, gaming or music.
- **Frame a picture or GIF** on your computer. Add a timer and buttons.
- **Switch automatically** when you open an app, play music or reach a time you choose.

<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/images/gallery-phone-dark.webp">
  <source media="(max-width: 600px)" srcset="docs/images/gallery-phone-light.webp">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/gallery-dark.webp">
  <img src="docs/images/gallery-light.webp" width="100%" alt="The Coding template beside saved profiles for Coding, Designing, Studying, Gaming, Music and Streaming.">
</picture>

<details>
<summary>Frame a picture and preview it at Discord’s size</summary>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/your-picture-dark.webp">
    <img src="docs/images/your-picture-light.webp" width="724" alt="A mountain sunset in the crop tool with a smaller preview beside it.">
  </picture>
</p>

[How picture uploads work](#privacy)

</details>

<details>
<summary>Set up automatic switching</summary>

Show **Coding** while VS Code is in front on weekdays. Take turns between **Gaming** and **Music** in the evening.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/switches-dark.webp">
  <img src="docs/images/switches-light.webp" width="100%" alt="Rules for weekday coding, evening gaming and music, and time away.">
</picture>

</details>

<details>
<summary>Open full screenshots in light or dark mode</summary>

| Window | Light | Dark |
| --- | --- | --- |
| Studio | [Light](docs/images/studio-light.webp) | [Dark](docs/images/studio-dark.webp) |
| Templates | [Light](docs/images/templates-light.webp) | [Dark](docs/images/templates-dark.webp) |
| Picture | [Light](docs/images/picture-light.webp) | [Dark](docs/images/picture-dark.webp) |
| Framing | [Light](docs/images/upload-light.webp) | [Dark](docs/images/upload-dark.webp) |
| Profiles | [Light](docs/images/profiles-light.webp) | [Dark](docs/images/profiles-dark.webp) |
| Automatic | [Light](docs/images/automatic-light.webp) | [Dark](docs/images/automatic-dark.webp) |

</details>

## Install

Keep the **Discord desktop app** running. Presence Studio connects to it directly. You don’t need a separate account or a Discord developer application.

<!-- tested -->

<details>
<summary><b>Windows</b> · x64, ARM64 and portable ZIP</summary>

| Windows | Installer | Portable |
| --- | --- | --- |
| x64 | [EXE](https://github.com/RChefo/Presence-Studio/releases/download/v0.2.0/Presence.Studio_0.2.0_x64-setup.exe) | [ZIP](https://github.com/RChefo/Presence-Studio/releases/download/v0.2.0/presence-studio-0.2.0-portable-x86_64.zip) |
| ARM64 | [EXE](https://github.com/RChefo/Presence-Studio/releases/download/v0.2.0/Presence.Studio_0.2.0_arm64-setup.exe) | [ZIP](https://github.com/RChefo/Presence-Studio/releases/download/v0.2.0/presence-studio-0.2.0-portable-aarch64.zip) |

Run the installer or extract the ZIP and open Presence Studio. If SmartScreen warns you, choose **More info** and then **Run anyway**.

</details>

<details>
<summary><b>macOS</b> · Apple silicon and Intel</summary>

[Apple silicon DMG](https://github.com/RChefo/Presence-Studio/releases/download/v0.2.0/Presence.Studio_0.2.0_aarch64.dmg) · [Intel DMG](https://github.com/RChefo/Presence-Studio/releases/download/v0.2.0/Presence.Studio_0.2.0_x64.dmg)

Open the DMG, drag Presence Studio to Applications and open it once. If macOS blocks it, go to **System Settings → Privacy & Security → Open Anyway**.

</details>

<details>
<summary><b>Linux</b> · x64 and ARM64</summary>

| Linux | AppImage | Packages |
| --- | --- | --- |
| x64 | [AppImage](https://github.com/RChefo/Presence-Studio/releases/download/v0.2.0/Presence.Studio_0.2.0_amd64.AppImage) | [DEB](https://github.com/RChefo/Presence-Studio/releases/download/v0.2.0/Presence.Studio_0.2.0_amd64.deb) · [RPM](https://github.com/RChefo/Presence-Studio/releases/download/v0.2.0/Presence.Studio-0.2.0-1.x86_64.rpm) |
| ARM64 | [AppImage](https://github.com/RChefo/Presence-Studio/releases/download/v0.2.0/Presence.Studio_0.2.0_aarch64.AppImage) | [DEB](https://github.com/RChefo/Presence-Studio/releases/download/v0.2.0/Presence.Studio_0.2.0_arm64.deb) · [RPM](https://github.com/RChefo/Presence-Studio/releases/download/v0.2.0/Presence.Studio-0.2.0-1.aarch64.rpm) |

Make the AppImage executable with `chmod +x` followed by its file name, then open it. Or install the DEB or RPM with your package manager.

</details>

Windows and macOS may warn you because the installers have no paid signing certificate. [0.2.0 checksums](https://github.com/RChefo/Presence-Studio/releases/download/v0.2.0/SHA256SUMS) · [All releases](https://github.com/RChefo/Presence-Studio/releases)

## Updates

The installed app checks at startup and every six hours without opening a window. Select **Update now** to download, verify the signature, install and reopen. Your profiles, settings and activity stay in place.

Windows restores the previous version if an update fails. Installed copies of 0.1.0 update the same way. **Portable copies need manual updates.**

## Privacy

Presence Studio has no accounts, servers of its own or tracking. It never asks for a password or token. It leaves Discord unchanged. App detection, extensions and media access are off by default. **Go private** hides your activity immediately.

**Pictures are public to anyone with the link.** You frame PNG, JPEG, WebP and GIF files locally. Discord needs an online image, so Studio asks before uploading on **Apply**. It removes the file name, location and camera details before sending the picture to img402.dev or Pixhost (18+). [Privacy details](PRIVACY.md)

## Performance

| Windows 11 · Ryzen 7 5700X | Measurement |
| --- | --- |
| Background memory | 13 MB |
| Idle CPU | Under 0.05% of one core |
| Window opens in | About 0.6 s |
| Installer | About 3 MB |

Closing the window leaves one native process running without a browser. The open window uses the system web view like a browser tab. [How we measured](docs/PERFORMANCE.md)

## Integrations

<details>
<summary>Editor and browser downloads, media players and custom tools</summary>

- **VS Code, Cursor and VSCodium** · [Install the VSIX](https://github.com/RChefo/Presence-Studio/releases/download/v0.2.0/presence-studio-vscode-0.2.0.vsix).
- **Chromium browsers** · [Download the ZIP](https://github.com/RChefo/Presence-Studio/releases/download/v0.2.0/presence-studio-chromium-0.2.0.zip), extract it and load the folder in developer mode.
- **Firefox** · [Load a temporary add-on](extensions/browser).
- **Media players** · Show music on Windows and Linux.
- **Your own tools** · [Send one line of JSON](docs/PROTOCOL.md).

The extensions are not in the extension stores. [Guide to live values](docs/GUIDE.md#live-values)

</details>

## Troubleshooting

<details>
<summary>Why isn’t my activity showing up?</summary>

Open the Discord desktop app and keep it running. A browser tab won’t work. Press **Apply** in Presence Studio. If you used **Go private**, check that your activity is visible again.

[More troubleshooting](docs/GUIDE.md#something-is-wrong) · [Report a bug](https://github.com/RChefo/Presence-Studio/issues)

</details>

## Contribute

[Contribute to Presence Studio](CONTRIBUTING.md) · [Report a security issue](SECURITY.md) · [Third-party notices](THIRD_PARTY_NOTICES.md)

Made by [RChefo](https://github.com/RChefo). Licensed under MIT or Apache 2.0. Presence Studio is not affiliated with Discord.
