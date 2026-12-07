"""Security regression tests: untrusted uploads, report escaping, path containment, id validation."""
from __future__ import annotations

import io
import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from smellscope.core.errors import SmellScopeError
from smellscope.models.registry import ModelRegistry
from smellscope.reporting.generator import generate_offline_html_report
from smellscope.server.main import app, spa_fallback

client = TestClient(app)

EVIL = '<script>alert("x")</script>'


def test_report_escapes_every_dataset_supplied_string(tmp_path):
    run = {
        "run_id": "r1",
        "dataset": {"source_basename": EVIL, "label_col": EVIL, "benign_label": EVIL,
                    "schema_id": EVIL, "sha256": "a" * 64, "n_rows_loaded": 10},
        "classes": [{"class": EVIL, "n": 5, "paper": {}, "baseline": {}, "sfi": {}, "ggi": {}}],
        "split": {}, "runtime": {}, "env": {},
    }
    out = generate_offline_html_report(
        run,
        recommendations=[{"id": EVIL, "title": EVIL, "detected": EVIL}],
        output_path=str(tmp_path / "r.html"),
    )
    html = Path(out).read_text(encoding="utf-8")
    assert "<script" not in html.lower()
    assert "&lt;script&gt;" in html


def test_report_run_id_cannot_escape_reports_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("SMELLSCOPE_HOME", str(tmp_path / "reports"))
    out = generate_offline_html_report({"run_id": "../../evil", "dataset": {}, "classes": []})
    assert Path(out).resolve().is_relative_to((tmp_path / "reports").resolve())


def test_spa_fallback_refuses_files_outside_the_frontend_build():
    response = spa_fallback("../pyproject.toml")
    served = Path(getattr(response, "path", ""))
    assert served.name != "pyproject.toml"


def test_upload_rejects_empty_file(tmp_path, monkeypatch):
    monkeypatch.setenv("SMELLSCOPE_DATA_DIR", str(tmp_path))
    r = client.post("/api/v1/datasets/upload", files={"file": ("empty.csv", io.BytesIO(b""), "text/csv")})
    assert r.status_code == 400
    assert not list((tmp_path / "uploads").glob("*empty*"))


def test_upload_rejects_oversize_and_removes_partial_file(tmp_path, monkeypatch):
    monkeypatch.setenv("SMELLSCOPE_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("SMELLSCOPE_MAX_UPLOAD_MB", "0.01")  # ~10 KB
    body = b"a,b\n" + b"1,2\n" * 10_000
    r = client.post("/api/v1/datasets/upload", files={"file": ("big.csv", io.BytesIO(body), "text/csv")})
    assert r.status_code == 413
    assert not list((tmp_path / "uploads").glob("*big*"))


def test_upload_rejects_unsupported_extension(tmp_path, monkeypatch):
    monkeypatch.setenv("SMELLSCOPE_DATA_DIR", str(tmp_path))
    r = client.post("/api/v1/datasets/upload", files={"file": ("x.exe", io.BytesIO(b"MZ"), "application/octet-stream")})
    assert r.status_code == 400


def test_upload_filename_is_sanitised_to_a_basename(tmp_path, monkeypatch):
    monkeypatch.setenv("SMELLSCOPE_DATA_DIR", str(tmp_path))
    r = client.post("/api/v1/datasets/upload",
                    files={"file": ("../../../evil name.csv", io.BytesIO(b"a,b\n1,2\n"), "text/csv")})
    assert r.status_code == 200
    saved = list((tmp_path / "uploads").iterdir())
    assert len(saved) == 1 and saved[0].parent == tmp_path / "uploads"
    assert ".." not in saved[0].name and "/" not in r.json()["source_basename"]


@pytest.mark.parametrize("bad", ["..", "../x", "a/b", "a\b", "", "x" * 200, "id with space"])
def test_model_registry_rejects_unsafe_ids(bad):
    with pytest.raises(SmellScopeError):
        ModelRegistry._validate_model_id(bad)


def test_model_registry_accepts_generated_ids():
    assert ModelRegistry._validate_model_id("model_abc123-DEF") == "model_abc123-DEF"
