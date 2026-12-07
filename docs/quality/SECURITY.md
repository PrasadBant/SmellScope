# Security review (local application)

Scope: SmellScope runs on the user's machine, bound to `127.0.0.1`, with no authentication, no telemetry and no
external services. Uploaded datasets and everything inside them (file names, column names, labels, cell values) are
treated as untrusted. Regression tests: `tests/server/test_security.py`, `tests/server/test_cancellation.py`.

## Findings fixed

| Finding | Evidence | Fix |
|---|---|---|
| Upload file names over ~255 characters crashed the server (HTTP 500, unhandled `FileNotFoundError`) | Test with a 300-character name | Sanitized names are length-bounded; both `/` and `\` are treated as separators so a Windows path sent to any host loses its directory part; leading dots removed |
| A run id such as `../outside` was joined onto the runs directory and read (`load_cached_run`) | Test placed `results.json` in a sibling directory and loaded it | One validator (`safe_run_dir`, `[A-Za-z0-9_-]{1,120}`) is used by every run-directory lookup |
| Any `Host` header was accepted (DNS-rebinding exposure of the local API to a malicious web page) | Test sent `Host: evil.example.com` and received 200 | `TrustedHostMiddleware` answers only `localhost`, `127.0.0.1`, `[::1]` (and the in-process test host) |
| Results were written non-atomically and by the audit itself, so a cancelled or interrupted run could restore as complete | See `fix(execution)` commit | Atomic write, `results.json` written last as the completeness marker, publish gate |

## Verified without change

* HTML reports escape dataset-derived text: hostile class labels, column names and file names produced no live element
  or `on*` handler in the report, including the final-evaluation section; the report opened in a real browser executed nothing and made no network request (E2E `reports.spec.ts`).
* The React UI contains no `dangerouslySetInnerHTML`, `innerHTML` or `eval`.
* Only `.csv` and `.parquet` are accepted; empty, oversized (413), garbage and malformed-parquet uploads are rejected without a traceback.
* Report download resolves the identifier to a name and checks the resolved path stays inside the reports directory.
* YAML is read with `safe_load`; no `pickle`, `eval` or `exec` in `smellscope/`.
* Error responses contain no traceback or server path.
* Python dependencies: `pip-audit -r requirements.txt` reports no known vulnerabilities.

## Remaining limitations (not fixed)

* **react-router 6.x advisories** (`npm audit --omit=dev`: 1 high, 1 moderate): open redirect through `<Link>`/`redirect()`
  with attacker-controlled targets, an SSR-hydration issue and a matcher ReDoS. The application is a client-only SPA with
  fixed internal routes and never passes user data to `navigate`/`redirect`, so the issues are not reachable as used.
  The fix is a breaking major upgrade (v7); it is deferred rather than rushed.
* **Model registry uses `joblib.load`** (pickle) for models the application itself saved under its storage
  directory. Anyone who can write to that directory can execute code when a model is loaded; there is no model-file import
  endpoint, so this requires local file access that already implies code execution as the user.
* **Parquet and CSV parsing** rely on pyarrow/pandas; a crafted parquet file can only be rejected as reliably as those libraries allow.
* **No authentication**: any local process or user of the machine can call the API. The server must not be bound to a non-loopback address.
* `E_INTERNAL` errors include the exception message, which can contain a local file path. Acceptable for a local tool; revisit before any shared deployment.
* Upload size defaults to 1024 MB (`SMELLSCOPE_MAX_UPLOAD_MB`); a dataset that large is held in memory while it is audited.
