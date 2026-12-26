"""Memory a Tauri process keeps after its windows have been closed."""
import json, os, pathlib, subprocess, tempfile, time
import proctree
ROOT = pathlib.Path(__file__).resolve().parent.parent
exe = ROOT / "target/prototypes/release/proto-tauri.exe"
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
    procs = {n: subprocess.Popen([exe, "--cycle", str(n)], env=dict(os.environ, WEBVIEW2_USER_DATA_FOLDER=f"{tmp}/{n}")) for n in (1, 5, 10)}
    base = subprocess.Popen([exe, "--none"])
    time.sleep(32)
    res, _ = proctree.observe({"never opened": [base.pid], **{f"after {n} open/close": [p.pid] for n, p in procs.items()}}, 12)
    for p in [*procs.values(), base]:
        p.kill(); p.wait()
(ROOT / "bench/results/after_close.json").write_text(json.dumps(res, indent=1))
for k, v in res.items():
    print(k, {c: v[c] for c in ("processes", "threads", "handles", "ws_mb", "private_ws_mb", "private_mb", "switches_per_s")})
