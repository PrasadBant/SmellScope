"""Stage-by-stage benchmark of a real SmellScope server (isolated storage, synthetic seeded data).

Usage:  python scripts/benchmark_stages.py --sizes 5000:3,50000:2,200000:1 --out bench.json

Everything is measured through the HTTP API of a freshly started uvicorn process whose runs, uploads and
final-evaluation records live in a temporary directory, so no real research data or locked-test result is touched.
The final evaluation here scores only the generated dataset's own locked partition and is never used for tuning.
Process-tree memory and CPU are sampled every 200 ms (child worker processes included). While an audit runs, GET
/health is requested every 100 ms to measure API responsiveness under load.
"""
from __future__ import annotations

import argparse
import json
import os
import platform
import statistics
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from pathlib import Path

import numpy as np
import pandas as pd
import psutil

ROOT = Path(__file__).resolve().parent.parent
PORT = 8793
BASE = f"http://127.0.0.1:{PORT}/api/v1"


def make_dataset(n: int, seed: int = 0) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    n_benign, n_ddos = int(n * 0.70), int(n * 0.15)
    n_scan = n - n_benign - n_ddos
    feats = rng.normal(size=(n, 20))
    df = pd.DataFrame(feats, columns=[f"f{i}" for i in range(20)])
    labels = np.array(["BENIGN"] * n_benign + ["DDoS"] * n_ddos + ["PortScan"] * n_scan)
    df.loc[n_benign:n_benign + n_ddos - 1, "f0"] += 2.5     # DDoS shifted on one feature
    df.loc[n_benign + n_ddos:, ["f1", "f2"]] += 1.0           # PortScan shifted on two
    df["Destination Port"] = rng.integers(1, 65535, n)
    df["Label"] = labels
    dup = df.sample(max(1, n // 50), random_state=seed)       # 2% duplicates so a deduplication repair exists
    return pd.concat([df, dup], ignore_index=True)


def call(method: str, path: str, body=None, raw=False, timeout=900):
    data = json.dumps(body).encode() if body is not None else None
    url = f"http://127.0.0.1:{PORT}{path}" if path.startswith("/api/") else BASE + path
    req = urllib.request.Request(url, data=data, method=method,
                                 headers={"Content-Type": "application/json"})
    t0 = time.perf_counter()
    with urllib.request.urlopen(req, timeout=timeout) as r:
        payload = r.read()
    dt = time.perf_counter() - t0
    return (payload if raw else json.loads(payload)), dt


def upload(path: Path):
    import uuid
    boundary = uuid.uuid4().hex
    body = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{path.name}\"\r\n"
            "Content-Type: application/octet-stream\r\n\r\n").encode() + path.read_bytes() + f"\r\n--{boundary}--\r\n".encode()
    req = urllib.request.Request(f"{BASE}/datasets/upload", data=body, method="POST",
                                 headers={"Content-Type": f"multipart/form-data; boundary={boundary}"})
    t0 = time.perf_counter()
    with urllib.request.urlopen(req, timeout=900) as r:
        out = json.loads(r.read())
    return out, time.perf_counter() - t0


class Sampler(threading.Thread):
    """Samples the server process tree's RSS and CPU and, optionally, /health latency."""

    def __init__(self, proc: psutil.Process, probe_health: bool = False):
        super().__init__(daemon=True)
        self.proc, self.probe, self.stop_evt = proc, probe_health, threading.Event()
        self.rss, self.cpu, self.lat = [], [], []

    def run(self):
        tree = lambda: [self.proc] + self.proc.children(recursive=True)
        for p in tree():
            try: p.cpu_percent(None)
            except psutil.Error: pass
        last_cpu = 0.0
        while not self.stop_evt.is_set():
            t0 = time.perf_counter()
            if self.probe:
                try:
                    urllib.request.urlopen(f"{BASE}/health", timeout=30).read()
                    self.lat.append((time.perf_counter() - t0) * 1000)
                except Exception:
                    self.lat.append(float("inf"))
            if time.perf_counter() - last_cpu >= 0.2:
                rss = cpu = 0.0
                for p in tree():
                    try:
                        rss += p.memory_info().rss
                        cpu += p.cpu_percent(None)
                    except psutil.Error:
                        pass
                self.rss.append(rss); self.cpu.append(cpu); last_cpu = time.perf_counter()
            time.sleep(0.1 if self.probe else 0.05)

    def finish(self):
        self.stop_evt.set(); self.join()
        lat = sorted(x for x in self.lat if x != float("inf"))
        return {
            "peak_rss_mb": round(max(self.rss or [0]) / 2**20, 1),
            "cpu_mean_pct_of_machine": round(statistics.mean(self.cpu or [0]) / psutil.cpu_count(), 1),
            "cpu_peak_pct_of_machine": round(max(self.cpu or [0]) / psutil.cpu_count(), 1),
            "health_ms_p50": round(statistics.median(lat), 1) if lat else None,
            "health_ms_p95": round(lat[int(0.95 * (len(lat) - 1))], 1) if lat else None,
            "health_ms_max": round(lat[-1], 1) if lat else None,
            "health_probes": len(self.lat), "health_failures": sum(1 for x in self.lat if x == float("inf")),
        }


def start_server(home: Path, data: Path):
    env = {**os.environ, "SMELLSCOPE_HOME": str(home), "SMELLSCOPE_DATA_DIR": str(data), "LOKY_MAX_CPU_COUNT": "4", "PYTHONPATH": str(ROOT)}
    t0 = time.perf_counter()
    p = subprocess.Popen([sys.executable, "-m", "uvicorn", "smellscope.server.main:app", "--host", "127.0.0.1", "--port", str(PORT)],
                         cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    while True:
        try:
            urllib.request.urlopen(f"{BASE}/health", timeout=1).read(); break
        except Exception:
            time.sleep(0.05)
    return p, time.perf_counter() - t0


def wait_audit(run_id: str):
    while True:
        st, _ = call("GET", f"/audits/{run_id}")
        if st["status"] in ("COMPLETED", "FAILED", "CANCELLED"):
            assert st["status"] == "COMPLETED", st
            return st
        time.sleep(0.25)


def one_rep(n: int, csv: Path, pq: Path, rep: int, proc: psutil.Process) -> dict:
    r = {"rep": rep + 1, "cold": rep == 0}
    out, r["upload_csv_s"] = upload(csv); ds = out["dataset_id"]
    _, r["upload_parquet_s"] = upload(pq)
    _, r["validate_s"] = call("POST", f"/datasets/{ds}/validate", {"label_col": "Label", "benign_label": "BENIGN"})
    _, r["profile_s"] = call("GET", f"/datasets/{ds}/profile")
    sampler = Sampler(proc, probe_health=True); sampler.start()
    t0 = time.perf_counter()
    run_id = call("POST", "/audits", {"dataset_id": ds, "seed": 42 + rep})[0]["run_id"]
    wait_audit(run_id)
    r["audit_s"] = time.perf_counter() - t0
    r["audit_resources"] = sampler.finish()
    res, r["results_fetch_s"] = call("GET", f"/audits/{run_id}/results")
    r["rows_analysed"] = res["dataset"]["n_rows_loaded"]
    recs, r["recommendations_s"] = call("GET", f"/audits/{run_id}/recommendations")
    dup = [x for x in recs["recommendations"] if x["id"] == "rec_dq_duplicate_rows"]
    sampler = Sampler(proc); sampler.start()
    prev, r["preview_s"] = call("POST", f"/audits/{run_id}/repair-plan/preview", {"selected_recs": dup})
    app, r["apply_s"] = call("POST", f"/audits/{run_id}/repair-plan/apply", {"preview_id": prev["preview_id"], "plan_hash": prev["plan_hash"],
                                                                         "approval": {"approved": True, "warning_ack": True, "approved_at": "bench"}})
    _, r["comparison_s"] = call("GET", f"/audits/{run_id}/comparison")
    r["remediation_compare_resources"] = sampler.finish()
    sampler = Sampler(proc); sampler.start()
    fin, r["final_eval_s"] = call("POST", f"/audits/{run_id}/final-evaluation", {"target_class": "DDoS"})
    r["final_eval_resources"] = sampler.finish()
    _, r["final_eval_replay_s"] = call("POST", f"/audits/{run_id}/final-evaluation", {"target_class": "DDoS"})
    rep_out, r["report_s"] = call("POST", f"/audits/{run_id}/reports", {"include_rebenchmark": True})
    html, r["report_download_s"] = call("GET", rep_out["download_url"], raw=True)
    r["report_bytes"] = len(html)
    _, r["history_s"] = call("GET", "/audits")
    r["health_idle_ms"] = round(call("GET", "/health")[1] * 1000, 1)
    return r


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--sizes", default="5000:3,50000:2")
    ap.add_argument("--out", default="benchmark_stages.json")
    args = ap.parse_args()
    meta = {"platform": platform.platform(), "python": sys.version.split()[0], "logical_cpus": psutil.cpu_count(),
            "ram_gb": round(psutil.virtual_memory().total / 2**30, 1), "pandas": pd.__version__, "numpy": np.__version__}
    import sklearn, fastapi
    meta.update(sklearn=sklearn.__version__, fastapi=fastapi.__version__)
    results = {"environment": meta, "sizes": {}}
    for spec in args.sizes.split(","):
        n, reps = (int(x) for x in spec.split(":"))
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp); (tmp / "home").mkdir(); (tmp / "data").mkdir()
            df = make_dataset(n)
            csv, pq = tmp / f"synth_{n}.csv", tmp / f"synth_{n}.parquet"
            df.to_csv(csv, index=False); df.to_parquet(pq)
            server, startup = start_server(tmp / "home", tmp / "data")
            try:
                proc = psutil.Process(server.pid)
                runs = [one_rep(n, csv, pq, i, proc) for i in range(reps)]
            finally:
                server.terminate(); server.wait(30)
        results["sizes"][str(n)] = {"file_rows": len(df), "csv_mb": round(csv.stat().st_size / 2**20, 1) if csv.exists() else None,
                                    "startup_s": round(startup, 2), "reps": runs}
        print(f"size {n}: done ({reps} reps)", flush=True)
    Path(args.out).write_text(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
