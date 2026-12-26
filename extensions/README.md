# Extensions

| Folder | What it is |
|---|---|
| `vscode/` | Reports the open file and project of VS Code and its relatives |
| `browser/` | Reports the open page and media of the sites the user switched on. One source for Chromium and Firefox |
| `shared/` | Rules both use |
| `testing/` | Starts a real engine for tests, without Discord and with its own data folder |
| `product.json` | Names shared with `crates/link/src/product.rs` and `crates/bridge/src/ids.rs`. A test compares them |

The browser cannot open the engine's pipe itself. It starts `presence-bridge`, which is found through a
manifest that `presence-bridge --register` writes for each browser.

## Build and test

In `vscode/` or `browser/`:

```
node build.mjs --package     # packages in dist/extensions/
npx tsc --noEmit
node --test "test/*.test.ts"
node test/e2e/run.ts         # needs `cargo build -p presence-engine -p presence-bridge`
```

- The browser test needs `CHROMIUM`, the path of a Chromium or "Chrome for Testing". The normal Chrome no
  longer loads unpacked extensions from the command line.
- On Windows, browsers find the bridge only through registry keys that the user's own browsers read as
  well. So the test there starts the bridge itself. On Linux it uses `--register` in a temporary folder.
- `browser/test/e2e/firefox.ts` runs only on Linux, and `FIREFOX` can name the browser.
- To try it by hand: "Load unpacked" on `browser/build/chromium`, then run a debug build of
  `presence-bridge --register chrome`. Release builds accept only the extensions from the stores.

## Permissions of the browser extension

| Permission | Why |
|---|---|
| `nativeMessaging` | Talk to `presence-bridge` |
| `storage` | Remember the sites that are on, and the pause |
| `scripting` | Run the content script only on sites that are on |
| `activeTab` | Show the site of the open tab in the popup |
| `alarms` | Look again for an app that was not installed, at most once an hour in the end |
| `*://*/*` (optional) | Never granted as a whole. The popup asks for one site when the user switches it on |

It does not run in private windows. It never reads history, cookies, forms or messages, and it never
reports the address of a page, only the host name.

## Before the first release

Put the extension IDs from the stores into `crates/bridge/src/ids.rs`. Until then release builds of the
bridge refuse every Chromium extension, unless built with `--features dev-extension`.
