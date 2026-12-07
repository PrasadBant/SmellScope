"""Application restart: persisted history is listed again, a run's own dataset is rebuilt from its recorded
fingerprint, and a run whose upload is missing or altered is refused rather than repaired against another dataset."""
from __future__ import annotations

import time

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from smellscope.server.dependencies import audit_job_manager, dataset_registry, remediation_session_manager
from smellscope.server.main import app

client = TestClient(app)


_REG = ("_datasets", "_metadata", "_raw_files")
_SESSION = ("_views", "_changelogs", "_previews", "_rebenchmarks", "_exports", "_reaudits", "_test_fp", "_rsm_records", "_comparisons")


@pytest.fixture()
def data_dir(tmp_path, monkeypatch):
    """Isolated upload dir; the shared in-process singletons are restored afterwards so other tests keep their samples."""
    monkeypatch.setenv("SMELLSCOPE_DATA_DIR", str(tmp_path / "data"))
    saved = {a: dict(getattr(dataset_registry, a)) for a in _REG}
    saved_jobs = dict(audit_job_manager._jobs)
    saved_sess = {a: dict(getattr(remediation_session_manager, a)) for a in _SESSION}
    yield tmp_path / "data"
    for a, v in saved.items():
        getattr(dataset_registry, a).clear(); getattr(dataset_registry, a).update(v)
    audit_job_manager._jobs.clear(); audit_job_manager._jobs.update(saved_jobs)
    for a, v in saved_sess.items():
        getattr(remediation_session_manager, a).clear(); getattr(remediation_session_manager, a).update(v)


def _audited(tmp_path, seed):
    rng = np.random.default_rng(seed)
    n = 300
    df = pd.DataFrame({
        "Destination Port": rng.integers(1, 60000, 2 * n), "Flow Duration": rng.random(2 * n) * 1e5,
        "Total Fwd Packets": rng.integers(1, 500, 2 * n), "Flow Bytes/s": rng.random(2 * n) * 1e4,
        "Label": ["BENIGN"] * n + ["DDoS"] * n})
    df = pd.concat([df, df.sample(20, random_state=seed)], ignore_index=True)   # duplicates, so a repair exists
    path = tmp_path / f"restart_{seed}.csv"
    df.to_csv(path, index=False)
    with open(path, "rb") as fh:
        ds = client.post("/api/v1/datasets/upload", files={"file": (path.name, fh)}).json()["dataset_id"]
    assert client.post(f"/api/v1/datasets/{ds}/validate", json={"label_col": "Label", "benign_label": "BENIGN"}).status_code == 200
    run = client.post("/api/v1/audits", json={"dataset_id": ds, "seed": seed}).json()["run_id"]
    for _ in range(240):
        if client.get(f"/api/v1/audits/{run}").json()["status"] in ("COMPLETED", "FAILED"):
            break
        time.sleep(0.5)
    return ds, run


def _restart():
    """Drop everything a process restart would drop; disk is untouched."""
    with audit_job_manager._lock:
        audit_job_manager._jobs.clear()
    for attr in ("_datasets", "_metadata", "_raw_files"):
        getattr(dataset_registry, attr).clear()
    for attr in ("_views", "_changelogs", "_previews", "_rebenchmarks", "_exports", "_reaudits", "_test_fp", "_rsm_records", "_comparisons"):
        getattr(remediation_session_manager, attr).clear()


def test_history_and_findings_survive_a_restart_and_the_run_can_be_repaired_again(tmp_path, data_dir):
    ds, run = _audited(tmp_path, 4101)
    before = client.get(f"/api/v1/audits/{run}/results").json()
    _restart()

    listed = {a["run_id"]: a for a in client.get("/api/v1/audits").json()}
    assert run in listed and listed[run]["status"] == "COMPLETED"
    assert listed[run]["dataset_id"] == ds, "the run remembers which registered dataset it audited"
    assert client.get(f"/api/v1/audits/{run}/results").json()["split"]["split_hash"] == before["split"]["split_hash"]

    # Repair workflow needs the dataset: it is rebuilt from the original upload and must reproduce the same split.
    views = client.get(f"/api/v1/audits/{run}/views")
    assert views.status_code == 200, views.text
    recs = client.get(f"/api/v1/audits/{run}/recommendations").json()["recommendations"]
    assert any(r["id"] == "rec_dq_duplicate_rows" for r in recs)


def test_an_altered_upload_is_refused_not_replaced_by_another_dataset(tmp_path, data_dir):
    ds, run = _audited(tmp_path, 4102)
    other_ds, _ = _audited(tmp_path, 4103)           # a second, different dataset exists in the registry
    _restart()
    upload = next((data_dir / "uploads").glob(f"{ds}_*"))
    upload.write_bytes(upload.read_bytes() + b"\n1,1,1,1,BENIGN\n")      # the file no longer matches its fingerprint
    resp = client.get(f"/api/v1/audits/{run}/views")
    assert resp.status_code >= 400
    assert "not available" in resp.text
    assert client.get(f"/api/v1/audits/{run}/results").status_code == 200, "findings stay readable"
    assert other_ds != ds
