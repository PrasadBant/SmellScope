"""Dataset ingestion: legacy encodings, invalid-value honesty, and graceful failure on bad input."""
from __future__ import annotations

import io

import pytest
from fastapi.testclient import TestClient

from smellscope.pipeline.loader import load_dataset
from smellscope.server.main import app

client = TestClient(app, raise_server_exceptions=False)


@pytest.fixture(autouse=True)
def _data_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("SMELLSCOPE_DATA_DIR", str(tmp_path))


def _upload(name: str, body: bytes) -> str:
    r = client.post("/api/v1/datasets/upload", files={"file": (name, io.BytesIO(body), "text/csv")})
    assert r.status_code == 200, r.text
    return r.json()["dataset_id"]


def _validate(did: str):
    return client.post(f"/api/v1/datasets/{did}/validate", json={"label_col": "label", "benign_label": "BENIGN"})


def test_non_utf8_csv_loads_and_records_encoding(tmp_path):
    body = ("label,Flow Name,a\n" + "BENIGN,caf\xe9,1\n" * 15 + "ATTACK,\xfcber,9\n" * 15).encode("latin-1")
    path = tmp_path / "legacy.csv"
    path.write_bytes(body)
    ds = load_dataset(path_or_sample_id=str(path), label_col="label", benign_label="BENIGN")
    assert ds["meta"]["encoding"] in ("cp1252", "latin-1")
    assert ds["meta"]["class_counts"] == {"BENIGN": 15, "ATTACK": 15}


def test_utf8_csv_records_utf8(tmp_path):
    path = tmp_path / "plain.csv"
    path.write_bytes(b"label,a\n" + b"BENIGN,1\n" * 10 + b"ATTACK,2\n" * 10)
    ds = load_dataset(path_or_sample_id=str(path), label_col="label", benign_label="BENIGN")
    assert ds["meta"]["encoding"] == "utf-8"


def test_infinite_and_non_numeric_values_are_reported_not_hidden():
    body = b"label,a,b\n" + b"BENIGN,1,inf\n" * 12 + b"ATTACK,oops,2\n" * 12
    did = _upload("inf.csv", body)
    assert _validate(did).json()["valid"] is True
    profile = client.get(f"/api/v1/datasets/{did}/profile").json()
    inf = profile["infinite_value_summary"]
    assert inf["total_cells"] == 12 and inf["columns_dict"] == {"b": 12} and inf["converted_to_missing"] is True
    assert inf["non_numeric_cells_by_col"] == {"a": 12}
    # They are also visible as missing after conversion, not silently dropped.
    assert profile["row_count"] == 24


def test_clean_data_reports_no_infinite_values():
    did = _upload("clean.csv", b"label,a\n" + b"BENIGN,1\n" * 10 + b"ATTACK,2\n" * 10)
    _validate(did)
    inf = client.get(f"/api/v1/datasets/{did}/profile").json()["infinite_value_summary"]
    assert inf["total_cells"] == 0 and inf["converted_to_missing"] is False


@pytest.mark.parametrize("name,body,expected_code", [
    ("header_only.csv", b"label,a\n", None),
    ("no_label.csv", b"a,b\n1,2\n3,4\n5,6\n", "E_LABEL_COLUMN"),
    ("ragged.csv", b"label,a\nBENIGN,1,2,3\nATTACK\n", None),
    ("not_parquet.parquet", b"definitely not parquet", "E_FILE"),
])
def test_bad_files_fail_gracefully_with_a_reason(name, body, expected_code):
    did = _upload(name, body)
    r = _validate(did)
    assert r.status_code == 200
    j = r.json()
    assert j["valid"] is False
    assert j["warnings"], "a rejected file must say why"
    if expected_code:
        assert any(expected_code in w for w in j["warnings"])


def test_duplicates_are_reported():
    did = _upload("dups.csv", b"label,a\n" + b"BENIGN,1\n" * 20 + b"ATTACK,9\n" * 20)
    _validate(did)
    dup = client.get(f"/api/v1/datasets/{did}/profile").json()["duplicate_summary"]
    assert dup["duplicate_count"] == 38
