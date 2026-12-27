"""Cost of the interface: time until its window is visible, memory and CPU of its whole process
tree (WebView2 included), and what opening and closing it many times leaves behind.

usage: python bench/window.py [opens] [watch seconds]
"""
import ctypes as C, json, os, pathlib, shutil, statistics, subprocess, sys, tempfile, time
from ctypes import wintypes as W
import gpu, proctree
from link import Link

ROOT = pathlib.Path(__file__).resolve().parent.parent
DIST = pathlib.Path(os.environ.get("PS_BIN", ROOT / "target/dist")).resolve()
MOCK = ROOT / "target/debug/examples/mock.exe"
opens, watch = (int(x) for x in (sys.argv[1:] + ["10", "15"][len(sys.argv) - 1:]))
user = C.WinDLL("user32")
ENUM = C.WINFUNCTYPE(W.BOOL, W.HWND, W.LPARAM)


def window(pid):
    found = []

    def each(h, _):
        owner = W.DWORD()
        user.GetWindowThreadProcessId(h, C.byref(owner))
        if owner.value == pid and user.IsWindowVisible(h):
            # Tauri has a second, empty window for its own messages.
            name = C.create_unicode_buffer(64)
            user.GetClassNameW(h, name, 64)
            if name.value == "Tauri Window":
                found.append(h)
        return True
    user.EnumWindows(ENUM(each), 0)
    return found[0] if found else None


def wait(what, seconds=15):
    end = time.perf_counter() + seconds
    while time.perf_counter() < end:
        got = what()
        if got:
            return got
        time.sleep(0.004)
    raise TimeoutError


def show():
    t = time.perf_counter()
    p = subprocess.Popen([DIST / "presence-studio.exe"], env=env)
    h = wait(lambda: window(p.pid))
    return p, h, (time.perf_counter() - t) * 1000


def look(state, seconds):
    r, _ = proctree.observe(state, seconds)
    [(name, [root])] = state.items()
    r[name].update(gpu.busy(set(proctree.tree(proctree.snapshot(), root))) or {})
    out.update(r)


def close(p, h):
    pids = proctree.tree(proctree.snapshot(), p.pid)
    t = time.perf_counter()
    user.PostMessageW(h, 0x10, 0, 0)
    p.wait(10)
    wait(lambda: not any(x in (s := proctree.snapshot()) and "msedgewebview2" in s[x]["name"] for x in pids))
    return (time.perf_counter() - t) * 1000


tmp = pathlib.Path(tempfile.mkdtemp(prefix="ps-window-"))
pipe = rf"\\.\pipe\ps-window-{os.getpid()}"
env = dict(os.environ, PRESENCE_STUDIO_DIR=str(tmp / "data"), PRESENCE_STUDIO_DISCORD=pipe)
(tmp / "data").mkdir()
mock = subprocess.Popen([MOCK, pipe], stdout=subprocess.DEVNULL)
engine = subprocess.Popen([DIST / "presence-engine.exe", "--background"], env=env)
out = {}
try:
    link = Link(tmp / "data")
    s = link.call("load")["settings"]
    s.update(appId="100000000000000000", onboarded=True); s["updates"]["automatic"] = False
    link.call("setSettings", settings=s)
    still = link.call("saveProfile", profile={"name": "Still", "activity": {"details": "Working"}})["id"]
    clock = link.call("saveProfile", profile={"name": "Timer", "activity": {"details": "Working", "timer": {"type": "elapsed"}}})["id"]
    link.call("activate", id=still); link.close()
    time.sleep(3)
    before = proctree.snapshot()[engine.pid]

    p, h, first = show(); time.sleep(6)
    look({"window, nothing moves": [p.pid]}, watch)
    user.ShowWindow(h, 6); time.sleep(3)
    look({"window, minimised": [p.pid]}, watch / 2)
    user.ShowWindow(h, 9)
    closing = [close(p, h)]
    link = Link(tmp / "data"); link.call("activate", id=clock); link.close()
    p, h, ms = show(); warm = [ms]; time.sleep(6)
    look({"window, running timer": [p.pid]}, watch)
    closing.append(close(p, h))
    link = Link(tmp / "data")
    link.call("import", library={"version": 1, "profiles": [{"id": f"p{i}", "name": f"Profile {i}", "activity": {"details": "Working on something " * 4}} for i in range(2000)]}, replace=False); link.close()
    p, h, big = show(); time.sleep(6)
    look({"window, 2000 profiles": [p.pid]}, watch / 2)
    closing.append(close(p, h))
    link = Link(tmp / "data")
    link.call("import", library={"version": 1, "profiles": []}, replace=True); link.close()
    for _ in range(opens):
        p, h, ms = show(); warm.append(ms); time.sleep(0.5); closing.append(close(p, h))
    time.sleep(5)
    after = proctree.snapshot()[engine.pid]
finally:
    for q in (engine, mock):
        q.kill(); q.wait()
    shutil.rmtree(tmp, ignore_errors=True)

mb = lambda v: round(v / 1048576, 2)
result = dict(
    exe_bytes=(DIST / "presence-studio.exe").stat().st_size, first_open_ms=round(first), open_2000_profiles_ms=round(big),
    open_ms=dict(median=round(statistics.median(warm)), max=round(max(warm)), runs=len(warm)),
    close_ms=dict(median=round(statistics.median(closing)), max=round(max(closing))), states=out,
    engine_after_all=dict(opens=len(closing), private_before_mb=mb(before["private"]), private_after_mb=mb(after["private"]), handles_before=before["handles"], handles_after=after["handles"], threads_before=before["threads"], threads_after=after["threads"]))
(pathlib.Path(os.environ.get("PS_RESULTS", ROOT / "bench/results")) / "window.json").write_text(json.dumps(result, indent=1))
print({k: v for k, v in result.items() if k != "states"})
cols = ["processes", "ws_mb", "private_ws_mb", "private_ws_peak_mb", "private_mb", "private_growth_mb", "cpu_core_pct", "cpu_core_peak_pct", "gpu_pct", "gpu_peak_pct"]
print("| state | " + " | ".join(cols) + " |")
for n, r in out.items():
    print(f"| {n} | " + " | ".join(str(r.get(c)) for c in cols) + " |")
