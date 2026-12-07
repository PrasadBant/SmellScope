# SmellScope — Security and Privacy Notes

SmellScope is a single-user, local research tool. This page lists the controls that are implemented and covered by tests (`tests/server/test_security.py`), and the limits that remain.

## 1. Local operation

- The backend binds to `127.0.0.1` by default (`scripts/start.ps1`, override with `SMELLSCOPE_HOST`). There is no authentication, so **do not expose the port to a network**; anyone who can reach it can upload data and read results.
- CORS allows only loopback origins (`localhost`/`127.0.0.1` on ports 3000, 5173, 8000).
- The application makes no outbound network calls and contains no telemetry or analytics. The offline report loads no external fonts, scripts, or stylesheets. These are properties of the code, not a certification; network isolation of the host is the operator's responsibility.

## 2. Untrusted uploads

Uploaded datasets are treated as untrusted input.

- Only `.csv` and `.parquet` extensions are accepted (extension check only; content is parsed by pandas/pyarrow).
- File names are reduced to a safe basename and stored as `data/uploads/<generated-id>_<name>`.
- Uploads are streamed with a size cap: `SMELLSCOPE_MAX_UPLOAD_MB` (default 1024). Oversize uploads get HTTP 413 and the partial file is deleted.
- Empty files are rejected (HTTP 400) and removed.
- SHA-256 of every upload is recorded for provenance.

## 3. Reports

Dataset-derived text (file names, labels, class names, feature names, recommendation text) is HTML-escaped before it enters an offline report, and report file names are derived from a sanitised run id. Reports contain no scripts. Download paths are restricted to the reports directory.

## 4. Path containment and identifiers

- The static-file fallback serves only files that resolve inside `frontend/dist`.
- Model ids must match `[A-Za-z0-9_-]{1,128}`; anything else is rejected before touching the filesystem.

## 5. Serialized models

Trained models are stored with `joblib`, which is pickle-based and **unsafe to load from untrusted sources**. SmellScope loads only artifacts it wrote itself and checks the stored SHA-256 before loading. The hash lives next to the artifact, so it detects accidental corruption, not an attacker with write access to the data directory. Do not copy model files from other people into `data/models/`.

## 6. Provenance

Datasets, partitions and audit outputs carry SHA-256 digests. Reports include the dataset and split hashes so a reader can check that results refer to the same data.

## 7. Known limits

- No authentication or multi-user separation.
- Upload content is not scanned; a malicious but well-formed CSV/Parquet can still use memory and CPU up to the size cap.
- Dependency vulnerability scanning is not automated in this repository.
