# What Discord accepts from a local program

A reference for contributors, written in December 2026. It covers the local connection that `crates/discord` uses, the fields of an activity, and their limits.

## How to read it

- **docs**: stated in Discord's official documentation or terms. Those are linked.
- **observed**: seen in Discord's desktop client in December 2026, not documented as far as we know. It can change with any release, so do not treat it as a promise.
- **assumed**: a conclusion. Nobody has checked it.

What was tried with a running client is under [Tried with the real client](#tried-with-the-real-client). What is still open is under [Not verified](#not-verified).

## The way to Discord

- Presence Studio uses Discord's local RPC connection (IPC) and its command `SET_ACTIVITY` ([docs](https://docs.discord.com/developers/topics/rpc)).
- It needs a running Discord desktop app and a registered application ID. It needs no sign-in ([docs](https://docs.discord.com/developers/discord-social-sdk/development-guides/setting-rich-presence#rich-presence-without-authentication)).
- The RPC page also says that commands need authentication. That applies to the commands with OAuth scopes. `SET_ACTIVITY` works without it (observed, and tried).
- Discord recommends its [Social SDK](https://docs.discord.com/developers/discord-social-sdk/overview) for new games. It is not used here. It is not open source, its terms do not allow passing it on as part of an MIT or Apache-2.0 project, and its extra features (friends, lobbies, voice) are not needed.
- We wrote a small client of our own, because the app needs timeouts, close codes, rate limits and only one request at a time in a single place, with few dependencies. The list of sandboxed socket folders follows [discord-rich-presence](https://github.com/vionya/discord-rich-presence) (MIT).

## The application ID

The source code contains no application ID. Section 2(d) of Discord's [Developer Terms](https://support-dev.discord.com/hc/en-us/articles/8562894815383-Discord-Developer-Terms-of-Service) counts the ID among the developer credentials, and says that these "may not be embedded in open source projects".

- Official builds get the ID when they are built.
- A build from source has none. Enter the ID of your own Discord application in the app, or set `PRESENCE_STUDIO_APP_ID` when you build. [CONTRIBUTING.md](../../CONTRIBUTING.md#work-on-the-interface) shows how.
- Please do not add the IDs of other applications to the code or to templates.

## Fields and limits

If one value is outside its limit, Discord refuses the **whole** activity with error `4000` and cuts nothing (observed). The Social SDK reference gives the same numbers for most fields: [Activity](https://discord.com/developers/docs/social-sdk/classdiscordpp_1_1Activity.html), [ActivityAssets](https://discord.com/developers/docs/social-sdk/classdiscordpp_1_1ActivityAssets.html).

| Field | Min | Max | Source and notes |
|---|---|---|---|
| `name` | 1 | 128 | observed. See [The name](#the-name) |
| `type` | | | docs. 0, 2, 3 or 5. Default 0 |
| `status_display_type` | | | docs. 0 name, 1 state, 2 details |
| `details`, `state` | 2 | 128 | docs |
| `details_url`, `state_url` | 1 | 256 | observed. The SDK reference says 2 to 256 |
| `assets.large_image`, `small_image` | 1 | 300 | docs. The name of an uploaded picture, or an address |
| `assets.large_text`, `small_text` | 2 | 128 | docs |
| `assets.large_url`, `small_url` | 1 | 256 | docs |
| `buttons` | 1 item | 2 items | docs for the maximum. An empty list is refused, so leave the field out (observed) |
| `buttons[].label` | 1 | 32 | [docs](https://docs.discord.com/developers/events/gateway-events#activity-object-activity-buttons) |
| `buttons[].url` | 1 | 512 | docs |
| `timestamps.start`, `end` | 1 | | observed. A number, see [Timers](#timers) |
| `party.id` | 2 | 128 | observed |
| `party.size` | | | docs. A list of two numbers: current and maximum |
| `pid` | 0 | | observed. Required |
| `nonce` | 1 | | observed. Required. Any unique text works, so a counter is enough |
| Pictures uploaded for one application | | 300 | docs. Names are stored in lower case |

**The unit is the UTF-16 code unit** (observed; the docs only say "characters"). An emoji such as 🎮 counts as 2, and a joined emoji counts more. In Rust, count with `s.encode_utf16().count()`. Older sources that speak of bytes are out of date.

**Empty values:** a text may not be `""` or `null`. Leave the field out. Only `activity: null` is allowed, and it clears the presence (observed). Spaces at the ends are not removed by Discord, so remove them first (assumed).

## The name

- An activity can bring its own `name`, which is shown instead of the name of the application ([docs](https://docs.discord.com/developers/discord-social-sdk/development-guides/setting-rich-presence#setting-the-application-name), for the Social SDK). The RPC page does not mention the field for local programs.
- It works over the local connection too. This was [tried](#tried-with-the-real-client) on 27 December 2026. Presence Studio therefore always sends a name.

## Types

| Type | Text in the status | Lines on the card, in order |
|---|---|---|
| 0 Playing | Playing `name` | `name`, `details`, `state` with party |
| 2 Listening | Listening to `name` | `details`, `state`, `large_text` |
| 3 Watching | Watching `name` | `details`, `state` |
| 5 Competing | Competing in `name` | `details`, `state`, `large_text` |

- The four types and the text in the status are from the [docs](https://docs.discord.com/developers/topics/rpc#setactivity). The order of the lines was observed. More about that is in [How the preview is drawn](discord-rendering.md).
- Types 1 (Streaming) and 4 (Custom) are refused with `4000`, so the app does not offer them.
- `status_display_type` chooses which text stands in for the name in the status. If that field is empty, Discord uses the name (observed).

## Timers

- The docs name milliseconds in one place and seconds in another. The client accepts both (observed). Send milliseconds.
- To keep a timer running while the text changes, send the same `start` again.
- Never send updates only to move a clock. Discord counts by itself.

| Type | Only `start` | Only `end` | `start` and `end` |
|---|---|---|---|
| Listening | elapsed | elapsed since the activity appeared | progress bar |
| Watching | elapsed | countdown | progress bar |
| Playing, Competing | elapsed | countdown | countdown |

The progress bar is in the [docs](https://docs.discord.com/developers/events/gateway-events#activity-object-activity-timestamps), the rest was observed. Without a `start`, the card counts from the moment the activity appeared, so **friends may see a timer even if none was sent** (observed).

## Pictures

- `large_image` and `small_image` take the name of a picture uploaded to the application, or an `http` or `https` address. GIF, animated WebP and AVIF move only when they come from an address. 1024 × 1024 is recommended ([docs](https://docs.discord.com/developers/discord-social-sdk/development-guides/setting-rich-presence)).
- Discord fetches the address and shows its own copy (docs). So the address must be public. `localhost`, private addresses and `data:` cannot work (assumed).
- Maximum file size, dimensions and how long the copy is kept are not documented.
- **An unknown name is dropped without an error.** The command succeeds and the picture is missing in the answer (observed). The client in `crates/discord` compares the answer with the request, and the app warns the user.
- A picture that was just uploaded to the application can take about ten minutes to work, because the list is cached (assumed from its cache headers).

How a picture from the computer gets an address: [image-hosting.md](image-hosting.md).

## Buttons, party and secrets

- **People cannot see their own buttons**, only others can ([docs](https://docs.discord.com/developers/discord-social-sdk/development-guides/setting-rich-presence#setting-buttons)).
- An address of a button must be percent-encoded. Discord accepts any scheme (observed). The app allows only `https` and `http`.
- Buttons and `secrets` cannot be used together, which gives error `5005` (observed). Secrets are for joining a game, so the app does not send them.
- `party.size` is shown beside the state, and only for Playing (observed).

## Several activities at once

All of this was observed.

- Discord keeps one activity for each connection, and removes it when the connection closes. A crash leaves nothing behind.
- Only one Playing activity is shown. Activities of other types can stand beside it.
- A game that Discord detected itself is hidden if a program shows an activity with the same `name`.
- Nothing is shown if the user is invisible or does not share activities. The program gets no error.

## Rate limits

| Limit | Value | Source |
|---|---|---|
| Updates of the presence | 5 in 20 seconds | [docs](https://docs.discord.com/developers/events/gateway-events#activity-object) |
| New connections | 2 a minute for one application ID | observed |
| Time for the handshake | 10 seconds after connecting | observed |

- More than five updates are not an error. `SET_ACTIVITY` still succeeds, and Discord sends the last state on when there is room (observed). The five are shared by everything that changes the user's presence.
- A third connection within a minute is not refused. It waits up to about 30 seconds for its `READY` (observed).
- A slow picture can delay an update until after the next one (assumed). So only one request may be open at a time.

What `crates/discord` does with this:

1. It keeps one wanted activity and one that was confirmed. A new one replaces the wanted one. There is no queue.
2. It sends nothing if they are the same.
3. It sends at once if there is room, and otherwise the newest state as soon as there is.
4. It waits for the answer before it sends again, for 10 seconds at most.
5. After `4000` it does not repeat the activity until it changes, and it shows the reason.

## Where Discord listens

| System | Path, with `n` from 0 to 9 |
|---|---|
| Windows | `\\?\pipe\discord-ipc-{n}` |
| macOS, Linux | `discord-ipc-{n}` in the first of `XDG_RUNTIME_DIR`, `TMPDIR`, `TMP`, `TEMP` that is set, otherwise in `/tmp` |

These are from the [docs](https://docs.discord.com/developers/topics/rpc#rpc-over-ipc). The number follows the order in which the clients were started, not stable, PTB or Canary (observed).

On Linux, sandboxed packages use other folders below `$XDG_RUNTIME_DIR`:

| Package | Folder |
|---|---|
| Flatpak | `app/com.discordapp.Discord/`, see the [Flathub wiki](https://github.com/flathub/com.discordapp.Discord/wiki/Rich-Precense-(discord-rpc)) |
| Flatpak, others | `app/com.discordapp.DiscordCanary/`, `app/dev.vencord.Vesktop/`, `.flatpak/<app>/xdg-run/` |
| Snap | `snap.discord/`, `snap.discord-canary/` |

`PRESENCE_STUDIO_DISCORD` names one path instead of all of these, for tests and unusual sandboxes.

- A socket file can be left over from a client that ended. Try to connect to each one, and do not stop at the first file.
- With Flatpak, connecting can succeed before Discord is ready. Only `READY` counts as connected.
- On Windows, `ERROR_PIPE_BUSY` means that the pipe exists. Try again shortly.

## Messages

A message is an opcode and a length, both `u32` in little endian, followed by JSON in UTF-8 (docs).

| Opcode | Name | Use |
|---|---|---|
| 0 | HANDSHAKE | `{"v":1,"client_id":"…"}`, once. The ID is a text |
| 1 | FRAME | Commands, answers and events |
| 2 | CLOSE | A code and a message. Then the connection ends |
| 3 | PING | Answer with PONG and the same content |
| 4 | PONG | |

Discord does not ping connected programs regularly (observed). A lost connection shows as the end of the stream.

A successful handshake gives an event `READY` with a `user`. That is personal data: the app shows it and never writes it to a file.

## When Discord refuses

A refused handshake is a CLOSE message ([official codes](https://docs.discord.com/developers/topics/opcodes-and-status-codes#rpc)):

| Close code | Meaning | What to do |
|---|---|---|
| 1000 | Discord runs, but nobody is signed in (observed) | Try again after 30 seconds |
| 1003 | A message that Discord cannot read (observed) | A mistake in our code |
| 1006 | Too slow, or too many connections (observed) | Wait longer each time |
| 4000 | Invalid application ID | Tell the user, and check again slowly |
| 4002 | Rate limited | Wait at least a minute |
| 4004 | Invalid version of the protocol | The app needs an update |

Discord also answers `4000` when it is offline and cannot check the ID (observed). So try again a few minutes later before you call an ID wrong.

A refused command is a FRAME with `evt: "ERROR"`. **Here `4000` means "invalid activity", not "invalid ID".** `4002` is an invalid command and `4006` a missing permission. `5005` is about secrets, and `5011` is a rate limit (both observed).

## Finding Discord and reconnecting

There is no good event for "Discord has started". On Windows, a wait for a pipe that does not exist [returns at once](https://learn.microsoft.com/en-us/windows/win32/api/namedpipeapi/nf-namedpipeapi-waitnamedpipew), and watching all pipes woke the program 2,419 times in 41 seconds. Looking for the ten names took 92 µs. So the app looks every 5 seconds, and every 20 after ten minutes without Discord.

After connecting, wait at least 60 seconds for `READY`, because Discord may hold the connection back. Then send the wanted activity again.

## Looking up an application

The app can show the name and pictures of an application that the user typed in. It asks only after a click.

| Request | Answer |
|---|---|
| `GET https://discord.com/api/v10/applications/{id}/rpc` | Name, icon and description |
| `GET https://discord.com/api/v10/oauth2/applications/{id}/assets` | The uploaded pictures: ID, type and name |

Neither is documented, and both worked without signing in. So nothing may depend on them. The addresses of the pictures themselves are [documented](https://docs.discord.com/developers/reference#image-formatting).

## Tried with the real client

On 27 December 2026, with the released Discord app on Windows, one account and made-up content:

- The handshake needed only a registered application ID, no sign-in and no approval.
- An activity without `name` came back with the name of the application. One with `name` came back with that name, also in Arabic and with emoji.
- Types 0 and 2, `status_display_type` 2, start and end times, a button, and PNG and GIF pictures from an address were accepted.
- `activity: null` cleared the activity.

This shows what the client accepted and sent back. It does not show how another account sees it.

## Not verified

1. How another account sees any of this: the name, the four types, the text in the status, the buttons, and the timer that appears without a `start`.
2. Types 3 and 5 with the real client.
3. What Discord does with 128 emoji, a dead address or a very large picture.
4. How long a third connection within a minute really waits.
5. Two activities at once, and an activity beside a game that Discord detected.
6. The close codes while signed out or offline.
7. The folders for Flatpak and Snap, and anything on macOS and Linux with the real client.
8. Other clients that offer the same connection. They may check differently.
