#!/bin/bash
# Installs the .deb, uses the app under X11, then does the same with the AppImage.
#   docker run --rm --init --network none -v <out folder of linux-build.sh>:/out -v <this file>:/t.sh:ro ps-linux:tmp bash /t.sh
fail=0
ok() { if [ "$1" = 0 ]; then echo "ok    $2"; else echo "FAIL  $2"; fail=1; fi; }
wait_for() { for _ in $(seq 60); do "$@" >/dev/null 2>&1 && return 0; sleep .25; done; return 1; }
if [ "$(id -u)" = 0 ]; then
  dpkg -i /out/packages/*.deb >/tmp/dpkg.log 2>&1; ok $? "install the .deb" || cat /tmp/dpkg.log
  dpkg -L presence-studio | grep -E 'bin/|desktop$|LICENSES' | sed 's/^/      /'
  desktop-file-validate /usr/share/applications/*resence*.desktop; ok $? "desktop entry"
  cp /out/packages/*.AppImage /tmp/app.AppImage; chmod 755 /tmp/app.AppImage; mkdir -p /out/shots; chmod 777 /out/shots
  useradd -m tester
  Xvfb :7 -screen 0 1280x800x24 -nolisten tcp >/dev/null 2>&1 &
  sleep 1
  exec su tester -c "DISPLAY=:7 dbus-run-session -- bash /t.sh"
fi
export HOME=/home/tester XDG_RUNTIME_DIR=/tmp/run-tester WEBKIT_DISABLE_COMPOSITING_MODE=1
mkdir -p $XDG_RUNTIME_DIR; chmod 700 $XDG_RUNTIME_DIR; cd "$HOME"
openbox >/dev/null 2>&1 & sleep 1
window() { xdotool search --onlyvisible --name '^Presence Studio$' | head -1; }
engine() { pgrep -f 'presence-(engine|studio --engine)' | head -1; }
shot() { import -window root "/out/shots/$1.png"; }
try() {
  local name=$1; shift
  "$@" >"/tmp/$name.log" 2>&1 &
  wait_for test -n "$(window)" || wait_for window; for _ in $(seq 60); do [ -n "$(window)" ] && break; sleep .25; done
  if [ -n "$(window)" ]; then ok 0 "$name: window opens"; else ok 1 "$name: window opens"; cat "/tmp/$name.log"; return; fi
  sleep 3; shot "$name-1"
  xdotool search --onlyvisible --name '^Presence Studio$' getwindowclassname 2>/dev/null | sed 's/^/      window class: /'
  local e; e=$(engine); [ -n "$e" ]; ok $? "$name: engine runs"
  awk '/^Pss:/{s+=$2} END{printf "      engine PSS %.1f MB\n", s/1024}' "/proc/$e/smaps_rollup" 2>/dev/null
  test -d "$HOME/.local/share/presence-studio"; ok $? "$name: data folder"
  xdotool windowactivate --sync "$(window)"; xdotool key Tab Tab; sleep .3; shot "$name-2"
  if [ "$name" = deb ]; then
    # Skip the introduction with the keyboard, then look at every page.
    xdotool key Return; sleep 1.5; shot page-studio
    # xdotool counts the title bar twice, which puts Y right into the row of tabs.
    eval "$(xdotool getwindowgeometry --shell "$(window)" | grep -E '^[XY]=')"
    for tab in profiles:147 templates:226 automations:321 apps:400 settings:466; do
      xdotool mousemove $((X + ${tab#*:})) "$Y" click 1; sleep 1; shot "page-${tab%:*}"
    done
  fi
  xdotool search --onlyvisible --name '^Presence Studio$' windowclose; for _ in $(seq 20); do [ -z "$(window)" ] && break; sleep .25; done
  [ -z "$(window)" ]; ok $? "$name: window closes"
  sleep 1; [ -n "$(engine)" ]; ok $? "$name: engine goes on"
}
try deb presence-studio
presence-engine --quit; sleep 1; [ -z "$(engine)" ]; ok $? "deb: quits"
test ! -e "$HOME/.config/autostart"; ok $? "no startup entry"
export APPIMAGE_EXTRACT_AND_RUN=1
try appimage /tmp/app.AppImage
/tmp/app.AppImage --engine --quit; sleep 1; [ -z "$(engine)" ]; ok $? "appimage: quits"
exit $fail
