"""Auditing classes concurrently is an execution detail: it must not change any scientific result, and a cancelled run
must not leave class workers computing."""
from __future__ import annotations

import hashlib
import json
import threading
import time

import numpy as np
import pandas as pd
import pytest

from smellscope.api import load_dataset
from smellscope.core.cancellation import OperationCancelled, cancel_scope
from smellscope.pipeline.orchestrator import _class_workers, run_audit


@pytest.fixture(scope="module")
def ds(tmp_path_factory):
    rng = np.random.default_rng(3)
    parts = []
    for i, name in enumerate(["BENIGN", "A", "B", "C"]):
        f = pd.DataFrame(rng.normal(size=(300, 8)), columns=[f"f{c}" for c in range(8)])
        if i:
            f[f"f{i}"] += 2.0
        f["Destination Port"] = rng.integers(1, 65535, len(f))
        f["Label"] = name
        parts.append(f)
    path = tmp_path_factory.mktemp("conc") / "d.csv"
    pd.concat(parts, ignore_index=True).to_csv(path, index=False)
    return load_dataset(path_or_sample_id=str(path), label_col="Label", benign_label="BENIGN")


def _digest(result) -> str:
    keep = [{k: c[k] for k in ("class", "n", "paper", "baseline", "sfi", "ggi")} for c in result["classes"]]
    return hashlib.sha256(json.dumps(keep, sort_keys=True, default=str).encode()).hexdigest()


def test_concurrent_and_serial_class_audits_give_identical_results_in_class_order(ds):
    serial = run_audit(ds=ds, cfg={"seed": 42, "execution": {"class_workers": 1}}, persist=False, run_id="serial")
    parallel = run_audit(ds=ds, cfg={"seed": 42, "execution": {"class_workers": 3}}, persist=False, run_id="parallel")
    assert [c["class"] for c in serial["classes"]] == [c["class"] for c in parallel["classes"]] == ["A", "B", "C"]
    assert _digest(serial) == _digest(parallel)
    logged = [l["details"].get("class") for l in parallel["audit_logs"] if l["stage"] == "CLASS_AUDIT"]
    assert logged == ["A", "B", "C"], "log entries follow the dataset's class order, not completion order"


def test_cancellation_stops_every_class_worker_before_the_run_returns(ds):
    event = threading.Event()
    started = []

    def progress(i, total, name):
        started.append(name)
        if len(started) == 2:
            event.set()   # cancel while at least one other class is still running

    with cancel_scope(event):
        with pytest.raises(OperationCancelled):
            run_audit(ds=ds, cfg={"seed": 42, "execution": {"class_workers": 3}}, progress_cb=progress, persist=False, run_id="cancelled")
    time.sleep(0.2)
    assert not [t for t in threading.enumerate() if t.name.startswith("smellscope-class")], "class workers must be joined"


def test_worker_setting_is_bounded():
    assert _class_workers({"execution": {"class_workers": 99}}, 4) == 4
    assert _class_workers({"execution": {"class_workers": 1}}, 4) == 1
    assert _class_workers({"execution": {"class_workers": "bogus"}}, 4) == 1
    assert 1 <= _class_workers({}, 10) <= 3
    assert _class_workers({}, 1) == 1
