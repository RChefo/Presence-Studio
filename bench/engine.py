"""Cost of the real engine in each background state. All states run at the same time, each with
its own data directory, so they see the same machine load.

usage: python bench/engine.py [settle seconds] [watch seconds]
"""
import json, os, pathlib, shutil, statistics, subprocess, sys, tempfile, time
import proctree
from link import Link

ROOT = pathlib.Path(__file__).resolve().parent.parent
EXE = pathlib.Path(os.environ.get("PS_BIN", ROOT / "target/dist")).resolve() / "presence-engine.exe"
MOCK = ROOT / "target/debug/examples/mock.exe"
settle, watch = (int(x) for x in (sys.argv[1:] + ["8", "40"][len(sys.argv) - 1:]))
APP = "100000000000000000"
tmp = pathlib.Path(tempfile.mkdtemp(prefix="ps-bench-"))
engines, mocks, links = {}, [], []


def start(name, mock=True):
    d = tmp / name.replace(" ", "-").replace(",", "")
    d.mkdir()
    pipe = rf"\\.\pipe\ps-bench-{os.getpid()}-{len(engines)}"
    if mock:
        mocks.append(subprocess.Popen([MOCK, pipe], stdout=open(d / "discord.log", "w")))
    env = dict(os.environ, PRESENCE_STUDIO_DIR=str(d), PRESENCE_STUDIO_DISCORD=pipe)
    t = time.perf_counter()
    engines[name] = subprocess.Popen([EXE, "--background"], env=env)
    link = Link(d)
    link.call("load")
    return link, (time.perf_counter() - t) * 1000


def settings(link, **changes):
    s = link.call("load")["settings"]
    s["app_id" if "app_id" in s else "appId"] = APP
    s["updates"]["automatic"] = False
    for k, v in changes.items():
        s[k].update(v)
    link.call("setSettings", settings=s)


def profile(link, name, **activity):
    return link.call("saveProfile", profile={"name": name, "activity": activity})["id"]


startup = []
try:
    link, ms = start("fresh, no Discord", mock=False); startup.append(ms); link.close()

    link, ms = start("connected, static"); startup.append(ms)
    settings(link); link.call("activate", id=profile(link, "Static", details="Working")); link.close()

    link, ms = start("detection on"); startup.append(ms)
    settings(link, detection={"enabled": True})
    pid = profile(link, "Design", details="Designing")
    link.call("setApps", apps=[{"id": "figma", "profile": pid}, {"id": "vscode", "profile": pid}])
    link.call("activate", id=pid); link.close()

    link, ms = start("variables that tick"); startup.append(ms)
    settings(link); link.call("activate", id=profile(link, "Clock", details="It is {time}")); link.close()

    link, ms = start("rotation each minute"); startup.append(ms)
    settings(link)
    ids = [profile(link, n, details=n * 2) for n in "ABC"]
    link.call("setRules", rules=[{"id": "r", "name": "R", "enabled": True, "conditions": [], "action": {"type": "rotate", "profiles": ids, "minutes": 1, "order": "sequential"}}])
    link.close()

    link, ms = start("2000 profiles"); startup.append(ms)
    settings(link)
    lib = {"version": 1, "profiles": [{"id": str(i), "name": f"Profile {i}", "subject": "Testing " * 4, "activity": {"details": "Working on something " * 4, "state": "In a project " * 4}} for i in range(2000)]}
    link.call("import", library=lib, replace=True); link.close()

    link, ms = start("interface connected"); startup.append(ms)
    settings(link); links.append(link)

    time.sleep(settle)
    result, _ = proctree.observe({n: [p.pid] for n, p in engines.items()}, watch)
    cold = {}
    for name in ("2000 profiles",):  # the same library read back at start
        d = tmp / "2000-profiles"
        subprocess.run([EXE, "--quit"], env=dict(os.environ, PRESENCE_STUDIO_DIR=str(d)), check=True)
        t = time.perf_counter()
        p = subprocess.Popen([EXE, "--background"], env=dict(os.environ, PRESENCE_STUDIO_DIR=str(d), PRESENCE_STUDIO_DISCORD="none"))
        engines["2000 profiles, restarted"] = p
        l = Link(d); l.call("recentApps"); cold[name] = round((time.perf_counter() - t) * 1000); l.close()
        time.sleep(4)
        r, _ = proctree.observe({"2000 profiles, restarted": [p.pid]}, 8)
        result.update(r)
finally:
    for l in links: l.close()
    for p in [*engines.values(), *mocks]:
        p.kill(); p.wait()
    shutil.rmtree(tmp, ignore_errors=True)

out = dict(exe_bytes=EXE.stat().st_size, startup_ms=[round(x, 1) for x in startup], startup_large_library_ms=cold, states=result)
(pathlib.Path(os.environ.get("PS_RESULTS", ROOT / "bench/results")) / "engine.json").write_text(json.dumps(out, indent=1))
print(f"exe {EXE.stat().st_size / 1024:.0f} KB, start to first answer: median {statistics.median(startup):.0f} ms, max {max(startup):.0f} ms; 2000 profiles: {cold}")
cols = ["threads", "handles", "ws_mb", "ws_peak_mb", "private_ws_mb", "private_mb", "private_growth_mb", "cpu_core_pct", "cpu_seconds", "switches_per_s", "written_kb"]
print("| state | " + " | ".join(cols) + " |\n" + "|---" * (len(cols) + 1) + "|")
for n, r in result.items():
    print(f"| {n} | " + " | ".join(str(r[c]) for c in cols) + " |")
