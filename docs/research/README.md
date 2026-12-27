# Research

What was looked up, measured and tried in December 2026 while the app was built, and why it is built the way it is. Versions and limits of other software are from that month and can be different today.

| Document | Covers |
|---|---|
| [discord.md](discord.md) | What Discord accepts from a local program: fields, limits, connection, errors |
| [discord-rendering.md](discord-rendering.md) | How the preview is drawn |
| [native.md](native.md) | How the app uses each operating system, and which libraries it uses for that |
| [image-hosting.md](image-hosting.md) | Where pictures from the computer go |

Measured numbers are in [PERFORMANCE.md](../PERFORMANCE.md).

## Decisions

| Question | Chosen | Reason |
|---|---|---|
| Start from an existing app? | No, new code | See below |
| Way to Discord | A small client of our own for the local connection | See [discord.md](discord.md#the-way-to-discord) |
| Background part | A native process without a WebView | A hidden Tauri window needed 7 processes and about 330 MB working set |
| Interface | Tauri 2, React, Tailwind, Base UI | They use the WebView of the system, and all have permissive licences |
| Storage | JSON files, replaced in one step | SQLite adds 1.1 MB to the program and gained nothing we could measure at 2,000 profiles |
| Media | The interfaces of the system: GSMTC on Windows, MPRIS on Linux | macOS has no supported one for reading what other apps play |
| Icons | Phosphor (MIT) and drawings of our own | Logos of apps and games are trademarks, whatever the licence of the file says |
| Templates | JSON files in this repository, without code in them | No server that has to be run or that could track people |

## Why new code

The background part had to be native, work on three systems and contain no WebView. None of the projects we looked at had that shape, so we would have replaced both the interface and the core.

Licences mattered too. The app is under MIT OR Apache-2.0:

- **MIT, Apache-2.0, BSD, ISC, Zlib, 0BSD:** can be used, with the notice kept.
- **MPL-2.0:** can be used unchanged. Changed files stay under MPL-2.0.
- **GPL:** its code cannot be copied into this project, because the whole program would then have to be under the GPL.
- **No licence:** may not be copied at all.
- **MIT with the Commons Clause:** not an open-source licence. It does not allow passing the parts on by themselves, which a public repository does.

This also holds for contributions. What the app contains today is in [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md).

## Extensions

- **The extensions only report.** They never talk to Discord. The engine decides what is shown, so privacy settings are in one place. See [PROTOCOL.md](../PROTOCOL.md).
- **Browsers start the bridge, not the engine**, because a browser ends the programs it started. That is why `presence-bridge` exists.
- **Edge reads only the first native messaging manifest it finds.** So every manifest for Chromium browsers lists the extension IDs of all stores.
- **Sites are allowed one by one**, instead of asking for access to every page at the start.
- **Private windows:** the browser extension does not run in them.
