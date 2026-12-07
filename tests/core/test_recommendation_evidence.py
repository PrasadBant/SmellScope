"""Recommendations must be derived from the fields the audit actually produces and must describe the
diagnostics accurately (no invented evidence, no mislabelled metrics)."""
import pytest

from smellscope.core.reference_cases import ATTACK, LABEL, build_reference_case
from smellscope.pipeline.config import load_config
from smellscope.pipeline.loader import load_dataset
from smellscope.pipeline.orchestrator import run_audit
from smellscope.remediation.recommender import generate_repair_recommendations


def _audit(tmp_path, name):
    path = tmp_path / f"{name}.csv"
    build_reference_case(name).drop(columns="__row_id").to_csv(path, index=False)
    ds = load_dataset(str(path), label_col=LABEL)
    cfg = load_config()
    cfg["seed"] = 11
    cfg["sfi"]["random_state"] = 11
    result = run_audit(ds, classes=[ATTACK], cfg=cfg, persist=False)
    return ds, result


@pytest.fixture(scope="module")
def eligible(tmp_path_factory):
    return _audit(tmp_path_factory.mktemp("rec"), "shortcut_eligible")


@pytest.fixture(scope="module")
def redundant(tmp_path_factory):
    return _audit(tmp_path_factory.mktemp("rec"), "shortcut_redundant")


def _by_id(recs):
    return {r["id"]: r for r in recs}


def test_flagged_shortcut_produces_sfi_recommendation_with_measured_evidence(eligible):
    ds, result = eligible
    sfi = result["classes"][0]["sfi"]
    assert sfi["flag"] is True
    recs = _by_id(generate_repair_recommendations(ds, result))
    rec = recs[f"rec_sc_sfi_ablation_{ATTACK}"]
    assert rec["action_params"]["features"] == ["Destination Port"]
    assert f"{sfi['delta']:.3f}" in rec["detected"]
    assert "not proof" in rec["why_it_matters"]


def test_unflagged_high_hdf_is_a_robustness_check_not_a_confirmed_defect(redundant):
    ds, result = redundant
    cls = result["classes"][0]
    assert cls["paper"]["HDF"] >= 0.9 and cls["sfi"]["flag"] is False
    recs = _by_id(generate_repair_recommendations(ds, result))
    assert f"rec_sc_sfi_ablation_{ATTACK}" not in recs          # the preregistered rule was not met
    rec = recs[f"rec_sc_hdf_dominance_{ATTACK}"]
    assert rec["severity"] == "MEDIUM"                          # HIGH only when the flag corroborates it
    assert "not met" in rec["detected"] and "artificial" not in rec["detected"].lower()


def test_wl_has_no_automated_repair_and_ugt_wording_matches_the_diagnostic(eligible):
    ds, result = eligible
    result["classes"][0]["paper"]["WL"] = 0.9      # even a high WL must not map to an unrelated ablation
    result["classes"][0]["paper"]["UGT"] = 0.5
    recs = generate_repair_recommendations(ds, result)
    assert not [r for r in recs if "wl_" in r["id"]]
    ugt = [r for r in recs if "ugt" in r["id"]]
    for r in ugt:
        assert "background" in r["detected"].lower() and "ephemeral" not in r["detected"].lower()
        assert r["action_params"]["rule"] == "quarantine_background_ports"
