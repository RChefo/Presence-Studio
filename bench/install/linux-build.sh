#!/bin/sh
# See linux.Dockerfile. Works on a copy, so nothing of the project changes.
# Signs with a key that is made here and thrown away, for tests only. With TEST_KEY=no the packages are
# the ones to hand out before there is a key: they never look for updates.
set -e
rsync -a --exclude /target --exclude node_modules --exclude /dist --exclude /prototypes /src/ /work/
cd /work
export CARGO_TARGET_DIR=/work/target APPIMAGE_EXTRACT_AND_RUN=1 CI=1
pnpm install --frozen-lockfile
cargo test -q --locked -p presence-core --features ts >/dev/null
cd app
if [ "$TEST_KEY" != no ]; then
  node node_modules/@tauri-apps/cli/tauri.js signer generate --ci -w /tmp/key -p test >/dev/null
  TAURI_SIGNING_PRIVATE_KEY=$(cat /tmp/key); PRESENCE_STUDIO_UPDATE_KEY=$(cat /tmp/key.pub)
  export TAURI_SIGNING_PRIVATE_KEY PRESENCE_STUDIO_UPDATE_KEY TAURI_SIGNING_PRIVATE_KEY_PASSWORD=test
  export PRESENCE_STUDIO_UPDATE_FEED='https://example.invalid/{channel}.json'
fi
node dev/package.mjs --bundles "${BUNDLES:-deb,rpm,appimage}"
cd ..
mkdir -p /out/packages
find target/dist/bundle -maxdepth 2 -type f \( -name '*.deb' -o -name '*.rpm' -o -name '*.AppImage' -o -name '*.sig' \) -exec cp {} /out/packages/ \;
ls -l /out/packages
[ "$TEST_KEY" = no ] || for s in /out/packages/*.sig; do echo "$s"; base64 -d "$s" | grep trusted; done
