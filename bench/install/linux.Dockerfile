# Builds the Linux packages in a container, without touching the computer.
#   docker build -t ps-linux:tmp -f bench/install/linux.Dockerfile bench/install
#   docker run --rm --init -v <project>:/src:ro -v <empty folder>:/out ps-linux:tmp sh /src/bench/install/linux-build.sh
FROM rust:1.94-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends \
    libwebkit2gtk-4.1-dev libxdo-dev libssl-dev librsvg2-dev libayatana-appindicator3-dev \
    dbus dbus-x11 xvfb openbox xdotool imagemagick rpm file xdg-utils desktop-file-utils rsync squashfs-tools
COPY --from=node:24-bookworm /usr/local /usr/local/node
ENV PATH="/usr/local/node/bin:${PATH}"
RUN npm install -g pnpm@12
