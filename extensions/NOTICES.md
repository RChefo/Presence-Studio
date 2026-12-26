# Third-party notices for the extensions

No third-party code or data is part of the published extensions. The site definitions in
`browser/src/sites.ts` and the icon were made for this project. Names of websites are used only to
say which site is open.

## Used only to build and test

| Package | Licence |
|---|---|
| esbuild | MIT |
| fflate | MIT |
| typescript | Apache-2.0 |
| playwright-core | Apache-2.0 |
| @vscode/vsce, @vscode/test-electron | MIT |
| @types/chrome, @types/node, @types/vscode | MIT |

## Part of `presence-bridge`

The Rust crates `serde`, `serde_json`, `interprocess`, `rustix`, `windows-registry`, `windows-sys` and
what they need. All of them allow use under MIT, Apache-2.0 or 0BSD. `cargo tree -p presence-bridge
--target all -f "{p} {l}"` lists them.
