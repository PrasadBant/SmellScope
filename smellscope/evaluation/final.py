"""Final locked-test evaluation protocol.

Development work (audit diagnostics, baseline, recommendations, remediation previews, before/after
comparison) only ever reads the train and validation partitions. The locked test partition is read
here, and only here, so every exposure is recorded.

A *protocol* is one finalized experimental configuration evaluated against one locked test partition:

* Re-requesting the identical configuration returns the stored record (no new exposure).
  ``replicate=True`` recomputes it to prove reproducibility; the outcome is recorded.
* An interrupted or failed run is resumed under the same protocol (nothing was published).
* A *different* configuration on an already-finalized partition is refused unless the caller
  explicitly starts a new protocol. New protocols are allowed (research legitimately needs them) but
  the count of earlier finalized protocols is stored and shown, so repeated peeking cannot hide.
"""
from __future__ import annotations

import hashlib
import json
import os
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from smellscope.core.errors import SmellScopeError

E_PROTOCOL_FINALIZED = "E_PROTOCOL_FINALIZED"
E_FINAL_EVAL = "E_FINAL_EVAL"
SCHEMA_VERSION = 1

# Identifies this server process; a RUNNING record from another process is an interrupted run.
_BOOT_ID = uuid.uuid4().hex
_LOCKS: Dict[str, threading.Lock] = {}
_LOCKS_GUARD = threading.Lock()


class ProtocolFinalizedError(SmellScopeError):
    """A different configuration was requested on a partition that already has a finalized protocol."""

    def __init__(self, split_hash: str, finalized: List[Dict[str, Any]]):
        ids = ", ".join(r["protocol_id"] for r in finalized)
        super().__init__(
            code=E_PROTOCOL_FINALIZED,
            message=(
                f"This locked test partition was already used for final evaluation (protocol {ids}) "
                "with a different configuration. Evaluating a changed configuration is a new protocol: "
                "repeat the request with new_protocol=true to confirm. The earlier evaluations stay "
                "recorded and are reported alongside it."
            ),
            details={"split_hash": split_hash, "finalized_protocols": [r["protocol_id"] for r in finalized]},
        )


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _canonical(obj: Any) -> str:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), default=str)


def _lock_for(key: str) -> threading.Lock:
    with _LOCKS_GUARD:
        return _LOCKS.setdefault(key, threading.Lock())


def _default_root() -> Path:
    return Path(os.environ.get("SMELLSCOPE_HOME", "./runs")) / "_final_evaluations"


def partition_scope(split_hash: str, dataset_sha256: str = "", dataset_id: str = "") -> str:
    """Identity of one locked test partition: the split AND the data it was drawn from.

    ``split_hash`` covers only row ids and the seed, so two different datasets with the same row
    count and seed share it. Keying protocols by it alone would make an unrelated dataset look like
    its test partition had already been exposed.
    """
    basis = f"{split_hash}|{dataset_sha256 or dataset_id}"
    return hashlib.sha256(basis.encode("utf-8")).hexdigest()


def spec_scope(spec: Dict[str, Any]) -> str:
    return partition_scope(spec["split_hash"], spec.get("dataset_sha256", ""), spec.get("dataset_id", ""))


class FinalEvaluationStore:
    """One JSON file per protocol under ``<root>/<partition scope[:16]>/``; writes are atomic."""

    def __init__(self, root: Optional[Path] = None):
        self._root = Path(root) if root is not None else None

    @property
    def root(self) -> Path:
        # Resolved on use so SMELLSCOPE_HOME changes (tests, relocated installs) are honoured.
        return self._root if self._root is not None else _default_root()

    def _dir(self, scope: str) -> Path:
        return self.root / scope[:16]

    def _path(self, scope: str, protocol_id: str) -> Path:
        return self._dir(scope) / f"{protocol_id}.json"

    def save(self, record: Dict[str, Any]) -> None:
        scope = record.get("scope") or spec_scope(record["spec"])  # fixed at creation, never re-derived from edited text
        d = self._dir(scope)
        d.mkdir(parents=True, exist_ok=True)
        final = self._path(scope, record["protocol_id"])
        tmp = final.with_suffix(f".{uuid.uuid4().hex}.tmp")
        tmp.write_text(json.dumps(record, indent=2, default=str), encoding="utf-8")
        os.replace(tmp, final)  # atomic: readers see the old or the new record, never a partial one

    def list(self, scope: str) -> List[Dict[str, Any]]:
        d = self._dir(scope)
        if not d.exists():
            return []
        out: List[Dict[str, Any]] = []
        for p in sorted(d.glob("P*.json")):
            try:
                rec = json.loads(p.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue  # a corrupt file must not hide the other records
            if rec.get("status") == "RUNNING" and rec.get("boot_id") != _BOOT_ID:
                rec["status"] = "INTERRUPTED"
                self.save(rec)
            out.append(rec)
        out.sort(key=lambda r: r.get("protocol_index", 0))
        return out


def build_spec(
    *,
    ds: Dict[str, Any],
    dataset_id: str,
    split: Dict[str, Any],
    job_result: Dict[str, Any],
    run_id: str,
    original_view: Dict[str, Any],
    remediated_view: Optional[Dict[str, Any]],
    cfg: Dict[str, Any],
    target_class: Optional[str],
) -> Dict[str, Any]:
    """Everything that defines a configuration. Identical spec -> identical finalization key."""
    meta0 = (job_result.get("classes") or [{}])[0].get("meta", {}) if job_result else {}
    rf = (cfg.get("baseline") or {}).get("rf") or {}
    test_fp = hashlib.sha256(",".join(map(str, sorted(int(i) for i in split["test_ids"]))).encode()).hexdigest()
    return {
        "dataset_id": dataset_id,
        "dataset_sha256": (ds.get("meta") or {}).get("sha256", ""),
        "split_hash": split["split_hash"],
        "partition_sizes": {
            "train": len(split["train_ids"]), "val": len(split["val_ids"]), "test": len(split["test_ids"]),
        },
        "test_fingerprint": test_fp,
        "audit_run_id": run_id,
        "audit_config_hash": job_result.get("config_hash") if job_result else None,
        "methodology_version": meta0.get("methodology_version"),
        "partition_policy": meta0.get("partition_policy"),
        "original_view_hash": original_view.get("view_hash"),
        "remediated_view_hash": remediated_view.get("view_hash") if remediated_view else None,
        "remediated_view_id": remediated_view.get("view_id") if remediated_view else None,
        "remediated_excluded_features": sorted(remediated_view.get("excluded_features", [])) if remediated_view else [],
        "model": {"algorithm": "RandomForestClassifier", "params": {"n_estimators": rf.get("n_estimators", 100),
                                                                      "max_depth": rf.get("max_depth")}},
        "seed": split.get("seed"),
        "target_class": target_class,
    }


def finalization_key(spec: Dict[str, Any]) -> str:
    # The audit run id is provenance, not part of the experimental design: re-auditing the same data
    # with the same configuration must not look like a new protocol.
    core = {k: v for k, v in spec.items() if k != "audit_run_id"}
    return hashlib.sha256(_canonical(core).encode("utf-8")).hexdigest()


def _slim(result: Dict[str, Any]) -> Dict[str, Any]:
    """Keep the evaluation numbers; drop heavy or internal fields."""
    keep = {}
    for side in ("before", "after"):
        ev = result.get(side) or {}
        keep[side] = {k: v for k, v in ev.items() if not k.startswith("_") and k not in ("train", "val")}
    keep["delta"] = result.get("delta")
    keep["same_test_ids"] = result.get("same_test_ids")
    keep["evaluation_partition"] = result.get("evaluation_partition")
    keep["train_sizes"] = result.get("train_sizes")
    return keep


def _max_abs_diff(a: Dict[str, Any], b: Dict[str, Any]) -> float:
    worst = 0.0
    for side in ("before", "after"):
        for k, v in (a.get(side) or {}).items():
            w = (b.get(side) or {}).get(k)
            if isinstance(v, (int, float)) and isinstance(w, (int, float)):
                worst = max(worst, abs(float(v) - float(w)))
    return worst


def run_final_evaluation(
    store: FinalEvaluationStore,
    spec: Dict[str, Any],
    evaluate: Callable[[], Dict[str, Any]],
    *,
    new_protocol: bool = False,
    replicate: bool = False,
) -> Dict[str, Any]:
    """Run, replay, resume or open a protocol. ``evaluate`` performs the locked-test evaluation."""
    split_hash = spec["split_hash"]
    scope = spec_scope(spec)
    key = finalization_key(spec)
    with _lock_for(scope):  # repeated or concurrent requests cannot double-expose the test set
        records = store.list(scope)
        same = [r for r in records if r.get("finalization_key") == key]
        finalized = [r for r in records if r.get("status") == "FINALIZED"]

        done = next((r for r in same if r["status"] == "FINALIZED"), None)
        if done is not None:
            if not replicate:
                return {**done, "reused": True}
            fresh = _slim(evaluate())
            diff = _max_abs_diff(done["results"], fresh)
            done.setdefault("replications", []).append(
                {"at": _now(), "reproduced": diff <= 1e-9, "max_abs_difference": diff}
            )
            store.save(done)
            return {**done, "reused": True, "replicated": True}

        resume = next((r for r in same if r["status"] in ("RUNNING", "INTERRUPTED", "FAILED")), None)
        if resume is None:
            if finalized and not new_protocol:
                raise ProtocolFinalizedError(split_hash, finalized)
            index = max([r.get("protocol_index", 0) for r in records], default=0) + 1
            record = {
                "schema_version": SCHEMA_VERSION,
                "protocol_id": f"P{index}",
                "protocol_index": index,
                "scope": scope,
                "finalization_key": key,
                "spec": spec,
                "prior_finalized_protocols": len(finalized),
                "created_at": _now(),
            }
        else:
            record = resume
            record["resumed_at"] = _now()

        record.update(status="RUNNING", boot_id=_BOOT_ID, started_at=_now(), error=None)
        store.save(record)
        try:
            results = _slim(evaluate())
        except BaseException as exc:  # noqa: BLE001 - record any failure, including cancellation, then re-raise
            record.update(status="FAILED", finished_at=_now(), error=f"{type(exc).__name__}: {exc}")
            store.save(record)
            raise
        if not results.get("same_test_ids"):
            record.update(status="FAILED", finished_at=_now(), error="evaluation partitions were not identical")
            store.save(record)
            raise SmellScopeError(code=E_FINAL_EVAL, message="Final evaluation aborted: before and after models were not scored on identical rows.")
        record.update(status="FINALIZED", finished_at=_now(), results=results)
        store.save(record)
        return {**record, "reused": False}
