"""Compare idle cost of the candidate background architectures (see prototypes/)."""
import json, os, pathlib, subprocess, sys, tempfile, time
import proctree
ROOT = pathlib.Path(__file__).resolve().parent.parent
BIN = ROOT / "target/prototypes/release"
settle, watch, reps = (int(x) for x in (sys.argv[1:] + ["12", "20", "2"][len(sys.argv) - 1:]))
runs = []
for rep in range(reps):
    procs = {}
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        for name, exe, args in [("native", "proto-native", []), ("tauri, no window", "proto-tauri", ["--none"]),
                                ("tauri, hidden window", "proto-tauri", ["--hidden"]),
                                ("tauri, open window", "proto-tauri", ["--visible"])]:
            env = dict(os.environ, WEBVIEW2_USER_DATA_FOLDER=os.path.join(tmp, name.replace(" ", "").replace(",", "")))
            procs[name] = subprocess.Popen([BIN / f"{exe}.exe", *args], env=env)
        try:
            time.sleep(settle)
            result, _ = proctree.observe({n: [p.pid] for n, p in procs.items()}, watch)
            runs.append(result)
        finally:
            for p in procs.values():
                p.kill(); p.wait()
            time.sleep(1.5)
out = ROOT / "bench/results/architectures.json"
out.write_text(json.dumps(runs, indent=1))
cols = ["processes", "threads", "handles", "ws_mb", "private_ws_mb", "private_mb", "cpu_core_pct", "switches_per_s"]
print("| mode | " + " | ".join(cols) + " |\n" + "|---" * (len(cols) + 1) + "|")
for name in runs[0]:
    print(f"| {name} | " + " | ".join(" / ".join(str(r[name][c]) for r in runs) for c in cols) + " |")
