"""How busy the graphics card is with a set of processes, from Windows' own counters (the ones
Task Manager shows). Standard library only."""
import ctypes as C, re, time
from ctypes import wintypes as W

pdh = C.WinDLL("pdh")
DOUBLE = 0x200
MORE = 0x800007D2


class VALUE(C.Structure):
    _fields_ = [("status", W.DWORD), ("value", C.c_double)]


class ITEM(C.Structure):
    _fields_ = [("name", W.LPWSTR), ("v", VALUE)]


def busy(pids, seconds=6):
    """Percent of the busiest engine used by `pids`: average and highest of one-second samples."""
    query, counter = C.c_void_p(), C.c_void_p()
    if pdh.PdhOpenQueryW(None, None, C.byref(query)):
        return None
    # A wildcard is expanded when it is added, so the processes have to exist by now.
    if pdh.PdhAddEnglishCounterW(query, r"\GPU Engine(*)\Utilization Percentage", None, C.byref(counter)):
        return None
    pdh.PdhCollectQueryData(query)
    samples = []
    for _ in range(seconds):
        time.sleep(1)
        pdh.PdhCollectQueryData(query)
        size, count = W.DWORD(), W.DWORD()
        if pdh.PdhGetFormattedCounterArrayW(counter, DOUBLE, C.byref(size), C.byref(count), None) & 0xFFFFFFFF != MORE:
            continue
        buf = C.create_string_buffer(size.value)
        if pdh.PdhGetFormattedCounterArrayW(counter, DOUBLE, C.byref(size), C.byref(count), buf):
            continue
        engines = {}
        for item in C.cast(buf, C.POINTER(ITEM))[: count.value]:
            m = re.match(r"pid_(\d+)_(.+)", item.name)
            if m and int(m[1]) in pids and not item.v.status & 0x80000000:
                engines[m[2]] = engines.get(m[2], 0) + item.v.value
        samples.append(max(engines.values(), default=0))
    pdh.PdhCloseQuery(query)
    return dict(gpu_pct=round(sum(samples) / len(samples), 2), gpu_peak_pct=round(max(samples), 2)) if samples else None
