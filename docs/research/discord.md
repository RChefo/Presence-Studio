# Discord local Rich Presence: research

Date: 2026-12-25. Scope: what a local, open-source, no-OAuth Rust app can do.

## How to read the labels

| Label | Meaning |
|---|---|
| **[docs]** | Official Discord documentation, terms or SDK reference. Docs were read from [discord/discord-api-docs](https://github.com/discord/discord-api-docs) at commit `391bea7` (2026-12-23). |
| **[client]** | Source code that Discord ships: the stable web bundle `https://discord.com/assets/web.c1abb343fd4e9e5d.js` (build 700817, built 2026-12-23), its Joi chunk `c1caf339c1560377.js`, and the desktop module `discord_rpc` (`RPCIPC.js`, desktop 1.0.9275). Minified, undocumented, can change in any release. |
| **[crate]** | Source code of a Rust crate, read at the version named. |
| **[measured]** | Run on one Windows 11 (26200) machine today, with test pipes only. |
| **[community]** | Third-party source, unverified. |
| **[inference]** | My conclusion from the code; not observed at runtime. |

**Not done:** no activity was sent to a live Discord client, nothing was run on macOS or Linux, and no server-side (gateway) validation was observed. Every "Discord rejects/renders X" statement comes from docs or source reading. Section 9 lists what to test.

---

## 1. Decisions

1. **Use local RPC over IPC with `SET_ACTIVITY`.** No OAuth. It works today and is documented.
2. **Do not use the Social SDK.** It is proprietary, C++20, 9 to 25 MB per platform, and gives a no-OAuth app nothing that IPC lacks on desktop.
3. **Write a small client** (about 500 lines). No existing crate is fit for a long-lived daemon (section 6).
4. **One application ID can serve most profiles**, because `name` can be overridden per activity and images can be `https` URLs. Users can still bring their own ID.
5. **Do not commit an application ID to the public repo** until Discord clarifies the terms (section 8).
6. **Presence updates:** leading edge plus latest-wins trailing edge, 5 per 20 s, one request in flight.
7. **Reconnects:** at most 2 connections per minute per application ID; stable Discord queues the rest.

---

## 2. Which path is supported

### 2.1 Local RPC over IPC

- The RPC page documents IPC as a transport for native apps, with paths, handshake and opcodes. It adds a warning that recommends the Social SDK "for new projects that are looking to integrate Discord's social features into their game". IPC itself is not marked deprecated; **RPC over WebSocket is**. **[docs]** [RPC](https://docs.discord.com/developers/topics/rpc)
- `SET_ACTIVITY` "is limited to a `type` of Playing (0), Listening (2), Watching (3), or Competing (5)". **[docs]** [SET_ACTIVITY](https://docs.discord.com/developers/topics/rpc#setactivity)
- No OAuth is needed:
  - The Social SDK guide says "Rich Presence can be set without authentication ... by directly communicating with a running Discord client through RPC". Needs only a running desktop client and a valid application ID. **[docs]** [Setting Rich Presence](https://docs.discord.com/developers/discord-social-sdk/development-guides/setting-rich-presence#rich-presence-without-authentication)
  - An IPC connection with no origin gets an internal local scope, and `SET_ACTIVITY` accepts that scope. **[client]**
- **Contradiction:** the RPC page also says that "in order to call any commands over RPC, you must be authenticated or you will receive a code 4006", and that unapproved apps are limited to 50 testers. Both statements describe `AUTHORIZE` and the `rpc` scopes. They don't apply to unauthenticated `SET_ACTIVITY`. **[docs]** vs **[client]**
- The old `discord-rpc` C++ library was deprecated in favour of the Game SDK; the Game SDK is itself [archived](https://docs.discord.com/developers/developer-tools/game-sdk). **[docs]**

### 2.2 Social SDK

| Topic | Finding |
|---|---|
| Current version | 1.11 (November 2026). Three minor releases a year; the last five minors get fixes. **[docs]** [Release cadence](https://docs.discord.com/developers/discord-social-sdk/core-concepts/release-cadence-and-support) |
| Platforms | Windows 10+ x64, Windows 11+ ARM64, macOS 12+, Linux glibc 2.31+ (**experimental**). C++20 since 1.9. **[docs]** [Compatibility](https://docs.discord.com/developers/discord-social-sdk/core-concepts/platform-compatibility) |
| Account linking | Not required for direct Rich Presence. Required for the rest. **[docs]** |
| Access | Needs a developer team, an app, and a form "about your game"; the download sits behind the portal. **[docs]** |
| Licence | Proprietary. "Limited, non-exclusive, non-transferable, non-assignable, revocable"; may be distributed only "as integrated into your Application"; **not sublicensable** except to service providers. Discord may review the integration, and may discontinue it. **[docs]** [Social SDK Terms](https://support-dev.discord.com/hc/en-us/articles/30225844245271-Discord-Social-SDK-Terms), section 2 |
| Release binary size | Windows x64 9.88 MB, Windows ARM64 8.71 MB, Linux x64 14.37 MB, macOS 25.46 MB. Read from Git LFS pointers in third-party repos ([wizeshi/wisp](https://github.com/wizeshi/wisp), December 2026). **[community]** Discord publishes no size. |
| RAM | Not measured. |

**Why not:**
- An MIT or Apache-2.0 repo cannot pass on rights to a non-sublicensable binary. Contributors and forks would each have to accept the SDK terms, and distro packagers could not ship it. **[inference]**
- It pulls WebRTC, voice and networking into a process that needs one socket.
- Its extra features (friends, lobbies, voice, invites) are out of scope.

---

## 3. Field support over `SET_ACTIVITY`

The client validates `args` with a Joi schema (`convert: false`) before it does anything else. Any violation fails the **whole** command with RPC error `4000`; nothing is truncated. **[client]** The Social SDK reference states the same numbers for most fields, so those are official. **[docs]** [Activity](https://discord.com/developers/docs/social-sdk/classdiscordpp_1_1Activity.html), [ActivityAssets](https://discord.com/developers/docs/social-sdk/classdiscordpp_1_1ActivityAssets.html)

### 3.1 Limits table

| Field | Min | Max | Sources and notes |
|---|---|---|---|
| `name` | 1 | 128 | **[client]**. SDK docs give no limit. Falls back to the registered app name. |
| `type` | – | – | 0, 2, 3 or 5 only. Default 0. **[docs]** **[client]** |
| `status_display_type` | – | – | 0 name, 1 state, 2 details. **[docs]** **[client]** |
| `details`, `state` | 2 | 128 | **[docs]** **[client]** |
| `details_url`, `state_url` | 1 | 256 | **[client]**. SDK docs say 2 to 256. |
| `assets.large_image`, `small_image`, `invite_cover_image` | 1 | 300 | Asset key or `http(s)` URL. **[docs]** **[client]** |
| `assets.large_text`, `small_text` | 2 | 128 | **[docs]** **[client]** |
| `assets.large_url`, `small_url` | 1 | 256 | **[docs]** **[client]** |
| `buttons` | 1 item | 2 items | An **empty array is rejected**; omit it. **[client]**; max 2 is **[docs]** |
| `buttons[].label` | 1 | 32 | **[docs]** [Activity buttons](https://docs.discord.com/developers/events/gateway-events#activity-object-activity-buttons) **[client]** |
| `buttons[].url` | 1 | 512 | **[docs]** **[client]** |
| `timestamps.start`, `end` | 1 | – | Number. Seconds or milliseconds (3.4). **[client]** |
| `party.id` | 2 | 128 | **[client]** |
| `party.size` | – | – | Array of exactly 2 numbers, each ≥ 0. **[client]** |
| `party.privacy` | – | – | 0 private (default), 1 public. Not in the gateway docs. **[client]** |
| `secrets.join`, `spectate`, `match` | 2 | 128 | **[client]** |
| `supported_platforms` | 1 item | 10 items | **[client]** |
| `instance` | – | – | Boolean. **[docs]** **[client]** |
| `pid` | 0 | – | Required over IPC, else `4002` "nonzero pid required" (0 passes the check). **[client]** |
| `nonce` | 1 | – | Required and non-empty, else `4000`. Any unique string works; no UUID needed. **[client]** |
| Uploaded assets per app | – | 300 | Keys are lower-cased on upload. **[docs]** |
| IPC frame | – | 3 MiB per message, 5 MiB buffered | **[client]** |

**Unit: UTF-16 code units, not bytes and not Unicode scalar values.** The schema passes no encoding to Joi, so Joi compares JavaScript `.length`. **[client]** An emoji such as 🎮 counts as 2; ZWJ emoji count more. In Rust, count with `s.encode_utf16().count()`. The docs only say "characters". Older sources that say "128 bytes" come from the [discord-rpc header](https://github.com/discord/discord-rpc/blob/master/include/discord_rpc.h) (which also said 32 bytes for image keys) and are out of date.

**`null` and `""`:** strings and sub-objects don't accept `null`, and strings don't accept `""`. Omit the field. Only `activity: null` is valid, and it clears the presence. Unknown keys are accepted. **[client]** Trim user text before validation: Joi does not, so `"  "` passes. **[inference]**

### 3.2 `name` override

- Officially supported through `Activity::SetName`, announced with SDK 1.6.12170 (October 2025) and added to the guide in June 2026. It also allows characters that registered names don't. **[docs]** [Setting the application name](https://docs.discord.com/developers/discord-social-sdk/development-guides/setting-rich-presence#setting-the-application-name)
- Over IPC the same key works: the handler uses `activity.name`, else the app name. **[client]** The example payload on the RPC page doesn't show `name`, so the raw-RPC form is only implied.
- `discord-presence` still hides `name` behind an `unstable_name` feature. That is outdated.

### 3.3 Types and rendering

| Type | Status text | Card, in order |
|---|---|---|
| 0 Playing | Playing `name` | `name`, `details`, `state` + party |
| 2 Listening | Listening to `name` | `details`, `state`, `large_text` |
| 3 Watching | Watching `name` | `details`, `state` |
| 5 Competing | Competing in `name` | `details`, `state`, `large_text` |

Status text is **[docs]**; card order is **[client]** (profile popout) and matters for the live preview:
- For types other than Playing, the card title is `details` (the name if `details` is missing).
- `large_text` is a **visible line** for Listening and Competing, not only a tooltip. It is linked to `large_url`.
- `status_display_type` replaces the name in the status text for every type. If the chosen field is empty, Discord falls back to the name.

**Types 1 and 4:**
- Type 1 (Streaming) and type 4 (Custom) fail validation with `4000`; the previous presence stays. **[client]**, matching **[docs]**. `url` and `emoji` are therefore useless here.
- A custom status can only be set with a user token or the user's own client. Don't offer it.

### 3.4 Timestamps

- **Units are contradictory in the docs.** The Activity object says milliseconds; the RPC example, the Social SDK guide and the old SDK use seconds. **[docs]**
- The client accepts both: if the value has at least 3 fewer digits than the current millisecond time, it multiplies by 1000. So 10-digit seconds and 13-digit milliseconds both work. **[client]**
- **Send milliseconds.** It is the documented unit of the Activity object and does not depend on the undocumented conversion.

| Type | `start` only | `end` only | `start` + `end` |
|---|---|---|---|
| Listening | elapsed | elapsed since creation, no countdown | **progress bar** |
| Watching | elapsed | countdown | **progress bar** |
| Playing, Competing | elapsed | countdown | countdown |

- The bar for Listening and Watching with both fields is **[docs]** ([Timestamps](https://docs.discord.com/developers/events/gateway-events#activity-object-activity-timestamps)) and **[client]**. No other type gets a bar.
- Countdown needs `end` later than the activity's creation time, and is never used for Listening. **[client]**
- With no `start`, the live card falls back to `created_at`, so **viewers may see an elapsed timer even when we send no timestamps**. **[client]** There may be no way to hide it. **[inference]**
- Changing the text while keeping `start` keeps the timer. Resend the same `start`; don't recompute it.

### 3.5 Images

- `large_image` and `small_image` take an uploaded **asset key** or an external URL. External URLs may be GIF, animated WebP and AVIF; uploaded assets are PNG, JPEG or WebP and not animated. 1024×1024 is recommended. **[docs]**
- An `http:` or `https:` value is posted by the user's client to `/applications/{id}/external-assets`, which returns a proxied `mp:` path. **[client]** So the image host must be public, and Discord fetches it; `localhost`, private IPs and `data:` URIs cannot work. **[inference]**
- Maximum file size, dimensions and proxy cache time are **undocumented**. The docs only say "proper dimensions and size".
- A key is matched against asset **names**. An asset ID or an `mp:` string is not matched. **[client]**
- **An unknown key is dropped silently.** The command still succeeds; the image is missing from the response. Compare the response with the request and warn the user. **[client]**
- The client caches an app's asset list for 1 hour, but refetches once when a key is missing. **[client]** The endpoint is also CDN-cached (section 7), so a new asset can take about 10 minutes to work. **[inference]**
- If the external-asset request itself fails, the whole command probably fails and the old presence stays. **[inference]** Fallback: resend once without the external image.

### 3.6 URLs and buttons

- The schema accepts any RFC 3986 URI, with **any scheme**. **[client]** Non-ASCII URLs fail, so percent-encode them (or punycode the host). Restrict the editor to `https://` and `http://`.
- **You cannot see your own buttons.** **[docs]** [Setting buttons](https://docs.discord.com/developers/discord-social-sdk/development-guides/setting-rich-presence#setting-buttons); the profile card also skips them for the current user. **[client]** Say so in the UI, or this will be the top support question.
- **Buttons and secrets are mutually exclusive:** error `5005` "secrets cannot currently be sent with buttons". **[client]**, undocumented.
- Other viewers receive labels only; the client fetches the URL when a button is clicked. **[docs]** **[client]**

### 3.7 Party, secrets, instance

- `party.size` is `[current, max]`, shown next to `state`. **[docs]** Works without secrets.
- Secrets must differ from each other and from `party.id`, else `5005`. **[client]**
- A `join` secret shows a Join button that we cannot fulfil. **Leave secrets out of the product.**
- `instance` sets a flag. No use for us.

### 3.8 Several presences at once

All **[client]**:
- Discord keeps **one activity per connection**. A second presence needs a second connection.
- Presences are de-duplicated by type + application ID + name.
- **Only one Playing activity is kept.** Rich ones win over plain ones, then the newest. Other types can coexist.
- Order: Custom, Competing, Streaming, Playing, then Listening and Watching. So a detected game outranks a Listening or Watching presence.
- An auto-detected game is hidden if an active RPC presence has the **same `name`**. This is the clean way to replace a game's plain presence, if the user wants that.
- Closing the connection removes its activity. No explicit clear is needed on exit or crash.
- Nothing is sent when the user is invisible or has activity sharing off. We get no error, so mention this in diagnostics.

---

## 4. Rate limits

| Limit | Value | Source |
|---|---|---|
| Presence updates | **5 per 20 s** | **[docs]** "Clients may only update their game status 5 times per 20 seconds" ([Gateway events](https://docs.discord.com/developers/events/gateway-events#activity-object)); also in the archived Game SDK docs. **[client]** same numbers |
| New IPC connections | **2 per minute per application ID**, +1 every 30 s; Canary 60 per minute | **[client]**, undocumented |
| Open IPC connections | 100 | **[client]** |
| Handshake deadline | 10 s after connecting | **[client]** |

- The often-quoted "1 per 15 s" is not in the current docs or client. It is a rule of thumb from old libraries. **[community]**
- **Exceeding 5 per 20 s is not an error.** Discord throttles its outgoing presence and sends the latest state when the window frees up. `SET_ACTIVITY` still succeeds, so success doesn't mean friends see it yet. **[client]**
- The 5-per-20 s budget is **shared by the whole Discord client**: other RPC apps, game detection and status changes use it too. **[client]**
- The connection limiter **queues** rather than rejects. A third connection within a minute gets its `READY` up to about 30 s late, and later ones wait longer. **[client]**
- **Race:** the handler awaits image resolution before applying. A slow external image can land after a newer update, or after a clear. **[client]** ordering, **[inference]** effect.

**Behaviour to implement:**
1. Keep one `desired` activity (or cleared) and one `applied`. New input overwrites `desired`; there is no queue.
2. If they are equal after normalisation, send nothing.
3. Send at once if a token is available (bucket of 5, one back every 4 s). Otherwise send the latest state when the next token arrives. Debounce live editing by about 500 ms.
4. **One request in flight.** Send the next only after the matching nonce answers, or after a 10 s timeout. This removes the image race.
5. Never send clock ticks; timestamps do that.
6. After a reconnect, resend `desired` once `READY` arrives.
7. On `4000`, don't retry: mark the activity invalid and show the message.

---

## 5. IPC transport

### 5.1 Where Discord listens

Server side, from `RPCIPC.js` **[client]**, matching the [IPC path table](https://docs.discord.com/developers/topics/rpc#rpc-over-ipc) **[docs]**:

| OS | Path, `n` = 0..9 |
|---|---|
| Windows | `\\?\pipe\discord-ipc-{n}` |
| macOS, Linux | First set of `XDG_RUNTIME_DIR`, `TMPDIR`, `TMP`, `TEMP`, else `/tmp`; then `/discord-ipc-{n}` |

Discord takes the first `n` where nothing answers within its own test, and on Unix unlinks the stale file first. So stable, PTB and Canary running together get 0, 1, 2 in **start order**, not by channel. **[client]**

Additional Linux locations:

| Package | Path | Source |
|---|---|---|
| Flatpak | `$XDG_RUNTIME_DIR/app/com.discordapp.Discord/discord-ipc-0` | [Flathub launcher](https://github.com/flathub/com.discordapp.Discord/blob/master/discord.sh) and [wiki](https://github.com/flathub/com.discordapp.Discord/wiki/Rich-Precense-(discord-rpc)). A `socat` proxy; **only `0`** is bridged |
| Flatpak, others | `app/com.discordapp.DiscordCanary/`, `app/dev.vencord.Vesktop/`, `.flatpak/{app-id}/xdg-run/` | **[crate]** discord-rich-presence 1.2.0 |
| Snap | `$XDG_RUNTIME_DIR/snap.discord/`, `snap.discord-canary/` | **[crate]**; consistent with the [Snap packaging](https://github.com/snapcrafters/discord), which sets `TMPDIR` to the snap's `XDG_RUNTIME_DIR`. Not tested |

If our own app ships as a Snap, `XDG_RUNTIME_DIR` points to a private directory; use its parent, and expect confinement to block the socket. As a Flatpak it needs `--filesystem=xdg-run/discord-ipc-0` and `--filesystem=xdg-run/app/com.discordapp.Discord:create`. **[community]**

### 5.2 Framing

`u32 opcode LE`, `u32 length LE` (bytes), then UTF-8 JSON. **[docs]**

| Opcode | Name | Behaviour |
|---|---|---|
| 0 | HANDSHAKE | `{"v":1,"client_id":"…"}`; ID is a string. A second handshake is a protocol error. |
| 1 | FRAME | All commands and events. Before the handshake it closes the socket. |
| 2 | CLOSE | Server sends `{"code":…,"message":…}`, then ends the socket. If we send it, the server closes with 1000. |
| 3 | PING | Discord answers with PONG and the same payload, even before the handshake. |
| 4 | PONG | Sent by us in reply to a PING. |

Discord uses PING only at startup, to test whether another Discord instance already owns a socket. It never pings connected apps, and there is no keep-alive. **[client]** Answer a PING anyway, detect a dead connection by EOF, and don't add our own ping timer. Discord treats an unknown opcode as fatal.

### 5.3 Handshake result

Success is a FRAME: `cmd: "DISPATCH"`, `evt: "READY"`, `data: { v, config: { cdn_host, api_endpoint, environment }, user: { id, username, discriminator, avatar, … } }`. **[docs]** [READY](https://docs.discord.com/developers/topics/rpc#ready) `user` is personal data: show it in the GUI if useful, don't log or store it.

Failure is a **CLOSE frame**, not an error event. [Official codes](https://docs.discord.com/developers/topics/opcodes-and-status-codes#rpc):

| Close code | Meaning | Action |
|---|---|---|
| 1000 "User logged out" | Discord runs, nobody is signed in **[client]** | Retry slowly (30 s) |
| 1003 | Bad frame or bad JSON **[client]** | Our bug. Log, back off |
| 1006 | Handshake timeout, "Server at capacity", or closed while throttled **[client]** | Back off |
| **4000** | Invalid client ID | **Stop.** Ask the user to fix the ID |
| 4001 | Invalid origin | Not expected over IPC |
| 4002 | Rate limited | Back off ≥ 60 s |
| 4003 | Token revoked | Not used |
| 4004 | Invalid RPC version | Stop, app needs an update |
| 4005 | Invalid encoding | Not expected over IPC |

Caveat: the client checks the ID with an HTTP call and maps **any** failure to 4000 "Invalid Client ID", so being offline at startup looks like a bad ID. **[client]** Re-check once or twice, a few minutes apart, before calling the ID invalid.

Command errors come as FRAME with `evt: "ERROR"` and our nonce. **[docs]** Relevant codes: `1000` unknown, `4000` invalid payload, `4002` invalid command, `4006` permissions, `5005` activity secret and `5011` rate limited. The last two are **[client]** only. **Number 4000 means "invalid payload" in an ERROR frame and "invalid client ID" in a CLOSE frame.** Use two enums.

### 5.4 Detecting that Discord started

| OS | Method | Verdict |
|---|---|---|
| Windows | `WaitNamedPipeW` | **Cannot wait for creation.** If no instance exists it "returns immediately, regardless of the time-out value" ([Microsoft](https://learn.microsoft.com/en-us/windows/win32/api/namedpipeapi/nf-namedpipeapi-waitnamedpipew)). Confirmed: error 2 in 0.3 ms **[measured]** |
| Windows | `ReadDirectoryChangesW` or `FindFirstChangeNotificationW` on `\\.\pipe\` | Works, but is undocumented for pipes. **It woke 2,419 times in 41 s** (about 59 per second), because every pipe on the system triggers it **[measured]**. Rejected |
| Windows | **Slow poll of the 10 names** | 92 µs for all ten **[measured]**. At one sweep per 5 s that is about 0.002% of one core. **Use this** |
| Linux | `inotify` on `$XDG_RUNTIME_DIR` for create and moved-to, plus `app/com.discordapp.Discord` and `snap.discord*` | Use it. Not recursive, so also watch for those directories appearing. Not tested |
| macOS | `kqueue` `EVFILT_VNODE`/`NOTE_WRITE` on `$TMPDIR` | Works on directories, but `$TMPDIR` is busy. A 5 s poll is just as good. Not tested |

**Recommendation:** ship one implementation everywhere: poll every 5 s, and every 15 to 30 s after 10 minutes without Discord. Add `inotify` later if Linux idle wake-ups matter. The GUI can send "retry now" when it opens.

**Pitfalls:**
- A socket file that exists may be stale. Try to **connect** to every candidate; don't stop at the first path that exists.
- With Flatpak, `connect` can succeed on the `socat` proxy while Discord isn't ready, then return EOF. Only `READY` counts as connected.
- On Windows, `ERROR_PIPE_BUSY` (231) means "exists, retry shortly".
- Each connection that handshakes uses up the 2-per-minute budget. Probe existence cheaply, handshake once.
- Wait at least 60 s for `READY` before giving up, because Discord may be queueing us (section 4).

---

## 6. Rust crates

Dependencies are transitive counts from `cargo tree` (normal + build) for Windows / Linux. Versions and dates are from crates.io today. "New fields" means `name`, `status_display_type`, and the four link URLs.

| Crate | Version, date | Licence | Deps | Runtime | New fields | Reconnect |
|---|---|---|---|---|---|---|
| [discord-rich-presence](https://github.com/vionya/discord-rich-presence) | 1.2.0, 2026-12-21 | MIT | 19 / 20 | none, blocking | **all** | manual |
| [discord-presence](https://github.com/jewlexx/discord-presence) | 3.2.0, 2026-01-20 | MIT | 49 / 48 | own thread | `status_display_type`; `name` behind a feature; **no URLs** | yes, every 5 s |
| [filthy-rich](https://github.com/hitblast/filthy-rich) | 1.0.9, 2026-11-21 | MIT | 27 / 25 | tokio multi-thread | all, but **no party or secrets** | yes, every 1 s |
| [discord-sdk](https://github.com/EmbarkStudios/discord-sdk) | 0.4.0, 2024-12-17, **repo archived** | MIT OR Apache-2.0 | 76 / 72 | tokio multi-thread | **none** | yes |
| [presenceforge](https://github.com/Sreehari425/presenceforge) | 0.3.0, 2026-08-05 | MIT OR Apache-2.0 | 20 / 21 | blocking, or optional tokio/async-std/smol | **none, and no `type`** | retry helpers |
| [discordipc](https://github.com/bllexz/discordipc) | 0.1.2, 2026-11-04 | MIT OR Apache-2.0 | 26 / 27 | thread pool | `type` only | no |

Not considered further: `discord-rpc-client` (2023), `rpcdiscord` (2025-01), `discord_game_sdk` (2020, wraps the archived SDK), `discord_social_sdk` 0.2.0 (bindings to the proprietary SDK).

### Problems found in the source **[crate]**

**discord-rich-presence** (best of the group, most used at about 382,000 recent downloads):
- Ignores the handshake reply (`TODO: Return an Err if the handshake is rejected`), so an invalid application ID looks like success.
- `set_activity` never reads the reply, so validation errors are lost and replies pile up unless the caller reads them.
- No timeouts; `recv` blocks forever and allocates whatever length the header claims, up to 4 GiB.
- On Windows it uses one synchronous file handle. Windows serialises I/O on such handles, so a blocked read on one thread also blocks a write from another. **[inference]**
- On Unix it tries only the first path that **exists**; a stale socket hides a live one.
- No PING handling, no READY data.

**discord-presence:**
- **Unsound:** the frame header is built by `read_unaligned` from raw bytes into a Rust enum (any opcode above 4 is undefined behaviour), and the size check is followed by `unwrap_unchecked` (a frame over 64 KiB is undefined behaviour).
- Wakes every 500 ms while connected, and every 500 µs while waiting for `READY`, which can take 30 s.
- A global `READY` flag shared by all clients in the process. A short read is an error, not a retry.

**filthy-rich:**
- **Not cancel-safe:** `read_exact` runs inside `tokio::select!`. If a command arrives halfway through a frame, the bytes are lost and the stream desynchronises.
- Ignores CLOSE while waiting for READY, then retries every second for ever, even for an invalid ID. That fights Discord's 2-per-minute limit.
- Always sends `timestamps.start` from its own session clock; the caller can't set it or leave it out.
- Tries only the first existing path, from an unordered set.

**discord-sdk:** archived by its owner, has none of the newer fields, and pulls in `url`, `winreg`, `app_dirs2`, `time` and tokio's multi-thread runtime.
**presenceforge:** measures limits in bytes, so it rejects valid non-Latin text.

### Recommendation: write a small client

- The protocol is one 8-byte header, one handshake and one command. What is hard (throttling, one in flight, close codes, back-off, response checks) is exactly what every crate gets wrong or omits.
- Forking `discord-rich-presence` would keep little more than the path list and field names, because the blocking `Read`/`Write` design has to go.
- Dependencies: `serde`, `serde_json`, and whatever runtime the engine already uses. `tokio` with only `net`, `io-util`, `rt` (current thread), `time`, `sync` gives overlapped named pipes and Unix sockets. No `uuid`; a counter is a valid nonce.

Shape:
- `transport`: candidate paths and connect. `codec`: a pure function over bytes, cap 1 MiB, unknown opcode is an error; fuzz it. `activity`: typed model plus validation in UTF-16 units. `session`: state machine `Absent → Connecting → AwaitReady → Ready → Blocked(reason)`.
- **A dedicated reader task** that owns the read half and sends whole frames over a channel. Never `select!` over a partial read.
- Test against a fake server on a real pipe or socket: split frames, CLOSE 4000, slow READY, EOF.
- Credit `discord-rich-presence` (MIT) if its path list is copied.

---

## 7. Application and asset lookup

Tested today without any login, using a well-known public application ID. Base: `https://discord.com/api/v10`.

| Request | Result | Documented? |
|---|---|---|
| `GET /applications/{id}/rpc` | 200: `id`, `name`, `icon`, `description`, `flags`, … | **No** |
| `GET /oauth2/applications/{id}/rpc` | 200, same body. This is the one Discord's client uses **[client]** | **No** |
| `GET /oauth2/applications/{id}/assets` | 200: array of `{id, type, name}` | **No** |
| `GET /applications/{id}/public` | 401 | No |
| Unknown ID | 404, `{"message":"Unknown Application","code":10002}` | |

- Asset images: `https://cdn.discordapp.com/app-assets/{application_id}/{asset_id}.png?size=…`; icons: `/app-icons/{id}/{hash}.png`. Both formats are **[docs]** ([Image formatting](https://docs.discord.com/developers/reference#image-formatting)).
- The asset list is sent with `Cache-Control: public, max-age=30, s-maxage=600`, so it can be about 10 minutes old. `?nocache=true` bypassed the CDN in one test. **[measured]**
- No rate-limit headers were returned. Treat the limit as unknown.
- No CORS header was returned, so a web-view GUI must call through Rust. **[measured]**

**Use:** as an optional helper only (validate an ID, show the app name, fill the asset picker). Call it from the GUI on user action, cache it, and always allow manual entry. The engine must never depend on it. It discloses to Discord which application ID the user looks up; Discord already learns that from the handshake.

---

## 8. Terms, policy, branding

Not legal advice. Sources: [Developer Terms](https://support-dev.discord.com/hc/en-us/articles/8562894815383-Discord-Developer-Terms-of-Service), [Developer Policy](https://support-dev.discord.com/hc/en-us/articles/8563934450327-Discord-Developer-Policy), [Brand guidelines](https://discord.com/branding). All **[docs]**.

### 8.1 Application ID in an open-source repo: a real conflict

Developer Terms, section 2(d): "You will use any developer credentials (such as your **Application ID**, passwords, keys, tokens, and client secrets) we assign to you solely with your Application ... For the avoidance of doubt, **developer credentials may not be embedded in open source projects.**"

- Taken literally, committing our application ID breaks this. In practice the ID is public (it is visible in every presence) and most open-source presence tools commit theirs; the conflict is in the text.
- The same clause says the ID may not be used by "any other Application". So **don't ship a list of other companies' application IDs**, and don't suggest that users paste one.

**Plan:**
1. The source contains no ID. Official builds inject it at build time (`PRESENCE_STUDIO_APP_ID` from CI).
2. Users can enter an ID from their own Discord application. Builds from source need this.
3. Ask Discord developer support for a written answer before the first public release. **Owner action.**

### 8.2 Other obligations

| Rule | Effect on the app |
|---|---|
| Privacy policy required, even if we collect nothing (Terms §5) | Ship a short one, link it in the app and the portal |
| Users need a way to report problems, and we must review reports (Policy) | Link the issue tracker in the app |
| Explicit, informed permission before changing something on the account (Policy 1, 2) | Off by default; clear consent on first enable; visible on/off switch |
| Don't ask for passwords or tokens (Policy 4) | IPC needs none. No "paste your token" feature, ever |
| Don't bypass privacy features (Policy 3) | No workaround when activity sharing is off or the user is invisible |
| Don't impersonate other applications or Discord (Policy 12) | `name` override makes this easy. No presets that copy real games or brands; add a short notice in the editor |
| Don't misrepresent or manipulate engagement (Policy 13) | No fake-playtime or Quest features |
| Don't exceed or circumvent limits (Policy, API Limits) | Section 4 throttle; no multi-connection tricks to evade it |
| No reverse engineering of the APIs, unless the law allows it (Terms §2(b)) | **Affects this document.** The [client] facts come from reading shipped code. Prefer official sources in public docs, and don't copy client code. Consider whether to publish this file |
| Terms can be ended, and unused access may be cut after 30 days | Handle CLOSE 4000 gracefully |

### 8.3 Branding

- **Not in our name, domain, logo or social handle:** the guidelines forbid putting Discord marks into a "product name", "URL or domain name" or "logo". "Presence Studio" is fine. Avoid `discord-` in the crate, repo and package names too.
- **Descriptive use:** "Rich Presence manager for Discord" is common practice, but the guidelines' explicit permissions are narrow. Terms §8(b) allow Discord's marks for required attribution and "in an incidental manner while promoting" the app. Keep it to plain text.
- **No endorsement claims.** Use this line in the README, website and About page: "Presence Studio is an independent project. It is not affiliated with, endorsed by or sponsored by Discord Inc. Discord is a trademark of Discord Inc."
- **Logo:** if used, unmodified. Safest is not to use it, and never in our app icon.
- **Don't clone Discord's look.** The guidelines forbid imitating its "look and feel", naming "color combinations", "**presence icons**" and "typefaces". A pixel-perfect live preview of the Discord card is therefore risky. Show the same **structure and content order** in our own visual style, label it "Preview", and avoid Blurple `#5865F2`, Discord's fonts and its status icons.

---

## 9. Contradictions, gaps, tests

**Contradictions:** timestamps in seconds vs milliseconds (3.4); RPC "must be authenticated" vs unauthenticated presence (2.1); URL minimum 1 vs 2 (3.1); 128 "bytes" (old) vs characters; application ID as a secret "credential" vs its public use (8.1).

**Undocumented:** character unit; image size limits; the connection limit; buttons vs secrets; codes 5005 and 5011; the lookup endpoints; behaviour of invalid values on the server.

**Test on a dedicated test account before freezing the design:**
1. `name` override, all four types, and `status_display_type` as seen by a second account.
2. 128 emoji (256 UTF-16 units) in `details`: expect `4000`. 64 emoji: expect success.
3. Unknown asset key, dead image URL, very large image.
4. Third connection within a minute: how late is `READY`?
5. No timestamps: does the second account see a timer?
6. Two connections with different types; and Playing against a detected game with the same and a different name.
7. Close code while logged out, offline, and with a wrong ID.
8. Socket paths on Flatpak, Snap and macOS (as a launch agent).
9. Alternative clients such as Vesktop, which use their own RPC server and may validate differently. **[community]**
