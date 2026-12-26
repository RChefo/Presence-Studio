FROM debian:trixie-slim
RUN dpkg --add-architecture i386 && apt-get update -q && apt-get install -yq --no-install-recommends wine wine64 wine32:i386 xvfb xauth procps >/dev/null && useradd -m tester
USER tester
ENV WINEDEBUG=-all WINEARCH=win64
RUN xvfb-run -a sh -c 'wineboot -i; wineserver -w'
