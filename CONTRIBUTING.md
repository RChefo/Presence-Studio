# Contributing

Thank you for helping. For anything larger than a fix, please open an issue first, so nobody works for nothing.

## Set up

You need Rust 1.94 or newer, Node.js 24 and pnpm 12, and what [Tauri needs on your system](https://tauri.app/start/prerequisites/).

```
pnpm install
cargo test -q -p presence-core --features ts    # writes the types the interface uses
cargo build -p presence-engine
```

## Work on the interface

```
cd app
pnpm dev
```

A build from source has no Discord application in it, because Discord's terms do not allow one in open code. The app then asks for yours. To build one in, put its Application ID into a file `.discord-app` in the project folder (Git ignores it) or into `PRESENCE_STUDIO_APP_ID`.

The page at the printed address talks to a real engine with its own data folder. It uses the real Discord if that is open. To stay away from it, build the stand-in and point the engine to it:

```
cargo run -p presence-discord --example mock -- "\\.\pipe\ps-mock"      # prints what Discord would get
PRESENCE_STUDIO_DISCORD="\\.\pipe\ps-mock" pnpm dev                      # a socket path on macOS and Linux
```

`?dir=rtl` in the address mirrors the layout.

## Before a pull request

```
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cd app && pnpm check && pnpm test
cargo build -p presence-engine && cargo build -p presence-discord --example mock
pnpm e2e        # uses Microsoft Edge
```

Changes to the window program, the packages or updates need the packaged app, on Windows:

```
node app/dev/package.mjs --portable
node app/dev/packaged-test.mjs      # first start, reload, a crashed engine, closing, quitting
node app/dev/update-test.mjs        # looking, refusing and downloading, with a key made for the test and an installer that does nothing
node bench/upgrade/updater.mjs      # the updater: failing installers, engines that do not answer, interruptions
```

`bench/install` builds the Linux packages and tries the Windows installer, both in containers. `bench/upgrade` updates real packages from one version to the next in a Windows of its own, with a stand-in for GitHub. The website is built with `node website/build.mjs --serve` and checked with `node app/dev/site-check.mjs`.

- Decisions belong into `crates/core`, with a test. The interface only shows.
- New texts go into `app/src/i18n/en.ts`.
- Anything that sees more of the user is off by default and is described in `PRIVACY.md`.
- Anything that runs all day is measured: `python bench/engine.py` before and after.
- New dependencies need a permissive licence. Run `node app/dev/notices.mjs` afterwards.
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org).

Templates need no code. See [docs/TEMPLATES.md](docs/TEMPLATES.md).

By contributing you agree that your work is licensed under MIT OR Apache-2.0, like the project.
