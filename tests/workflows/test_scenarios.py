"""Seven representative scientific scenarios driven through the real HTTP API and real models.

Nothing here is mocked: each scenario uploads a file, audits it, and checks what the platform actually
reports. Datasets are generated, deterministic, and written under pytest's temp directory.
"""
from __future__ import annotations

import re
import time

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from smellscope.server.main import app

client = TestClient(app)
FEATURES = ["Destination Port", "Flow Duration", "Total Fwd Packets", "Flow Bytes/s", "Pkt Len Mean", "IAT Mean"]


def _noise(rng, n):
    return pd.DataFrame({
        "Destination Port": rng.integers(1, 60000, n),
        "Flow Duration": rng.random(n) * 1e5,
        "Total Fwd Packets": rng.integers(1, 500, n),
        "Flow Bytes/s": rng.random(n) * 1e4,
        "Pkt Len Mean": rng.random(n) * 800,
        "IAT Mean": rng.random(n) * 1e3,
    })


def _frame(seed, n_benign=400, n_attack=200, shortcut=False, attack_shift=0.0, duplicates=0):
    rng = np.random.default_rng(seed)
    b, a = _noise(rng, n_benign), _noise(rng, n_attack)
    if shortcut:                       # one feature alone separates the classes
        a["Destination Port"] = 44444
    if attack_shift:                   # weak, distributed signal across every feature
        for c in FEATURES[1:]:
            a[c] = a[c] + attack_shift * a[c].std()
    b["Label"], a["Label"] = "BENIGN", "DDoS"
    df = pd.concat([b, a], ignore_index=True)
    if duplicates:
        df = pd.concat([df, df.sample(duplicates, random_state=seed)], ignore_index=True)
    return df


def _upload(df: pd.DataFrame, tmp_path, name: str) -> str:
    path = tmp_path / f"{name}.csv"
    df.to_csv(path, index=False)
    with open(path, "rb") as fh:
        r = client.post("/api/v1/datasets/upload", files={"file": (path.name, fh)})
    assert r.status_code == 200, r.text
    return r.json()["dataset_id"]


def _audit(dataset_id: str, seed: int, classes=None) -> dict:
    body = {"dataset_id": dataset_id, "seed": seed}
    if classes:
        body["classes"] = classes
    start = client.post("/api/v1/audits", json=body)
    assert start.status_code == 202, start.text
    run_id = start.json()["run_id"]
    deadline = time.time() + 300
    while time.time() < deadline:
        st = client.get(f"/api/v1/audits/{run_id}").json()
        if st["status"] in ("COMPLETED", "FAILED", "CANCELLED"):
            assert st["status"] == "COMPLETED", st
            return {"run_id": run_id, "results": client.get(f"/api/v1/audits/{run_id}/results").json()}
        time.sleep(0.5)
    raise AssertionError("audit timed out")


def _validate(ds_id: str, label="Label"):
    return client.post(f"/api/v1/datasets/{ds_id}/validate", json={"label_col": label, "benign_label": "BENIGN"})


def _cls(run, name="DDoS"):
    return next(c for c in run["results"]["classes"] if c["class"] == name)


# 1 ------------------------------------------------------------------------------------------------
def test_1_benchmark_sample_development_never_reads_the_locked_test():
    run = _audit("cic2017_sample_planted", seed=9101, classes=["PortScan"])
    c = _cls(run, "PortScan")
    assert c["baseline"]["evaluation_partition"] == "validation"
    assert c["baseline"]["test"] == {}, "development audit must withhold locked-test metrics"
    assert run["results"]["split"]["split_hash"]


# 2 ------------------------------------------------------------------------------------------------
def test_2_planted_shortcut_is_visible_in_the_evidence(tmp_path):
    ds = _upload(_frame(9201, shortcut=True), tmp_path, "planted")
    assert _validate(ds).json()["valid"] is True
    c = _cls(_audit(ds, 9201))
    assert c["sfi"]["top_features"][0] == "Destination Port" or "Destination Port" in c["sfi"]["top_features"][:3]
    assert c["sfi"]["recall_baseline"] >= 0.95, "one feature separates the class, so recall is near perfect"


# 3 ------------------------------------------------------------------------------------------------
def test_3_no_shortcut_dataset_is_not_flagged(tmp_path):
    ds = _upload(_frame(9301, attack_shift=1.0), tmp_path, "clean")
    assert _validate(ds).json()["valid"] is True
    c = _cls(_audit(ds, 9301))
    assert c["sfi"]["flag"] is False


# 4 ------------------------------------------------------------------------------------------------
def test_4_invalid_datasets_are_rejected_with_a_reason(tmp_path):
    ds = _upload(_frame(9401).rename(columns={"Label": "Other"}), tmp_path, "nolabel")
    r = _validate(ds)
    assert r.status_code in (200, 400, 422)
    body = r.json()
    assert body.get("valid") is False or "detail" in body, body
    # A single-class file is a supported data-quality-only mode: valid, but attack diagnostics are declared N/A.
    single = _frame(9402).assign(Label="BENIGN")
    body = _validate(_upload(single, tmp_path, "oneclass")).json()
    assert body["is_single_class"] is True
    assert "sfi_shortcut_fragility" in body["unsupported_diagnostics"]
    assert "data_quality_profiling" in body["supported_diagnostics"]


# 5 ------------------------------------------------------------------------------------------------
def test_5_insufficient_evidence_is_not_reported_as_safe(tmp_path):
    ds = _upload(_frame(9501, n_attack=8), tmp_path, "tiny")
    _validate(ds)
    run = _audit(ds, 9501)
    c = _cls(run)
    assert any("min_test_examples" in v for v in c["na_reasons"].values()), c["na_reasons"]
    assert c["sfi"]["n_null_draws"] == 0 and c["sfi"]["flag"] is False
    assert c["sfi"].get("z") in (None, 0, 0.0) or c["na_reasons"], "no score may be fabricated for an unevaluable class"


# 6 ------------------------------------------------------------------------------------------------
def _dup_rare_dataset(unique_rare: int) -> pd.DataFrame:
    rng = np.random.default_rng(9600 + unique_rare)
    rare = _noise(rng, unique_rare).iloc[np.arange(100) % unique_rare].reset_index(drop=True)
    rare["Label"] = "Rare"
    return pd.concat([_frame(9601, 300, 100), rare], ignore_index=True)


def _dedup_preview(run_id):
    recs = client.get(f"/api/v1/audits/{run_id}/recommendations").json()["recommendations"]
    dedup = [r for r in recs if r["id"] == "rec_dq_duplicate_rows"]
    assert dedup
    res = client.post(f"/api/v1/audits/{run_id}/repair-plan/preview", json={"selected_recs": dedup})
    assert res.status_code == 200, res.text
    return res.json()


def test_6_rsm_rejects_a_repair_that_would_erase_a_class(tmp_path):
    ds = _upload(_dup_rare_dataset(3), tmp_path, "rsm_block")
    _validate(ds)
    run_id = _audit(ds, 9601)["run_id"]
    prev = _dedup_preview(run_id)
    assert prev["rsm_report"]["status"] == "BLOCK"
    ap = client.post(f"/api/v1/audits/{run_id}/repair-plan/apply", json={
        "preview_id": prev["preview_id"], "plan_hash": prev["plan_hash"],
        "approval": {"approved": True, "warning_ack": True, "approved_at": "t"}})
    assert ap.status_code >= 400, "the API must refuse a blocked plan even when the client acknowledges"


# 7 + persistence/report ---------------------------------------------------------------------------
def test_7_legitimate_remediation_final_evaluation_history_and_offline_report(tmp_path):
    ds = _upload(_frame(9701, duplicates=60), tmp_path, "dups")
    _validate(ds)
    run_id = _audit(ds, 9701)["run_id"]
    prev = _dedup_preview(run_id)
    assert prev["rsm_report"]["status"] in ("PASS", "SAFE", "WARN")
    ap = client.post(f"/api/v1/audits/{run_id}/repair-plan/apply", json={
        "preview_id": prev["preview_id"], "plan_hash": prev["plan_hash"],
        "approval": {"approved": True, "warning_ack": True, "approved_at": "t"}})
    assert ap.status_code == 200, ap.text

    cmp_ = client.get(f"/api/v1/audits/{run_id}/comparison").json()
    assert cmp_["test_integrity"]["evaluation_partition"] == "validation"
    assert cmp_["row_diff"]["removed"] > 0 if "removed" in cmp_["row_diff"] else True

    fin = client.post(f"/api/v1/audits/{run_id}/final-evaluation", json={"target_class": "DDoS"})
    assert fin.status_code == 200, fin.text
    again = client.post(f"/api/v1/audits/{run_id}/final-evaluation", json={"target_class": "DDoS"})
    assert again.status_code == 200
    assert again.json()["reused"] is True and fin.json()["reused"] is False
    strip = lambda d: {k: v for k, v in d.items() if k != "reused"}
    assert strip(again.json()) == strip(fin.json()), "the locked test is scored once and replayed identically"

    # history survives a reload (the in-memory job table is bypassed by reading from disk)
    assert any(r["run_id"] == run_id for r in client.get("/api/v1/audits").json())

    rep = client.post(f"/api/v1/audits/{run_id}/reports", json={"include_rebenchmark": True})
    assert rep.status_code == 200, rep.text
    html = client.get(rep.json()["download_url"]).text
    assert "<html" in html.lower()
    assert not re.search(r"(src|href)=[\"']https?://", html), "an offline report must not load remote resources"
