"""Minimal client for the engine's local protocol (Windows), for benchmarks."""
import json, pathlib, time


class Link:
    def __init__(self, directory, patience=10):
        end = time.perf_counter() + patience
        while True:
            try:
                name = (pathlib.Path(directory) / "endpoint").read_text(encoding="utf8")
                self.f = open(name, "r+b", buffering=0)
                break
            except OSError:
                if time.perf_counter() > end:
                    raise
                time.sleep(0.002)
        self.n, self.rest = 0, b""
        self._send({"protocol": 1, "role": "interface", "name": "Benchmark"})

    def _send(self, value):
        self.f.write(json.dumps(value).encode() + b"\n")

    def line(self):
        while b"\n" not in self.rest:
            chunk = self.f.read(65536)
            if not chunk:
                raise EOFError
            self.rest += chunk
        line, self.rest = self.rest.split(b"\n", 1)
        return json.loads(line)

    def call(self, method, **params):
        self.n += 1
        self._send({"id": self.n, "method": method, "params": params or None})
        while True:
            v = self.line()
            if v.get("id") == self.n:
                if "error" in v:
                    raise RuntimeError(v["error"])
                return v["ok"]

    def close(self):
        self.f.close()
