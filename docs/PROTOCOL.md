# Local protocol

How the interface, editor extensions and the browser bridge talk to the engine.

## Transport

- One JSON object per line (`\n`), UTF-8, in both directions.
- Windows: a named pipe. macOS and Linux: a Unix socket with mode `0600`. Only the current user can connect.
- The address is the whole content of the file `endpoint` in the data directory. The file exists only while the engine runs. On Windows the address is new on every start, so always read the file; never guess the name. On Windows the window and the browser bridge also check that the other end belongs to the same user (or to the administrators) before they send anything. The VS Code extension cannot: Node.js offers no way to ask.
- Data directory: `PRESENCE_STUDIO_DIR` if set, otherwise
  - Windows `%LOCALAPPDATA%\io.github.rchefo.presence-studio`
  - macOS `~/Library/Application Support/Presence Studio`
  - Linux `$XDG_DATA_HOME/presence-studio` or `~/.local/share/presence-studio`
- The first line is a hello. The engine closes the connection if `protocol` is not `1`, except for a `helper`.

```json
{ "protocol": 1, "role": "editor", "name": "Visual Studio Code" }
```

| Role | May do | Line limit |
|---|---|---|
| `editor` | report editor activity | 32 KiB |
| `browser` | report page and media activity | 32 KiB |
| `interface` | everything; counts as a window and receives events | 32 MiB |
| `helper` | everything, but receives only answers and never counts as a window. For programs that ask one thing and leave | 32 MiB |

A `helper` may name any protocol. The updater of an older version asks a new engine with `load` whether it works, and stops one with `quit`. So these two methods and `ok.state.version` in the answer to `load` must never change.

A reporting connection cannot read the library, change anything or stop the engine.

## Reporting integrations (`editor`, `browser`)

After the hello, the engine sends its policy, and sends it again whenever the user changes a setting:

```json
{ "event": "policy", "enabled": true, "vars": ["language", "project"], "sites": ["github.com"], "sitesOff": ["gist.github.com"] }
```

An integration must not send anything while `enabled` is `false`, must only send variables listed in `vars`, and (browser) must only report pages whose host is, or is below, an entry of `sites`. If an entry of `sitesOff` also covers the host, the longer entry decides. The engine checks all of this again and drops the rest.

`enabled` is also `false` in private mode, and for a program that the user hides or ignores under **Apps**. A report that cannot be read withdraws the previous one.

A report is a complete statement. It replaces the previous one from the same connection:

```json
{
  "active": true,
  "vars": { "language": "Rust", "project": "demo" },
  "playback": { "startMs": 1800000000000, "endMs": 1800000180000 },
  "site": "github.com"
}
```

| Field | Meaning |
|---|---|
| `active` | Editor: its window has the focus. Browser: the page is in front, or it is playing media |
| `vars` | Text values, cut at 256 characters. Omit unknown values; never invent one |
| `playback` | Unix milliseconds. Changes below 2.5 s are ignored |
| `site` | Browser only: host name of the page, without `www.` |

Editor variables: `project`, `workspace`, `filename`, `language`, `line`, `editing`.
Browser variables: `website`, `page`; and, while media plays, `track`, `artist`, `album`.

Send a report only when something changed, at most about once a second. Close the connection to withdraw everything.

If the engine is not running, wait for the `endpoint` file (watch the directory, or retry with growing pauses up to 60 s). Never start the engine from an integration.

### Browsers

A browser cannot open the pipe itself. It starts `presence-bridge` through native messaging, and the bridge passes messages on in both directions. The extension's first message names the browser:

```json
{ "name": "Firefox" }
```

Besides the engine's own events, the extension receives one from the bridge whenever the connection changes:

```json
{ "event": "engine", "state": "connected" }
```

`state` is `connected`, `offline` (the engine is not running; the bridge keeps trying) or `refused` (the engine did not accept the connection).

The bridge is registered with browsers only while **Settings → Integrations → Browser** is on.

## Interface

Requests carry an `id`; the answer repeats it:

```json
{ "id": 1, "method": "activate", "params": { "id": "18c2" } }
{ "id": 1, "ok": null }
{ "id": 1, "error": { "code": "invalid", "message": "unknown profile" } }
```

The methods, parameters and results are the types `Request`, `Everything`, `Preview` and `RuleTest` in `crates/core/src/api.rs`. Error codes: `invalid`, `disk`, `startup`, `internal`.

- `activate` takes an optional `hold`, which says how long this choice wins over automations. Without it, the user's setting applies. `State.holdUntilMs` tells when a timed choice ends.
- `setRules` and `setApps` replace the whole list and answer with what was stored. A rule with an empty `id` gets a new one.
- `undeleteProfile` brings back a profile that was deleted since the engine started, together with its links.
- `setSettings` answers `disk` and changes nothing if the settings cannot be written.
- `import` changes everything or nothing. Without `replace`, imported rules are switched off, and shortcuts and links to applications are left out. Of the applications, only those this computer does not know are added, with their names hidden. With `replace`, everything comes back as it was in the file, and sharing is paused afterwards.
- Switching private mode on and hiding an application are answered only after the change is on disk. If hiding cannot be saved, the answer is a `disk` error and nothing has changed. If private mode cannot be saved, it is on all the same, and the next start is private too.
- Limits: 10,000 profiles, 1,000 rules, 2,000 applications with 64 keys each, 32 KiB for one of them, 16 MiB for the library. Anything larger is `invalid`, also when a library grows beyond it bit by bit.

Events without `id`:

| Event | Data |
|---|---|
| `state` | the complete `State`, whenever something changed |
| `library` | the complete `Library`, when another connection changed it |
| `open` | `page`: bring the window to the front |
| `quit` | the engine is about to end |
| `reconnect` | the client read too slowly and missed messages. Close this connection and open a new one |
