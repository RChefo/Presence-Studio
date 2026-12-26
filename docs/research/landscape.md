# Landscape research: Presence Studio

Checked on 2026-12-25. Repository figures come from the GitHub API on that date. "Read in source" means the code was opened, not run. **[inference]** marks a conclusion drawn from sources; **[untested]** marks something nobody has run yet. This is an engineering reading of licences, not legal advice.

## 0. Findings that change the plan

1. **The name is taken, several times.** At least six GitHub repositories already use "Presence Studio" for a Discord Rich Presence tool. Two matter:
   - [LUNA12379/presence-studio](https://github.com/LUNA12379/presence-studio): GPL-3.0 Windows app plus a [Chrome Web Store extension](https://chromewebstore.google.com/detail/gplpaakngmgcpjlkckhiaiohgfhhalfg), pushed 2026-12-21.
   - [Redcatekkk/presence-studio](https://github.com/Redcatekkk/presence-studio): Tauri + React + TypeScript + Tailwind, v1.0 on 2026-05-17, **no licence** (all rights reserved: do not copy from it).
   - Also [eggspeggs1/rpc_studio](https://github.com/eggspeggs1/rpc_studio) ("Presence Studio 2.1"), [zip1337/presence-studyo](https://github.com/zip1337/presence-studyo), [cvzax/presence-studio](https://github.com/cvzax/presence-studio), [beratboomindev/Presence-Studio](https://github.com/beratboomindev/Presence-Studio).
   - Recommendation: choose another public name before registering a bundle ID, native-messaging host name, store listings or a Discord application.
2. **LumenRPC is almost our spec on our stack.** [OskarTrzaskawka/LumenRPC](https://github.com/OskarTrzaskawka/LumenRPC) is MIT, Tauri 2 + Rust + React 19, with a live preview, automations, schedule and templates. It has 1 star, 6 commits (all dated 2026-11-08) and is Windows-only. It proves the stack and is a legal source of small pieces, but its engine runs inside the webview (§1.3).
3. **PreMiD can feed us without code reuse.** Its extension has an [Activity Forwarding](https://github.com/PreMiD/Activities/blob/main/docs/v1/guide/activity-forwarding.md) setting that POSTs each activity as JSON to a URL the user picks (§3.6).
4. **React Bits is not open source** (MIT + Commons Clause). Keep it out of the repository (§5.2).

## 1. Existing presence apps

### 1.1 Main projects

| Project | Licence | Stack | Latest release | Stars | Platforms |
|---|---|---|---|---|---|
| [CustomRP](https://github.com/maximmax42/Discord-CustomRP) | MIT | C#/.NET, [discord-rpc-csharp](https://github.com/Lachee/discord-rpc-csharp) | 1.19.4.1, 2026-10-19 (65,439 installer downloads) | 988 | Windows 7+ |
| [PreMiD](https://github.com/PreMiD/PreMiD) | MPL-2.0 for the repo; **the extension is closed source** | TypeScript | extension 2.14.0, 2026-09-05 | 1,454 (Activities: 808) | Browsers |
| [Vencord CustomRPC](https://github.com/Vendicated/Vencord/tree/main/src/plugins/customRPC) | GPL-3.0 | TypeScript plugin inside a modified client | rolling (tag v1.15.23) | 14,878 (whole mod) | Wherever Vencord runs |
| [Discord-RPC-Extension](https://github.com/lolamtisch/Discord-RPC-Extension) | GPL-3.0 | JavaScript extension + local server | 0.3.0, 2024-09-08 | 215 | Browser + desktop helper |
| [Kizzy](https://github.com/dead8309/Kizzy) | GPL-3.0 | Kotlin | 6.2, 2025-12-15 | 1,364 | Android |
| [DiscordRPCMaker](https://github.com/ThatOneCalculator/DiscordRPCMaker) | MPL-2.0 | Electron/HTML | v2.1.1, 2021-06-22; **archived** | 1,034 | Win/macOS/Linux |
| [MultiRPC](https://github.com/FluxpointDev/MultiRPC) | GPL-3.0 | C# | none on GitHub; pushed 2026-05-29 | 241 | Windows, Linux beta |
| [linux-discord-rich-presence](https://github.com/trickybestia/linux-discord-rich-presence) | GPL-3.0-only | Rust CLI, config file | v3.4.0, 2026-12-20 | 159 | Linux |
| [genzai](https://github.com/dinogomez/genzai) | Apache-2.0 | Python | 1.1.0, 2024-06-15 | 48 | Windows, Linux |
| [arRPC](https://github.com/OpenAsar/arrpc) | MIT | JavaScript RPC *server* for web/modded clients | 3.7.0, 2026-03-30 | 787 | Any |

Small new entrants, nearly all 2026: [Void Presence](https://github.com/Devollox/void-presence) (MIT, Electron, v4.4.6, 7 stars, JS plugins installed from a URL), [RICHIFY](https://github.com/SasynDev/RICHIFY) (MIT, C#, 5), [AutoRP](https://github.com/abhisek7154/AutoRP) (MIT, C#, foreground-app switching, 1), LumenRPC (1), [CordStatus](https://github.com/akshatupto/CordStatus) (no licence, 1). GitLab has nothing comparable; its top hit is a [Plex tool with 6 stars](https://gitlab.com/Arno500/plex-richpresence). Codeberg's search API returned no usable response, so it was not covered.

**Reading of the market [inference]:** the only widely used desktop editor is Windows-only, the only cross-platform one is archived, and the rest have almost no users. The open slot is *cross-platform + automatic + reliable*. "An editor with a live preview" is no longer distinctive.

### 1.2 Strengths, weaknesses, complaints

**CustomRP.** Strong: mature, small (7.5 MB), winget package, presets, maintainer answers everything (2 open issues of 139). Weak: Windows only (its [FAQ](https://docs.customrp.xyz/faq) says no Linux/macOS port is planned), manual, one presence, no automation. Complaints:

| Theme | Evidence | What it means for us |
|---|---|---|
| "Connection failed (is Discord running?)" / connects forever | [#7](https://github.com/maximmax42/Discord-CustomRP/issues/7) (30 comments), [#19](https://github.com/maximmax42/Discord-CustomRP/issues/19) (29), [#195](https://github.com/maximmax42/Discord-CustomRP/issues/195); FAQ answer is a 10-step guess list | Diagnose the exact cause |
| "Connected, but nothing shows" | [#56](https://github.com/maximmax42/Discord-CustomRP/issues/56) (16); FAQ: activity sharing is off in Discord | Explain Discord's privacy switches in the UI |
| "My buttons don't show" | [#265](https://github.com/maximmax42/Discord-CustomRP/issues/265) (16), #8, #233, #264, #281, #294 | Discord [hides your own buttons from you](https://docs.discord.com/developers/rich-presence/using-with-the-discord-social-sdk). Say so beside the field |
| Presence stuck after quitting | [#279](https://github.com/maximmax42/Discord-CustomRP/issues/279), [#301](https://github.com/maximmax42/Discord-CustomRP/issues/301) (at least one was another client mod) | Clear on exit; show what we last sent |
| Lost after sleep | [#132](https://github.com/maximmax42/Discord-CustomRP/issues/132) (UI still said "connected") | Re-handshake on resume |
| Flagged as malware | [#206](https://github.com/maximmax42/Discord-CustomRP/issues/206), [#232](https://github.com/maximmax42/Discord-CustomRP/issues/232); FAQ blames being unsigned | Sign, publish hashes |
| Local-time timer passes 24 h | [#256](https://github.com/maximmax42/Discord-CustomRP/issues/256) (11) | Recompute at midnight |
| Autostart lost or left behind | [#299](https://github.com/maximmax42/Discord-CustomRP/issues/299), [#271](https://github.com/maximmax42/Discord-CustomRP/issues/271) | Verify the entry; remove on uninstall |
| Crash on long or non-Latin text | FAQ "it crashed and won't launch" | Unicode tests, recoverable config |
| Old application name persists | [#278](https://github.com/maximmax42/Discord-CustomRP/issues/278) | Discord caches it. Prefer the per-activity `name` field |

**PreMiD.** Strong: over 1,000 sites, about [400K Chrome users](https://chromewebstore.google.com/detail/premid/agjnjboanicjcpenljmaaigopkgdnihi), localisation, no desktop app needed. Weak: rated 3.0/5 (844 ratings); closed extension; needs an account ([privacy policy](https://recodive.com/legal/premid/privacy) lists email and Discord ID, and does not say whether activity passes through its servers). Its Activities tracker has 2,908 issues, dominated by "site X stopped working" (for example [YouTube #6370](https://github.com/PreMiD/Activities/issues/6370), [Jellyfin #7590](https://github.com/PreMiD/Activities/issues/7590), [YouTube Music on Firefox #8574](https://github.com/PreMiD/Activities/issues/8574)). Scraping rots; that is the permanent cost of this feature.
- How it reaches Discord without the desktop app is not documented. vscord maintainers report it is [a permission Discord grants on request](https://github.com/leonardssh/vscord/issues/407) (second-hand). Do not plan on equivalent access.

**Vencord CustomRPC.** Strong: shows without IPC. Weak: requires a modified client, which [Vencord's own README](https://github.com/Vendicated/Vencord#readme) says violates Discord's terms. It dispatches `LOCAL_ACTIVITY_UPDATE` inside the client, so the technique is useless to an external app. Requests: [quick toggle](https://github.com/Vendicated/Vencord/issues/2168), [timestamps that break the presence](https://github.com/Vendicated/Vencord/issues/714).

**Discord-RPC-Extension.** Strong: an open API letting other extensions register presences, the closest precedent to our local protocol. Weak: stale; browser presence with no editor. Requests: [pause switch](https://github.com/lolamtisch/Discord-RPC-Extension/issues/40), [on/off per site](https://github.com/lolamtisch/Discord-RPC-Extension/issues/33). Its helper was also [flagged by antivirus](https://github.com/lolamtisch/Discord-RPC-Extension/issues/15).

**DiscordRPCMaker (archived).** Lessons: Linux launch and IPC timeouts ([#28](https://github.com/ThatOneCalculator/DiscordRPCMaker/issues/28), 17 comments), Flatpak ([#150](https://github.com/ThatOneCalculator/DiscordRPCMaker/issues/150)), and **[Arabic text shown as question marks (#22)](https://github.com/ThatOneCalculator/DiscordRPCMaker/issues/22)**.

**MultiRPC.** [Rejected 19-digit client IDs (#36)](https://github.com/FluxpointDev/MultiRPC/issues/36): treat snowflakes as strings of unbounded digits, never as JavaScript numbers.

**Missing nearly everywhere:** a real rule engine (priority, conditions, manual override with expiry), foreground-window rules on three operating systems, privacy rules, merging editor + browser + manual sources, connection diagnostics, an explanation of *why* a presence is active, right-to-left support.

### 1.3 Fork base: **No**

| Candidate | Licence verdict for an MIT/Apache app | Architecture verdict |
|---|---|---|
| CustomRP | OK (MIT, keep notice) | Windows C# UI; nothing maps to Rust/Tauri |
| Vencord, Kizzy, MultiRPC, Discord-RPC-Extension, linux-discord-rich-presence, LUNA12379 | **Blocked.** Copying GPL code makes the distributed combined work GPL | Also wrong shape |
| DiscordRPCMaker, PreMiD repos | MPL-2.0 is workable: copyleft is per file, so MPL files may sit in a larger work if they stay MPL and their source is offered | Archived Electron app; site scripts tied to a closed runtime |
| Redcatekkk/presence-studio | **Blocked**: no licence | n/a |
| LumenRPC | OK (MIT, keep notice) | **Closest, still no** |

Why not LumenRPC (read in source):
- Rules, schedule and priority live in a React hook ([`src/lib/engine.ts`](https://github.com/OskarTrzaskawka/LumenRPC/blob/main/src/lib/engine.ts)) driven by `setInterval`. No webview, no automation. That contradicts "native engine in the background, UI on demand".
- Only process-name and idle triggers, polled every 5 s; no foreground-window detection; idle returns `None` on macOS and Linux.
- It connects to the first pipe that opens, and handshake reads have no timeout, which is the "connecting forever" failure.
- One maintainer, 894 lines of Rust. Reworking it costs more than starting clean.

What to take, with the MIT notice in `THIRD_PARTY_NOTICES`: ideas for its seven timer modes, manual override with expiry, Toolhelp process snapshot, and its list of Flatpak/Snap/Vesktop socket sub-folders ([`rpc.rs`](https://github.com/OskarTrzaskawka/LumenRPC/blob/main/src-tauri/src/rpc.rs)). For IPC, evaluate the MIT crate [`discord-rich-presence`](https://github.com/vionya/discord-rich-presence) 1.2.0 (2026-12-21). It was the [root of a macOS "socket not found" bug](https://github.com/xhyrom/zed-discord-presence/issues/72) in the Zed extension: with several `discord-ipc-N` sockets present, dead ones must be skipped, not only index 0 tried.

**How to read GPL projects safely:** facts, protocols, file paths and feature ideas are fine; do not paste or translate their code.

## 2. Editor extensions

### 2.1 Comparison

| Extension | Licence | State | Reach |
|---|---|---|---|
| [vscord](https://github.com/leonardssh/vscord) | MIT | v5.3.12, 2026-11-01; 48 open issues | 858K Marketplace installs, 143K Open VSX downloads |
| [discord-vscode](https://github.com/iCrawl/discord-vscode) | MIT | 5.9.2, published 2025-04-12; 51 open | 2.68M installs, 91K Open VSX |
| [zed-discord-presence](https://github.com/xhyrom/zed-discord-presence) | **GPL-3.0** | v0.13.0, 2026-12-21 | 497 stars |
| [JetBrains Discord Integration](https://github.com/Almighty-Alpaca/JetBrains-Discord-Integration) | Apache-2.0 | Abandoned: v1.10.0, 2022; 129 open | 965K downloads |
| [Discord Integration V2](https://github.com/Azn9/JetBrains-Discord-Integration) | Apache-2.0 | v2.1.10, 2025-12-04 | 210K |
| [intellij-discord-rp](https://github.com/pandier/intellij-discord-rp) | MIT | v1.10.1, 2026-09-16 | 128K |
| [cord.nvim](https://github.com/vyfor/cord.nvim) | Apache-2.0 | v2.3.29, 2026-08-08; 0 open issues | 738 stars |

### 2.2 How they get their data

- **vscord** ([`src/data.ts`](https://github.com/leonardssh/vscord/blob/main/src/data.ts), [`controller.ts`](https://github.com/leonardssh/vscord/blob/main/src/controller.ts)): file from `window.activeTextEditor.document.uri`; line/column from the selection; language from `languageId` plus a table of names, extensions and regexes; workspace from `workspace.name` and `getWorkspaceFolder(uri)`; branch and remote from the built-in `vscode.git` extension API; problems from `languages.getDiagnostics()`; debugging from `debug.activeDebugSession`. Refresh on active-editor, text, selection, debug and diagnostics events, throttled.
- **Zed**: no presence API, so the extension ships a language server and infers activity from open/edit/save. [Zed sends no focus event](https://github.com/xhyrom/zed-discord-presence#multiple-windows), so updates lag.
- **JetBrains** (pandier): file, document and caret listeners on the platform editor APIs.

### 2.3 Forks of VS Code

Yes, all run them, with gaps. vscord ships separate Discord application IDs for Code, VSCodium, Cursor and Antigravity ([source](https://github.com/leonardssh/vscord/blob/main/src/helpers/getApplicationId.ts)) but the app is a *setting*, and users [ask why Cursor shows as "Code"](https://github.com/leonardssh/vscord/issues/336). Use `vscode.env.appName` automatically. Cursor-only failures were reading `vscode.git` before activation ([#389](https://github.com/leonardssh/vscord/issues/389)) and a [bundler artefact (#421)](https://github.com/leonardssh/vscord/issues/421). Rules:
- Treat git as optional and activate it lazily.
- Set a conservative `engines.vscode`; Cursor's base was 1.105.1 in #421. Test on Cursor and VSCodium.
- Publish to **both** the Marketplace and [Open VSX](https://open-vsx.org); forks generally use the latter.
- Publish with [Trusted Publishing (OIDC)](https://developer.microsoft.com/blog/trusted-publishing-visual-studio-marketplace/). Global access tokens are being retired; Microsoft pages disagree on the date (2026-12-01 versus 2027-01-27). An expired token [blocked vscord releases for weeks (#422)](https://github.com/leonardssh/vscord/issues/422).

### 2.4 What is reusable

MIT from vscord and discord-vscode: the language/extension map (`src/data/languages.json`), credential stripping for remote URLs, ignore-list semantics. Keep both copyright lines (vscord's licence names iCrawl). Their icon PNGs are MIT as files, but the logos are third-party marks (§6). Zed's code is GPL: do not copy; ask the author to support our socket, or write our own.

Issues to beat: no presence or RPC timeout ([#145](https://github.com/leonardssh/vscord/issues/145), 58 comments, still open), Remote-SSH hostname leaking ([#139](https://github.com/leonardssh/vscord/issues/139)), blank git placeholders ([#396](https://github.com/leonardssh/vscord/issues/396)), notebooks not detected ([#420](https://github.com/leonardssh/vscord/issues/420); 16 reactions on [discord-vscode #802](https://github.com/iCrawl/discord-vscode/issues/802)), terminal and AI-agent work ignored ([#432](https://github.com/leonardssh/vscord/issues/432)). In Zed: [presence stays after exit](https://github.com/xhyrom/zed-discord-presence/issues/97) (9 reactions).

### 2.5 Recommended VS Code to engine transport

- **Extension is a thin sensor.** It never talks to Discord. It sends `{app, languageId, file, line, workspace, git, debugging, focused}`; the engine applies templates, privacy and priority.
- **Endpoint:** Node's `net.connect(path)` handles both kinds ([Node docs](https://nodejs.org/api/net.html#identifying-paths-for-ipc-connections)):
  - Windows: `\\.\pipe\<app>-<user-hash>-v1`.
  - Linux: `$XDG_RUNTIME_DIR/<app>/engine.sock`; fall back to a per-user 0700 directory.
  - macOS: a short path in the per-user temp or Application Support folder. Unix paths are capped at about 107 bytes (Linux) and 103 (macOS).
- **Security:** pipe ACL limited to the current user, remote clients rejected, `FILE_FLAG_FIRST_PIPE_INSTANCE` against squatting; on Unix a 0700 directory, 0600 socket and a peer-UID check. Delete stale sockets at start (Node docs: they survive a crash).
- **Framing:** length-prefixed or newline JSON, `hello {protocol, client, version}` first, size cap, unknown fields ignored. Share one framing with the native-messaging shim.
- **Lifecycle:** reconnect with jittered backoff; heartbeat; the engine drops a source as soon as its socket closes (fixes "stays after exit"). With several windows, the last focused wins.
- **Remote work:** declare `"extensionKind": ["ui"]`. UI extensions [always run on the user's machine](https://code.visualstudio.com/api/advanced-topics/remote-extensions), so the pipe is reachable from SSH, WSL and containers. The cost, per the same page: extension APIs are only visible within the same extension host, so a UI extension **cannot read `vscode.git`** in a remote window. Ship v1 without the branch there; add a small workspace companion using commands later.
- Remote window names look like `project [SSH: host]`; strip the suffix before sending. In browser-hosted VS Code there is no local socket: disable quietly.
- Privacy default: send language and workspace; make file names, repository URLs and branches opt-in. Honour ignore globs **in the extension**, so ignored names never leave the editor.

## 3. Browser integration

### 3.1 Host manifest locations (per user, no admin rights)

| Browser | Windows (default value = path to JSON) | macOS, under `~/Library/Application Support/` | Linux |
|---|---|---|---|
| Chrome | `HKCU\Software\Google\Chrome\NativeMessagingHosts\<name>` | `Google/Chrome/NativeMessagingHosts/` | `~/.config/google-chrome/NativeMessagingHosts/` |
| Chromium | `HKCU\Software\Chromium\NativeMessagingHosts\<name>` | `Chromium/NativeMessagingHosts/` | `~/.config/chromium/NativeMessagingHosts/` |
| Edge | `HKCU\Software\Microsoft\Edge\NativeMessagingHosts\<name>`, then Chromium, then Chrome keys | `Microsoft Edge/NativeMessagingHosts/` | `~/.config/microsoft-edge/NativeMessagingHosts/` |
| Brave | Uses the Chrome key | **Chrome's folder** | **Chrome's folder** |
| Vivaldi | Uses the Chrome key | `Vivaldi/NativeMessagingHosts/` | `~/.config/vivaldi/NativeMessagingHosts/` |
| Firefox | `HKCU\Software\Mozilla\NativeMessagingHosts\<name>` | `Mozilla/NativeMessagingHosts/` | `~/.mozilla/native-messaging-hosts/` |

Sources: [Chrome](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging), [Edge](https://learn.microsoft.com/en-us/microsoft-edge/extensions/developer-guide/native-messaging), [MDN](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Native_manifests), [Brave source](https://github.com/brave/brave-core/blob/master/app/brave_main_delegate.cc) (Brave has [no documentation for this](https://github.com/brave/brave-browser/issues/56141)). Windows keys for Brave and Vivaldi, and the Vivaldi folders, follow [KeePassXC's installer](https://github.com/keepassxreboot/keepassxc/blob/develop/src/browser/NativeMessageInstaller.cpp) (GPL: reference only). KeePassXC also writes a Brave-specific folder on macOS/Linux; writing both is harmless.

- System-wide paths exist too (`/etc/opt/chrome/native-messaging-hosts`, `/etc/opt/edge/…`, `/usr/lib/mozilla/…`), but need admin rights.
- **Two manifest files are required.** Chromium wants `allowed_origins: ["chrome-extension://<id>/"]` with no wildcards; Firefox wants `allowed_extensions: ["id@example"]`.
- **Edge reads only the first manifest it finds**, so every Chromium manifest must list both the Chrome and Edge store IDs.
- Host names: lowercase letters, digits, underscores and dots. `path` must be absolute on macOS/Linux.
- Rewrite manifests at each engine start (portable moves, AppImage paths, updates). Remove them on uninstall. Only write for browsers the user enables.
- **Sandboxed browsers:** Firefox snap uses a [WebExtensions portal](https://firefox-source-docs.mozilla.org/toolkit/components/extensions/webextensions/native-messaging-portal-design.html); Firefox from Flathub [still lacks access to the proxy (bug 2078349, reported 2026, unconfirmed)](https://bugzilla.mozilla.org/show_bug.cgi?id=2078349). Chromium in Flatpak/Snap: no support found. Detect and say "not supported in this package" instead of failing silently.

### 3.2 Protocol and process model

- Standard input/output, 32-bit native-endian length + UTF-8 JSON. Host to browser is capped at **1 MB**; browser to host at 64 MiB (Chrome). On Windows, set binary mode in C-like runtimes; log only to stderr.
- `connectNative()` starts one host process and keeps it until the port closes; `sendNativeMessage()` starts a process *per message*. Use `connectNative()`.
- **The host must not be the engine.** The browser owns its lifetime and each browser or profile starts its own. Ship a tiny Rust shim that relays stdio to the engine socket (§2.5).
- The shim checks the caller origin in the first argument against an allow list, then reports `engine_offline` if the engine is not running. Whether it may start the engine should be a user setting.

### 3.3 Manifest V3 lifetime

- Chrome stops a service worker after 30 s idle, but [since Chrome 105 an open native port keeps it alive](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle). If the host dies, the port closes and the worker will end; reconnect in `onDisconnect`, with backoff.
- Opening an ordinary port no longer resets timers (114+); messages do. `chrome.alarms` has a 30 s minimum (120+): use one as a watchdog.
- Register listeners synchronously at top level; keep state in `storage.session`. Connect on `onStartup` and `onInstalled`.
- Firefox uses event pages, not service workers. Declare both [`scripts` and `service_worker`](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Background_scripts). An open native port has reset Firefox's idle timer [since version 104 (bug 1770696)](https://bugzilla.mozilla.org/show_bug.cgi?id=1770696).

### 3.4 Extension IDs, permissions

- Unpacked builds get a different ID unless the manifest has a [`key`](https://developer.chrome.com/docs/extensions/reference/manifest/key). Upload a draft to the Chrome dashboard first, copy its public key into development builds, and dev and store IDs will match. Edge Add-ons assigns its own ID. Dev-only IDs must not ship in release manifests. Firefox: set `browser_specific_settings.gecko.id`.
- Request at install: `nativeMessaging` ("Communicate with cooperating native applications"), `storage`, `alarms`, `scripting`. The [`tabs` permission warns "Read your browsing history"](https://developer.chrome.com/docs/extensions/reference/permissions-list); avoid it.
- Put sites in `optional_host_permissions` and call `permissions.request()` from a click, one site at a time; then register content scripts dynamically. This beats `<all_urls>` for trust. Adding *required* permissions later [disables the extension until the user accepts](https://developer.chrome.com/docs/extensions/develop/concepts/permission-warnings).
- Firefox MV3: users can revoke any host permission; [install-time display and grant only from Firefox 127](https://extensionworkshop.com/documentation/develop/manifest-v3-migration-guide/). Always check before use.
- Firefox stores: new extensions since 2025-11-03 must declare [`data_collection_permissions`](https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/), and [Mozilla policy](https://extensionworkshop.com/documentation/publish/add-on-policies/) applies consent rules to data sent to a native application. Declare at least `browsingActivity` and `websiteContent`; "it stays on your computer" is not an exemption.

### 3.5 Private windows

- Extensions are [off in incognito by default](https://developer.chrome.com/docs/extensions/develop/security-privacy/user-privacy), in Firefox too. If the user allows it, the default `spanning` mode shares one process across both window types, so private tabs would reach us.
- `split` is not supported by Firefox (treated as `not_allowed`).
- **Decision:** ship [`"incognito": "not_allowed"`](https://developer.chrome.com/docs/extensions/reference/manifest/incognito). It is enforceable by the browser and simple to promise. Still drop any message whose tab is `incognito`.

### 3.6 PreMiD: detection, licence, reuse

- **Detection:** each Activity has `metadata.json` (URL, `regExp`, optional `iframe` + `iFrameRegExp`, versioned schema) and `presence.ts`, which scrapes the page on an `UpdateData` event and calls `setActivity()` ([YouTube Music](https://github.com/PreMiD/Activities/tree/main/websites/Y/YouTube%20Music)).
- **Licence:** [MPL-2.0](https://github.com/PreMiD/Activities/blob/main/LICENSE).
- **May we reuse it? Legally yes, with conditions; in practice no.** Copied or modified files stay MPL-2.0, with notices and source available; the rest of our app can remain MIT/Apache. But the scripts depend on the closed extension's runtime, use PreMiD's own Discord application IDs, and load logos from PreMiD's CDN. Do not reuse those IDs, assets or name. Several sites are [barred by DMCA requests](https://github.com/PreMiD/Activities/blob/main/dmca.json).
- **Better options, in order:**
  1. Read `navigator.mediaSession.metadata` and the `<video>`/`<audio>` element: one generic script covers many media sites and does not rot like selectors. **[untested]** Content scripts run in an isolated world, so reading page-set metadata may need `world: "MAIN"`; treat that data as untrusted.
  2. A handful of our own small site adapters.
  3. A "PreMiD bridge": accept its Activity Forwarding POSTs on loopback. **[untested]** Requires an unguessable path token (any web page can POST to localhost), `127.0.0.1` binding, `Host` checks, a size cap, and expiry after 20 minutes because PreMiD sends no "clear" when the browser closes. PreMiD may also publish directly, so warn about duplicates.

## 4. Community templates without a backend

### 4.1 Precedents

| Registry | Mechanism | Lesson |
|---|---|---|
| [Obsidian](https://github.com/obsidianmd/obsidian-releases) | One `community-plugins.json`, fetched by the app; files from authors' GitHub releases; separate *removed* and *deprecation* lists | The index is now **3.8 MB**. In May 2026 Obsidian [moved submissions off GitHub PRs](https://obsidian.md/blog/future-of-plugins/): over 2,300 were queued, and updates had never been reviewed. Every version is now scanned |
| [Zed](https://github.com/zed-industries/extensions) | Submodule + entry in `extensions.toml`, PR review, CI, own API | [CI rejects entries without an accepted licence](https://github.com/zed-industries/zed/blob/main/docs/src/extensions/publishing/license-requirements.md) |
| [Raycast](https://github.com/raycast/extensions) | Monorepo PRs, bots, code owners, own store | The repo is about 21 GB. Keep binaries out |
| [espanso hub](https://github.com/espanso/hub) | PR to `packages/`, CI validation, human review; a release with a zip and `sha256` per package | Closest match. Humans review even script-free packages, for offensive content |
| [base16 / tinted-theming](https://github.com/tinted-theming/schemes) | YAML data files, [versioned spec](https://github.com/tinted-theming/home/blob/main/builder.md), branch per breaking version | Data-only formats stay cheap to run |
| [PreMiD Activities](https://github.com/PreMiD/Activities/tree/main/schemas/metadata) | JSON Schemas 1.0 to 1.17, `$schema` in each file, DMCA bot | Copy the versioned-schema and takedown patterns |

### 4.2 Hosting

| Host | Freshness | Limits |
|---|---|---|
| `raw.githubusercontent.com` | `max-age=300` | Unauthenticated [rate limits tightened in May 2025](https://github.blog/changelog/2025-05-08-updated-rate-limits-for-unauthenticated-requests/), with [429 reports](https://github.com/orgs/community/discussions/159123). Not for production clients |
| [jsDelivr](https://github.com/jsdelivr/jsdelivr#caching) `gh/` | Tag or commit: 1 year, immutable. Branch: 12 h. Version alias: 7 days | No bandwidth limit; 20 MB per file, 150 MB per package. **Tagged content is stored permanently, so removal from git does not remove it** |
| [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) | Minutes | 1 GB site; soft 100 GB a month |

**Recommended:** GitHub Pages serves a small signed `index.json`; it points to a commit-pinned jsDelivr URL and `sha256` for each template. Pages gives fast revocation, jsDelivr carries the traffic. Bundle a snapshot in the app for offline use. Send `If-None-Match`, refresh at most daily.

### 4.3 Format and CI

- **Data only. No scripts, no expressions beyond our fixed variables, no regexes from strangers.** This removes the plugin-malware class (Void Presence's `.js` plugins from a URL are the counter-example).
- `templates/<author>/<slug>/template.json` + optional translations. Fields: `$schema`, `schemaVersion` (integer), `id`, `version`, `minAppVersion`, `license` (from an allow list; suggest CC0-1.0), `nsfw: false`.
- Schema changes: additive ones keep the major number; breaking ones publish `index.v2.json` beside `v1`. The app migrates forward and refuses unknown majors with a clear message.
- CI: JSON Schema, ID uniqueness, folder owner = PR author, Discord field limits, HTTPS image hosts from an allow list, image reachable and decodable, link policy, rendered preview posted for reviewers. Build the index in CI; never accept hand edits to it.
- CI security: validate with `pull_request` and no secrets. Do not run contributor code under `pull_request_target`. Sign only after merge, in a protected environment.

### 4.4 Integrity and moderation

- Sign the index (minisign/Ed25519) with a key separate from the updater key; verify in Rust, then check each `sha256`. Include a sequence number and expiry against rollback.
- Because jsDelivr copies are permanent, ship a signed `revoked` list and enforce it in the app for already installed templates.
- What a data-only template can still do: phishing **buttons and links**, misleading names, offensive text, look-alike or bidirectional-control characters, logos of real brands, hot-linked images that log the IP address of anyone previewing.
- Mitigations: on import, show every URL and require confirmation; ship community templates with buttons disabled; strip control characters but keep legitimate Arabic/Persian joiners; load preview images only from allow-listed hosts; no custom `client_id` that impersonates a known app.
- Start with a hand-curated set. Open submissions only when two people can review; publish a takedown contact and a removal policy.

## 5. UI libraries

### 5.1 Components, motion, icons

| Library | Version, licence | Size (min / gzip) | Notes |
|---|---|---|---|
| [shadcn/ui](https://ui.shadcn.com) | CLI 4.24.1, MIT | Copied source | [Base UI is the default since July 2026](https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default); [RTL support since January 2026](https://ui.shadcn.com/docs/changelog) |
| [Base UI](https://github.com/mui/base-ui) `@base-ui/react` | 1.10.0, MIT | Dialog 70 / 24 KB; ten common parts 363 / 121 KB | Old name `@base-ui-components/react` stopped at 1.0.0-rc.0: do not install it |
| [Motion](https://motion.dev) | 15.0.3, MIT | `motion` + `AnimatePresence` 160 / 58 KB; `m` + `LazyMotion` + `domAnimation` 97 / 37 KB; `motion/mini` 8 / 3 KB | [Docs quote](https://motion.dev/docs/react-reduce-bundle-size) lower first-load figures (33 KB; about 5 KB + 24 KB) |
| [cmdk](https://github.com/pacocoursey/cmdk) | 1.1.1, MIT | 62 / 21 KB | Command palette |
| [sonner](https://github.com/emilkowalski/sonner) | 2.0.8, MIT | 34 / 10 KB | Toasts |
| [Lucide](https://github.com/lucide-icons/lucide) | 1.96.0, ISC (some icons from Feather, MIT) | 30 icons 10.5 / 4.2 KB | shadcn's usual set; most familiar look |
| [Tabler](https://github.com/tabler/tabler-icons) | 3.62.0, MIT | 10 icons 4.3 / 1.5 KB | Over 5,000 icons; includes brand glyphs (§6) |
| [Phosphor](https://github.com/phosphor-icons/react) | 2.1.10 (2025-05), MIT | 10 icons 35 / 9 KB | Six weights in every icon, hence the size; most character; slow release pace |

Sizes were measured here with esbuild (minified ESM, React external). Bundle size affects parse time, not download, in a desktop app; with the UI opened on demand, start-up still counts.

**Recommendation:** shadcn/ui on Base UI, Motion through `LazyMotion`, Lucide for controls. Choose Phosphor instead only if its duotone weight becomes part of the visual identity; do not mix sets.

### 5.2 React Bits: do not use in the repository

[Its licence](https://github.com/DavidHDev/react-bits/blob/main/LICENSE.md) is "MIT + Commons Clause License Condition v1.0". It allows use "as part of an application, website, or product", including commercially, but **not** to "sell, sublicense, or redistribute the components themselves—whether alone, in a bundle, or as a ported version".

- A public MIT/Apache repository redistributes source and grants everyone rights to sublicense and sell. We cannot grant that for these files. The Commons Clause is also not an open-source licence, which can disqualify the app from Flathub-style or distribution packaging **[inference]**.
- "Ported version" covers rewriting their components from their code.
- **Compatible: no.** Take the general *idea* of an effect and write it independently, or use MIT sources.

### 5.3 Fonts with Arabic (all OFL-1.1)

Sizes are the variable-weight WOFF2 subsets from Fontsource, Arabic + Latin.

| Font | Character | Weights | Size |
|---|---|---|---|
| [Readex Pro](https://fonts.google.com/specimen/Readex+Pro) | Lexend's Arabic sibling; wide, very legible, has an expansion axis | 160–700 | 21 + 31 KB |
| [Alexandria](https://fonts.google.com/specimen/Alexandria) | Geometric, contemporary; Latin in the Montserrat family | 100–900 | 30 + 31 KB |
| [Fustat](https://fonts.google.com/specimen/Fustat) | Compact kufi-influenced | 200–800 | 30 + 24 KB |
| [Cairo](https://fonts.google.com/specimen/Cairo) | Familiar, dense; very common | 200–1000 + slant | 28 + 33 KB |
| [Rubik](https://fonts.google.com/specimen/Rubik) | Rounded, friendly | 300–900 | 31 + 34 KB |
| [Vazirmatn](https://fonts.google.com/specimen/Vazirmatn) | Neutral; strong Persian | 100–900 | 44 + 35 KB |
| [IBM Plex Sans Arabic](https://fonts.google.com/specimen/IBM+Plex+Sans+Arabic) | Technical, precise | Static files | not measured |
| [Handjet](https://fonts.google.com/specimen/Handjet) | Modular pixel display with shape axes; display use only | 100–900 | 7 + 7 KB |
| [Cascadia Code](https://fonts.google.com/specimen/Cascadia+Code) | Monospace **with Arabic** | 200–700 | not measured |

- **Suggested pairing:** Readex Pro or Alexandria for the interface, Cascadia Code for IDs and variables, Handjet only for a small signature element. Avoid Inter + Space Grotesk: LumenRPC uses exactly that.
- [Geist](https://github.com/google/fonts/tree/main/ofl/geist) has no Arabic.
- OFL: bundle locally, include each `OFL.txt`, never sell the font by itself, do not reuse a reserved name for a modified (including subset) build.
- The **preview card** should use a neutral system font stack, not our brand font, or it will mislead about truncation. Do not bundle Discord's own font.

## 6. Icon and brand assets

### 6.1 Sets

| Set | Licence | Format | Fit |
|---|---|---|---|
| [Simple Icons](https://github.com/simple-icons/simple-icons) 16.41.0 | CC0-1.0 for the collection, **not** necessarily each logo ([disclaimer](https://github.com/simple-icons/simple-icons/blob/develop/DISCLAIMER.md)); 226 of 3,478 entries carry their own licence, 849 link brand guidelines | SVG, one colour | App rules UI. Missing: VS Code, Visual Studio, Windows, Microsoft, Slack, Xbox, Amazon, Adobe Photoshop, LinkedIn, OpenAI, Java, C# |
| [Devicon](https://github.com/devicons/devicon) 2.18.0 | MIT | 2,124 SVG, almost no PNG | Best for languages |
| [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme) 5.41.0 | MIT | 1,261 SVG | Best file-type coverage; draws its own versions of many marks |
| [vscode-icons](https://github.com/vscode-icons/vscode-icons) | Code MIT, **icons CC BY-SA 4.0** ([README](https://github.com/vscode-icons/vscode-icons#license)) | SVG | Avoid: share-alike on the artwork |
| [Dashboard Icons](https://github.com/homarr-labs/dashboard-icons) | Apache-2.0 | SVG, **PNG, WebP** | App logos in raster form |
| vscord / discord-vscode assets | MIT | 1024×1024 PNG | Ready for Discord |

### 6.2 Trademarks

A repository licence covers the *drawing*, not the *mark*. Showing the logo of the app someone is actually using, unaltered and to identify it, is the usual low-risk case (Dashboard Icons states "used for identification purposes only and do not imply endorsement"), but it is not a guarantee. Rules:
- No third-party logo in our name, icon, store art or marketing.
- Do not recolour or combine logos where guidelines forbid it. The brands absent from Simple Icons (Microsoft, Adobe, Slack, Amazon) are a hint at who is strict **[inference]**.
- Add an ownership and non-affiliation notice and a removal contact.
- Prefer the app's own icon read from the user's machine **inside our UI**; never upload it.
- Do not copy Discord's logo, wordmark or artwork into the app; the preview should be our own drawing.

### 6.3 URLs Discord can load

- `large_image`/`small_image` accept an asset key or [any publicly accessible image URL](https://docs.discord.com/developers/events/gateway-events#activity-object-activity-asset-image), fetched through Discord's media proxy. GIF, animated WebP and AVIF work **only** as external URLs. [1024×1024 is recommended; an app may upload 300 assets](https://docs.discord.com/developers/discord-social-sdk/development-guides/setting-rich-presence).
- **SVG is not in the documented formats [untested].** Simple Icons, Devicon and Material Icon Theme CDNs all return `image/svg+xml`, so assume none of them works directly. Every editor extension examined ships PNG.
- Checked today, HTTP 200 with a raster type:
  - `https://cdn.jsdelivr.net/gh/leonardssh/vscord@v5.3.12/assets/icons/rust.png` (23 KB, immutable)
  - `https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/png/vscode.png` (42 KB, 7-day cache, unpinned)
- **Decision:** our own `icons` repository. Render selected MIT sources to 1024×1024 PNG with a padded background readable on light and dark themes, tag releases, and serve `https://cdn.jsdelivr.net/gh/<org>/<repo>@<tag>/png/<slug>.png`. Do not hot-link other projects. Keep `sources.json` with origin, licence and guideline link per icon.
- A local file cannot be used as a presence image. Users will expect it: offer the Developer Portal upload steps or a public URL. Never upload to an anonymous image host on their behalf.
- Overlong image URLs [break CustomRP presences](https://docs.customrp.xyz/faq); keep paths short and validate length.

## 7. Open questions

- Whether Discord's proxy renders SVG, and its real size limit: one live test settles both.
- Whether MediaSession metadata is readable from an isolated content script in each browser.
- Whether PreMiD forwarding accepts an `http://127.0.0.1` target, and whether it can publish *only* to us.
- Chromium Flatpak/Snap native messaging status.
- PreMiD's feature-request board (`feedback.premid.app`) and store review texts could not be read, so its complaints above come from the Activities tracker only.
