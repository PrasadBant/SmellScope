"""Methodology consistency tests.

Guards the preregistered SFI suspicion flag (HDF >= 0.90, z >= 2.0) against drift, and keeps the
operational triage thresholds (HDF 0.60 etc.) clearly separate and single-sourced.
"""
import numpy as np
import pandas as pd
import pytest

from smellscope.core.sfi import compute_sfi
from smellscope.pipeline.config import get_triage_thresholds, load_config
from tests.fixtures.core.split_stub import make_locked_split_stub


def _planted_port_dataset():
    """Perfectly predictive Category A feature (Destination Port) plus noise."""
    rng = np.random.RandomState(42)
    n = 200
    df = pd.DataFrame({
        "__row_id": list(range(n)),
        "label": ["BENIGN"] * 140 + ["SYN-Flood"] * 60,
        "Destination Port": [80] * 140 + [53] * 60,
        "noise1": rng.randn(n),
        "noise2": rng.randn(n),
    })
    return df, make_locked_split_stub(df, label_col="label", seed=42)


def _run(hdf_score):
    df, split = _planted_port_dataset()
    cfg = {"sfi": {"k": 1, "deltas": [0.05, 0.20], "n_null": 10, "z_threshold": 2.0,
                   "hdf_high": 0.90, "min_test_examples": 5}}
    res, _ = compute_sfi(df, "label", "SYN-Flood", "BENIGN",
                         ["Destination Port", "noise1", "noise2"],
                         cfg=cfg, split=split, schema_id="cic-ids-2017", hdf_score=hdf_score)
    return res


def test_hdf_flag_boundary_is_inclusive_at_preregistered_0_90():
    at = _run(0.90)
    just_below = _run(0.8999)
    assert at["flag_conditions"]["hdf_high"] is True
    assert just_below["flag_conditions"]["hdf_high"] is False
    # Below the preregistered HDF threshold the suspicion flag can never be raised.
    assert just_below["flag"] is False
    # At the threshold the flag reduces to excess fragility (Category A is eligible).
    assert at["flag"] == at["flag_conditions"]["excess_fragility"]


def test_missing_hdf_never_flags():
    res = _run(None)
    assert res["flag_conditions"]["hdf_high"] is False
    assert res["flag"] is False


def test_preregistered_and_triage_thresholds_are_distinct_and_configured():
    cfg = load_config()
    assert cfg["sfi"]["hdf_high"] == 0.90
    assert cfg["sfi"]["z_threshold"] == 2.0
    assert cfg["methodology"]["version"] == "1.1.0"
    triage = get_triage_thresholds()
    assert triage["HDF"] == 0.60
    assert set(triage) == {"UGT", "WL", "HDF", "PDD", "TC", "SFI", "GGI"}
    # Triage must never silently replace the preregistered flag threshold.
    assert triage["HDF"] != cfg["sfi"]["hdf_high"]


def test_scoring_config_reads_triage_single_source():
    from smellscope.scoring.score_config import get_default_scoring_config  # noqa: PLC0415
    t = get_default_scoring_config()["thresholds"]
    triage = get_triage_thresholds()
    assert t["hdf_danger_threshold"] == triage["HDF"]
    assert t["ugt_danger_threshold"] == triage["UGT"]
    assert t["wl_danger_threshold"] == triage["WL"]
