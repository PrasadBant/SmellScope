"""Final locked-test evaluation protocol: leakage prevention, replay, interruption, new protocols, persistence."""
from __future__ import annotations

import time

import numpy as np
import pytest
from fastapi.testclient import TestClient

import smellscope.evaluation.final as final
from smellscope.evaluation.final import FinalEvaluationStore
from smellscope.server.dependencies import dataset_registry, remediation_session_manager
from smellscope.server.main import app

client = TestClient(app)


@pytest.fixture(autouse=True)
def isolated_store(tmp_path, monkeypatch):
    """Each test gets its own protocol store; no shared server state."""
    store = FinalEvaluationStore(tmp_path / "final_evals")
    monkeypatch.setattr(remediation_session_manager, "_final_store", store)
    return store


def _audit(seed: int, classes=("PortScan",), dataset="cic2017_sample_planted") -> str:
    r = client.post("/api/v1/audits", json={"dataset_id": dataset, "classes": list(classes), "seed": seed})
    assert r.status_code == 202, r.text
    run_id = r.json()["run_id"]
    for _ in range(240):
        st = client.get(f"/api/v1/audits/{run_id}").json()
        if st["status"] in ("COMPLETED", "FAILED", "CANCELLED"):
            assert st["status"] == "COMPLETED", st
            return run_id
        time.sleep(0.5)
    raise AssertionError("audit timed out")


@pytest.fixture(scope="module")
def run_id():
    return _audit(seed=3101)


def test_development_flow_never_reads_locked_test(run_id):
    """Audit baseline and the development comparison are measured on validation; test metrics are withheld."""
    res = client.get(f"/api/v1/audits/{run_id}/results").json()
    base = res["classes"][0]["baseline"]
    assert base["evaluation_partition"] == "validation"
    assert base["test"] == {}
    cmp_ = client.get(f"/api/v1/audits/{run_id}/improvement/comparison")
    if cmp_.status_code == 200:
        assert cmp_.json()["test_integrity"]["evaluation_partition"] == "validation"


def test_final_evaluation_is_recorded_and_complete(run_id):
    r = client.post(f"/api/v1/audits/{run_id}/final-evaluation", json={})
    assert r.status_code == 200, r.text
    rec = r.json()
    assert rec["status"] == "FINALIZED" and rec["reused"] is False
    assert rec["results"]["evaluation_partition"] == "test" and rec["results"]["same_test_ids"] is True
    spec = rec["spec"]
    for key in ("dataset_id", "dataset_sha256", "split_hash", "test_fingerprint", "audit_run_id", "audit_config_hash",
                "methodology_version", "original_view_hash", "model", "seed", "partition_sizes"):
        assert spec[key] not in (None, ""), key
    assert rec["created_at"] and rec["finished_at"] and rec["protocol_id"] == "P1"
    assert rec["prior_finalized_protocols"] == 0


def test_identical_request_is_idempotent_and_does_not_reexpose(run_id, monkeypatch):
    first = client.post(f"/api/v1/audits/{run_id}/final-evaluation", json={}).json()
    calls = []
    import smellscope.server.dependencies as deps
    real = deps.rebenchmark
    monkeypatch.setattr(deps, "rebenchmark", lambda *a, **k: calls.append(1) or real(*a, **k))
    again = client.post(f"/api/v1/audits/{run_id}/final-evaluation", json={}).json()
    assert again["reused"] is True and again["protocol_id"] == first["protocol_id"]
    assert again["results"] == first["results"]
    assert calls == [], "a finalized identical request must not read the locked test again"


def test_replication_proves_reproducibility_and_is_recorded(run_id):
    client.post(f"/api/v1/audits/{run_id}/final-evaluation", json={})
    rep = client.post(f"/api/v1/audits/{run_id}/final-evaluation", json={"replicate": True}).json()
    assert rep["replicated"] is True
    assert rep["replications"][-1]["reproduced"] is True and rep["replications"][-1]["max_abs_difference"] == 0.0


def test_changed_configuration_needs_an_explicit_new_protocol(run_id):
    client.post(f"/api/v1/audits/{run_id}/final-evaluation", json={})
    blocked = client.post(f"/api/v1/audits/{run_id}/final-evaluation", json={"target_class": "PortScan"})
    assert blocked.status_code == 409
    assert blocked.json()["detail"]["code"] == "E_PROTOCOL_FINALIZED"
    ok = client.post(f"/api/v1/audits/{run_id}/final-evaluation", json={"target_class": "PortScan", "new_protocol": True})
    assert ok.status_code == 200, ok.text
    body = ok.json()
    assert body["protocol_id"] == "P2" and body["prior_finalized_protocols"] == 1
    listing = client.get(f"/api/v1/audits/{run_id}/final-evaluation").json()
    assert listing["finalized_count"] == 2 and [p["protocol_id"] for p in listing["protocols"]] == ["P1", "P2"]


def test_records_persist_across_a_server_restart(run_id, isolated_store):
    first = client.post(f"/api/v1/audits/{run_id}/final-evaluation", json={}).json()
    reopened = FinalEvaluationStore(isolated_store.root)  # a new process would build a fresh store
    split_hash = first["scope"]
    assert [r["protocol_id"] for r in reopened.list(split_hash)] == ["P1"]
    assert reopened.list(split_hash)[0]["results"] == first["results"]


def test_interrupted_run_is_detected_and_resumed_under_the_same_protocol(run_id, isolated_store, monkeypatch):
    spec_resp = client.post(f"/api/v1/audits/{run_id}/final-evaluation", json={}).json()
    split_hash = spec_resp["scope"]
    rec = isolated_store.list(split_hash)[0]
    rec.update(status="RUNNING", boot_id="a-previous-process", results=None, finished_at=None)
    isolated_store.save(rec)
    assert isolated_store.list(split_hash)[0]["status"] == "INTERRUPTED"
    resumed = client.post(f"/api/v1/audits/{run_id}/final-evaluation", json={}).json()
    assert resumed["status"] == "FINALIZED" and resumed["protocol_id"] == "P1" and resumed["reused"] is False
    assert len(isolated_store.list(split_hash)) == 1, "resuming must not create a second protocol"


def test_failed_evaluation_is_recorded_and_publishes_no_results(run_id, isolated_store, monkeypatch):
    import smellscope.server.dependencies as deps
    monkeypatch.setattr(deps, "rebenchmark", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("boom")))
    with pytest.raises(RuntimeError):
        client.post(f"/api/v1/audits/{run_id}/final-evaluation", json={})
    recs = isolated_store.list(final_scope(run_id))
    assert recs[0]["status"] == "FAILED" and "boom" in recs[0]["error"] and not recs[0].get("results")


def final_scope(run_id):
    return client.get(f"/api/v1/audits/{run_id}/final-evaluation").json()["partition_scope"]


def _report_html(run_id: str) -> str:
    gen = client.post(f"/api/v1/audits/{run_id}/reports", json={"include_rebenchmark": True})
    assert gen.status_code == 200, gen.text
    dl = client.get(gen.json()["download_url"])
    assert dl.status_code == 200
    return dl.text


def test_report_says_final_evaluation_not_performed_until_it_is(run_id):
    html = _report_html(run_id)
    assert "Final Evaluation (locked test set)" in html and "Not performed" in html


def test_report_includes_every_protocol_and_escapes_record_text(run_id, isolated_store):
    first = client.post(f"/api/v1/audits/{run_id}/final-evaluation", json={}).json()
    client.post(f"/api/v1/audits/{run_id}/final-evaluation", json={"target_class": "PortScan", "new_protocol": True})
    rec = isolated_store.list(first["scope"])[0]
    rec["spec"]["dataset_id"] = "<script>alert(1)</script>"
    isolated_store.save(rec)
    html = _report_html(run_id)
    assert "Protocol P1" in html and "Protocol P2" in html
    assert "earlier protocol(s)" in html
    assert "<script>alert(1)</script>" not in html and "&lt;script&gt;" in html


def _upload_audit(seed_data: int) -> str:
    import random
    rnd = random.Random(seed_data)
    rows = ["Destination Port,Flow Duration,Total Fwd Packets,Label"]
    for i in range(300):
        rows.append(f"{rnd.randint(1, 60000)},{rnd.random() * 1e5:.3f},{rnd.randint(1, 400)},BENIGN")
    for i in range(100):
        rows.append(f"{rnd.randint(1, 60000)},{rnd.random() * 1e5 + 2e5:.3f},{rnd.randint(1, 400)},DDoS")
    up = client.post("/api/v1/datasets/upload", files={"file": (f"collide_{seed_data}.csv", "\n".join(rows).encode(), "text/csv")})
    assert up.status_code in (200, 201), up.text
    ds_id = up.json()["dataset_id"]
    assert client.post(f"/api/v1/datasets/{ds_id}/validate", json={"label_col": "Label", "benign_label": "BENIGN"}).status_code == 200
    return _audit(7001, classes=("DDoS",), dataset=ds_id)


def test_a_different_dataset_with_the_same_split_hash_is_a_separate_partition(isolated_store):
    """split_hash covers only row ids and seed, so equal-size datasets collide on it; protocols must not."""
    a, b = _upload_audit(1), _upload_audit(2)
    ra = client.get(f"/api/v1/audits/{a}/final-evaluation").json()
    rb = client.get(f"/api/v1/audits/{b}/final-evaluation").json()
    assert ra["split_hash"] == rb["split_hash"], "precondition: the two datasets share a split hash"
    assert ra["partition_scope"] != rb["partition_scope"]
    first = client.post(f"/api/v1/audits/{a}/final-evaluation", json={})
    assert first.status_code == 200, first.text
    other = client.post(f"/api/v1/audits/{b}/final-evaluation", json={})
    assert other.status_code == 200, other.text
    assert other.json()["protocol_id"] == "P1" and other.json()["prior_finalized_protocols"] == 0
