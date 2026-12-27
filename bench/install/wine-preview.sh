#!/bin/sh
# Installs the preview of an unreleased build beside a release, and removes it again, inside a
# throwaway Wine container. The release has to stay exactly as it was.
#   docker run --rm --init --network none -v <release>:/setup.exe:ro -v <preview>:/preview.exe:ro -v <this file>:/t.sh:ro <wine image> xvfb-run -a sh /t.sh
fail=0
ok() { if [ "$1" = 0 ]; then echo "ok    $2"; else echo "FAIL  $2"; fail=1; fi; }
P="$HOME/.wine/drive_c/users/tester/AppData/Local"
D="$P/Presence Studio"; DATA="$P/io.github.rchefo.presence-studio"; V="$P/Presence Studio Preview"
UN='HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall'
RUN='HKCU\Software\Microsoft\Windows\CurrentVersion\Run'
has() { wine reg query "$@" >/dev/null 2>&1; }
hosts() { wine reg query 'HKCU\Software' /s /f presence /k 2>/dev/null | grep -i nativemessaging | sort; }
wait_for() { for _ in $(seq 50); do "$@" && return 0; sleep .2; done; return 1; }
engines() { cat /proc/[0-9]*/cmdline 2>/dev/null | tr '\0' '\n' | grep -c "$1"; }
alive() { [ "$(engines 'Presence Studio.presence-engine.exe')" -gt 0 ]; }
preview() { [ "$(engines 'Preview.presence-engine.exe')" -gt 0 ]; }
no_preview() { ! preview; }
sums() { (cd "$D" && find . -type f -exec sha256sum {} + | sort); wine reg query "$UN\\Presence Studio" 2>/dev/null; wine reg query "$RUN" 2>/dev/null; hosts; }
wine reg add 'HKLM\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}' /v pv /d 150.0.0.0 /f >/dev/null 2>&1

wine /setup.exe /S; ok $? "the release is installed"
wine "$D/presence-engine.exe" --background >/dev/null 2>&1 &
wait_for test -f "$DATA/endpoint"; ok $? "and its engine runs"
sums > /tmp/before; address=$(cat "$DATA/endpoint"); ls "$DATA" | sort > /tmp/data-before

wine /preview.exe /S; ok $? "the preview installs silently"
for f in presence-studio.exe presence-engine.exe presence-bridge.exe preview.txt uninstall.exe; do test -f "$V/$f"; ok $? "installed $f"; done
has "$UN\\Presence Studio Preview"; ok $? "listed on its own"
alive; ok $? "the engine of the release goes on"
test ! -e "$V/data"; ok $? "no data before the first start"
wine "$V/presence-engine.exe" --background >/dev/null 2>&1 &
wait_for test -f "$V/data/endpoint"; ok $? "its engine starts with data of its own"
wait_for alive && preview; ok $? "both engines run side by side"
test "$(cat "$DATA/endpoint")" = "$address"; ok $? "the release keeps its address"
wine /preview.exe /S; ok $? "installing over a running preview"
wait_for no_preview; ok $? "ends only the preview"
alive; ok $? "and not the release"
echo keep > "$V/data/marker"
wine "$V/uninstall.exe" /S; clean() { ! test -e "$V/presence-studio.exe"; }; wait_for clean; ok $? "the preview is removed"; sleep 1
has "$UN\\Presence Studio Preview"; test $? != 0; ok $? "and no longer listed"
test "$(cat "$V/data/marker")" = keep; ok $? "a silent uninstall keeps its profiles"
sums > /tmp/after; cmp /tmp/before /tmp/after; ok $? "the release is unchanged: files, list entry, startup, browsers"
ls "$DATA" | sort | cmp - /tmp/data-before; ok $? "and so is its data folder"
alive; ok $? "and it still runs"
exit $fail
