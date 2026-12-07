"""Regression: the shipped configuration must resolve real controllability categories in an audit."""
from smellscope.core.taxonomy import classify_features
from smellscope.pipeline.config import load_config
from smellscope.pipeline.orchestrator import run_audit
from smellscope.pipeline.loader import load_dataset


def test_ui_label_mapping_does_not_shadow_taxonomy_files():
    cfg = load_config()
    assert "taxonomy" in cfg  # the UI label mapping that used to hijack classification
    cats = classify_features(["Destination Port", "Init_Win_bytes_backward", "Flow Duration", "SYN Flag Count"],
                             schema_id="cic-ids-2017", cfg=cfg)
    assert cats == {"Destination Port": "A", "Init_Win_bytes_backward": "B",
                    "Flow Duration": "C", "SYN Flag Count": "D"}


def test_explicit_taxonomy_override_with_categories_is_honoured():
    cfg = {"taxonomy": {"category_a": {"overrides": ["x"]}}}
    assert classify_features(["x", "y"], schema_id="unknown", cfg=cfg) == {"x": "A", "y": "UNMAPPED"}


def test_orchestrated_audit_classifies_features_using_dataset_schema():
    ds = load_dataset("data/samples/cic2017_sample_planted.csv", label_col="Label")
    cfg = load_config()
    cfg["seed"] = 42
    res = run_audit(ds, classes=["PortScan"], cfg=cfg, persist=False)
    sfi = (res.get("classes") or res.get("class_results"))[0]["sfi"]
    by_feature = dict(zip(sfi["top_features"], sfi["categories"]))
    # Mapped features must resolve; "Flow Bytes/s" is genuinely absent from the taxonomy and stays UNMAPPED.
    assert by_feature["Init_Win_bytes_backward"] == "B"
    assert by_feature["Total Fwd Packets"] == "C"
    assert by_feature["Flow Bytes/s"] == "UNMAPPED"
