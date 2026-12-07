"""Locked-test isolation: under the development partition policy, the locked test partition must not
influence any audit diagnostic. Scrambling ONLY the locked-test rows must leave every diagnostic unchanged.
The legacy preregistered policy is expected to change, which proves the test can detect a leak."""
import copy

import numpy as np
import pytest

from smellscope.core.audit import audit_class
from smellscope.core.errors import SmellScopeError
from smellscope.core.policy import DEFAULT_POLICY, partition_policy
from tests.fixtures.core.split_stub import make_locked_split_stub, make_synthetic_dataset_fixture

BASE_CFG = {
    "seed": 42,
    "schema_id": "cic-ids-2017",
    "column_roles": {"dst_port": "Destination Port"},
    "heuristics": {
        "bg_ports": [0, 53, 67, 68, 111, 123, 137, 161, 179, 389, 427, 520, 1723, 1900],
        "enn": {"k": 4, "subsample_cap": 500},
        "hdf": {"n_estimators": 10, "max_depth": 5},
        "clustering": {"elbow_max_k": 5, "n_pairs_per_cluster": 20},
    },
    "baseline": {"rf": {"n_estimators": 20}},
    "sfi": {"k": 2, "deltas": [0.05, 0.20], "n_null": 5, "min_test_examples": 3},
    "ggi": {"min_groups": 2},
}


def _scrambled_test_copy(df, split):
    """Copy of df where only locked-test rows get new random features and flipped labels."""
    out = df.copy()
    mask = out["__row_id"].isin(set(split["test_ids"]))
    rng = np.random.RandomState(7)
    numeric = [c for c in out.columns if c not in ("__row_id", "label") and out[c].dtype.kind in "fi"]
    for c in numeric:
        out[c] = out[c].astype(float)
        out.loc[mask, c] = rng.permutation(out.loc[mask, c].to_numpy()) * 3.7 + 11.0
    flipped = out.loc[mask, "label"].map({"BENIGN": "DDoS-Attack", "DDoS-Attack": "BENIGN"})
    out.loc[mask, "label"] = flipped
    return out


def _signature(res):
    p = res["paper"]
    s = res["sfi"]
    g = res["ggi"]
    return {
        "UGT": p["UGT"], "WL": p["WL"], "HDF": p["HDF"], "PDD": p["PDD"], "TC": p["TC"],
        "hdf_top": p["details"]["hdf_top_feature"],
        "sfi_top_features": s["top_features"], "sfi_top": s["sfi_top"], "sfi_z": s["z"],
        "sfi_flag": s["flag"], "ggi_f1_random": g.get("f1_random"), "ggi_gap": g.get("gap"),
        # Headline baseline metrics and the perfect-accuracy investigation are development outputs too.
        "baseline_acc": res["baseline"]["acc"], "baseline_f1": res["baseline"]["f1"],
        "baseline_val": res["baseline"]["val"], "baseline_test": res["baseline"]["test"],
        "baseline_partition": res["baseline"]["evaluation_partition"],
        "perfect_acc": res["baseline"]["perfect_accuracy_investigation"],
    }


def _run(df, split, policy):
    cfg = copy.deepcopy(BASE_CFG)
    cfg["diagnostics"] = {"partition_policy": policy}
    return audit_class(df, "label", "DDoS-Attack", "BENIGN", cfg=cfg, split=split)


@pytest.fixture(scope="module")
def data():
    df, _ = make_synthetic_dataset_fixture(n_benign=300, n_attack=150, seed=42)
    split = make_locked_split_stub(df, label_col="label", seed=42)
    return df, split, _scrambled_test_copy(df, split)


def test_development_policy_ignores_locked_test_rows(data):
    df, split, df_scrambled = data
    original = _signature(_run(df, split, "development"))
    scrambled = _signature(_run(df_scrambled, split, "development"))
    assert original == scrambled


def test_legacy_policy_depends_on_locked_test_rows(data):
    """Sanity check on the test itself: the preregistered protocol is test-dependent."""
    df, split, df_scrambled = data
    original = _signature(_run(df, split, "legacy_preregistered"))
    scrambled = _signature(_run(df_scrambled, split, "legacy_preregistered"))
    assert original != scrambled


def test_policy_is_recorded_in_results(data):
    df, split, _ = data
    assert _run(df, split, "development")["meta"]["partition_policy"] == "development"
    assert _run(df, split, "legacy_preregistered")["meta"]["partition_policy"] == "legacy_preregistered"


def test_default_policy_is_development_and_unknown_policy_is_rejected():
    assert DEFAULT_POLICY == "development"
    assert partition_policy({}) == "development"
    assert partition_policy(None) == "development"
    with pytest.raises(SmellScopeError):
        partition_policy({"diagnostics": {"partition_policy": "test_set_please"}})


def test_development_baseline_is_validation_and_withholds_test_metrics(data):
    df, split, _ = data
    res = _run(df, split, "development")
    assert res["baseline"]["evaluation_partition"] == "validation"
    assert res["baseline"]["test"] == {}


def test_development_rebenchmark_ignores_locked_test_rows(data):
    """The before/after comparison used during development is blind to the locked test rows,
    while the final-evaluation partition ("test") is not (so the check can detect a leak)."""
    from smellscope.remediation.manager import new_training_view, rebenchmark

    df, split, df_scrambled = data

    def ds_of(frame):
        return {"df": frame, "label_col": "label", "benign_label": "BENIGN", "column_roles": {}, "meta": {}}

    def run(frame, partition):
        ds = ds_of(frame)
        view = new_training_view(ds, split)
        r = rebenchmark(ds, split, view, view, cfg={"baseline": {"rf": {"n_estimators": 10}}},
                        eval_partition=partition)
        return r["before"]["acc"], r["before"]["f1"], r["same_test_ids"]

    assert run(df, "validation") == run(df_scrambled, "validation")
    assert run(df, "test") != run(df_scrambled, "test")
