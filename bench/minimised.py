"""Processor use of the window while it is minimised, in steps of five seconds.

usage: python bench/minimised.py [folder with the programs] [seconds]
"""
import ctypes as C, os, pathlib, shutil, statistics, subprocess, sys, tempfile, time
from ctypes import wintypes as W
import proctree
from link import Link

ROOT = pathlib.Path(__file__).resolve().parent.parent
DIST = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "target/dist").resolve()
seconds = int(sys.argv[2]) if len(sys.argv) > 2 else 120
user = C.WinDLL("user32")
ENUM = C.WINFUNCTYPE(W.BOOL, W.HWND, W.LPARAM)


def window(pid):
    found = []

    def each(h, _):
        owner = W.DWORD()
        user.GetWindowThreadProcessId(h, C.byref(owner))
        name = C.create_unicode_buffer(64)
        user.GetClassNameW(h, name, 64)
        if owner.value == pid and user.IsWindowVisible(h) and name.value == "Tauri Window":
            found.append(h)
        return True
    user.EnumWindows(ENUM(each), 0)
    return found[0] if found else None


def samples(name, count):
    return [proctree.observe({name: [app.pid]}, 5)[0][name]["cpu_core_pct"] for _ in range(count)]


tmp = pathlib.Path(tempfile.mkdtemp(prefix="ps-minimised-"))
pipe = rf"\\.\pipe\ps-minimised-{os.getpid()}"
env = dict(os.environ, PRESENCE_STUDIO_DIR=str(tmp / "data"), PRESENCE_STUDIO_DISCORD=pipe)
(tmp / "data").mkdir()
started = [subprocess.Popen([ROOT / "target/debug/examples/mock.exe", pipe], stdout=subprocess.DEVNULL)]
started.append(subprocess.Popen([DIST / "presence-engine.exe", "--background"], env=env))
try:
    time.sleep(1)
    link = Link(tmp / "data")
    s = link.call("load")["settings"]
    s.update(appId="100000000000000000", onboarded=True); s["updates"]["automatic"] = False
    link.call("setSettings", settings=s)
    link.call("activate", id=link.call("saveProfile", profile={"name": "Still", "activity": {"details": "Working"}})["id"])
    link.close()
    time.sleep(2)
    app = subprocess.Popen([DIST / "presence-studio.exe"], env=env)
    started.append(app)
    while not (h := window(app.pid)):
        time.sleep(0.05)
    time.sleep(8)
    is_open = samples("open", 4)
    user.ShowWindow(h, 6)
    small = samples("minimised", seconds // 5)
finally:
    for p in reversed(started):
        p.kill(); p.wait()
    time.sleep(1)
    shutil.rmtree(tmp, ignore_errors=True)
print("CPU, percent of one core")
print("open      ", is_open)
print("minimised ", small, "middle", round(statistics.median(small), 3))
