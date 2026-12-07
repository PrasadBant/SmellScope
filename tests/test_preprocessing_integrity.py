"""Partition-fitting protocol: no learned preprocessing statistic may be computed from locked-test rows.

Every call to ``fit_preprocessor`` made during a development audit is recorded and its input rows are compared with the
locked test partition. This is stronger than checking one call site: it holds for the baseline, SFI, GGI and the
unsupervised PDD/TC clustering, whichever module imports the function.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

import smellscope.core.audit as audit_mod
import smellscope.core.eval as eval_mod
import smellscope.core.ggi as ggi_mod
import smellscope.core.heuristics as heur_mod
import smellscope.core.preprocess as prep_mod
import smellscope.core.sfi as sfi_mod
from smellscope.api import load_dataset, make_locked_split
from smellscope.pipeline.orchestrator import run_audit


def _csv(tmp_path):
    rng = np.random.default_rng(5)
    n = 500
    df = pd.DataFrame({
        "Destination Port": rng.integers(1, 60000, n),
        "Flow Duration": rng.random(n) * 1e5,
        "Total Fwd Packets": rng.integers(1, 500, n),
        "Flow Bytes/s": rng.random(n) * 1e4,
        "Label": ["BENIGN"] * 300 + ["DDoS"] * 200,
    })
    df.loc[10:14, "Flow Duration"] = np.inf          # converted to missing, then imputed from TRAIN statistics only
    df.loc[20:24, "Total Fwd Packets"] = np.nan
    path = tmp_path / "prep.csv"
    df.to_csv(path, index=False)
    return path


@pytest.fixture()
def recorder(monkeypatch):
    calls = []
    real = prep_mod.fit_preprocessor

    def spy(train_df, *a, **k):
        calls.append(set(int(i) for i in train_df["__row_id"])) if "__row_id" in train_df.columns else calls.append(None)
        return real(train_df, *a, **k)

    for mod in (audit_mod, eval_mod, ggi_mod, sfi_mod, heur_mod, prep_mod):
        if hasattr(mod, "fit_preprocessor"):
            monkeypatch.setattr(mod, "fit_preprocessor", spy)
    return calls


def test_no_preprocessing_statistic_is_learned_from_locked_test_rows(tmp_path, recorder):
    ds = load_dataset(path_or_sample_id=str(_csv(tmp_path)), label_col="Label", benign_label="BENIGN")
    split = make_locked_split(ds, {"seed": 42})
    result = run_audit(ds=ds, cfg={"seed": 42}, split_override=split, persist=False, run_id="prep_probe")
    assert result["classes"], "the audit must have evaluated a class"
    test_ids = set(int(i) for i in split["test_ids"])
    assert recorder, "the probe must have observed preprocessing fits"
    assert all(c is not None for c in recorder), "every fit must expose its row ids"
    for ids in recorder:
        assert not (ids & test_ids), "a preprocessor was fitted on locked-test rows"


def test_baseline_preprocessor_is_fitted_on_training_rows_only(tmp_path, recorder):
    ds = load_dataset(path_or_sample_id=str(_csv(tmp_path)), label_col="Label", benign_label="BENIGN")
    split = make_locked_split(ds, {"seed": 42})
    train_ids = set(int(i) for i in split["train_ids"])
    run_audit(ds=ds, cfg={"seed": 42}, split_override=split, persist=False, run_id="prep_probe2")
    eval_fits = [c for c in recorder if c and c <= train_ids]
    assert eval_fits, "at least the baseline model must be fitted on a subset of the training partition"


def test_imputation_uses_training_statistics_and_leaves_the_source_untouched(tmp_path):
    ds = load_dataset(path_or_sample_id=str(_csv(tmp_path)), label_col="Label", benign_label="BENIGN")
    df = ds["df"]
    before = df.copy(deep=True)
    split = make_locked_split(ds, {"seed": 42})
    train = df[df["__row_id"].isin(split["train_ids"])]
    feats = ["Destination Port", "Flow Duration", "Total Fwd Packets", "Flow Bytes/s"]
    prep = prep_mod.fit_preprocessor(train, feature_cols=feats)
    # The learned median is exactly the training median (infinite cells excluded), not a global one.
    s = pd.to_numeric(train["Flow Duration"], errors="coerce").replace([np.inf, -np.inf], np.nan)
    assert prep.medians["Flow Duration"] == pytest.approx(float(s.median()))
    out = prep.transform(df)
    assert not out[feats].isna().any().any() and np.isfinite(out[feats].to_numpy()).all()
    pd.testing.assert_frame_equal(df, before)   # transform never mutates the loaded dataset


def test_loader_counts_account_for_every_raw_row(tmp_path):
    rng = np.random.default_rng(1)
    rows = pd.DataFrame({"f1": rng.random(130), "f2": rng.random(130), "Label": ["BENIGN"] * 70 + ["DDoS"] * 60})
    rows.loc[:4, "Label"] = np.nan                          # 5 rows without a label
    path = tmp_path / "cap.csv"; rows.to_csv(path, index=False)
    ds = load_dataset(path_or_sample_id=str(path), label_col="Label", benign_label="BENIGN", cfg={"sampling": {"max_rows_per_class": 40}})
    m = ds["meta"]
    assert m["n_rows_raw"] == 130
    assert m["rows_dropped_missing_label"] == 5
    assert m["n_rows_loaded"] == 80                         # 40 per class after the seeded cap
    assert m["rows_sampled_out"] == 130 - 5 - 80
