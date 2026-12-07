"""Security regressions: uploaded data is untrusted; nothing in it may execute or escape its directory."""
from __future__ import annotations

import io
import random
import re
import time

import pytest
from fastapi.testclient import TestClient

from smellscope.server.main import app

client = TestClient(app)

XSS_LABEL = '<img src=x onerror="alert(1)">'
XSS_COLUMN = '<script>window.__pwned=1</script>'
XSS_COLUMN2 = '"><svg onload=alert(2)>'


def _csv(label=XSS_LABEL, col1=XSS_COLUMN, col2=XSS_COLUMN2) -> bytes:
    rnd = random.Random(3)
    rows = [f'Destination Port,"{col1.replace(chr(34), chr(34) * 2)}","{col2.replace(chr(34), chr(34) * 2)}",Label']
    for _ in range(300):
        rows.append(f"{rnd.randint(1, 60000)},{rnd.random() * 1e5:.3f},{rnd.randint(1, 400)},BENIGN")
    for _ in range(100):
        rows.append(f"{rnd.randint(1, 60000)},{rnd.random() * 1e5 + 2e5:.3f},{rnd.randint(1, 400)},\"{label.replace(chr(34), chr(34) * 2)}\"")
    return "\n".join(rows).encode()


def _upload(name: str, data: bytes):
    return client.post("/api/v1/datasets/upload", files={"file": (name, io.BytesIO(data), "text/csv")})


def _audit(dataset_id: str) -> str:
    run_id = client.post("/api/v1/audits", json={"dataset_id": dataset_id, "seed": 11}).json()["run_id"]
    for _ in range(240):
        st = client.get(f"/api/v1/audits/{run_id}").json()
        if st["status"] in ("COMPLETED", "FAILED"):
            assert st["status"] == "COMPLETED", st
            return run_id
        time.sleep(0.5)
    raise AssertionError("audit did not finish")


@pytest.fixture(scope="module")
def hostile_run():
    up = _upload("<b>evil</b>.csv", _csv())
    assert up.status_code in (200, 201), up.text
    ds = up.json()["dataset_id"]
    assert client.post(f"/api/v1/datasets/{ds}/validate", json={"label_col": "Label", "benign_label": "BENIGN"}).status_code == 200
    return ds, _audit(ds)


def test_report_never_contains_raw_markup_from_the_dataset(hostile_run):
    ds, run_id = hostile_run
    gen = client.post(f"/api/v1/audits/{run_id}/reports", json={"include_rebenchmark": False})
    assert gen.status_code == 200, gen.text
    html = client.get(gen.json()["download_url"]).text
    for raw in ("<img src=x", "<script>window.__pwned", "<svg onload", 'onerror="alert'):
        assert raw not in html, f"raw hostile markup reached the report: {raw}"
    assert "&lt;img src=x" in html
    # Escaped text may mention the payload; no live element may carry it.
    assert not re.search(r"<script[^>]*>[^<]*__pwned", html)
    assert not re.search(r"<[a-zA-Z][^>]*\son(error|load)\s*=", html)


def test_final_evaluation_report_section_is_escaped(hostile_run):
    _, run_id = hostile_run
    assert client.post(f"/api/v1/audits/{run_id}/final-evaluation", json={}).status_code == 200
    gen = client.post(f"/api/v1/audits/{run_id}/reports", json={"include_rebenchmark": True})
    html = client.get(gen.json()["download_url"]).text
    assert "<img src=x" not in html and "<script>window.__pwned" not in html


HOSTILE_NAMES = ["../../evil.csv", "..\\..\\evil.csv", "/etc/passwd.csv", "C:\\Windows\\x.csv", "a" * 300 + ".csv"]
@pytest.mark.parametrize("name", HOSTILE_NAMES)
def test_upload_filenames_cannot_escape_the_upload_directory(name):
    r = _upload(name, _csv("DDoS", "Flow Duration", "Total Fwd Packets"))
    assert r.status_code in (200, 201, 400, 422), r.text
    if r.status_code in (200, 201):
        stored = r.json().get("source_basename", "")
        assert "/" not in stored and "\\" not in stored and ".." not in stored.replace("...", "")


@pytest.mark.parametrize("name", ["x.exe", "x.csv.exe", "x.html", "x"])
def test_upload_rejects_other_file_types(name):
    assert _upload(name, b"a,b\n1,2\n").status_code in (400, 415, 422)


def test_empty_and_garbage_uploads_are_rejected_cleanly():
    assert _upload("empty.csv", b"").status_code == 400
    r = _upload("garbage.csv", bytes(range(256)) * 50)
    assert r.status_code < 500 or "Traceback" not in r.text
    bad = _upload("bad.parquet", b"PAR1 not really parquet")
    assert bad.status_code < 500, "a malformed parquet file must be rejected, not crash the server"
    assert "Traceback" not in bad.text


def test_oversized_upload_is_refused(monkeypatch):
    monkeypatch.setenv("SMELLSCOPE_MAX_UPLOAD_MB", "0.001")
    r = _upload("big.csv", b"a,b\n" + b"1,2\n" * 5000)
    assert r.status_code == 413


@pytest.mark.parametrize("bad", ["..", "%2e%2e", "..%2f..%2fetc", "run_x%2f..%2f..%2fy", "a%20b", "run_*"])
@pytest.mark.parametrize("suffix", ["", "/results", "/logs", "/split", "/recommendations"])
def test_run_ids_are_validated_before_touching_the_filesystem(bad, suffix):
    r = client.get(f"/api/v1/audits/{bad}{suffix}")
    assert r.status_code in (400, 404, 405, 422), (bad, suffix, r.status_code, r.text[:200])
    assert "Traceback" not in r.text and "results.json" not in r.text


def test_run_id_that_resolves_outside_the_runs_directory_is_never_loaded(tmp_path, monkeypatch):
    """A directory next to the runs directory that holds a results.json must not be readable via '..'."""
    import os
    from smellscope.api import load_cached_run
    from smellscope.core.errors import SmellScopeError
    home = tmp_path / "home"
    (tmp_path / "outside").mkdir()
    (tmp_path / "outside" / "results.json").write_text('{"secret": true}')
    home.mkdir()
    monkeypatch.setenv("SMELLSCOPE_HOME", str(home))
    with pytest.raises(SmellScopeError):
        load_cached_run("../outside")


def test_api_only_answers_loopback_host_names():
    """DNS-rebinding defence: a request whose Host header names another site is refused."""
    r = client.get("/api/v1/datasets", headers={"Host": "evil.example.com"})
    assert r.status_code == 400


def test_errors_do_not_leak_server_paths_or_tracebacks():
    r = client.post("/api/v1/audits", json={"dataset_id": "nope"})
    assert "Traceback" not in r.text and "Users" + chr(92) not in r.text and "/home/" not in r.text


# --- CORS and persistence (Section 06) -------------------------------------------------------------------------------

def test_cors_allows_only_local_origins():
    ok = client.get("/api/v1/health", headers={"Origin": "http://localhost:5173"})
    assert ok.headers.get("access-control-allow-origin") == "http://localhost:5173"
    evil = client.get("/api/v1/health", headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in evil.headers
    pre = client.options("/api/v1/audits", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"})
    assert "access-control-allow-origin" not in pre.headers


def test_interrupted_write_never_restores_as_a_finished_run(tmp_path, monkeypatch):
    """results.json is written last and atomically: a crash before it leaves no run, and a stray temp file is ignored."""
    import json
    from smellscope.pipeline import orchestrator
    from smellscope.server.dependencies import audit_job_manager
    monkeypatch.setenv("SMELLSCOPE_HOME", str(tmp_path))
    split = {"seed": 1, "split_hash": "h", "train_ids": [1], "val_ids": [2], "test_ids": [3]}
    real = orchestrator._atomic_write_json

    def crash_on_results(path, obj):
        if path.name == "results.json":
            raise OSError("simulated crash while writing results")
        return real(path, obj)

    monkeypatch.setattr(orchestrator, "_atomic_write_json", crash_on_results)
    with pytest.raises(OSError):
        orchestrator.persist_run("run_crash_test_1", {"run_id": "run_crash_test_1"}, split)
    monkeypatch.setattr(orchestrator, "_atomic_write_json", real)
    assert not (tmp_path / "run_crash_test_1" / "results.json").exists()
    assert audit_job_manager.get_job("run_crash_test_1") is None

    # a truncated results.json (legacy non-atomic write) is refused, not served as a run
    (tmp_path / "run_trunc_test_1").mkdir()
    (tmp_path / "run_trunc_test_1" / "results.json").write_text('{"run_id": "run_trunc', encoding="utf-8")
    assert audit_job_manager.get_job("run_trunc_test_1") is None
    assert all(a["run_id"] != "run_trunc_test_1" for a in client.get("/api/v1/audits").json())
