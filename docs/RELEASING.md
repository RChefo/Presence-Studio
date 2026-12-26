# Making a release

1. Raise the version in `Cargo.toml` and `app/package.json`, run `cargo update --workspace --offline`, and give the version its own section in `CHANGELOG.md`. The app shows that section as the changelog of the update.
2. When the checks on `main` have passed, push the tag `v<version>`. The workflow `release.yml` builds and signs the packages and puts them into a draft. A version with a part after a hyphen (`0.2.0-beta.1`) only reaches the beta channel.
3. Check the draft: `gh release download v<version> -D <folder>`, then `node bench/upgrade/verify.mjs <folder> <public key> <version>`. Install one of the packages.
4. Publish the draft. The workflow `updates.yml` then tells installed copies about it. Deleting the release takes that back.

## The update key

Installed copies only accept packages that were signed with one key. Its private half and the password are secrets of the environment `release` on GitHub (`TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`), and the public half is the variable `PRESENCE_STUDIO_UPDATE_KEY` there. It becomes part of every program that is built.

- **Keep a copy of the key and of the password outside of GitHub**, because GitHub never shows a secret again. Without them no installed copy can be updated any more.
- Never put the private half or the password into the repository, a command line or a log.
- If the key gets into wrong hands, installed copies have to be replaced by hand with ones that trust a new key.

## Where copies look

Copies ask `https://github.com/<owner>/<repository>/releases/download/updates/stable.json` or `beta.json`, without signing in. **As long as the repository is private, GitHub answers 404 and nobody gets updates.** A token inside the app would not solve that: everybody who has the app could take it out and read the repository with it.

There are two ways to deliver updates:

- Make the repository public. Copies that are installed already find updates from then on.
- Keep the code private and put only packages and update files into a public repository. Its address has to be in the variable `PRESENCE_STUDIO_UPDATE_FEED` **before** the packages are built, because it becomes part of the programs.
