"""Process-tree sampling for Windows, standard library only.

One NtQuerySystemInformation(SystemProcessInformation) call returns memory, CPU,
handles, threads and per-thread context switches for every process, so all numbers
in a sample describe the same instant and sampling does not perturb the target.
"""
import ctypes as C
import time
from ctypes import wintypes as W

ntdll = C.WinDLL("ntdll")
kernel32 = C.WinDLL("kernel32", use_last_error=True)


class UNICODE_STRING(C.Structure):
    _fields_ = [("Length", W.USHORT), ("MaximumLength", W.USHORT), ("Buffer", C.c_void_p)]


class THREAD(C.Structure):
    _fields_ = [("KernelTime", C.c_longlong), ("UserTime", C.c_longlong), ("CreateTime", C.c_longlong),
                ("WaitTime", W.ULONG), ("StartAddress", C.c_void_p), ("Pid", C.c_void_p), ("Tid", C.c_void_p),
                ("Priority", W.LONG), ("BasePriority", W.LONG), ("ContextSwitches", W.ULONG),
                ("State", W.ULONG), ("WaitReason", W.ULONG)]


class PROC(C.Structure):
    _fields_ = [("Next", W.ULONG), ("Threads", W.ULONG), ("WorkingSetPrivate", C.c_longlong),
                ("HardFaults", W.ULONG), ("ThreadsHigh", W.ULONG), ("Cycles", C.c_ulonglong),
                ("CreateTime", C.c_longlong), ("UserTime", C.c_longlong), ("KernelTime", C.c_longlong),
                ("Name", UNICODE_STRING), ("BasePriority", W.LONG), ("Pid", C.c_void_p), ("Parent", C.c_void_p),
                ("Handles", W.ULONG), ("Session", W.ULONG), ("Key", C.c_void_p),
                ("PeakVirtual", C.c_size_t), ("Virtual", C.c_size_t), ("PageFaults", W.ULONG),
                ("PeakWorkingSet", C.c_size_t), ("WorkingSet", C.c_size_t),
                ("q1", C.c_size_t), ("q2", C.c_size_t), ("q3", C.c_size_t), ("q4", C.c_size_t),
                ("Pagefile", C.c_size_t), ("PeakPagefile", C.c_size_t), ("PrivatePages", C.c_size_t),
                ("ReadOps", C.c_longlong), ("WriteOps", C.c_longlong), ("OtherOps", C.c_longlong),
                ("ReadBytes", C.c_longlong), ("WriteBytes", C.c_longlong), ("OtherBytes", C.c_longlong)]


_size = 4 << 20


def snapshot():
    """Return {pid: info} for every process."""
    global _size
    while True:
        buf = C.create_string_buffer(_size)
        need = W.ULONG()
        status = ntdll.NtQuerySystemInformation(5, buf, _size, C.byref(need)) & 0xFFFFFFFF
        if status == 0xC0000004:
            _size = need.value + (1 << 20)
            continue
        if status:
            raise OSError(f"NtQuerySystemInformation: {status:#x}")
        break
    out, base, off = {}, C.addressof(buf), 0
    while True:
        p = PROC.from_address(base + off)
        threads = (THREAD * p.Threads).from_address(base + off + C.sizeof(PROC))
        name = C.wstring_at(p.Name.Buffer, p.Name.Length // 2) if p.Name.Buffer else ""
        out[p.Pid or 0] = dict(
            name=name, parent=p.Parent or 0, created=p.CreateTime, ws=p.WorkingSet, peak_ws=p.PeakWorkingSet,
            private_ws=p.WorkingSetPrivate, private=p.PrivatePages, peak_private=p.PeakPagefile,
            cpu=(p.UserTime + p.KernelTime) / 1e7, cycles=p.Cycles, threads=p.Threads, handles=p.Handles,
            switches=sum(t.ContextSwitches for t in threads), write_bytes=p.WriteBytes, read_bytes=p.ReadBytes)
        if not p.Next:
            return out
        off += p.Next


def tree(snap, root):
    """pids of root and its descendants. Creation time guards against reused parent pids."""
    if root not in snap:
        return []
    pids, queue = [], [root]
    while queue:
        pid = queue.pop()
        pids.append(pid)
        queue += [c for c, i in snap.items()
                  if i["parent"] == pid and c not in pids and c != pid and i["created"] >= snap[pid]["created"]]
    return pids


SUMMED = ("ws", "private_ws", "private", "cpu", "cycles", "threads", "handles", "switches", "write_bytes", "read_bytes")


def totals(snap, roots):
    pids = {p for r in roots for p in tree(snap, r)}
    t = {k: sum(snap[p][k] for p in pids) for k in SUMMED}
    t["processes"] = len(pids)
    return t


def mhz():
    import winreg
    with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0") as k:
        return winreg.QueryValueEx(k, "~MHz")[0]


def observe(groups, seconds, interval=1.0):
    """Sample several {name: [root pid, ...]} groups together. Returns {name: summary}."""
    hz = mhz() * 1e6
    series = {g: [] for g in groups}
    start = time.perf_counter()
    while True:
        now = time.perf_counter() - start
        snap = snapshot()
        for g, roots in groups.items():
            t = totals(snap, roots)
            t["t"] = now
            series[g].append(t)
        if now >= seconds:
            break
        time.sleep(min(interval, max(0.0, seconds - now)))
    return {g: summarise(s, hz) for g, s in series.items()}, series


def summarise(s, hz):
    mb = lambda v: round(v / 1048576, 2)
    a, b = s[0], s[-1]
    dt = (b["t"] - a["t"]) or 1e-9
    steps = [100 * max(0, y["cycles"] - x["cycles"]) / hz / (y["t"] - x["t"]) for x, y in zip(s, s[1:])]
    avg = lambda k: sum(x[k] for x in s) / len(s)
    return dict(
        seconds=round(dt, 1), processes=b["processes"], threads=b["threads"], handles=b["handles"],
        ws_mb=mb(avg("ws")), ws_peak_mb=mb(max(x["ws"] for x in s)),
        private_ws_mb=mb(avg("private_ws")), private_ws_peak_mb=mb(max(x["private_ws"] for x in s)),
        private_mb=mb(avg("private")), private_peak_mb=mb(max(x["private"] for x in s)),
        private_growth_mb=mb(b["private"] - a["private"]),
        cpu_core_pct=round(100 * (b["cycles"] - a["cycles"]) / hz / dt, 4),
        cpu_core_peak_pct=round(max(steps or [0]), 4), cpu_seconds=round(b["cpu"] - a["cpu"], 3),
        switches_per_s=round((b["switches"] - a["switches"]) / dt, 2),
        written_kb=round((b["write_bytes"] - a["write_bytes"]) / 1024, 1))
