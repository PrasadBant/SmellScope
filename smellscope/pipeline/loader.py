"""Dataset loader and validator conforming to Shared Contract v1.0 Section 2.4."""

from __future__ import annotations

import hashlib
import os
from pathlib import Path
from typing import Any, Dict, Optional

import numpy as np
import pandas as pd

from smellscope.core.errors import (
    E_BENIGN_LABEL_MISSING,
    E_FILE,
    E_LABEL_COLUMN,
    E_SCHEMA,
    SmellScopeError,
)


_CSV_ENCODINGS = ("utf-8", "cp1252", "latin-1")


def read_csv_resilient(path: Any, **kwargs: Any) -> tuple[pd.DataFrame, str]:
    """Read a CSV, trying UTF-8 first and then the legacy encodings real NIDS exports use.

    Public benchmarks such as CIC-IDS-2017 are frequently not UTF-8. The encoding that worked is
    returned so it can be recorded in the dataset's provenance instead of being applied silently.
    """
    last_error: Exception | None = None
    for encoding in _CSV_ENCODINGS:
        try:
            return pd.read_csv(path, encoding=encoding, **kwargs), encoding
        except UnicodeDecodeError as exc:
            last_error = exc
    assert last_error is not None  # latin-1 decodes any byte sequence, so this is unreachable
    raise last_error


def _infer_schema_id(columns: list[str]) -> str:
    """Infer dataset schema identifier based on recognized column patterns."""
    col_set = {c.strip().lower() for c in columns}
    if "destination port" in col_set and "flow duration" in col_set:
        return "cic-ids-2017"
    if "dsport" in col_set and "dur" in col_set:
        return "unsw-nb15"
    if any("planted" in c for c in col_set):
        return "synthetic-planted"
    return "unknown"


def _infer_column_roles(columns: list[str], schema_id: str) -> Dict[str, Optional[str]]:
    """Infer specialized column roles (dst_port, timestamp, group) for heuristics."""
    roles: Dict[str, Optional[str]] = {"dst_port": None, "timestamp": None, "group": None}
    for col in columns:
        clow = col.strip().lower()
        if roles["dst_port"] is None:
            if schema_id == "cic-ids-2017" and clow == "destination port":
                roles["dst_port"] = col
            elif schema_id == "unsw-nb15" and clow == "dsport":
                roles["dst_port"] = col
            elif clow in ("destination port", "dst_port", "dstport", "port_dst"):
                roles["dst_port"] = col

        if roles["timestamp"] is None:
            if "timestamp" in clow or clow in ("time", "sttl"):
                roles["timestamp"] = col

        if roles["group"] is None:
            if clow in ("group", "provenance", "source", "batch", "day"):
                roles["group"] = col

    return roles


def load_dataset(
    path_or_sample_id: str,
    label_col: str,
    benign_label: str = "BENIGN",
    cfg: Optional[Dict[str, Any]] = None,
    allow_single_class: bool = True,
) -> Dict[str, Any]:
    """Load, clean, standardize and validate an intrusion detection dataset.

    Conforms to Shared Contract v1.0 Section 2.4.

    Args:
        path_or_sample_id: Path to CSV or Parquet file, or sample ID.
        label_col: Name of the ground truth label column.
        benign_label: String value representing the benign/normal class.
        cfg: Optional configuration dictionary containing subsampling settings.

    Returns:
        LoadedDataset dictionary.

    Raises:
        SmellScopeError: E_FILE, E_LABEL_COLUMN, E_BENIGN_LABEL_MISSING, E_SCHEMA.
    """
    cfg = cfg or {}
    sample_dir = os.environ.get("SMELLSCOPE_DATA_DIR", "./data")

    # Resolve file path
    target_path = Path(path_or_sample_id)
    if not target_path.exists():
        # Check samples directory
        sample_path = Path(sample_dir) / "samples" / path_or_sample_id
        if sample_path.exists():
            target_path = sample_path
        elif not path_or_sample_id.endswith((".csv", ".parquet")):
            for ext in (".parquet", ".csv"):
                cand = Path(sample_dir) / "samples" / f"{path_or_sample_id}{ext}"
                if cand.exists():
                    target_path = cand
                    break

    if not target_path.exists():
        raise SmellScopeError(
            code=E_FILE,
            message=f"Dataset file not found: {path_or_sample_id}",
            details={"path": str(target_path)},
        )

    # Validate file extension
    suffix = target_path.suffix.lower()
    if suffix not in (".csv", ".parquet"):
        raise SmellScopeError(
            code=E_FILE,
            message=f"Unsupported file format '{suffix}'. Only .csv and .parquet are supported.",
            details={"path": str(target_path), "format": suffix},
        )

    # Compute raw sha256
    hasher = hashlib.sha256()
    with open(target_path, "rb") as f:
        while chunk := f.read(65536):
            hasher.update(chunk)
    file_sha256 = hasher.hexdigest()

    # Read raw dataframe
    encoding_used: Optional[str] = None
    try:
        if suffix == ".parquet":
            raw_df = pd.read_parquet(target_path)
        else:
            raw_df, encoding_used = read_csv_resilient(target_path, low_memory=False)
            if not isinstance(raw_df.index, pd.RangeIndex):
                # pandas silently promotes leading columns to an index when data rows are wider than the header,
                # which shifts every value into the wrong column. That file is malformed; do not analyse it.
                raise SmellScopeError(
                    code=E_FILE,
                    message="Malformed CSV: some rows have more fields than the header, so values would be read into the wrong columns.",
                    details={"path": str(target_path)},
                )
    except Exception as exc:
        raise SmellScopeError(
            code=E_FILE,
            message=f"Failed to parse file: {exc}",
            details={"path": str(target_path), "error": str(exc)},
        ) from exc

    n_rows_raw = len(raw_df)

    # Strip column names
    raw_df.columns = [str(c).strip() for c in raw_df.columns]
    label_col = label_col.strip()
    benign_label = str(benign_label).strip()

    # Verify label column exists
    if label_col not in raw_df.columns:
        raise SmellScopeError(
            code=E_LABEL_COLUMN,
            message=f"Label column '{label_col}' not found in dataset columns: {list(raw_df.columns)[:10]}...",
            details={"label_col": label_col, "available_columns": list(raw_df.columns)},
        )

    # Convert label column to string and strip whitespace
    # A blank or missing label must stay missing (it is dropped below and counted); converting first with
    # astype(str) would turn it into a class literally named "nan".
    label_missing = raw_df[label_col].isna() | raw_df[label_col].astype(str).str.strip().eq("")
    raw_df[label_col] = raw_df[label_col].astype(str).str.strip()
    raw_df.loc[label_missing, label_col] = np.nan

    # Check unique labels in the label column (rows without a label are not a class)
    unique_labels = set(raw_df.loc[~label_missing, label_col].unique())
    if len(unique_labels) == 0:
        raise SmellScopeError(
            code=E_SCHEMA,
            message="Dataset label column contains no valid classes.",
            details={"unique_classes": []},
        )

    is_single_class = (len(unique_labels) == 1)
    single_class_name = list(unique_labels)[0] if is_single_class else None

    # Verify benign label exists or harmonize for single-class datasets
    if benign_label not in unique_labels:
        if is_single_class:
            # For a single-class dataset (e.g. CIC-IDS-2017 Monday.csv BENIGN-only baseline),
            # adapt benign_label to the sole observed class
            benign_label = single_class_name
        else:
            raise SmellScopeError(
                code=E_BENIGN_LABEL_MISSING,
                message=f"Benign label '{benign_label}' not found among unique labels: {unique_labels}",
                details={"benign_label": benign_label, "unique_labels": list(unique_labels)},
            )

    # If single-class is explicitly disallowed by caller, raise E_SCHEMA
    if is_single_class and not allow_single_class:
        raise SmellScopeError(
            code=E_SCHEMA,
            message=f"Dataset must contain at least 2 distinct classes, found {len(unique_labels)}: {unique_labels}",
            details={"unique_classes": list(unique_labels)},
        )

    # Assign stable __row_id before any drops or filtering
    raw_df["__row_id"] = np.arange(len(raw_df), dtype=int)

    # Infer schema and roles
    schema_id = _infer_schema_id(list(raw_df.columns))
    roles = _infer_column_roles(list(raw_df.columns), schema_id)

    # Coerce features to numeric (except label_col, __row_id, group_col)
    reserved_or_non_features = {label_col, "__row_id"}
    if roles.get("group") and roles["group"] in raw_df.columns:
        reserved_or_non_features.add(roles["group"])

    feature_cols = [c for c in raw_df.columns if c not in reserved_or_non_features]

    # Count invalid cells BEFORE they are converted, so the profile can report them honestly.
    inf_cells_by_col: Dict[str, int] = {}
    coerced_cells_by_col: Dict[str, int] = {}
    inf_row_mask = pd.Series(False, index=raw_df.index)
    for col in feature_cols:
        original = raw_df[col]
        numeric = pd.to_numeric(original, errors="coerce")
        n_coerced = int((numeric.isna() & original.notna()).sum())
        if n_coerced:
            coerced_cells_by_col[col] = n_coerced
        inf_mask = np.isinf(numeric.to_numpy(dtype=float, na_value=np.nan))
        if inf_mask.any():
            inf_cells_by_col[col] = int(inf_mask.sum())
            inf_row_mask |= pd.Series(inf_mask, index=raw_df.index)
        raw_df[col] = numeric

    invalid_value_report = {
        "inf_cells_by_col": inf_cells_by_col,
        "inf_affected_rows": int(inf_row_mask.sum()),
        "non_numeric_cells_by_col": coerced_cells_by_col,
        "note": "Infinite and non-numeric feature values are converted to missing (NaN); rows are kept.",
    }

    # Infinite values become NaN (rows are kept; downstream preprocessing imputes train-only).
    feature_mat = raw_df[feature_cols].replace([np.inf, -np.inf], np.nan)
    raw_df[feature_cols] = feature_mat

    # Only rows without a label are dropped.
    valid_rows_mask = ~raw_df[label_col].isna()
    rows_dropped_missing_label = int((~valid_rows_mask).sum())
    dropped_inf_nan = rows_dropped_missing_label  # legacy key; it only ever counted missing labels
    df_clean = raw_df[valid_rows_mask].copy()

    # Optional subsampling per class
    sampling_cfg = cfg.get("sampling", {})
    max_per_class = sampling_cfg.get("max_rows_per_class", 20000)
    seed = cfg.get("seed", 42)

    if max_per_class and max_per_class > 0:
        sampled_dfs = []
        for cls_name, grp in df_clean.groupby(label_col):
            if len(grp) > max_per_class:
                sampled_dfs.append(grp.sample(n=max_per_class, random_state=seed))
            else:
                sampled_dfs.append(grp)
        df_loaded = pd.concat(sampled_dfs, ignore_index=True)
    else:
        df_loaded = df_clean.reset_index(drop=True)

    class_counts = {str(k): int(v) for k, v in df_loaded[label_col].value_counts().items()}
    rows_sampled_out = int(len(df_clean) - len(df_loaded))

    loaded_dataset: Dict[str, Any] = {
        "df": df_loaded,
        "label_col": label_col,
        "benign_label": benign_label,
        "schema_id": schema_id,
        "column_roles": roles,
        "is_single_class": is_single_class,
        "single_class_name": single_class_name,
        "meta": {
            "source_basename": target_path.name,
            "sha256": file_sha256,
            "n_rows_raw": n_rows_raw,
            "n_rows_loaded": len(df_loaded),
            "dropped_inf_nan": dropped_inf_nan,
            "rows_dropped_missing_label": rows_dropped_missing_label,
            "rows_sampled_out": rows_sampled_out,
            "max_rows_per_class": int(max_per_class) if max_per_class else None,
            "invalid_value_report": invalid_value_report,
            "encoding": encoding_used,
            "class_counts": class_counts,
            "is_single_class": is_single_class,
            "single_class_name": single_class_name,
            "subsample": {"max_rows_per_class": max_per_class, "seed": seed},
        },
    }

    return loaded_dataset
