"""Hours of ordinary use, faster than real life, while memory, CPU, threads and handles are watched.

Two engines run side by side with their own data and a stand-in for Discord:
- busy: detection and media on, a clock in the text, a rotation each minute, a profile picked every
  20 s, Discord restarted every 5 minutes, the window opened and closed every 15 minutes
- calm: one profile, nothing else happens

usage: python bench/soak.py [minutes] [folder with the programs]
The result is written every minute, so an interrupted run keeps what it has.
"""
import ctypes as C, json, os, pathlib, shutil, subprocess, sys, tempfile, time
from ctypes import wintypes as W
import proctree
from link import Link

ROOT = pathlib.Path(__file__).resolve().parent.parent
minutes = float(sys.argv[1]) if len(sys.argv) > 1 else 130
BIN = pathlib.Path(sys.argv[2]).resolve() if len(sys.argv) > 2 else ROOT / "target/dist"
MOCK = next(p for p in (BIN / "mock.exe", ROOT / "target/debug/examples/mock.exe") if p.exists())
OUT = ROOT / "bench/results/soak.json"
EVERY = 10
tmp = pathlib.Path(tempfile.mkdtemp(prefix="ps-soak-"))
user = C.WinDLL("user32")
ENUM = C.WINFUNCTYPE(W.BOOL, W.HWND, W.LPARAM)
hz = proctree.mhz() * 1e6


def window(pid):
    found = []

    def each(h, _):
        owner, name = W.DWORD(), C.create_unicode_buffer(64)
        user.GetWindowThreadProcessId(h, C.byref(owner))
        user.GetClassNameW(h, name, 64)
        if owner.value == pid and name.value == "Tauri Window" and user.IsWindowVisible(h):
            found.append(h)
        return True
    user.EnumWindows(ENUM(each), 0)
    return found[0] if found else None


class Side:
    def __init__(self, name):
        self.name, self.dir = name, tmp / name
        self.dir.mkdir()
        self.pipe = rf"\\.\pipe\ps-soak-{os.getpid()}-{name}"
        self.env = dict(os.environ, PRESENCE_STUDIO_DIR=str(self.dir), PRESENCE_STUDIO_DISCORD=self.pipe)
        self.discord()
        self.engine = subprocess.Popen([BIN / "presence-engine.exe", "--background"], env=self.env)
        self.link = Link(self.dir)
        s = self.link.call("load")["settings"]
        s.update(appId="100000000000000000", onboarded=True)
        s["updates"]["automatic"] = False
        self.settings = s

    def discord(self):
        self.mock = subprocess.Popen([MOCK, self.pipe], stdout=subprocess.DEVNULL)

    def profile(self, name, **activity):
        return self.link.call("saveProfile", profile={"name": name, "activity": activity})["id"]

    def end(self):
        for p in (self.engine, self.mock):
            p.kill()
            p.wait()


def summary(samples):
    """Growth is the slope of a line through all samples after the first ten minutes."""
    late = [s for s in samples if s["t"] >= min(600, samples[-1]["t"] / 4)]
    n = len(late)
    mt = sum(s["t"] for s in late) / n

    def slope(k):
        mv = sum(s[k] for s in late) / n
        return sum((s["t"] - mt) * (s[k] - mv) for s in late) / (sum((s["t"] - mt) ** 2 for s in late) or 1) * 3600
    mb = lambda v: round(v / 1048576, 3)
    a, b = samples[0], samples[-1]
    return dict(
        samples=len(samples), ws_mb=mb(sum(s["ws"] for s in samples) / len(samples)), ws_peak_mb=mb(max(s["ws"] for s in samples)),
        private_first_mb=mb(a["private"]), private_last_mb=mb(b["private"]), private_peak_mb=mb(max(s["private"] for s in samples)),
        private_growth_mb_per_hour=mb(slope("private")), handles_first=a["handles"], handles_last=b["handles"],
        handles_growth_per_hour=round(slope("handles"), 2), threads_first=a["threads"], threads_last=b["threads"], threads_peak=max(s["threads"] for s in samples),
        cpu_core_pct=round(100 * (b["cycles"] - a["cycles"]) / hz / (b["t"] - a["t"]), 4), written_kb=round((b["write_bytes"] - a["write_bytes"]) / 1024, 1))


done = dict(picks=0, discord_restarts=0, windows=0, problems=[])
sides = []
try:
    busy, calm = Side("busy"), Side("calm")
    sides = [busy, calm]
    calm.link.call("setSettings", settings=calm.settings)
    calm.link.call("activate", id=calm.profile("Still", details="Working"))
    s = busy.settings
    s["detection"]["enabled"] = True
    s["integrations"]["media"] = True
    busy.link.call("setSettings", settings=s)
    ids = [busy.profile(f"P{i}", details=f"{i} at {{time}} in {{application|no app}}", state="{track|quiet}") for i in range(6)]
    busy.link.call("setRules", rules=[{"id": "", "name": "R", "enabled": True, "conditions": [], "action": {"type": "rotate", "profiles": ids[:3], "minutes": 1, "order": "random"}}])
    time.sleep(5)
    start = time.time()
    series = {x.name: [] for x in sides}
    next_pick, next_discord, next_window, next_save = 20, 300, 60, 60
    while (now := time.time() - start) < minutes * 60:
        snap = proctree.snapshot()
        for x in sides:
            if x.engine.pid not in snap:
                raise RuntimeError(f"the {x.name} engine ended with {x.engine.poll()}")
            series[x.name].append(dict(proctree.totals({x.engine.pid: snap[x.engine.pid]}, [x.engine.pid]), t=now))
        try:
            if now >= next_pick:
                next_pick += 20
                busy.link.call("activate", id=ids[done["picks"] % 6], hold={"type": "minutes", "minutes": 1})
                done["picks"] += 1
            if now >= next_discord:
                next_discord += 300
                busy.mock.kill(); busy.mock.wait(); time.sleep(1); busy.discord()
                done["discord_restarts"] += 1
            if now >= next_window:
                next_window += 900
                ui = subprocess.Popen([BIN / "presence-studio.exe"], env=busy.env)
                end = time.time() + 15
                while not (h := window(ui.pid)) and time.time() < end:
                    time.sleep(.02)
                time.sleep(2)
                user.PostMessageW(h, 0x10, 0, 0)
                ui.wait(10)
                done["windows"] += 1
        except Exception as e:
            done["problems"].append(f"{now:.0f}s {type(e).__name__}: {e}"[:200])
        if now >= next_save:
            next_save += 60
            OUT.write_text(json.dumps(dict(minutes=round(now / 60, 1), finished=False, **done, busy=summary(series["busy"]), calm=summary(series["calm"])), indent=1))
        time.sleep(EVERY - (time.time() - start) % EVERY)
    connected = {x.name: x.link.call("load")["state"]["connection"]["type"] for x in sides}
    # The curve in 60 points is enough to see a trend.
    curve = {k: [round(v[i]["private"] / 1048576, 3) for i in range(0, len(v), max(1, len(v) // 60))] for k, v in series.items()}
    OUT.write_text(json.dumps(dict(minutes=round((time.time() - start) / 60, 1), finished=True, **done, connected_at_end=connected, busy=summary(series["busy"]), calm=summary(series["calm"]), private_mb=curve), indent=1))
    print(OUT.read_text()[:1800])
finally:
    for x in sides:
        x.end()
    shutil.rmtree(tmp, ignore_errors=True)
