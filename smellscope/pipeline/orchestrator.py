"""Multi-class audit orchestrator conforming to Shared Contract v1.0 Section 2.8."""

from __future__ import annotations

import contextvars
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import platform
import threading
import time
from typing import Any, Callable, Dict, List, Optional
import uuid

import numpy as np
import pandas as pd
import sklearn

from smellscope.core.audit import audit_class
from smellscope.core.errors import SmellScopeError
from smellscope.pipeline.config import load_config
from smellscope.pipeline.profile import compute_dataset_profile
from smellscope.pipeline.split import make_locked_split


def _sanitize_floats(obj: Any) -> Any:
    """Recursively convert NaN and Infinity to None (JSON null)."""
    if isinstance(obj, float):
        if np.isnan(obj) or np.isinf(obj):
            return None
        return obj
    elif isinstance(obj, dict):
        return {k: _sanitize_floats(v) for k, v in obj.items()}
    elif isinstance(obj, list):
        return [_sanitize_floats(item) for item in obj]
    elif isinstance(obj, (np.integer, np.int64, np.int32)):
        return int(obj)
    elif isinstance(obj, (np.floating, np.float64, np.float32)):
        val = float(obj)
        return None if (np.isnan(val) or np.isinf(val)) else val
    elif isinstance(obj, np.bool_):
        return bool(obj)
    elif isinstance(obj, np.ndarray):
        return _sanitize_floats(obj.tolist())
    return obj


def _atomic_write_json(path: Path, payload: Any) -> None:
    tmp = path.with_name(f"{path.name}.{uuid.uuid4().hex}.tmp")
    try:
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(payload, f, indent=2)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)  # readers see the old file or the complete new one, never a partial write
    except BaseException:
        tmp.unlink(missing_ok=True)
        raise


def persist_run(run_id: str, result: Dict[str, Any], split: Dict[str, Any]) -> Path:
    """Write a completed run to ``<SMELLSCOPE_HOME>/<run_id>/``.

    The split manifest is written first and ``results.json`` last: the presence of ``results.json``
    is the marker that the run is complete, so an interrupted write can never restore as a finished run.
    """
    runs_dir = Path(os.environ.get("SMELLSCOPE_HOME", "./runs")) / run_id
    runs_dir.mkdir(parents=True, exist_ok=True)
    _atomic_write_json(runs_dir / "split_manifest.json", split)
    _atomic_write_json(runs_dir / "results.json", result)
    return runs_dir


def _class_workers(cfg: Dict[str, Any], n_classes: int) -> int:
    """How many classes to audit concurrently (execution setting only; it never changes any result).

    ``execution.class_workers``: an integer, or "auto" (default) = up to 3 workers, never more than the classes or
    half the logical CPUs. Set it to 1 to audit strictly one class at a time.
    """
    setting = (cfg.get("execution") or {}).get("class_workers", "auto")
    if setting == "auto":
        setting = min(3, max(1, (os.cpu_count() or 2) // 2))
    try:
        return max(1, min(int(setting), n_classes))
    except (TypeError, ValueError):
        return 1


def run_audit(
    ds: Dict[str, Any],
    classes: Optional[List[str]] = None,
    cfg: Optional[Dict[str, Any]] = None,
    progress_cb: Optional[Callable[[int, int, str], None]] = None,
    run_id: Optional[str] = None,
    split_override: Optional[Dict[str, Any]] = None,
    persist: bool = True,
) -> Dict[str, Any]:
    """Execute a complete multi-class scientific audit across target dataset classes.

    Conforms to Shared Contract v1.0 Section 2.8.

    Args:
        ds: LoadedDataset dictionary.
        classes: Optional list of attack class names to audit. If None, audits all attack classes.
        cfg: Configuration dictionary (or loads default if None).
        progress_cb: Optional callback func(current: int, total: int, class_name: str).
        run_id: Optional specific audit run identifier.
        split_override: Optional pre-built SplitManifest (used by re-audits of corrected
            training views so the locked val/test partitions are reused unchanged).
        persist: When False the result is not written to the runs directory (re-audits).

    Returns:
        RunResult dictionary conforming to Shared Contract v1.0 Section 2.8.
    """
    start_time = time.time()
    cfg = cfg or load_config()

    df = ds["df"]
    label_col = ds["label_col"]
    benign_label = ds["benign_label"]
    schema_id = ds.get("schema_id", "unknown")
    # The feature-controllability taxonomy is selected by schema. Without this the per-class audit
    # saw schema "unknown" and classified every feature UNMAPPED, so category eligibility never applied.
    configured = cfg.get("schema_id")
    cfg = {**cfg, "schema_id": configured if configured not in (None, "", "unknown") else schema_id}
    if ds.get("column_roles"):
        cfg["column_roles"] = {**ds["column_roles"], **cfg.get("column_roles", {})}

    evidence_label = "synthetic" if schema_id == "synthetic-planted" else "measured"

    # Make locked split
    split_start = time.time()
    split = split_override if split_override is not None else make_locked_split(ds, cfg)
    split_duration_ms = round((time.time() - split_start) * 1000.0, 2)

    # Compute authoritative profile and dynamic capability matrix
    profile_start = time.time()
    dataset_profile = compute_dataset_profile(ds, split=split, dataset_id=run_id)
    profile_duration_ms = round((time.time() - profile_start) * 1000.0, 2)

    if run_id is None:
        run_id = f"run_{datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')}_{uuid.uuid4().hex[:6]}"

    audit_logs: List[Dict[str, Any]] = [
        {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "stage": "INGESTION",
            "level": "INFO",
            "operation": "Dataset Ingestion & Integrity Scan",
            "duration_ms": 0.0,
            "details": {
                "rows": len(df),
                "columns": len(df.columns),
                "label_col": label_col,
                "benign_label": benign_label,
            },
        },
        {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "stage": "VALIDATION",
            "level": "INFO",
            "operation": "Schema and Topology Validation",
            "duration_ms": profile_duration_ms,
            "details": {
                "schema_id": schema_id,
                "is_single_class": dataset_profile["is_single_class"],
                "classes_detected": dataset_profile["available_classes"],
                "supported_diagnostics_count": len(dataset_profile["supported_diagnostics"]),
            },
        },
        {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "stage": "SPLIT",
            "level": "INFO",
            "operation": "Locked 3-Way Partition Generator",
            "duration_ms": split_duration_ms,
            "details": {
                "seed": split["seed"],
                "split_hash": split["split_hash"],
                "train_rows": len(split["train_ids"]),
                "val_rows": len(split["val_ids"]),
                "test_rows": len(split["test_ids"]),
            },
        },
    ]

    # Determine classes to audit
    all_classes = sorted([str(c) for c in df[label_col].unique() if str(c) != benign_label])
    if classes is not None and len(classes) > 0:
        target_classes = [c for c in classes if c in all_classes]
    else:
        target_classes = all_classes

    total_classes = len(target_classes)
    class_results: List[Dict[str, Any]] = []
    errors: List[Dict[str, Any]] = []
    degradations: List[str] = []
    per_class_seconds: Dict[str, float] = {}

    if dataset_profile["is_single_class"]:
        audit_logs.append({
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "stage": "CLASS_AUDIT",
            "level": "INFO",
            "operation": "Single-Class Dataset Diagnostics Mode",
            "duration_ms": 1.0,
            "details": {
                "message": (
                    f"Dataset contains only single class '{dataset_profile['available_classes'][0]}'. "
                    "Data Quality ($S_DQ$) profiling is available. Supervised ML benchmark, SFI, GGI, and "
                    "attack-specific heuristics are marked NOT_APPLICABLE because no attack traffic is present."
                ),
            },
        })
    else:
        workers = _class_workers(cfg, total_classes)
        started = [0]
        started_lock = threading.Lock()

        def audit_one(idx: int, cls_name: str) -> Dict[str, Any]:
            """Audit one class and return its outcome. Randomness is seeded per call (no global RNG state), so the
            result of a class never depends on which other classes run, in what order, or concurrently."""
            if progress_cb:
                with started_lock:
                    started[0] += 1
                    progress_cb(started[0], total_classes, cls_name)
            cls_start = time.time()
            try:
                res = audit_class(df=df, label_col=label_col, cls=cls_name, benign_label=benign_label, cfg=cfg, split=split)
                return {"kind": "ok", "cls": cls_name, "res": res, "start": cls_start, "ms": round((time.time() - cls_start) * 1000.0, 2)}
            except SmellScopeError as sse:
                return {"kind": "known", "cls": cls_name, "exc": sse, "start": cls_start, "ms": round((time.time() - cls_start) * 1000.0, 2)}
            except Exception as exc:
                return {"kind": "crash", "cls": cls_name, "exc": exc, "start": cls_start, "ms": round((time.time() - cls_start) * 1000.0, 2)}

        if workers <= 1:
            outcomes = [audit_one(i, c) for i, c in enumerate(target_classes)]
        else:
            # Each worker runs in a copy of the caller's context so the cancellation event is visible to it.
            # OperationCancelled is a BaseException: it propagates out of future.result() and the pool is joined
            # before the exception leaves, so no class keeps computing after a cancelled run has returned.
            with ThreadPoolExecutor(max_workers=workers, thread_name_prefix="smellscope-class") as pool:
                futures = [pool.submit(contextvars.copy_context().run, audit_one, i, c) for i, c in enumerate(target_classes)]
                try:
                    outcomes = [f.result() for f in futures]
                except BaseException:
                    for f in futures:
                        f.cancel()
                    raise

        # Results, logs and errors are recorded in the dataset's class order, whatever order they finished in.
        for o in outcomes:
            cls_name = o["cls"]
            if o["kind"] == "ok":
                res = o["res"]
                class_results.append(res)
                audit_logs.append({
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                    "stage": "CLASS_AUDIT",
                    "level": "INFO",
                    "operation": f"Audit of class '{cls_name}' vs '{benign_label}'",
                    "duration_ms": o["ms"],
                    "details": {
                        "class": cls_name,
                        "n_samples": res.get("n", 0),
                        "ugt": res.get("paper", {}).get("UGT"),
                        "wl": res.get("paper", {}).get("WL"),
                        "hdf": res.get("paper", {}).get("HDF"),
                        "sfi_flag": res.get("sfi", {}).get("flag", False),
                    },
                })
            elif o["kind"] == "known":
                sse = o["exc"]
                errors.append(sse.to_dict())
                degradations.append(f"Audit of class '{cls_name}' failed with {sse.code}: {sse.message}")
                audit_logs.append({
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                    "stage": "CLASS_AUDIT",
                    "level": "WARN",
                    "operation": f"Audit of class '{cls_name}' encountered known error",
                    "duration_ms": o["ms"],
                    "details": {"error_code": sse.code, "message": sse.message},
                })
            else:
                exc = o["exc"]
                errors.append({
                    "code": "E_INTERNAL",
                    "message": f"Unexpected error auditing class '{cls_name}': {exc}",
                    "class": cls_name,
                    "details": {"error": str(exc)},
                })
                degradations.append(f"Audit of class '{cls_name}' failed unexpectedly: {exc}")
                audit_logs.append({
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                    "stage": "CLASS_AUDIT",
                    "level": "ERROR",
                    "operation": f"Audit of class '{cls_name}' crashed",
                    "duration_ms": o["ms"],
                    "details": {"error": str(exc)},
                })
            per_class_seconds[cls_name] = round(o["ms"] / 1000.0, 3)

    total_seconds = round(time.time() - start_time, 3)
    audit_logs.append({
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "stage": "COMPLETION",
        "level": "INFO",
        "operation": "Audit Pipeline Execution Completed",
        "duration_ms": round(total_seconds * 1000.0, 2),
        "details": {
            "total_classes_audited": len(class_results),
            "errors_count": len(errors),
            "total_runtime_seconds": total_seconds,
        },
    })

    meta_meta = ds.get("meta", {})

    run_result: Dict[str, Any] = {
        "schema_version": "1.0",
        "run_id": run_id,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "evidence_label": evidence_label,
        "dataset": {
            "name": meta_meta.get("source_basename", "in_memory_dataset"),
            "schema_id": schema_id,
            "source_basename": meta_meta.get("source_basename", "in_memory_dataset"),
            "sha256": meta_meta.get("sha256", "unknown"),
            "n_rows_loaded": len(df),
            "n_rows_raw": meta_meta.get("n_rows_raw"),
            "label_col": label_col,
            "benign_label": benign_label,
            "class_counts": meta_meta.get("class_counts", {}),
            "subsample": meta_meta.get("subsample", {"max_rows_per_class": 20000, "seed": 42}),
        },
        "split": {
            "seed": split["seed"],
            "split_hash": split["split_hash"],
            "n_train": len(split["train_ids"]),
            "n_val": len(split["val_ids"]),
            "n_test": len(split["test_ids"]),
        },
        "classes": class_results,
        "is_single_class": dataset_profile["is_single_class"],
        "profile": dataset_profile,
        "capability_matrix": dataset_profile["capability_matrix"],
        "audit_logs": audit_logs,
        "errors": errors,
        "degradations": degradations,
        "runtime": {
            "total_seconds": total_seconds,
            "per_class_seconds": per_class_seconds,
        },
        "env": {
            "python": platform.python_version(),
            "numpy": np.__version__,
            "pandas": pd.__version__,
            "sklearn": sklearn.__version__,
        },
        "config_hash": cfg.get("config_hash", "unknown"),
    }

    # Sanitize NaN/inf floats to JSON null
    sanitized_result = _sanitize_floats(run_result)

    if not persist:
        return sanitized_result

    persist_run(run_id, sanitized_result, split)
    return sanitized_result
