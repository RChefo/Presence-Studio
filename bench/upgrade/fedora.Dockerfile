# The upgrade of the .rpm:
#   docker build -t ps-fedora:tmp -f bench/upgrade/fedora.Dockerfile bench/upgrade
#   docker run --rm --init --network none -v <project>/target/upgrade:/up:ro -v <project>/bench/upgrade:/t:ro -v <folder>:/out ps-fedora:tmp node /t/linux.mjs rpm
FROM fedora:43
RUN dnf install -y webkit2gtk4.1 libayatana-appindicator-gtk3 libxdo xorg-x11-server-Xvfb openbox xdotool ImageMagick dbus-x11 dbus-daemon procps-ng gcc glibc-devel nodejs
