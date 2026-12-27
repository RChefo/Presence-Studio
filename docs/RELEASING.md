# Making a release

1. Raise the version in `Cargo.toml` and `app/package.json`, run `cargo update --workspace --offline`, and give the version its own section in `CHANGELOG.md`. The app shows that section as the changelog of the update.
2. When the checks on `main` have passed, push the tag `v<version>`. The workflow `release.yml` builds and signs the packages and puts them into a draft. Before that, every package is installed, started, used and removed on a clean machine of its kind. The pictures of these runs are attached to the workflow. A version with a part after a hyphen (`0.2.0-beta.1`) only reaches the beta channel.
3. Check the draft: `gh release download v<version> -D <folder>`, then `node bench/upgrade/verify.mjs <folder> <public key> <version>`. Install one of the packages.
4. Publish the draft. The workflow `updates.yml` then tells installed copies about it. Deleting the release takes that back.
5. Start the workflow **Update test** with the old and the new version. It installs the old one from its release on clean machines and lets it update itself through the published release.

## The update key

Installed copies only accept packages that were signed with one key. Its private half and the password are secrets of the environment `release` on GitHub (`TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`), and the public half is the variable `PRESENCE_STUDIO_UPDATE_KEY` there. It becomes part of every program that is built.

- **Keep a copy of the key and of the password outside of GitHub**, because GitHub never shows a secret again. Without them no installed copy can be updated any more.
- Never put the private half or the password into the repository, a command line or a log.
- If the key gets into wrong hands, installed copies have to be replaced by hand with ones that trust a new key.

## The Discord application

Discord's terms do not allow an application ID in the code of an open-source project. So the code has none, and it is put in when a package is built. Without one, every user would have to bring an application of their own.

- **On GitHub:** the variable `PRESENCE_STUDIO_APP_ID` of the repository. The release workflow stops if it is missing.
- **On your computer:** the file `.discord-app` in the folder of the project, or the same variable of the shell. Git ignores the file.

The app gives every activity a name, so the name of the application is hardly ever seen. Changing the application only takes a new number and a new build.

## Where copies look

Copies ask `https://github.com/<owner>/<repository>/releases/download/updates/stable.json` or `beta.json`, without signing in.

A fork that publishes its own packages needs its own update key and its own Discord application. The address follows `REPOSITORY` in `crates/link/src/product.rs`. To use another place, set the variable `PRESENCE_STUDIO_UPDATE_FEED` **before** the packages are built, because the address becomes part of the programs.
