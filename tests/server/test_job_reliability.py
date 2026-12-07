"""Audit job reliability: full config + provenance hash, duplicate starts, cancellation, bounded concurrency."""
from __future__ import annotations

import threading
import time

import pytest
from fastapi.testclient import TestClient

from smellscope.pipeline.config import build_run_config
from smellscope.server.dependencies import AuditJobManager, audit_job_manager, dataset_registry
from smellscope.server.main import app

client = TestClient(app)


def _wait(run_id, terminal=("COMPLETED", "FAILED", "CANCELLED"), timeout=180):
    deadline = time.time() + timeout
    while time.time() < deadline:
        body = client.get(f"/api/v1/audits/{run_id}").json()
        if body["status"] in terminal:
            return body
        time.sleep(0.5)
    raise AssertionError(f"audit {run_id} did not reach {terminal} within {timeout}s")


def test_build_run_config_applies_overrides_and_rehashes():
    base = build_run_config()
    over = build_run_config({"seed": 7, "sampling": {"max_rows_per_class": 123, "seed": 7}})
    assert base["methodology"]["version"] == over["methodology"]["version"]
    assert over["diagnostics"]["partition_policy"] == "development"
    assert over["seed"] == 7 and over["sampling"]["max_rows_per_class"] == 123
    assert base["config_hash"] and over["config_hash"] and base["config_hash"] != over["config_hash"]
    assert build_run_config()["config_hash"] == base["config_hash"]  # deterministic


def test_api_audit_runs_with_full_config_and_records_provenance():
    r = client.post("/api/v1/audits", json={"dataset_id": "cic2017_sample_planted", "classes": ["PortScan"]})
    assert r.status_code == 202
    status = _wait(r.json()["run_id"])
    assert status["status"] == "COMPLETED", status
    result = client.get(f"/api/v1/audits/{r.json()['run_id']}/results").json()
    assert result["config_hash"] not in ("unknown", "", None)
    meta = result["classes"][0]["meta"]
    assert meta["methodology_version"] == build_run_config()["methodology"]["version"]
    assert meta["partition_policy"] == "development"


def test_identical_running_audit_is_reused_not_duplicated():
    body = {"dataset_id": "smellscope_nids_synthetic_test", "classes": ["Bot", "Infiltration"]}
    first = client.post("/api/v1/audits", json=body).json()["run_id"]
    second = client.post("/api/v1/audits", json=body).json()["run_id"]
    assert first == second
    client.post(f"/api/v1/audits/{first}/cancel")
    _wait(first, terminal=("CANCELLED", "COMPLETED", "FAILED"))


def test_cancel_stops_a_running_audit_and_leaves_no_result():
    r = client.post("/api/v1/audits", json={"dataset_id": "smellscope_nids_synthetic_test"})
    run_id = r.json()["run_id"]
    c = client.post(f"/api/v1/audits/{run_id}/cancel")
    assert c.status_code == 200
    final = _wait(run_id)
    assert final["status"] == "CANCELLED"
    assert audit_job_manager.get_job(run_id).result is None


def test_cancel_unknown_and_finished_runs():
    assert client.post("/api/v1/audits/run_does_not_exist/cancel").status_code == 404
    r = client.post("/api/v1/audits", json={"dataset_id": "cic2017_sample_planted", "classes": ["DDoS"], "seed": 11})
    run_id = r.json()["run_id"]
    assert _wait(run_id)["status"] == "COMPLETED"
    assert client.post(f"/api/v1/audits/{run_id}/cancel").status_code == 409


def test_concurrency_is_bounded(monkeypatch):
    monkeypatch.setenv("SMELLSCOPE_MAX_CONCURRENT_AUDITS", "1")
    mgr = AuditJobManager(dataset_registry)
    release = threading.Event()
    started = []

    def slow(job, ds, classes, cfg):
        job.status = "RUNNING"
        started.append(job.run_id)
        release.wait(10)
        job.status = "COMPLETED"

    monkeypatch.setattr(mgr, "_execute_audit", slow)
    a = mgr.start_job("cic2017_sample_planted", classes=["DDoS"], cfg={"seed": 1})
    b = mgr.start_job("cic2017_sample_planted", classes=["PortScan"], cfg={"seed": 2})
    time.sleep(0.5)
    assert mgr.get_job(a).status == "RUNNING"
    assert mgr.get_job(b).status == "QUEUED"
    assert started == [a]
    release.set()
    deadline = time.time() + 10
    while time.time() < deadline and mgr.get_job(b).status != "COMPLETED":
        time.sleep(0.1)
    assert mgr.get_job(b).status == "COMPLETED"


def test_cancelling_a_queued_job_never_runs_it(monkeypatch):
    monkeypatch.setenv("SMELLSCOPE_MAX_CONCURRENT_AUDITS", "1")
    mgr = AuditJobManager(dataset_registry)
    release = threading.Event()
    ran = []

    def slow(job, ds, classes, cfg):
        job.status = "RUNNING"
        ran.append(job.run_id)
        release.wait(10)
        job.status = "COMPLETED"

    monkeypatch.setattr(mgr, "_execute_audit", slow)
    a = mgr.start_job("cic2017_sample_planted", classes=["DDoS"], cfg={"seed": 1})
    b = mgr.start_job("cic2017_sample_planted", classes=["PortScan"], cfg={"seed": 2})
    time.sleep(0.3)
    assert mgr.cancel_job(b) == "CANCELLED"
    release.set()
    time.sleep(0.5)
    assert ran == [a]
    assert mgr.get_job(b).status == "CANCELLED"
