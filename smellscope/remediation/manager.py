"""Remediation manager conforming to Shared Contract v1.0 Section 2.10."""

from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
import uuid

import numpy as np
import pandas as pd

from smellscope.core.audit import get_cluster_assignments
from smellscope.core.errors import (
    E_CONFIG,
    E_ROLLBACK_MISMATCH,
    E_STALE_PREVIEW,
    E_TEST_INTEGRITY,
    E_RSM_BLOCK,
    E_RSM_WARN_UNACKED,
    E_RULE_UNAVAILABLE,
    SmellScopeError,
)
from smellscope.core.eval import fit_and_evaluate
from smellscope.pipeline.split import assert_test_untouched
from smellscope.remediation.rsm import check_rsm


def _compute_view_hash(included_ids: List[int], excluded_features: List[str], split_hash: str) -> str:
    """Compute deterministic cryptographic hash of training view state."""
    hasher = hashlib.sha256()
    hasher.update(split_hash.encode("utf-8"))
    hasher.update(b"|")
    hasher.update(",".join(map(str, sorted(included_ids))).encode("utf-8"))
    hasher.update(b"|")
    hasher.update(",".join(sorted(excluded_features)).encode("utf-8"))
    return hasher.hexdigest()


def compute_test_fingerprint(ds: Dict[str, Any], split: Dict[str, Any]) -> str:
    """Fingerprint of the locked test partition: its row ids AND the content of those rows."""
    ids = sorted(int(i) for i in split["test_ids"])
    h = hashlib.sha256()
    h.update(",".join(map(str, ids)).encode("utf-8"))
    df = ds["df"]
    rows = df[df["__row_id"].isin(set(ids))].sort_values("__row_id").reset_index(drop=True)
    if len(rows):
        h.update(pd.util.hash_pandas_object(rows, index=False).values.tobytes())
    return h.hexdigest()


def verify_test_integrity(
    ds: Dict[str, Any],
    split: Dict[str, Any],
    expected_fingerprint: Optional[str] = None,
    planned_train_ids: Optional[List[int]] = None,
) -> Dict[str, Any]:
    """Verify the locked test set is unchanged and that no planned training row is a test row.

    This is deliberately separate from RSM: RSM judges training-data risk, this guards evaluation data.
    """
    current = compute_test_fingerprint(ds, split)
    expected = expected_fingerprint or current
    test_set = set(int(i) for i in split["test_ids"])
    touched = [int(i) for i in (planned_train_ids or []) if int(i) in test_set]
    fingerprint_ok = current == expected
    ok = fingerprint_ok and not touched
    if ok:
        outcome = "Test records unchanged and excluded from every planned operation."
    elif not fingerprint_ok:
        outcome = "Test-set fingerprint mismatch: the locked test data changed since the preview."
    else:
        outcome = f"{len(touched)} planned operation row(s) belong to the locked test set."
    return {
        "status": "VERIFIED" if ok else "FAILED",
        "original_fingerprint": expected,
        "current_fingerprint": current,
        "test_record_count": len(test_set),
        "test_rows_touched": len(touched),
        "verification_outcome": outcome,
    }


def compute_plan_hash(preview: Dict[str, Any]) -> str:
    """Deterministic hash of exactly what a preview will do and which dataset version it targets."""
    canonical = json.dumps(
        {
            "action": preview.get("action"),
            "params": preview.get("params"),
            "feature_changes": preview.get("feature_changes"),
            "quarantined": preview.get("_quarantined_row_ids"),
            "base_view_hash": preview.get("base_view_hash"),
        },
        sort_keys=True,
        default=str,
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def assert_preview_current(
    preview: Dict[str, Any],
    view: Dict[str, Any],
    expected_plan_hash: Optional[str] = None,
) -> None:
    """Reject previews that no longer describe the active dataset version or the approved plan."""
    base = preview.get("base_view_hash")
    if base is not None and base != view.get("view_hash"):
        raise SmellScopeError(
            code=E_STALE_PREVIEW,
            message="This preview is stale: the dataset version changed after it was created. Generate a new preview and safety check.",
            details={"preview_base_view": base, "active_view": view.get("view_hash")},
        )
    stored = preview.get("plan_hash")
    if stored is not None and stored != compute_plan_hash(preview):
        raise SmellScopeError(
            code=E_STALE_PREVIEW,
            message="The repair plan no longer matches the approved preview. Generate a new preview and safety check.",
            details={"preview_id": preview.get("preview_id")},
        )
    if expected_plan_hash is not None and stored is not None and expected_plan_hash != stored:
        raise SmellScopeError(
            code=E_STALE_PREVIEW,
            message="The submitted plan differs from the previewed plan. Generate a new preview and safety check.",
            details={"preview_id": preview.get("preview_id")},
        )


def _composite_cluster_retention(
    train_df: pd.DataFrame,
    surviving_ids: set,
    ds: Dict[str, Any],
    split: Dict[str, Any],
    classes: List[Any],
    cfg: Optional[Dict[str, Any]],
) -> Dict[str, Dict[str, Dict[str, Any]]]:
    """Per attack class, per PDD cluster: rows before/after the plan (training rows only)."""
    label_col = ds["label_col"]
    benign_label = ds["benign_label"]
    out: Dict[str, Dict[str, Dict[str, Any]]] = {}
    for c in classes:
        if str(c) == benign_label:
            continue
        try:
            clusters = get_cluster_assignments(
                df=train_df, label_col=label_col, cls=str(c), benign_label=benign_label,
                cfg=cfg or {}, seed=split.get("seed", 42),
            )
        except Exception:
            continue
        out[str(c)] = {}
        for cl_id, b_cnt in clusters.value_counts().to_dict().items():
            members = clusters.index[clusters == cl_id]
            a_cnt = int(members.isin(surviving_ids).sum())
            out[str(c)][str(cl_id)] = {
                "before": int(b_cnt),
                "after": a_cnt,
                "retention": round(a_cnt / b_cnt, 4) if b_cnt else 1.0,
            }
    return out


def build_rsm_record(
    preview: Dict[str, Any],
    rsm_report: Dict[str, Any],
    approval: Dict[str, Any],
    test_integrity: Dict[str, Any],
    outcome: str,
    transformation_id: Optional[str],
    dataset_version: Optional[str],
    actual_class_retention: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Authoritative safety record: the pre-application decision, independently repeated at apply."""
    preview_decision = (preview.get("rsm_report") or {}).get("status", rsm_report["status"])
    ack_required = rsm_report["status"] == "WARN"
    acknowledged = bool(approval.get("warning_ack", False))
    messages = {
        "APPLIED": (
            "Your improvement plan was applied after reviewing and acknowledging the safety warning."
            if ack_required and acknowledged
            else "Your improvement plan was applied after passing the required RSM checks."
        ),
        "NO_CHANGE": (
            "RSM approved the proposed plan, but the transformation produced no actual dataset changes. "
            "No new improved dataset version was created."
        ),
    }
    return {
        "preview_id": preview.get("preview_id"),
        "transformation_id": transformation_id,
        "dataset_version": dataset_version,
        "preview_decision": preview_decision,
        "apply_decision": rsm_report["status"],
        "acknowledgement_required": ack_required,
        "acknowledged": acknowledged,
        "class_retention_expected": (rsm_report.get("checks") or {}).get("classes", []),
        "class_retention_actual": actual_class_retention,
        "cluster_retention": (rsm_report.get("checks") or {}).get("clusters", []),
        "features_removed": (rsm_report.get("checks") or {}).get("features", {}),
        "test_integrity": test_integrity,
        "policy": rsm_report.get("policy"),
        "outcome": outcome,
        "message": messages.get(outcome, ""),
        "recorded_at": datetime.now(timezone.utc).isoformat(),
    }


def new_training_view(
    ds: Dict[str, Any],
    split: Dict[str, Any],
) -> Dict[str, Any]:
    """Create root TrainingView (view_0000) for dataset and locked split.

    Conforms to Shared Contract v1.0 Section 2.10.
    """
    train_ids = list(split["train_ids"])
    split_hash = split["split_hash"]

    # Compute included_hash (hash of train_ids alone)
    inc_hasher = hashlib.sha256()
    inc_hasher.update(",".join(map(str, sorted(train_ids))).encode("utf-8"))
    included_hash = inc_hasher.hexdigest()

    view_hash = _compute_view_hash(train_ids, [], split_hash)

    view: Dict[str, Any] = {
        "view_id": "view_0000",
        "parent_view_id": None,
        "split_hash": split_hash,
        "n_included": len(train_ids),
        "included_hash": included_hash,
        "excluded_features": [],
        "quarantined_count": 0,
        "view_hash": view_hash,
        "_included_row_ids": train_ids,  # Internal reference
    }
    return view


def _evaluate_quarantine_mask(
    df: pd.DataFrame,
    rule_name: str,
    target_classes: List[str],
    cfg: Optional[Dict[str, Any]],
    ds: Dict[str, Any],
) -> pd.Series:
    """Evaluate candidate flow quarantine boolean mask consistently for propose and apply."""
    rules_cfg = (cfg or {}).get("rules", {})
    rule_spec = rules_cfg.get(rule_name)
    label_col = ds["label_col"]

    if rule_spec:
        schema_id = ds.get("schema_id", "unknown")
        col_target = rule_spec.get("target_column_by_schema", {}).get(schema_id)
        if not col_target or col_target not in df.columns:
            col_target = ds.get("column_roles", {}).get("dst_port")

        if not col_target or col_target not in df.columns:
            raise SmellScopeError(
                code=E_RULE_UNAVAILABLE,
                message=f"Target column for rule '{rule_name}' not found in dataset.",
                details={"rule": rule_name, "schema_id": schema_id},
            )
        threshold = rule_spec.get("threshold", 0)
        op = rule_spec.get("operator", "gt")
        if op == "gt":
            return (df[col_target] > threshold) & (df[label_col].isin(target_classes))
        elif op == "eq":
            return (df[col_target] == threshold) & (df[label_col].isin(target_classes))
        elif op == "in_bg_ports":
            from smellscope.pipeline.config import load_config
            bg_ports = set(load_config().get("heuristics", {}).get("bg_ports", []))
            ports = pd.to_numeric(df[col_target], errors="coerce")
            return ports.isin(bg_ports) & (df[label_col].isin(target_classes))
        else:
            return pd.Series(False, index=df.index)

    # Fallback heuristic rules
    if rule_name == "quarantine_ephemeral_ports":
        port_col = ds.get("column_roles", {}).get("dst_port")
        if not port_col or port_col not in df.columns:
            raise SmellScopeError(
                code=E_RULE_UNAVAILABLE,
                message=f"Rule '{rule_name}' requires destination port column, but none found.",
                details={"rule": rule_name},
            )
        return (df[port_col] > 49151) & (df[label_col].isin(target_classes))

    elif rule_name == "quarantine_background_ports":
        port_col = ds.get("column_roles", {}).get("dst_port")
        if not port_col or port_col not in df.columns:
            raise SmellScopeError(
                code=E_RULE_UNAVAILABLE,
                message=f"Rule '{rule_name}' requires destination port column, but none found.",
                details={"rule": rule_name},
            )
        from smellscope.pipeline.config import load_config
        bg_ports = set(load_config().get("heuristics", {}).get("bg_ports", []))
        ports = pd.to_numeric(df[port_col], errors="coerce")
        return ports.isin(bg_ports) & (df[label_col].isin(target_classes))

    elif rule_name == "quarantine_zero_window":
        win_col = None
        for candidate in ("Init_Win_bytes_backward", "swin", "window"):
            if candidate in df.columns:
                win_col = candidate
                break
        if not win_col:
            raise SmellScopeError(
                code=E_RULE_UNAVAILABLE,
                message=f"Rule '{rule_name}' requires TCP window column, but none found.",
                details={"rule": rule_name},
            )
        return (df[win_col] == 0) & (df[label_col].isin(target_classes))

    else:
        raise SmellScopeError(
            code=E_RULE_UNAVAILABLE,
            message=f"Remediation rule '{rule_name}' is not registered.",
            details={"available_rules": list(rules_cfg.keys())},
        )


def propose_remediation(
    ds: Dict[str, Any],
    split: Dict[str, Any],
    view: Dict[str, Any],
    options: Dict[str, Any],
    cfg: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Generate a what-if preview for proposed remediation without modifying state.

    Args:
        ds: LoadedDataset dictionary.
        split: SplitManifest dictionary.
        view: Current active TrainingView.
        options: RemediationOptions {"action": "R1"|"R2", "params": {...}}
        cfg: Optional configuration dictionary.

    Returns:
        RemediationPreview dictionary.
    """
    cfg = cfg or {}
    df = ds["df"]
    label_col = ds["label_col"]
    benign_label = ds["benign_label"]
    action = options.get("action", "R1")
    params = options.get("params") or {k: v for k, v in options.items() if k != "action"}

    current_train_ids = set(view["_included_row_ids"])
    train_df = df[df["__row_id"].isin(current_train_ids)].copy()
    before_train_size = len(train_df)

    classes = [c for c in train_df[label_col].unique()]

    # Baseline class counts
    class_before = {str(c): int((train_df[label_col] == c).sum()) for c in classes}

    # Baseline cluster assignments for PDD cluster retention tracking
    cluster_before: Dict[str, Dict[str, int]] = {}
    cluster_assignments: Dict[str, pd.Series] = {}
    for c in classes:
        if str(c) != benign_label:
            try:
                clusters = get_cluster_assignments(
                    df=train_df,
                    label_col=label_col,
                    cls=str(c),
                    benign_label=benign_label,
                    cfg=cfg,
                    seed=split.get("seed", 42),
                )
                cluster_assignments[str(c)] = clusters
                cnts = clusters.value_counts().to_dict()
                cluster_before[str(c)] = {str(k): int(v) for k, v in cnts.items()}
            except Exception:
                cluster_before[str(c)] = {}

    affected_row_count = 0
    feature_changes: List[str] = []
    reason = ""

    if action == "R1":
        # Feature ablation
        features_to_ablate = params.get("features", [])
        if not features_to_ablate:
            raise SmellScopeError(
                code=E_CONFIG,
                message="R1 feature ablation requires non-empty 'features' list.",
                details={"params": params},
            )
        feature_changes = [str(f) for f in features_to_ablate if f not in view["excluded_features"]]
        reason = f"Ablate {len(feature_changes)} candidate shortcut feature(s): {', '.join(feature_changes[:5])}"
        after_train_size = before_train_size

        by_class = {
            str(c): {
                "before": class_before[str(c)],
                "after": class_before[str(c)],
                "retention": 1.0,
            }
            for c in classes
        }
        by_cluster = {
            str(c): {
                str(cl_id): {"before": cnt, "after": cnt, "retention": 1.0}
                for cl_id, cnt in cluster_before[str(c)].items()
            }
            for c in cluster_before
        }

    elif action == "R2":
        # Candidate flow quarantine
        rule_name = params.get("rule", "")
        target_classes = params.get("classes") or [c for c in classes if str(c) != benign_label]

        cond_mask = _evaluate_quarantine_mask(
            df=train_df,
            rule_name=rule_name,
            target_classes=target_classes,
            cfg=cfg,
            ds=ds,
        )

        quarantined_ids = set(train_df.loc[cond_mask, "__row_id"])
        affected_row_count = len(quarantined_ids)
        surviving_train = train_df[~train_df["__row_id"].isin(quarantined_ids)]
        after_train_size = len(surviving_train)

        reason = f"Quarantine {affected_row_count} flows matching rule '{rule_name}' across {len(target_classes)} class(es)."

        by_class = {}
        for c in classes:
            b_cnt = class_before[str(c)]
            a_cnt = int((surviving_train[label_col] == c).sum())
            ret = (a_cnt / b_cnt) if b_cnt > 0 else 1.0
            by_class[str(c)] = {"before": b_cnt, "after": a_cnt, "retention": round(ret, 4)}

        by_cluster = {}
        for c, cluster_series in cluster_assignments.items():
            by_cluster[str(c)] = {}
            for cl_id, b_cnt in cluster_before.get(str(c), {}).items():
                surviving_in_cluster = cluster_series.loc[
                    cluster_series.index.isin(surviving_train["__row_id"]) & (cluster_series == int(cl_id))
                ]
                a_cnt = len(surviving_in_cluster)
                ret = (a_cnt / b_cnt) if b_cnt > 0 else 1.0
                by_cluster[str(c)][str(cl_id)] = {
                    "before": b_cnt,
                    "after": a_cnt,
                    "retention": round(ret, 4),
                }
    else:
        raise SmellScopeError(
            code=E_CONFIG,
            message=f"Unsupported remediation action '{action}'. Only R1 and R2 are supported.",
            details={"action": action},
        )

    preview_id = f"prev_{uuid.uuid4().hex[:8]}"

    preview: Dict[str, Any] = {
        "preview_id": preview_id,
        "base_view_hash": view.get("view_hash"),
        "test_integrity": verify_test_integrity(ds, split),
        "action": action,
        "params": params,
        "reason": reason,
        "affected": {
            "n_rows": affected_row_count,
            "by_class": by_class,
            "by_cluster": by_cluster,
        },
        "feature_changes": feature_changes,
        "expected_train_size": {
            "before": before_train_size,
            "after": after_train_size,
        },
    }

    preview["plan_hash"] = compute_plan_hash(preview)
    preview["rsm_report"] = check_rsm(preview, policy=cfg.get("rsm", {}).get("policy") if cfg else None)

    return preview


def apply_remediation(
    ds: Dict[str, Any],
    split: Dict[str, Any],
    view: Dict[str, Any],
    preview: Dict[str, Any],
    approval: Dict[str, Any],
    cfg: Optional[Dict[str, Any]] = None,
    expected_plan_hash: Optional[str] = None,
) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """Execute remediation and transition to a new immutable TrainingView.

    Enforces backend RSM safety authorization.
    """
    # 0. Preview must describe the active dataset version, and the locked test set must be intact.
    assert_preview_current(preview, view, expected_plan_hash)
    pre_integrity = verify_test_integrity(
        ds, split, expected_fingerprint=(preview.get("test_integrity") or {}).get("original_fingerprint")
    )
    if pre_integrity["status"] != "VERIFIED":
        raise SmellScopeError(
            code=E_TEST_INTEGRITY,
            message=f"Locked test-set integrity check failed: {pre_integrity['verification_outcome']}",
            details={"test_integrity": pre_integrity},
        )

    # 1. Independent backend RSM validation
    rsm_report = check_rsm(preview, policy=cfg.get("rsm", {}).get("policy") if cfg else None)

    if rsm_report["status"] == "BLOCK":
        block_msg = "; ".join(b["message"] for b in rsm_report["blocks"])
        raise SmellScopeError(
            code=E_RSM_BLOCK,
            message=f"Remediation blocked by RSM: {block_msg}",
            details={"rsm_report": rsm_report},
        )

    if rsm_report["status"] == "WARN" and not approval.get("warning_ack", False):
        warn_msg = "; ".join(w["message"] for w in rsm_report["warnings"])
        raise SmellScopeError(
            code=E_RSM_WARN_UNACKED,
            message=f"Remediation triggered RSM warnings that must be explicitly acknowledged: {warn_msg}",
            details={"rsm_report": rsm_report},
        )

    if not approval.get("approved", False):
        raise SmellScopeError(
            code=E_CONFIG,
            message="Remediation execution requires explicit user approval.",
            details={"approval": approval},
        )

    df = ds["df"]
    action = preview["action"]
    params = preview["params"]

    current_train_ids = list(view["_included_row_ids"])
    current_excluded_features = list(view["excluded_features"])

    if action == "R1":
        new_train_ids = current_train_ids
        new_excluded_features = sorted(list(set(current_excluded_features) | set(preview["feature_changes"])))
        affected_ids = []
    elif action == "R2":
        # Identify quarantined rows
        train_subset = df[df["__row_id"].isin(current_train_ids)]
        rule_name = params.get("rule", "")
        target_classes = params.get("classes") or [c for c in train_subset[ds["label_col"]].unique() if str(c) != ds["benign_label"]]

        cond = _evaluate_quarantine_mask(
            df=train_subset,
            rule_name=rule_name,
            target_classes=target_classes,
            cfg=cfg,
            ds=ds,
        )

        quarantined_set = set(train_subset.loc[cond, "__row_id"])
        new_train_ids = [rid for rid in current_train_ids if rid not in quarantined_set]
        new_excluded_features = current_excluded_features
        affected_ids = sorted(list(quarantined_set))
    else:
        raise SmellScopeError(code=E_CONFIG, message=f"Unknown action {action}", details={"action": action})

    # Verify locked test set is untouched
    assert_test_untouched(split, new_train_ids)

    # Compute new hashes
    split_hash = split["split_hash"]
    inc_hasher = hashlib.sha256()
    inc_hasher.update(",".join(map(str, sorted(new_train_ids))).encode("utf-8"))
    included_hash = inc_hasher.hexdigest()

    new_view_hash = _compute_view_hash(new_train_ids, new_excluded_features, split_hash)

    # Derive new view_id
    curr_num = int(view["view_id"].replace("view_", "")) if "view_" in view["view_id"] else 0
    new_view_id = f"view_{curr_num + 1:04d}"

    new_view: Dict[str, Any] = {
        "view_id": new_view_id,
        "parent_view_id": view["view_id"],
        "split_hash": split_hash,
        "n_included": len(new_train_ids),
        "included_hash": included_hash,
        "excluded_features": new_excluded_features,
        "quarantined_count": view["quarantined_count"] + len(affected_ids),
        "view_hash": new_view_hash,
        "_included_row_ids": new_train_ids,
    }

    entry_id = f"log_{uuid.uuid4().hex[:8]}"
    change_log_entry: Dict[str, Any] = {
        "entry_id": entry_id,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "action": action,
        "rule_name": params.get("rule", "feature_ablation"),
        "params": params,
        "seed": split.get("seed", 42),
        "affected_row_ids_ref": f"quarantine_{entry_id}",
        "before_counts": preview["affected"]["by_class"],
        "after_counts": preview["affected"]["by_class"],
        "rsm_status": rsm_report["status"],
        "warnings": rsm_report["warnings"],
        "approval": approval,
        "parent_view_id": view["view_id"],
        "new_view_id": new_view_id,
        "rsm_record": build_rsm_record(
            preview, rsm_report, approval,
            verify_test_integrity(ds, split, expected_fingerprint=pre_integrity["original_fingerprint"], planned_train_ids=new_train_ids),
            outcome="APPLIED", transformation_id=entry_id, dataset_version=new_view_id,
        ),
    }

    return new_view, change_log_entry


def rollback(
    view_history: List[Dict[str, Any]],
    change_log: List[Dict[str, Any]],
    target_entry_id: str,
) -> Dict[str, Any]:
    """Execute rollback with cryptographic state verification.

    Restores the parent view recorded in change_log and verifies view_hash.
    """
    entry = next((e for e in change_log if e["entry_id"] == target_entry_id), None)
    if not entry:
        raise SmellScopeError(
            code=E_CONFIG,
            message=f"Change log entry '{target_entry_id}' not found for rollback.",
            details={"target_entry_id": target_entry_id},
        )

    parent_id = entry["parent_view_id"]
    parent_view = next((v for v in view_history if v["view_id"] == parent_id), None)
    if not parent_view:
        raise SmellScopeError(
            code=E_ROLLBACK_MISMATCH,
            message=f"Parent view '{parent_id}' not found in view history.",
            details={"parent_view_id": parent_id},
        )

    # Re-verify parent view cryptographic hash
    expected_hash = _compute_view_hash(
        parent_view["_included_row_ids"],
        parent_view["excluded_features"],
        parent_view["split_hash"],
    )

    if expected_hash != parent_view["view_hash"]:
        raise SmellScopeError(
            code=E_ROLLBACK_MISMATCH,
            message=f"Cryptographic hash mismatch during rollback: expected {expected_hash}, recorded {parent_view['view_hash']}.",
            details={"expected_hash": expected_hash, "recorded_hash": parent_view["view_hash"]},
        )

    return parent_view


# Global in-memory storage for active trained models (separated from Pydantic view dicts)
_ACTIVE_TRAINED_MODELS: Dict[str, Dict[str, Any]] = {}


def get_active_trained_model(run_id: str, view_id: Optional[str] = None) -> Optional[Dict[str, Any]]:
    """Retrieve in-memory trained model artifacts for a given run and view."""
    if view_id:
        key = f"{run_id}_{view_id}"
        if key in _ACTIVE_TRAINED_MODELS:
            return _ACTIVE_TRAINED_MODELS[key]

    # Search for latest model matching run_id
    matches = [k for k in _ACTIVE_TRAINED_MODELS if k.startswith(f"{run_id}_")]
    if matches:
        return _ACTIVE_TRAINED_MODELS[matches[-1]]
    return None


def rebenchmark(
    ds: Dict[str, Any],
    split: Dict[str, Any],
    original_view: Dict[str, Any],
    remediated_view: Dict[str, Any],
    cfg: Optional[Dict[str, Any]] = None,
    target_class: Optional[str] = None,
    run_id: Optional[str] = None,
    eval_partition: str = "validation",
) -> Dict[str, Any]:
    """Re-benchmark the model before and after remediation on ONE shared evaluation partition.

    ``eval_partition="validation"`` (default) is the development comparison: it never reads the
    locked test rows. ``"test"`` is reserved for the final evaluation protocol
    (``smellscope.evaluation.final``); call it only through that service so every exposure of the
    locked test is recorded. Both models are always scored on exactly the same rows.
    """
    if eval_partition not in ("validation", "test"):
        raise ValueError(f"eval_partition must be 'validation' or 'test', got {eval_partition!r}")
    cfg = cfg or {}
    df = ds["df"]
    label_col = ds["label_col"]
    benign_label = ds["benign_label"]
    seed = split.get("seed", 42)

    # Evaluation rows: validation for development comparisons, the locked test only for final evaluation.
    val_ids = set(split.get("val_ids", []))
    if eval_partition == "test":
        eval_ids = set(split["test_ids"])
        orig_val_df = df[df["__row_id"].isin(val_ids)].copy() if val_ids else None
        rem_val_df = df[df["__row_id"].isin(val_ids)].copy() if val_ids else None
    else:
        if not val_ids:
            raise ValueError("a validation partition is required for development re-benchmarking")
        eval_ids = val_ids
        orig_val_df = None  # validation IS the evaluation set here
        rem_val_df = None
    test_df = df[df["__row_id"].isin(eval_ids)].copy()

    # Original train rows & features
    orig_train_ids = set(original_view["_included_row_ids"])
    assert_test_untouched(split, orig_train_ids)
    orig_train_df = df[df["__row_id"].isin(orig_train_ids)].copy()

    all_features = [
        c for c in df.columns
        if c not in (label_col, "__row_id", ds.get("column_roles", {}).get("group"))
    ]
    orig_features = [f for f in all_features if f not in original_view["excluded_features"]]

    # Remediated train rows & features
    rem_train_ids = set(remediated_view["_included_row_ids"])
    assert_test_untouched(split, rem_train_ids)
    rem_train_df = df[df["__row_id"].isin(rem_train_ids)].copy()
    rem_test_df = test_df.copy()

    # Apply view transformations (imputation and infinite clipping)
    imputations = remediated_view.get("_imputations", {})
    for col, med in imputations.items():
        if col in rem_train_df.columns:
            rem_train_df[col] = rem_train_df[col].fillna(med)
        if col in rem_test_df.columns:
            rem_test_df[col] = rem_test_df[col].fillna(med)
        if rem_val_df is not None and col in rem_val_df.columns:
            rem_val_df[col] = rem_val_df[col].fillna(med)

    clean_inf_cols = remediated_view.get("_clean_inf_cols", [])
    for col in clean_inf_cols:
        if col in rem_train_df.columns and pd.api.types.is_numeric_dtype(rem_train_df[col]):
            finite_vals = rem_train_df.loc[np.isfinite(rem_train_df[col]), col]
            if len(finite_vals) > 0:
                cap_max = float(finite_vals.quantile(0.99))
                cap_min = float(finite_vals.quantile(0.01))
                rem_train_df[col] = rem_train_df[col].replace([np.inf], cap_max).replace([-np.inf], cap_min)
                if col in rem_test_df.columns:
                    rem_test_df[col] = rem_test_df[col].replace([np.inf], cap_max).replace([-np.inf], cap_min)
                if rem_val_df is not None and col in rem_val_df.columns:
                    rem_val_df[col] = rem_val_df[col].replace([np.inf], cap_max).replace([-np.inf], cap_min)

    rem_features = [f for f in all_features if f not in remediated_view["excluded_features"]]

    # Evaluate before
    before_cfg = dict(cfg) if cfg else {}
    if orig_val_df is not None:
        before_cfg["val_df"] = orig_val_df
    eval_before = fit_and_evaluate(
        train_df=orig_train_df,
        test_df=test_df,
        label_col=label_col,
        benign_label=benign_label,
        feature_cols=orig_features,
        cfg=before_cfg,
        seed=seed,
        target_class=target_class,
    )

    # Evaluate after (request estimator and preprocessor for persistence)
    after_cfg = dict(cfg) if cfg else {}
    after_cfg["return_estimator"] = True
    if rem_val_df is not None:
        after_cfg["val_df"] = rem_val_df
    eval_after_raw = fit_and_evaluate(
        train_df=rem_train_df,
        test_df=rem_test_df,
        label_col=label_col,
        benign_label=benign_label,
        feature_cols=rem_features,
        cfg=after_cfg,
        seed=seed,
        target_class=target_class,
    )

    # Extract clean serializable eval_after
    estimator = eval_after_raw.pop("_estimator", None)
    preprocessor = eval_after_raw.pop("_preprocessor", None)
    clean_features = eval_after_raw.pop("_clean_features", rem_features)
    eval_after = eval_after_raw

    # Store trained artifacts for ModelRegistry saving
    effective_run_id = run_id or remediated_view.get("run_id") or "active_run"
    view_id = remediated_view.get("view_id", "view_0001")
    model_key = f"{effective_run_id}_{view_id}"
    _ACTIVE_TRAINED_MODELS[model_key] = {
        "model": estimator,
        "preprocessor": preprocessor,
        "feature_cols": clean_features,
        "label_col": label_col,
        "benign_label": benign_label,
        "metrics": eval_after,
        "dataset_id": ds.get("dataset_id") or ds.get("meta", {}).get("source_basename", "dataset"),
        "dataset_fingerprint": ds.get("meta", {}).get("sha256", ""),
        "run_id": effective_run_id,
        "view_id": view_id,
        "train_df": rem_train_df,
        "test_df": rem_test_df,
        "split_manifest": split,
        "remediated_view": remediated_view,
    }

    def _calc_delta(a: Optional[float], b: Optional[float]) -> Optional[float]:
        if a is None or b is None:
            return None
        return round(b - a, 4)

    delta = {
        "acc": _calc_delta(eval_before.get("acc"), eval_after.get("acc")),
        "f1": _calc_delta(eval_before.get("f1"), eval_after.get("f1")),
        "precision": _calc_delta(eval_before.get("precision"), eval_after.get("precision")),
        "weighted_f1": _calc_delta(eval_before.get("weighted_f1"), eval_after.get("weighted_f1")),
        "tpr": _calc_delta(eval_before.get("tpr"), eval_after.get("tpr")),
        "tnr": _calc_delta(eval_before.get("tnr"), eval_after.get("tnr")),
        "fpr": _calc_delta(eval_before.get("fpr"), eval_after.get("fpr")),
        "fnr": _calc_delta(eval_before.get("fnr"), eval_after.get("fnr")),
    }

    # Verify (not assume) that both evaluations used exactly the intended evaluation rows.
    expected_ids = sorted(int(i) for i in eval_ids)
    before_test = sorted(int(i) for i in test_df["__row_id"])
    after_test = sorted(int(i) for i in rem_test_df["__row_id"])
    same_test_ids = (before_test == after_test == expected_ids)
    test_fingerprint = hashlib.sha256(",".join(map(str, expected_ids)).encode("utf-8")).hexdigest()

    result: Dict[str, Any] = {
        "before": eval_before,
        "after": eval_after,
        "delta": delta,
        "same_test_ids": same_test_ids,
        "evaluation_partition": eval_partition,
        "test_fingerprint": test_fingerprint,  # fingerprint of the evaluation rows actually used
        "split_hash": split["split_hash"],
        "train_sizes": {
            "before": len(orig_train_df),
            "after": len(rem_train_df),
        },
        "ci95": {"f1_before": None, "f1_after": None},
        "n_repeats": 1,
        "seed": seed,
        "model_key": model_key,
    }

    return result


def generate_repair_plan_preview(
    ds: Dict[str, Any],
    split: Dict[str, Any],
    view: Dict[str, Any],
    selected_recs: List[Dict[str, Any]],
    cfg: Optional[Dict[str, Any]] = None,
    original_test_fingerprint: Optional[str] = None,
) -> Dict[str, Any]:
    """Generate aggregate preview and RSM safety check for multiple selected repair operations.

    Args:
        ds: LoadedDataset dictionary.
        split: SplitManifest dictionary.
        view: Active TrainingView.
        selected_recs: List of selected recommendation dictionaries.
        cfg: Optional configuration.

    Returns:
        Comprehensive aggregate repair preview dictionary.
    """
    df = ds["df"]
    label_col = ds["label_col"]
    benign_label = ds["benign_label"]
    cfg = cfg or {}

    current_train_ids = set(view["_included_row_ids"])
    train_df = df[df["__row_id"].isin(current_train_ids)].copy()
    before_train_size = len(train_df)

    classes = [c for c in train_df[label_col].unique()]
    class_before = {str(c): int((train_df[label_col] == c).sum()) for c in classes}

    # Aggregate features to drop / ablate
    features_to_drop: set[str] = set()
    quarantined_row_ids: set[int] = set()
    impute_cols: set[str] = set()
    clean_inf_cols: set[str] = set()
    dedup_requested = False

    reasons: List[str] = []

    for rec in selected_recs:
        act = rec.get("action_type")
        params = rec.get("action_params", {})

        if act == "FEATURE_ABLATION":
            feats = params.get("features", [])
            features_to_drop.update(feats)
            reasons.append(f"Ablate shortcut feature(s): {', '.join(feats)}")

        elif act == "DROP_CONSTANT_FEATURES":
            feats = params.get("features", [])
            features_to_drop.update(feats)
            reasons.append(f"Drop {len(feats)} constant feature(s)")

        elif act == "IMPUTE_NUMERIC":
            cols = params.get("columns", [])
            impute_cols.update(cols)
            reasons.append(f"Median impute {len(cols)} missing column(s)")

        elif act == "CLEAN_INFINITE":
            cols = params.get("columns", [])
            clean_inf_cols.update(cols)
            reasons.append(f"Cap infinite values in {len(cols)} column(s)")

        elif act == "DEDUPLICATE_TRAIN":
            dedup_requested = True
            reasons.append("Deduplicate redundant training flows")

        elif act == "FLOW_QUARANTINE":
            rule_name = params.get("rule", "quarantine_ephemeral_ports")
            target_classes = params.get("classes") or [c for c in classes if str(c) != benign_label]
            cond_mask = _evaluate_quarantine_mask(
                df=train_df,
                rule_name=rule_name,
                target_classes=target_classes,
                cfg=cfg,
                ds=ds,
            )
            q_ids = set(train_df.loc[cond_mask, "__row_id"])
            quarantined_row_ids.update(q_ids)
            reasons.append(f"Quarantine {len(q_ids)} flows matching '{rule_name}'")

    # Evaluate deduplication on training rows
    if dedup_requested:
        feature_cols_for_dup = [
            c for c in train_df.columns
            if c not in (label_col, "__row_id") and c not in features_to_drop
        ]
        dup_mask = train_df[feature_cols_for_dup].duplicated()
        dup_ids = set(train_df.loc[dup_mask, "__row_id"])
        quarantined_row_ids.update(dup_ids)

    # Calculate surviving training rows
    surviving_train = train_df[~train_df["__row_id"].isin(quarantined_row_ids)]
    after_train_size = len(surviving_train)
    affected_rows_count = len(quarantined_row_ids)

    by_class = {}
    for c in classes:
        b_cnt = class_before[str(c)]
        a_cnt = int((surviving_train[label_col] == c).sum())
        ret = (a_cnt / b_cnt) if b_cnt > 0 else 1.0
        by_class[str(c)] = {"before": b_cnt, "after": a_cnt, "retention": round(ret, 4)}

    # Cluster retention is evaluated for real (previously this was always empty for composite plans).
    by_cluster = _composite_cluster_retention(
        train_df, set(surviving_train["__row_id"]), ds, split, classes, cfg
    )

    # Data quality before and after metrics
    feature_cols = [c for c in df.columns if c not in (label_col, "__row_id")]
    missing_before = int(train_df[feature_cols].isna().sum().sum())
    missing_after = 0 if impute_cols else missing_before

    inf_before = int(np.isinf(train_df.select_dtypes(include=[np.number])).sum().sum())
    inf_after = 0 if clean_inf_cols else inf_before

    dup_before = int(train_df[feature_cols].duplicated().sum())
    dup_after = 0 if dedup_requested else dup_before

    features_changed_list = sorted(list(features_to_drop))

    preview_id = f"plan_{uuid.uuid4().hex[:8]}"

    preview: Dict[str, Any] = {
        "_quarantined_row_ids": sorted(int(i) for i in quarantined_row_ids),  # internal: exact rows to exclude on apply
        "preview_id": preview_id,
        "base_view_hash": view.get("view_hash"),
        "feature_counts": {
            "original": len([c for c in df.columns if c not in (label_col, "__row_id")]) - len(view.get("excluded_features", [])),
            "remaining": len([c for c in df.columns if c not in (label_col, "__row_id")]) - len(set(view.get("excluded_features", [])) | features_to_drop),
        },
        "test_integrity": verify_test_integrity(ds, split, expected_fingerprint=original_test_fingerprint),
        "action": "COMPOSITE_REPAIR_PLAN",
        "params": {
            "features_to_drop": features_changed_list,
            "impute_cols": sorted(list(impute_cols)),
            "clean_inf_cols": sorted(list(clean_inf_cols)),
            "dedup_requested": dedup_requested,
            "quarantined_count": affected_rows_count,
            "selected_rec_ids": [r.get("id") for r in selected_recs if r.get("id")],
        },
        "reason": "; ".join(reasons) if reasons else "No changes selected",
        "affected": {
            "n_rows": affected_rows_count,
            "by_class": by_class,
            "by_cluster": by_cluster,
        },
        "feature_changes": features_changed_list,
        "expected_train_size": {
            "before": before_train_size,
            "after": after_train_size,
        },
        "data_quality_delta": {
            "missing_values": {"before": missing_before, "after": missing_after},
            "infinite_values": {"before": inf_before, "after": inf_after},
            "duplicate_records": {"before": dup_before, "after": dup_after},
            "features_removed": len(features_changed_list),
        },
    }

    # Execute RSM authorization
    preview["plan_hash"] = compute_plan_hash(preview)
    preview["rsm_report"] = check_rsm(preview, policy=cfg.get("rsm", {}).get("policy") if cfg else None)

    return preview


def apply_repair_plan(
    ds: Dict[str, Any],
    split: Dict[str, Any],
    view: Dict[str, Any],
    preview: Dict[str, Any],
    approval: Dict[str, Any],
    run_id: str,
    cfg: Optional[Dict[str, Any]] = None,
    expected_plan_hash: Optional[str] = None,
) -> Tuple[Dict[str, Any], Dict[str, Any], Dict[str, Any]]:
    """Execute approved composite repair plan, transition TrainingView, and export versioned dataset.

    Returns:
        (new_view, change_log_entry, export_metadata)
    """
    # 0. Preview must describe the active dataset version, and the locked test set must be intact.
    #    These checks are independent of (and run before) the RSM decision: RSM PASS never overrides them.
    assert_preview_current(preview, view, expected_plan_hash)
    pre_integrity = verify_test_integrity(
        ds, split, expected_fingerprint=(preview.get("test_integrity") or {}).get("original_fingerprint")
    )
    if pre_integrity["status"] != "VERIFIED":
        raise SmellScopeError(
            code=E_TEST_INTEGRITY,
            message=f"Locked test-set integrity check failed: {pre_integrity['verification_outcome']}",
            details={"test_integrity": pre_integrity},
        )

    # 1. Independent backend RSM validation
    rsm_report = check_rsm(preview, policy=cfg.get("rsm", {}).get("policy") if cfg else None)

    if rsm_report["status"] == "BLOCK":
        block_msg = "; ".join(b["message"] for b in rsm_report["blocks"])
        raise SmellScopeError(
            code=E_RSM_BLOCK,
            message=f"Repair plan blocked by RSM safety monitor: {block_msg}",
            details={"rsm_report": rsm_report},
        )

    if rsm_report["status"] == "WARN" and not approval.get("warning_ack", False):
        warn_msg = "; ".join(w["message"] for w in rsm_report["warnings"])
        raise SmellScopeError(
            code=E_RSM_WARN_UNACKED,
            message=f"Repair plan triggered RSM warnings that require explicit user acknowledgment: {warn_msg}",
            details={"rsm_report": rsm_report},
        )

    if not approval.get("approved", False):
        raise SmellScopeError(
            code=E_CONFIG,
            message="Repair plan execution requires user approval.",
            details={"approval": approval},
        )

    df = ds["df"]
    label_col = ds["label_col"]
    params = preview["params"]

    current_train_ids = list(view["_included_row_ids"])
    current_excluded_features = list(view["excluded_features"])

    features_to_drop = set(params.get("features_to_drop", []))
    new_excluded_features = sorted(list(set(current_excluded_features) | features_to_drop))

    # Identify rows to exclude (quarantine / dedup)
    train_subset = df[df["__row_id"].isin(current_train_ids)].copy()
    quarantined_ids: set[int] = set()

    # Apply exactly the rows the previewed plan selected (dedup + quarantine), restricted to the
    # active training view. Test rows can never be in this set (asserted below).
    current_train_set = set(current_train_ids)
    quarantined_ids.update(
        int(i) for i in preview.get("_quarantined_row_ids", []) if int(i) in current_train_set
    )

    new_train_ids = [rid for rid in current_train_ids if rid not in quarantined_ids]

    # Verify locked test set is strictly untouched
    assert_test_untouched(split, new_train_ids)
    post_integrity = verify_test_integrity(
        ds, split, expected_fingerprint=pre_integrity["original_fingerprint"], planned_train_ids=new_train_ids
    )
    if post_integrity["status"] != "VERIFIED":
        raise SmellScopeError(
            code=E_TEST_INTEGRITY,
            message=f"Locked test-set integrity check failed: {post_integrity['verification_outcome']}",
            details={"test_integrity": post_integrity},
        )

    # The data state must match what was previewed (and what RSM evaluated).
    expected_after = (preview.get("expected_train_size") or {}).get("after")
    if expected_after is not None and expected_after != len(new_train_ids):
        raise SmellScopeError(
            code=E_STALE_PREVIEW,
            message="The training data no longer matches the previewed state. Generate a new preview and safety check.",
            details={"expected_rows": expected_after, "actual_rows": len(new_train_ids)},
        )
    new_train_set = set(new_train_ids)
    actual_by_class: Dict[str, Any] = {}
    train_label_series = df.loc[df["__row_id"].isin(set(current_train_ids)), [label_col, "__row_id"]]
    for cls_value, grp in train_label_series.groupby(label_col):
        before_n = len(grp)
        after_n = int(grp["__row_id"].isin(new_train_set).sum())
        actual_by_class[str(cls_value)] = {
            "before": before_n, "after": after_n,
            "retention": round(after_n / before_n, 4) if before_n else 1.0,
        }

    # Compute new view hash
    split_hash = split["split_hash"]
    inc_hasher = hashlib.sha256()
    inc_hasher.update(",".join(map(str, sorted(new_train_ids))).encode("utf-8"))
    included_hash = inc_hasher.hexdigest()
    new_view_hash = _compute_view_hash(new_train_ids, new_excluded_features, split_hash)

    curr_num = int(view["view_id"].replace("view_", "")) if "view_" in view["view_id"] else 0
    new_view_id = f"view_{curr_num + 1:04d}"

    entry_id = f"log_{uuid.uuid4().hex[:8]}"
    change_log_entry: Dict[str, Any] = {
        "entry_id": entry_id,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "action": preview["action"],
        "view_id": new_view_id,
        "parent_view_id": view["view_id"],
        "reason": preview.get("reason", "Approved dataset repair plan"),
        "params": params,
        "split_hash": split_hash,
        "view_hash": new_view_hash,
        "rsm_status": rsm_report["status"],
        "warnings": rsm_report["warnings"],
        "approval": approval,
    }

    # Construct the actual exported corrected dataset dataframe
    # 1. Partitions
    corrected_train = df[df["__row_id"].isin(new_train_ids)].copy()
    val_rows = df[df["__row_id"].isin(split.get("val_ids", []))].copy()
    test_rows = df[df["__row_id"].isin(split["test_ids"])].copy()

    # Clean infinite values (clip to 99th and 1st percentile of finite training distribution)
    clean_inf_cols = params.get("clean_inf_cols", [])
    for c in clean_inf_cols:
        if c in corrected_train.columns and pd.api.types.is_numeric_dtype(corrected_train[c]):
            finite_train = corrected_train.loc[np.isfinite(corrected_train[c]), c]
            if len(finite_train) > 0:
                cap_max = float(finite_train.quantile(0.99))
                cap_min = float(finite_train.quantile(0.01))
                corrected_train[c] = corrected_train[c].replace([np.inf], cap_max).replace([-np.inf], cap_min)
                if c in val_rows.columns:
                    val_rows[c] = val_rows[c].replace([np.inf], cap_max).replace([-np.inf], cap_min)
                if c in test_rows.columns:
                    test_rows[c] = test_rows[c].replace([np.inf], cap_max).replace([-np.inf], cap_min)

    # Apply train median imputation
    impute_cols = params.get("impute_cols", [])
    imputed_medians = {}
    for c in impute_cols:
        if c in corrected_train.columns and pd.api.types.is_numeric_dtype(corrected_train[c]):
            med = float(corrected_train[c].median())
            imputed_medians[c] = med
            corrected_train[c] = corrected_train[c].fillna(med)
            if c in val_rows.columns:
                val_rows[c] = val_rows[c].fillna(med)
            if c in test_rows.columns:
                test_rows[c] = test_rows[c].fillna(med)

    # Drop excluded features from all partitions
    remaining_cols = [c for c in df.columns if c not in new_excluded_features and c != "__row_id"]
    parts_to_concat = [corrected_train[remaining_cols]]
    if len(val_rows) > 0:
        parts_to_concat.append(val_rows[remaining_cols])
    if len(test_rows) > 0:
        parts_to_concat.append(test_rows[remaining_cols])
    corrected_full = pd.concat(parts_to_concat, ignore_index=True)

    # Determine whether changes actually occurred
    n_rows_dropped = len(quarantined_ids)
    n_features_dropped = len(features_to_drop)
    n_imputed = len(impute_cols)
    n_inf_cleaned = len(clean_inf_cols)
    new_features_dropped = len(features_to_drop - set(current_excluded_features))
    has_modifications = (n_rows_dropped > 0 or new_features_dropped > 0 or n_imputed > 0 or n_inf_cleaned > 0)

    if not has_modifications:
        no_change_record = build_rsm_record(
            preview, rsm_report, approval, post_integrity, outcome="NO_CHANGE",
            transformation_id=None, dataset_version=None, actual_class_retention=actual_by_class,
        )
        change_log_entry.update({"status": "NO_CHANGE", "view_id": view["view_id"], "rsm_record": no_change_record})
        return view, change_log_entry, {
            "rsm_record": no_change_record,
            "file_path": None,
            "filename": None,
            "sha256": view.get("view_hash"),
            "total_rows": len(corrected_full),
            "total_columns": len(remaining_cols),
            "view_id": view["view_id"],
            "status": "NO_CHANGE",
            "outcome": "NO_CHANGE",
            "explanation": "Selected repairs produced no data modifications; no new dataset version was created.",
            "created_at": datetime.now(timezone.utc).isoformat(),
        }

    # Save versioned dataset file to disk
    repaired_dir = Path("./data/repaired")
    repaired_dir.mkdir(parents=True, exist_ok=True)
    export_csv_path = repaired_dir / f"corrected_{run_id}_{new_view_id}.csv"
    corrected_full.to_csv(export_csv_path, index=False)

    # Compute SHA-256 fingerprint
    hasher = hashlib.sha256()
    with open(export_csv_path, "rb") as f:
        while chunk := f.read(65536):
            hasher.update(chunk)
    file_sha256 = hasher.hexdigest()

    new_view: Dict[str, Any] = {
        "view_id": new_view_id,
        "parent_view_id": view["view_id"],
        "split_hash": split_hash,
        "n_included": len(new_train_ids),
        "included_hash": included_hash,
        "excluded_features": new_excluded_features,
        "quarantined_count": view["quarantined_count"] + len(quarantined_ids),
        "view_hash": new_view_hash,
        "_included_row_ids": new_train_ids,
        "_imputations": {str(k): float(v) for k, v in imputed_medians.items()},
        "_clean_inf_cols": list(clean_inf_cols),
        "_repaired_file": str(export_csv_path),
    }

    applied_record = build_rsm_record(
        preview, rsm_report, approval, post_integrity, outcome="APPLIED",
        transformation_id=entry_id, dataset_version=new_view_id, actual_class_retention=actual_by_class,
    )
    change_log_entry["rsm_record"] = applied_record

    export_metadata: Dict[str, Any] = {
        "file_path": str(export_csv_path.resolve()),
        "filename": export_csv_path.name,
        "sha256": file_sha256,
        "total_rows": len(corrected_full),
        "total_columns": len(remaining_cols),
        "view_id": new_view_id,
        "status": "MODIFIED",
        "outcome": "APPLIED",
        "rsm_record": applied_record,
        "explanation": (
            f"Successfully applied repair plan: {preview.get('reason', 'repaired dataset')}"
            if has_modifications
            else "Selected repairs produced no data modifications (no eligible issues or features were modified)."
        ),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }

    return new_view, change_log_entry, export_metadata


def get_dataset_comparison(
    ds: Dict[str, Any],
    split: Dict[str, Any],
    original_view: Dict[str, Any],
    remediated_view: Dict[str, Any],
    cfg: Optional[Dict[str, Any]] = None,
    target_class: Optional[str] = None,
    original_audit: Optional[Dict[str, Any]] = None,
    reaudit: Optional[Dict[str, Any]] = None,
    run_id: Optional[str] = None,
    eval_partition: str = "validation",
) -> Dict[str, Any]:
    """Compute comprehensive Original vs Corrected dataset comparison covering:
    - Data Quality Comparison (rows, cols, missing, infinite, duplicates, class distribution)
    - Machine Learning Benchmark on Locked Test Set (Accuracy, Precision, Recall, Macro F1, Weighted F1, Confusion Matrix)
    - Test-Set Integrity Guarantee (same_test_ids=True)
    """
    df = ds["df"]
    label_col = ds["label_col"]

    orig_train_ids = set(original_view["_included_row_ids"])
    rem_train_ids = set(remediated_view["_included_row_ids"])

    orig_df = df[df["__row_id"].isin(orig_train_ids)].copy()
    rem_df = df[df["__row_id"].isin(rem_train_ids)].copy()

    # Apply view transformations (imputation and infinite clipping)
    imputations = remediated_view.get("_imputations", {})
    for col, med in imputations.items():
        if col in rem_df.columns:
            rem_df[col] = rem_df[col].fillna(med)

    clean_inf_cols = remediated_view.get("_clean_inf_cols", [])
    for col in clean_inf_cols:
        if col in rem_df.columns and pd.api.types.is_numeric_dtype(rem_df[col]):
            finite_vals = rem_df.loc[np.isfinite(rem_df[col]), col]
            if len(finite_vals) > 0:
                cap_max = float(finite_vals.quantile(0.99))
                cap_min = float(finite_vals.quantile(0.01))
                rem_df[col] = rem_df[col].replace([np.inf], cap_max).replace([-np.inf], cap_min)

    all_feat_cols = [c for c in df.columns if c not in (label_col, "__row_id")]
    orig_features = [f for f in all_feat_cols if f not in original_view["excluded_features"]]
    rem_features = [f for f in all_feat_cols if f not in remediated_view["excluded_features"]]

    # Data Quality Stats Before vs After
    dq_before = {
        "total_rows": len(orig_df),
        "total_columns": len(orig_features),
        "missing_values": int(orig_df[orig_features].isna().sum().sum()),
        "infinite_values": int(np.isinf(orig_df[orig_features].select_dtypes(include=[np.number])).sum().sum()),
        "duplicate_records": int(orig_df[orig_features].duplicated().sum()),
        "class_distribution": {str(k): int(v) for k, v in orig_df[label_col].value_counts().items()},
    }

    dq_after = {
        "total_rows": len(rem_df),
        "total_columns": len(rem_features),
        "missing_values": int(rem_df[rem_features].isna().sum().sum()),
        "infinite_values": int(np.isinf(rem_df[rem_features].select_dtypes(include=[np.number])).sum().sum()),
        "duplicate_records": int(rem_df[rem_features].duplicated().sum()),
        "class_distribution": {str(k): int(v) for k, v in rem_df[label_col].value_counts().items()},
    }

    dq_delta = {
        "rows": dq_after["total_rows"] - dq_before["total_rows"],
        "columns": dq_after["total_columns"] - dq_before["total_columns"],
        "missing_values": dq_after["missing_values"] - dq_before["missing_values"],
        "infinite_values": dq_after["infinite_values"] - dq_before["infinite_values"],
        "duplicate_records": dq_after["duplicate_records"] - dq_before["duplicate_records"],
    }

    # Run locked ML benchmark
    ml_rebenchmark = rebenchmark(
        ds=ds,
        split=split,
        original_view=original_view,
        remediated_view=remediated_view,
        cfg=cfg,
        target_class=target_class,
        run_id=run_id,
        eval_partition=eval_partition,
    )

    # Comprehensive before vs after 4-dimension dataset assessment
    from smellscope.scoring import compute_overall_dataset_assessment

    # Both sides are scored through the same audit-derived path so they are directly comparable
    # (and the "before" side matches the authoritative /scores endpoint). Without a re-audit of
    # the corrected view the audit-dependent dimensions carry reduced evidence coverage instead
    # of silently reusing the original data's audit.
    orig_score_df = train_view_dataframe(ds, split, original_view)
    rem_score_df = train_view_dataframe(ds, split, remediated_view)
    before_scores = compute_overall_dataset_assessment(
        df=orig_score_df,
        label_col=label_col,
        benign_label=ds.get("benign_label", "BENIGN"),
        audit_result=original_audit,
        split=split,
        roles=roles_for_frame(ds, orig_score_df),
        cfg=cfg,
    )

    same_view = original_view["view_id"] == remediated_view["view_id"]
    after_scores = compute_overall_dataset_assessment(
        df=rem_score_df,
        label_col=label_col,
        benign_label=ds.get("benign_label", "BENIGN"),
        audit_result=(original_audit if same_view else reaudit),
        split=split,
        roles=roles_for_frame(ds, rem_score_df),
        cfg=cfg,
    )

    scores_delta = {
        "overall_score": round(after_scores["overall_score"] - before_scores["overall_score"], 2),
        "data_quality": round(
            after_scores["dimensions"]["data_quality"]["score"]
            - before_scores["dimensions"]["data_quality"]["score"],
            2,
        ),
        "nids_suitability": round(
            after_scores["dimensions"]["nids_suitability"]["score"]
            - before_scores["dimensions"]["nids_suitability"]["score"],
            2,
        ),
        "shortcut_risk": round(
            after_scores["dimensions"]["shortcut_risk"]["score"]
            - before_scores["dimensions"]["shortcut_risk"]["score"],
            2,
        ),
        "evaluation_reliability": round(
            after_scores["dimensions"]["evaluation_reliability"]["score"]
            - before_scores["dimensions"]["evaluation_reliability"]["score"],
            2,
        ),
    }

    # Detailed row diff
    n_removed_rows = len(orig_train_ids - rem_train_ids)
    n_modified_rows = len(orig_train_ids.intersection(rem_train_ids)) if (len(imputations) > 0 or len(clean_inf_cols) > 0) else 0
    n_unchanged_rows = max(0, len(rem_df) - n_modified_rows)
    row_diff = {
        "original_rows": len(orig_df),
        "retained_rows": len(rem_df),
        "modified_rows": n_modified_rows,
        "removed_rows": n_removed_rows,
        "quarantined_rows": n_removed_rows,
        "added_rows": 0,
        "unchanged_rows": n_unchanged_rows,
    }

    # Detailed feature diff
    feature_diff = {
        "original_count": len(orig_features),
        "improved_count": len(rem_features),
        "features_retained": len(rem_features),
        "features_excluded": remediated_view.get("excluded_features", []),
        "features_transformed": sorted(list(set(list(imputations.keys()) + clean_inf_cols))),
    }

    # Detailed transformation explanations
    applied_transformations = []
    if remediated_view.get("excluded_features"):
        applied_transformations.append({
            "name": "Counterfactual Feature Ablation (R1)",
            "problem": "Dominant Shortcut Feature (HDF/SFI)",
            "action": f"Ablated {len(remediated_view['excluded_features'])} shortcut feature(s): {', '.join(remediated_view['excluded_features'])}",
            "affected_records": len(rem_df),
            "affected_features": remediated_view["excluded_features"],
            "reason": "Prevents classifier from memorizing synthetic experimental artifacts and single-port shortcuts.",
            "impact_on_metric": "Reduces Shortcut and Leakage Risk; forces learning on semantic payload telemetry.",
            "negative_side_effect": "Test accuracy on static synthetic benchmark may decrease slightly as model can no longer rely on trivial port shortcuts.",
        })
    if n_removed_rows > 0:
        applied_transformations.append({
            "name": "Duplicate Flow Deduplication",
            "problem": "Duplicate flow records inflating evaluation metrics artificially",
            "action": f"Pruned {n_removed_rows} duplicate flow instances from training partition",
            "affected_records": n_removed_rows,
            "affected_features": [label_col],
            "reason": "Eliminates repeated synthetic records that cause artificial overfitting across splits.",
            "impact_on_metric": "Improves Data Quality score and evaluation reliability.",
            "negative_side_effect": f"Reduces training partition row count by {n_removed_rows} records.",
        })
    if clean_inf_cols:
        applied_transformations.append({
            "name": "Infinite Float Value Normalization",
            "problem": "Unbounded float values in flow rate telemetry",
            "action": f"Capped infinite float values across {len(clean_inf_cols)} column(s) at 99th/1st percentiles",
            "affected_records": len(rem_df),
            "affected_features": clean_inf_cols,
            "reason": "Prevents numerical overflow and gradient instability in estimators.",
            "impact_on_metric": "Zero infinite values remaining in corrected view.",
            "negative_side_effect": "None — bounds extreme numeric spikes safely.",
        })
    if imputations:
        applied_transformations.append({
            "name": "Locked Median Missing Value Imputation",
            "problem": "Missing/NaN telemetry values in feature columns",
            "action": f"Imputed missing entries across {len(imputations)} column(s) using partition-locked training medians",
            "affected_records": len(rem_df),
            "affected_features": list(imputations.keys()),
            "reason": "Preserves informative records that would otherwise be discarded due to isolated NaN telemetry.",
            "impact_on_metric": "Zero missing values remaining in dataset.",
            "negative_side_effect": "Slight reduction in variance for imputed columns.",
        })

    # Confusion matrix comparison with normalized percentages
    cm_before = ml_rebenchmark.get("before", {}).get("confusion_matrix", [])
    cm_after = ml_rebenchmark.get("after", {}).get("confusion_matrix", [])
    labels_before = ml_rebenchmark.get("before", {}).get("labels", [])
    labels_after = ml_rebenchmark.get("after", {}).get("labels", [])

    def _normalize_cm(cm):
        if not cm:
            return []
        arr = np.array(cm, dtype=float)
        row_sums = arr.sum(axis=1, keepdims=True)
        row_sums[row_sums == 0] = 1.0
        norm = (arr / row_sums) * 100.0
        return np.round(norm, 1).tolist()

    confusion_matrix_comparison = {
        "labels": labels_before or labels_after,
        "before": cm_before,
        "after": cm_after,
        "before_pct": _normalize_cm(cm_before),
        "after_pct": _normalize_cm(cm_after),
    }

    # Evidence-based verdict: report what was measured, never what was hoped for.
    def _num(v):
        return None if v is None else float(v)

    acc_before = _num(ml_rebenchmark.get("before", {}).get("acc"))
    acc_after = _num(ml_rebenchmark.get("after", {}).get("acc"))
    f1_before = _num(ml_rebenchmark.get("before", {}).get("f1"))
    f1_after = _num(ml_rebenchmark.get("after", {}).get("f1"))

    score_labels = [
        ("data_quality", "Data Quality", True),
        ("nids_suitability", "NIDS Suitability", True),
        ("shortcut_risk", "Shortcut Risk", False),
        ("evaluation_reliability", "Evaluation Reliability", True),
    ]
    improved, worsened, unchanged = [], [], []
    for key, label, higher_better in score_labels:
        d = scores_delta.get(key, 0.0) or 0.0
        if abs(d) < 0.5:
            unchanged.append(label)
        elif (d > 0) == higher_better:
            improved.append(f"{label} ({d:+.1f})")
        else:
            worsened.append(f"{label} ({d:+.1f})")

    # The comparison is on the validation partition during development; only the explicit final
    # evaluation scores the locked test. The wording must say which one was measured.
    eval_part = ml_rebenchmark.get("evaluation_partition") or ml_rebenchmark.get("before", {}).get("evaluation_partition")
    part_label = "Locked-test" if eval_part == "test" else "Validation"
    part_phrase = "locked test" if eval_part == "test" else "validation"

    modified_anything = bool(applied_transformations)
    if same_view or not modified_anything:
        verdict_type = "NO_CHANGE"
        verdict_summary = "No repair has been applied (or the applied repairs changed nothing), so there is nothing to compare."
    else:
        if improved and not worsened:
            verdict_type = "IMPROVED"
        elif worsened and not improved:
            verdict_type = "WORSENED"
        elif improved and worsened:
            verdict_type = "MIXED"
        else:
            verdict_type = "NO_MEASURABLE_CHANGE"
        parts = []
        if acc_before is not None and acc_after is not None:
            parts.append(f"{part_label} accuracy {acc_before:.1%} -> {acc_after:.1%} ({acc_after - acc_before:+.1%})")
        if f1_before is not None and f1_after is not None:
            parts.append(f"macro F1 {f1_before:.3f} -> {f1_after:.3f}")
        parts.append("improved: " + (", ".join(improved) or "none"))
        parts.append("worsened: " + (", ".join(worsened) or "none"))
        verdict_summary = "; ".join(parts) + "."
        if reaudit is None:
            verdict_summary += " Corrected-view scores were computed without a completed re-audit and carry reduced evidence coverage."

    notes = []
    for tag, a_ in (("original", acc_before), ("corrected", acc_after)):
        if a_ is not None and a_ >= 0.999:
            notes.append(
                f"The {tag} model reaches ~100% {part_phrase} accuracy; this warrants investigation (leakage, "
                "duplicate or trivially separable classes) rather than being treated as evidence of quality."
            )
    if acc_before is not None and acc_after is not None and acc_after < acc_before - 0.01:
        notes.append(
            "Accuracy decreased after repair. This is consistent with, but does not by itself prove, reduced reliance on "
            "removed shortcut features; lower accuracy is not automatically better."
        )

    scientific_verdict = {
        "verdict_type": verdict_type,
        "summary": verdict_summary,
        "scores_improved": improved,
        "scores_worsened": worsened,
        "scores_unchanged": unchanged,
        "problems_corrected": [t["problem"] for t in applied_transformations],
        "problems_remaining": [
            "Issues not covered by the selected repairs may remain in the corrected view; review the re-audit findings.",
            ("The locked test partition is deliberately untouched, so test-side artifacts (if any) are not removed." if eval_part == "test" else "The locked test partition was not read for this comparison; it is scored only by the final evaluation."),
        ] + notes,
        "what_this_proves": "Shows measured differences between the original and corrected training views evaluated on the same " + part_phrase + " rows.",
        "what_this_does_not_prove": "Does not prove the corrected dataset is better in general, nor generalisation to unseen traffic or attacks; results come from one split and one seed.",
    }

    return {
        "scores": {
            "before": before_scores,
            "after": after_scores,
            "delta": scores_delta,
        },
        "data_quality": {
            "before": dq_before,
            "after": dq_after,
            "delta": dq_delta,
        },
        "ml_benchmark": ml_rebenchmark,
        "test_integrity": {
            "same_test_ids": bool(ml_rebenchmark.get("same_test_ids")),
            "evaluation_partition": eval_partition,
            "test_sample_count": len(split.get("val_ids" if eval_partition == "validation" else "test_ids", [])),
            "test_fingerprint": ml_rebenchmark.get("test_fingerprint"),
            "split_hash": split.get("split_hash"),
            "status": (
                ("LOCKED_TEST_VERIFIED" if eval_partition == "test" else "VALIDATION_VERIFIED")
                if ml_rebenchmark.get("same_test_ids") else "TEST_SET_MISMATCH"
            ),
        },
        "reaudit": {
            "performed": reaudit is not None,
            "run_id": (reaudit or {}).get("run_id"),
            "classes_audited": len((reaudit or {}).get("classes", [])),
            "runtime_seconds": ((reaudit or {}).get("runtime") or {}).get("total_seconds"),
        },
        "view_lineage": {
            "original_view_id": original_view["view_id"],
            "corrected_view_id": remediated_view["view_id"],
            "excluded_features": remediated_view["excluded_features"],
        },
        "row_diff": row_diff,
        "feature_diff": feature_diff,
        "applied_transformations": applied_transformations,
        "confusion_matrix_comparison": confusion_matrix_comparison,
        "scientific_verdict": scientific_verdict,
    }



def build_view_dataframe(ds: Dict[str, Any], split: Dict[str, Any], view: Dict[str, Any]) -> pd.DataFrame:
    """Materialise a corrected training view as a full dataframe (train view + untouched val/test).

    Imputation values and infinite-value caps are derived from the view's training rows only.
    Excluded features are dropped from every partition.
    """
    df = ds["df"]
    keep_ids = set(view["_included_row_ids"]) | set(split.get("val_ids", [])) | set(split["test_ids"])
    out = df[df["__row_id"].isin(keep_ids)].copy()
    train_mask = out["__row_id"].isin(set(view["_included_row_ids"]))

    for col, med in view.get("_imputations", {}).items():
        if col in out.columns:
            out[col] = out[col].fillna(med)
    for col in view.get("_clean_inf_cols", []):
        if col in out.columns and pd.api.types.is_numeric_dtype(out[col]):
            finite = out.loc[train_mask & np.isfinite(out[col]), col]
            if len(finite) > 0:
                out[col] = out[col].replace([np.inf], float(finite.quantile(0.99))).replace(
                    [-np.inf], float(finite.quantile(0.01))
                )
    return out.drop(columns=[c for c in view.get("excluded_features", []) if c in out.columns])


def train_view_dataframe(ds: Dict[str, Any], split: Dict[str, Any], view: Dict[str, Any]) -> pd.DataFrame:
    """Training rows of a view with imputation/capping applied and excluded features dropped.

    This is the single definition of "the data a view trains on"; scoring, comparison and
    re-audit all use it so their numbers describe exactly the same data.
    """
    full = build_view_dataframe(ds, split, view)
    return full[full["__row_id"].isin(set(view["_included_row_ids"]))].copy()


def roles_for_frame(ds: Dict[str, Any], frame: pd.DataFrame) -> Dict[str, Any]:
    """Column roles restricted to columns that still exist in ``frame``."""
    return {k: (v if (v is None or v in frame.columns) else None) for k, v in (ds.get("column_roles") or {}).items()}


def reaudit_view(
    ds: Dict[str, Any],
    split: Dict[str, Any],
    view: Dict[str, Any],
    cfg: Optional[Dict[str, Any]] = None,
    classes: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """Re-run the full research audit on a corrected training view.

    The locked validation and test partitions are reused unchanged; only the training
    partition differs (rows quarantined by the repair plan are removed). The result is not
    persisted as a new run.
    """
    from smellscope.pipeline.orchestrator import run_audit

    view_df = build_view_dataframe(ds, split, view)
    roles = {k: (v if (v is None or v in view_df.columns) else None) for k, v in (ds.get("column_roles") or {}).items()}
    ds_view = {**ds, "df": view_df, "column_roles": roles}
    split_view = {**split, "train_ids": sorted(int(i) for i in view["_included_row_ids"])}
    return run_audit(
        ds=ds_view,
        classes=classes,
        cfg=cfg,
        run_id=f"reaudit_{view['view_id']}",
        split_override=split_view,
        persist=False,
    )
