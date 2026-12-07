"""Cancellation must change what runs and what is published, not only the displayed status."""
from __future__ import annotations

import os
import threading
import time
from pathlib import Path

import pytest

import smellscope.server.dependencies as deps
from smellscope.core.cancellation import OperationCancelled, cancel_scope, check_cancelled
from smellscope.server.dependencies import AuditJobManager, dataset_registry

DATASET = "cic2017_sample_planted"


def _runs_dir() -> Path:
    return Path(os.environ["SMELLSCOPE_HOME"])


def _wait(mgr, run_id, states, timeout=30.0):
    end = time.time() + timeout
    while time.time() < end:
        job = mgr.get_job(run_id)
        if job and job.status in states:
            return job
        time.sleep(0.02)
    raise AssertionError(f"{run_id} never reached {states}; now {mgr.get_job(run_id).status}")


def _fake_result(run_id):
    return {"run_id": run_id, "classes": [], "dataset": {"name": "fake"}, "runtime": {"total_seconds": 0.0}}


@pytest.fixture
def mgr():
    return AuditJobManager(dataset_registry)


def test_cancel_during_computation_stops_the_work(mgr, monkeypatch):
    """The diagnostic loop observes the event: work stops, it does not run to the end."""
    steps = {"done": 0}

    def fake_run_audit(ds, classes, cfg, progress_cb, run_id, split_override, persist):
        progress_cb(1, 1, "X")
        for _ in range(500):          # stands in for the Monte Carlo draws
            check_cancelled()
            steps["done"] += 1
            time.sleep(0.01)
        return _fake_result(run_id)

    monkeypatch.setattr(deps, "run_audit", fake_run_audit)
    run_id = mgr.start_job(DATASET)
    _wait(mgr, run_id, {"RUNNING"})
    time.sleep(0.1)
    assert mgr.cancel_job(run_id) in ("RUNNING", "CANCELLED")
    job = _wait(mgr, run_id, {"CANCELLED"})
    assert steps["done"] < 100, "computation kept running after cancellation"
    assert job.result is None
    assert not (_runs_dir() / run_id).exists(), "a cancelled run must leave nothing to restore"


def test_cancel_accepted_while_finishing_publishes_nothing(mgr, monkeypatch):
    """Cancel lands after the last diagnostic but before publication: the finished result is discarded."""
    def fake_run_audit(ds, classes, cfg, progress_cb, run_id, split_override, persist):
        progress_cb(1, 1, "X")
        mgr.cancel_job(run_id)        # accepted during the last class
        return _fake_result(run_id)    # ...which still returns a complete result

    monkeypatch.setattr(deps, "run_audit", fake_run_audit)
    run_id = mgr.start_job(DATASET)
    job = _wait(mgr, run_id, {"CANCELLED", "COMPLETED"})
    assert job.status == "CANCELLED" and job.result is None
    assert not (_runs_dir() / run_id).exists()
    # A fresh manager (application restart) must not find it either.
    assert AuditJobManager(dataset_registry).get_job(run_id) is None


def test_cancel_after_completion_does_not_revive_or_undo(mgr, monkeypatch):
    monkeypatch.setattr(deps, "run_audit", lambda ds, classes, cfg, progress_cb, run_id, split_override, persist: _fake_result(run_id))
    run_id = mgr.start_job(DATASET)
    job = _wait(mgr, run_id, {"COMPLETED"})
    assert mgr.cancel_job(run_id) == "COMPLETED" and mgr.cancel_job(run_id) == "COMPLETED"
    assert job.status == "COMPLETED" and job.result is not None
    restored = AuditJobManager(dataset_registry).get_job(run_id)
    assert restored is not None and restored.status == "COMPLETED"


def test_repeated_cancel_is_idempotent_and_retry_starts_a_fresh_run(mgr, monkeypatch):
    gate = threading.Event()

    def slow(ds, classes, cfg, progress_cb, run_id, split_override, persist):
        progress_cb(1, 1, "X")
        while not gate.is_set():
            check_cancelled()
            time.sleep(0.01)
        return _fake_result(run_id)

    monkeypatch.setattr(deps, "run_audit", slow)
    first = mgr.start_job(DATASET)
    _wait(mgr, first, {"RUNNING"})
    for _ in range(3):
        mgr.cancel_job(first)
    _wait(mgr, first, {"CANCELLED"})
    assert mgr.cancel_job(first) == "CANCELLED"
    gate.set()
    second = mgr.start_job(DATASET)
    assert second != first, "a retry after Cancel must not reuse the cancelled run"
    assert _wait(mgr, second, {"COMPLETED"}).status == "COMPLETED"
    assert mgr.get_job(first).status == "CANCELLED", "the new run must not overwrite the cancelled one"


def test_terminal_states_cannot_change(mgr):
    job = deps.AuditJob("run_x", DATASET)
    with mgr._lock:
        assert mgr._transition(job, "RUNNING") and mgr._transition(job, "CANCELLED")
        for to in ("RUNNING", "COMPLETED", "FAILED", "QUEUED"):
            assert not mgr._transition(job, to) and job.status == "CANCELLED"


def test_cancellation_is_not_swallowed_by_a_diagnostics_error_handler():
    """Diagnostics catch Exception to record 'not evaluated'; a cancellation must pass through them."""
    ev = threading.Event()
    ev.set()
    with cancel_scope(ev):
        with pytest.raises(OperationCancelled):
            try:
                check_cancelled()
            except Exception:  # noqa: BLE001 - mirrors the diagnostics' own handlers
                pytest.fail("cancellation was swallowed")


def test_real_audit_stops_promptly_and_publishes_nothing(mgr):
    """End to end on a real audit: cancel during the first class; the second class never runs."""
    run_id = mgr.start_job(DATASET, classes=["PortScan", "DDoS"])
    _wait(mgr, run_id, {"RUNNING"})
    time.sleep(0.5)
    started = time.time()
    mgr.cancel_job(run_id)
    job = _wait(mgr, run_id, {"CANCELLED", "COMPLETED"}, timeout=60)
    assert job.status == "CANCELLED", "cancel was accepted while running"
    assert time.time() - started < 20
    assert job.result is None and not (_runs_dir() / run_id).exists()


def test_interrupted_write_never_restores_as_a_completed_run(monkeypatch):
    from smellscope.pipeline import orchestrator

    real_replace = os.replace

    def failing(src, dst, *a, **k):
        if str(dst).endswith("results.json"):
            raise OSError("disk full")
        return real_replace(src, dst, *a, **k)

    monkeypatch.setattr(orchestrator.os, "replace", failing)
    with pytest.raises(OSError):
        orchestrator.persist_run("run_interrupted", {"run_id": "run_interrupted"}, {"split_hash": "h"})
    monkeypatch.undo()
    assert not (_runs_dir() / "run_interrupted" / "results.json").exists()
    assert AuditJobManager(dataset_registry).get_job("run_interrupted") is None
    assert not list((_runs_dir() / "run_interrupted").glob("*.tmp")), "failed writes must not leave temp files"
