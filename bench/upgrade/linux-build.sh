#!/bin/sh
# Two versions of the .deb and the AppImage, with the key of target/upgrade, in the container of
# bench/install/linux.Dockerfile:
#   docker run --rm --init -v <project>:/src:ro -v <project>/target/upgrade:/up ps-linux:tmp sh /src/bench/upgrade/linux-build.sh
set -e
rsync -a --exclude /target --exclude node_modules --exclude /dist --exclude /prototypes /src/ /work/
cd /work
export APPIMAGE_EXTRACT_AND_RUN=1 CI=1
pnpm install --frozen-lockfile >/dev/null
cargo test -q --locked -p presence-core --features ts >/dev/null
mkdir -p target/upgrade
[ -n "$PRESENCE_STUDIO_UPDATE_KEY" ] || cp /up/throwaway.key /up/throwaway.key.pub target/upgrade/
node bench/upgrade/build.mjs "${OLD:-0.1.0}" "${NEW:-0.1.1}"
cargo build -q -p presence-discord --example mock
cp target/debug/examples/mock /up/mock-linux
cp target/upgrade/packages/* /up/packages/
# Signed like a real one: nothing that could start, and one whose engine never answers.
cd app
printf 'not a program' > /up/packages/broken.AppImage
cat > /up/packages/mute.AppImage <<END
#!/bin/sh
[ "\$1" = --version ] && echo "${NEW:-0.1.1}" && exit
[ "\$2" = --quit ] && exit
sleep 600
END
[ -n "$PRESENCE_STUDIO_UPDATE_KEY" ] || for f in broken mute; do node node_modules/@tauri-apps/cli/tauri.js signer sign -f /up/throwaway.key -p test --app-version "${NEW:-0.1.1}" /up/packages/$f.AppImage >/dev/null; done
ls -l /up/packages
