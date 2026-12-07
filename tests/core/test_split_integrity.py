"""Locked 60/20/20 split integrity: disjoint, exhaustive, stratified, deterministic, hash-bound."""
import numpy as np
import pandas as pd
import pytest

from smellscope.core.errors import E_CLASS_TOO_SMALL, E_SPLIT_INVALID, E_TEST_LEAK, SmellScopeError
from smellscope.pipeline.split import assert_test_untouched, make_locked_split


def _ds(n_benign=300, n_attack=100, seed=0):
    rng = np.random.RandomState(seed)
    n = n_benign + n_attack
    df = pd.DataFrame({
        "__row_id": np.arange(n),
        "label": ["BENIGN"] * n_benign + ["ATTACK"] * n_attack,
        "f": rng.randn(n),
    })
    return {"df": df, "label_col": "label"}


def test_partitions_are_disjoint_and_exhaustive():
    ds = _ds()
    m = make_locked_split(ds, {"seed": 42})
    tr, va, te = set(m["train_ids"]), set(m["val_ids"]), set(m["test_ids"])
    assert not (tr & va) and not (tr & te) and not (va & te)
    assert tr | va | te == set(ds["df"]["__row_id"])


def test_fractions_and_stratification():
    ds = _ds()
    m = make_locked_split(ds, {"seed": 42})
    n = len(ds["df"])
    assert abs(len(m["train_ids"]) / n - 0.6) < 0.02
    assert abs(len(m["val_ids"]) / n - 0.2) < 0.02
    assert abs(len(m["test_ids"]) / n - 0.2) < 0.02
    labels = ds["df"].set_index("__row_id")["label"]
    overall = (labels == "ATTACK").mean()
    for key in ("train_ids", "val_ids", "test_ids"):
        part = labels.loc[m[key]]
        assert abs((part == "ATTACK").mean() - overall) < 0.03


def test_split_is_deterministic_and_seed_sensitive():
    ds = _ds()
    a = make_locked_split(ds, {"seed": 42})
    b = make_locked_split(ds, {"seed": 42})
    c = make_locked_split(ds, {"seed": 43})
    assert a["split_hash"] == b["split_hash"]
    assert a["test_ids"] == b["test_ids"]
    assert a["split_hash"] != c["split_hash"]
    assert a["seed"] == 42


def test_stored_hash_matches_recomputation_from_partition_ids():
    import hashlib

    m = make_locked_split(_ds(), {"seed": 42})
    h = hashlib.sha256()
    h.update(",".join(map(str, m["train_ids"])).encode())
    h.update(b"|")
    h.update(",".join(map(str, m["val_ids"])).encode())
    h.update(b"|")
    h.update(",".join(map(str, m["test_ids"])).encode())
    assert h.hexdigest() == m["split_hash"]
    # Moving a single row between partitions must change the recomputed hash.
    moved_val = m["val_ids"] + [m["test_ids"][0]]
    h2 = hashlib.sha256()
    h2.update(",".join(map(str, m["train_ids"])).encode())
    h2.update(b"|")
    h2.update(",".join(map(str, sorted(moved_val))).encode())
    h2.update(b"|")
    h2.update(",".join(map(str, m["test_ids"][1:])).encode())
    assert h2.hexdigest() != m["split_hash"]


def test_leak_detector_flags_test_rows_in_training_context():
    m = make_locked_split(_ds(), {"seed": 42})
    assert_test_untouched(m, m["train_ids"])
    assert_test_untouched(m, m["val_ids"])
    with pytest.raises(SmellScopeError) as exc:
        assert_test_untouched(m, [m["train_ids"][0], m["test_ids"][0]])
    assert exc.value.code == E_TEST_LEAK


def test_too_small_class_is_reported_not_silently_weakened():
    ds = _ds(n_benign=100, n_attack=2)
    with pytest.raises(SmellScopeError) as exc:
        make_locked_split(ds, {"seed": 42})
    assert exc.value.code == E_CLASS_TOO_SMALL


def test_invalid_fractions_rejected():
    with pytest.raises(SmellScopeError) as exc:
        make_locked_split(_ds(), {"seed": 42, "split": {"train": 0.5, "val": 0.2, "test": 0.2}})
    assert exc.value.code == E_SPLIT_INVALID
