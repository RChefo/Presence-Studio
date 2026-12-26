#!/bin/sh
# Installs, upgrades and removes the Windows installer inside a throwaway Wine container.
# Wine is not Windows: this checks files, registry and running programs, not the window.
#   docker run --rm --init --network none -v <installer>:/setup.exe:ro -v <this file>:/t.sh:ro <wine image> xvfb-run -a sh /t.sh
fail=0
ok() { if [ "$1" = 0 ]; then echo "ok    $2"; else echo "FAIL  $2"; fail=1; fi; }
P="$HOME/.wine/drive_c/users/tester/AppData/Local"
D="$P/Presence Studio"
DATA="$P/io.github.rchefo.presence-studio"
RUN='HKCU\Software\Microsoft\Windows\CurrentVersion\Run'
UN='HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Presence Studio'
has() { wine reg query "$@" >/dev/null 2>&1; }
running() { grep -lqs "presence-engine.exe" /proc/[0-9]*/cmdline; }
wait_for() { for _ in $(seq 50); do "$@" && return 0; sleep .2; done; return 1; }
gone() { ! running; }
# Pretend that WebView2 is there, so the installer does not download it.
wine reg add 'HKLM\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}' /v pv /d 150.0.0.0 /f >/dev/null 2>&1

wine /setup.exe /S; ok $? "silent install"
for f in presence-studio.exe presence-engine.exe presence-bridge.exe uninstall.exe THIRD_PARTY_LICENSES.txt; do test -f "$D/$f"; ok $? "installed $f"; done
has "$UN"; ok $? "listed under installed apps"
has "$RUN" /v "Presence Studio"; test $? != 0; ok $? "no startup entry after installing"
test ! -e "$DATA"; ok $? "no data before the first start"

wine "$D/presence-engine.exe" --background >/dev/null 2>&1 &
wait_for test -f "$DATA/endpoint"; ok $? "engine starts"
wine reg add "$RUN" /v "Presence Studio" /d "\"C:\\users\\tester\\AppData\\Local\\Presence Studio\\presence-engine.exe\" --background" /f >/dev/null 2>&1
mkdir -p "$DATA"; echo keep > "$DATA/marker"
printf old > "$D/presence-bridge.exe"
wine /setup.exe /S; ok $? "install again over a running engine"
wait_for gone; ok $? "the old engine was asked to end, and did"
test "$(wc -c < "$D/presence-bridge.exe")" -gt 1000; ok $? "programs were replaced"
test "$(cat "$DATA/marker")" = keep; ok $? "data kept"
has "$RUN" /v "Presence Studio"; ok $? "startup choice kept"

wine "$D/presence-engine.exe" --background >/dev/null 2>&1 &
wait_for running; sleep 1
wine "$D/uninstall.exe" /S; ok $? "uninstall while the engine runs"
clean() { ! test -e "$D/presence-studio.exe"; }
wait_for clean; ok $? "programs removed"; sleep 1
wait_for gone; ok $? "no engine left"
test ! -e "$D"; ok $? "folder removed"; ls -la "$D" 2>/dev/null
has "$RUN" /v "Presence Studio"; test $? != 0; ok $? "startup entry removed"
has "$UN"; test $? != 0; ok $? "no longer listed"
has 'HKCU\Software\Mozilla\NativeMessagingHosts'; wine reg query 'HKCU\Software\Mozilla\NativeMessagingHosts' 2>/dev/null
test "$(cat "$DATA/marker")" = keep; ok $? "a silent uninstall keeps the data"
exit $fail
