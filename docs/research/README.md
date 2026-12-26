# Research

Done before and during the build, in December 2026. Each document says what was read, what was run and what is only a conclusion.

| Document | Covers |
|---|---|
| [discord.md](discord.md) | Supported ways to set an activity, fields and limits, rate limits, terms |
| [landscape.md](landscape.md) | Existing presence apps, fork bases, editor and browser extensions, templates, UI libraries, licences |
| [native.md](native.md) | Tray, startup, detection, storage, updates, packaging, measured memory |

## What came out of it

| Question | Chosen | Not chosen, and why |
|---|---|---|
| Fork an existing app? | No | CustomRP is Windows and .NET only. DiscordRPCMaker is archived and uses Electron. LumenRPC runs its engine inside the WebView. Others are GPL or have no licence |
| Way to Discord | Own small client for the local RPC | Social SDK: large, closed. Existing crates: see discord.md, section 6 |
| Background | Native process without WebView | Tauri with a hidden window: 7 processes, about 330 MB working set |
| Interface | Tauri 2, React, Tailwind, Base UI, Motion | React Bits: MIT with Commons Clause, which does not allow passing it on |
| Storage | JSON files with atomic replacement | SQLite: 1.1 MB more program for no measurable gain at 2,000 profiles |
| Media | System interfaces (GSMTC, MPRIS) | macOS has no supported one |
| Icons | Phosphor (MIT) | Logos of apps and games: trademarks |
| Templates | Files in this repository | An own server: cost, tracking, moderation |

Changed since the research was written: `zbus` stays at version 5, because the tray library needs the same one.
