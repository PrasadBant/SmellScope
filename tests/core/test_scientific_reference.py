"""Scientific reference tests: each diagnostic is checked against inputs whose correct answer is known by
construction, and the preregistered SFI decision rule is checked end to end through the real audit pipeline.

These are synthetic reference cases. They verify that the implementation behaves as specified; they are not
evidence about how common shortcuts are in real benchmark datasets."""
import numpy as np
import pandas as pd
import pytest

from smellscope.core.ggi import compute_ggi
from smellscope.core.heuristics import compute_hdf, compute_pdd_and_tc, compute_ugt, compute_wl
from smellscope.core.reference_cases import ATTACK, BENIGN, LABEL, REFERENCE_CASES, build_reference_case
from smellscope.pipeline.config import load_config
from smellscope.pipeline.loader import load_dataset
from smellscope.pipeline.orchestrator import run_audit


# ----------------------------------------------------------------------------------------- UGT
def _ports(ports, label="A"):
    return pd.DataFrame({"Destination Port": ports, LABEL: [label] * len(ports)})


def test_ugt_is_exact_fraction_of_background_ports():
    df = _ports([53] * 3 + [80] * 7)
    score, reason = compute_ugt(df, LABEL, "A", "Destination Port", {})
    assert reason is None and score == pytest.approx(0.3)


def test_ugt_boundaries_zero_and_one():
    assert compute_ugt(_ports([80] * 5), LABEL, "A", "Destination Port", {})[0] == 0.0
    assert compute_ugt(_ports([53] * 5), LABEL, "A", "Destination Port", {})[0] == 1.0


def test_ugt_missing_ports_are_unknown_not_non_background():
    df = _ports([53, 53, np.nan, np.nan, 80, 80])
    score, _ = compute_ugt(df, LABEL, "A", "Destination Port", {})
    assert score == pytest.approx(0.5)  # 2 of the 4 flows with a known port; NaN rows are not counted


def test_ugt_not_applicable_without_port_information():
    assert compute_ugt(_ports([np.nan] * 4), LABEL, "A", "Destination Port", {})[0] is None
    assert compute_ugt(_ports([53]), LABEL, "A", None, {})[0] is None
    assert compute_ugt(_ports([53]), LABEL, "Z", "Destination Port", {})[0] is None


# ------------------------------------------------------------------------------------------ WL
def _two_blobs(n=60, flip=0, seed=0):
    rng = np.random.default_rng(seed)
    x = np.vstack([rng.normal(0, 0.3, (n, 2)), rng.normal(10, 0.3, (n, 2))])
    labels = np.array([BENIGN] * n + [ATTACK] * n, dtype=object)
    labels[n:n + flip] = BENIGN  # attack-blob rows labelled benign are mislabelled benign, not WL of the attack
    df = pd.DataFrame({"f1": x[:, 0], "f2": x[:, 1], LABEL: labels})
    return df


def test_wl_zero_for_cleanly_separated_classes():
    wl, wl_nb, reason = compute_wl(_two_blobs(), LABEL, ATTACK, BENIGN, ["f1", "f2"], {})
    assert reason is None and wl == 0.0 and wl_nb == 0.0


def test_wl_counts_attack_rows_that_sit_inside_benign_traffic():
    rng = np.random.default_rng(1)
    benign = rng.normal(0, 0.3, (80, 2))
    inside = rng.normal(0, 0.3, (10, 2))           # 10 attack-labelled flows inside the benign blob
    attack = rng.normal(10, 0.3, (30, 2))
    df = pd.DataFrame(np.vstack([benign, inside, attack]), columns=["f1", "f2"])
    df[LABEL] = [BENIGN] * 80 + [ATTACK] * 40
    wl, _, _ = compute_wl(df, LABEL, ATTACK, BENIGN, ["f1", "f2"], {})
    assert wl == pytest.approx(10 / 40, abs=0.03)


def test_wl_tie_is_mislabelled_and_no_bias_variant_differs():
    # Each attack point has exactly 2 attack and 2 benign neighbours: a 2/2 tie.
    pts = [(0, 0), (0.1, 0), (0, 0.1), (0.1, 0.1), (0.05, 0.05)]
    df = pd.DataFrame(pts, columns=["f1", "f2"])
    df[LABEL] = [ATTACK, ATTACK, BENIGN, BENIGN, ATTACK]
    wl, wl_nb, _ = compute_wl(df, LABEL, ATTACK, BENIGN, ["f1", "f2"], {})
    assert wl >= wl_nb and wl > 0.0


def test_wl_duplicate_rows_do_not_hide_mislabelled_points():
    # Specification of the tie rule on exact duplicates (not a regression catcher for neighbour ordering):
    # 3 benign + 3 attack identical points. The query is removed by identity, leaving a 2 attack / 2 benign tie.
    df = pd.DataFrame({"f1": [0.0] * 6 + [50.0] * 5, "f2": [0.0] * 6 + [50.0] * 5,
                       LABEL: [BENIGN] * 3 + [ATTACK] * 3 + [BENIGN] * 5})
    wl, _, _ = compute_wl(df, LABEL, ATTACK, BENIGN, ["f1", "f2"], {})
    assert wl == 1.0


def test_wl_not_applicable_when_too_small_or_class_absent():
    df = pd.DataFrame({"f1": [0.0, 1.0, 2.0], "f2": [0.0, 1.0, 2.0], LABEL: [BENIGN, ATTACK, BENIGN]})
    assert compute_wl(df, LABEL, ATTACK, BENIGN, ["f1", "f2"], {})[0] is None
    assert compute_wl(df, LABEL, "Nope", BENIGN, ["f1", "f2"], {})[0] is None


# ----------------------------------------------------------------------------------------- HDF
def _hdf_frames(signal, n=300, seed=0):
    rng = np.random.default_rng(seed)

    def make(m):
        y = rng.random(m) < 0.4
        df = pd.DataFrame({"noise": rng.normal(size=m), "sig": np.where(y, 5.0, 0.0) + signal * rng.normal(size=m)})
        df[LABEL] = np.where(y, ATTACK, BENIGN)
        return df
    return make(n), make(n)


def test_hdf_finds_the_single_separating_feature():
    tr, te = _hdf_frames(signal=0.1)
    score, top, reason = compute_hdf(tr, te, LABEL, ATTACK, BENIGN, ["noise", "sig"], {})
    assert reason is None and top == "sig" and score >= 0.95


def test_hdf_is_low_when_no_single_feature_separates():
    tr, te = _hdf_frames(signal=20.0)  # signal swamped by noise
    score, _, _ = compute_hdf(tr, te, LABEL, ATTACK, BENIGN, ["noise", "sig"], {})
    assert score < 0.7


def test_hdf_constant_feature_scores_zero_and_missing_class_is_na():
    tr, te = _hdf_frames(signal=0.1)
    tr["const"] = 1.0
    te["const"] = 1.0
    score, top, _ = compute_hdf(tr, te, LABEL, ATTACK, BENIGN, ["const"], {})
    assert score == 0.0
    assert compute_hdf(tr, te, LABEL, "Nope", BENIGN, ["sig"], {})[0] is None


def test_hdf_uses_configured_forest_parameters():
    tr, te = _hdf_frames(signal=1.0, seed=3)
    a = compute_hdf(tr, te, LABEL, ATTACK, BENIGN, ["sig"], {"hdf": {"n_estimators": 1, "max_depth": 1}})[0]
    b = compute_hdf(tr, te, LABEL, ATTACK, BENIGN, ["sig"], {"hdf": {"n_estimators": 60, "max_depth": 12}})[0]
    assert a != b  # parameters are honoured, not hard-coded


# ------------------------------------------------------------------------------- PDD / TC
def test_pdd_and_tc_high_for_near_duplicate_traffic_low_for_diverse():
    rng = np.random.default_rng(0)
    dup = pd.DataFrame(np.tile([1.0, 2.0, 3.0, 4.0], (60, 1)) + rng.normal(0, 1e-3, (60, 4)), columns=list("abcd"))
    dup[LABEL] = ATTACK
    pdd, tc, k, _, reason = compute_pdd_and_tc(dup, LABEL, ATTACK, list("abcd"), {}, seed=1)
    assert reason is None and pdd > 0.99 and tc == pytest.approx(1.0)

    diverse = pd.DataFrame(rng.normal(size=(120, 12)), columns=[f"f{i}" for i in range(12)])
    diverse[LABEL] = ATTACK
    pdd2, tc2, _, _, _ = compute_pdd_and_tc(diverse, LABEL, ATTACK, list(diverse.columns[:-1]), {}, seed=1)
    assert pdd2 < 0.5 and tc2 < 0.2


def test_pdd_tc_insufficient_samples_not_applicable():
    df = pd.DataFrame({"a": [1.0, 2.0, 3.0], LABEL: [ATTACK] * 3})
    pdd, tc, _, _, reason = compute_pdd_and_tc(df, LABEL, ATTACK, ["a"], {})
    assert pdd is None and tc is None and "Insufficient" in reason


# ------------------------------------------------------------------------------------------ GGI
def _ggi_frame(group_dependent: bool, seed=0):
    rng = np.random.default_rng(seed)
    n = 360
    g = np.repeat([0, 1, 2], n // 3)
    y = rng.random(n) < 0.4
    x = rng.normal(size=(n, 3))
    if group_dependent:
        # the class signal is a group-specific offset: learnable inside a group, useless across groups
        x[:, 0] += np.where(y, 3.0, 0.0) * np.where(g == 0, 1, np.where(g == 1, -1, 0))
        x[:, 1] += np.where(y, 3.0, 0.0) * (g == 2)
    else:
        x[:, 0] += np.where(y, 4.0, 0.0)  # the same signal in every group
    df = pd.DataFrame(x, columns=["a", "b", "c"])
    df[LABEL] = np.where(y, ATTACK, BENIGN)
    df["__row_id"] = np.arange(n)
    df["group"] = g
    return df


def test_ggi_gap_large_when_signal_does_not_transfer_across_groups_small_otherwise():
    cfg = {"ggi": {"min_groups": 3, "random_state": 1}}
    bad, _ = compute_ggi(_ggi_frame(True), LABEL, ATTACK, BENIGN, ["a", "b", "c"], cfg, {}, group_col="group")
    good, _ = compute_ggi(_ggi_frame(False), LABEL, ATTACK, BENIGN, ["a", "b", "c"], cfg, {}, group_col="group")
    assert bad["grouping"] == "provenance" and bad["gap"] > 0.3
    assert good["gap"] < 0.1


def test_ggi_not_applicable_below_min_groups_or_without_grouping():
    df = _ggi_frame(False)
    res, na = compute_ggi(df, LABEL, ATTACK, BENIGN, ["a", "b", "c"], {"ggi": {"min_groups": 5}}, {}, group_col="group")
    assert res["gap"] is None and "ggi.gap" in na
    res, na = compute_ggi(df, LABEL, ATTACK, BENIGN, ["a", "b", "c"], {}, {})
    assert res["gap"] is None and "ggi.gap" in na


def test_ggi_folds_without_attack_examples_do_not_pull_f1_down():
    # Attack rows exist only in groups 0 and 1. Held-out folds for groups 2-4 contain no attack, so F1 for the
    # attack class is undefined there; scoring them as 0 would manufacture a large false generalisation gap.
    rng = np.random.default_rng(2)
    n = 250
    group = np.repeat(np.arange(5), 50)
    y = np.zeros(n, dtype=bool)
    y[:20] = True        # group 0
    y[50:70] = True      # group 1
    x = rng.normal(size=(n, 2))
    x[:, 0] += np.where(y, 8.0, 0.0)
    df = pd.DataFrame(x, columns=["a", "b"])
    df[LABEL] = np.where(y, ATTACK, BENIGN)
    df["__row_id"] = np.arange(n)
    df["group"] = group
    res, _ = compute_ggi(df, LABEL, ATTACK, BENIGN, ["a", "b"], {"ggi": {"min_groups": 3}}, {}, group_col="group")
    assert res["f1_grouped"] is not None and res["f1_grouped"] > 0.9
    assert res["gap"] < 0.1


# -------------------------------------------------- SFI decision rule through the real pipeline
@pytest.fixture(scope="module")
def audited(tmp_path_factory):
    out = {}
    base = tmp_path_factory.mktemp("reference")
    for name in REFERENCE_CASES:
        path = base / f"{name}.csv"
        build_reference_case(name).drop(columns="__row_id").to_csv(path, index=False)
        ds = load_dataset(str(path), label_col=LABEL)
        cfg = load_config()
        cfg["seed"] = 11
        cfg["sfi"]["random_state"] = 11
        res = run_audit(ds, classes=[ATTACK], cfg=cfg, persist=False)
        out[name] = (res.get("classes") or res.get("class_results"))[0]
    return out


def test_every_reference_dataset_uses_the_cic_taxonomy(audited):
    for name, cls in audited.items():
        if cls["sfi"]["categories"]:
            assert "UNMAPPED" not in cls["sfi"]["categories"], name


def test_eligible_strong_shortcut_is_flagged_with_all_three_conditions(audited):
    s = audited["shortcut_eligible"]["sfi"]
    assert s["top_features"][0] == "Destination Port" and s["categories"][0] == "A"
    assert s["flag"] is True
    assert all(s["flag_conditions"][k] for k in ("hdf_high", "excess_fragility", "category_eligible"))
    assert s["z"] is not None and s["z"] >= 2.0 and s["delta"] > 0


def test_high_hdf_with_redundant_evidence_is_not_flagged(audited):
    """HDF = 1 alone is not a shortcut: other features carry the same signal, so removing the port costs nothing."""
    s = audited["shortcut_redundant"]["sfi"]
    assert s["flag_conditions"]["hdf_high"] is True
    assert s["flag_conditions"]["excess_fragility"] is False
    assert s["flag"] is False


def test_ineligible_category_d_is_not_flagged_even_with_high_hdf_and_fragility(audited):
    s = audited["shortcut_ineligible"]["sfi"]
    assert set(s["categories"]) == {"D"}
    assert s["flag_conditions"]["hdf_high"] is True
    assert s["flag_conditions"]["category_eligible"] is False
    assert s["flag"] is False


def test_weak_dominance_is_not_flagged_even_when_fragile(audited):
    s = audited["shortcut_weak"]["sfi"]
    assert s["flag_conditions"]["hdf_high"] is False
    assert s["flag_conditions"]["excess_fragility"] is True  # fragility alone is insufficient
    assert s["flag"] is False


def test_clean_dataset_negative_control_is_not_flagged(audited):
    s = audited["no_shortcut"]["sfi"]
    assert s["flag"] is False and s["flag_conditions"]["hdf_high"] is False


def test_low_power_is_inconclusive_not_negative(audited):
    cls = audited["low_power"]
    assert cls["sfi"]["z"] is None and cls["sfi"]["top_features"] == []
    assert any("min_test_examples" in v or "samples" in v.lower() for k, v in cls["na_reasons"].items() if "sfi" in k)
