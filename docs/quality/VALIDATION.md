# Release validation record

Environment: Windows 11, Python 3.13, Node 24, Chromium via Playwright. All commands run from the repository root unless stated.

| Check | Command | Result |
|---|---|---|
| Backend, security, cancellation, restart, scenarios | `python -m pytest tests` | **270 passed**, 0 failed, 0 skipped (includes lifecycle, preprocessing integrity, class concurrency, CORS, interrupted-write, restart-recovery and the 7 scenario tests) |
| Frontend types | `cd frontend && npx tsc --noEmit` | clean |
| Frontend unit | `npx vitest run` | **71 passed** (10 files) |
| Production build | `npm run build` | succeeds |
| Browser E2E | `npx playwright test`, run twice back to back with isolated temporary storage | **38 passed** each time, 0 failed, 0 skipped, 0 flaky (includes contrast scan on every route and tab in both themes, accessible names, keyboard focus, mobile drawer, lifecycle and strict preprocessing specs) |
| Experiment E1 | `python experiments/e1_reproduction.py` | synthetic stand-ins; regenerated output differs from the earlier file only in the added evidence-boundary text |
| Experiment E2 | `python experiments/e2_planted_shortcut.py` | ~48 s; recovery 100%, false-positive rate 0% over 20 seeds; see `E2_results.md` section 4 for what that does and does not show |
| Experiment E5 | `python experiments/e5_generalisation_gap.py` | regenerated output identical to the committed file |
| Production start | `uvicorn smellscope.server.main:app` (the command in `scripts/run_prod.ps1`), on port 8790 | `/api/v1/health` ok; `/` and `/findings` serve the SPA; a foreign Host header gets 400 |
| Dev frontend | `npx vite --port 5199` | serves index (HTTP 200) |
| Health script | `python scripts/check_health.py` | HEALTHY (in-process checks) |

**Blocked / not run in this pass**

* `scripts/run_prod.ps1` itself and `scripts/check_health.py --live` could not be exercised as written: ports 8000 and 5173 were
  held by unrelated applications on the test machine (one identifies itself as another product's API). They were not stopped.
  `run_prod.ps1` failed visibly with "address already in use"; the equivalent command was run on a free port instead.
* `scripts/run_dev.*` (backend + Vite together, fixed ports) and `scripts/setup.ps1` (installs dependencies) were not run for the same
  reason / to avoid modifying the environment. Vite's dev server was started alone and served the app.
* `npm audit` still reports the react-router advisories documented in `SECURITY.md`.

## Scenario matrix (`tests/workflows/test_scenarios.py`, real backend, generated data)

| # | Scenario | Asserted outcome |
|---|---|---|
| 1 | Bundled benchmark sample | development baseline is on the validation partition; locked-test metrics withheld |
| 2 | Planted single-feature shortcut | the planted feature is in SFI's top features; baseline recall >= 0.95 |
| 3 | Weak distributed signal, no shortcut | not flagged |
| 4 | Missing label column; single-class file | stated outcome (rejected / data-quality-only with attack diagnostics marked N/A) |
| 5 | Class with 8 rows | reported with a `min_test_examples` reason, zero null draws, no fabricated score |
| 6 | Repair that would erase a rare class | RSM status BLOCK; apply refused even with acknowledgement |
| 7 | Legitimate deduplication | comparison on validation; final evaluation once then replayed identically; run in history; offline report has no remote resources |

Process-restart persistence is covered by `tests/server/test_restart_recovery.py`; cancel/retry by `tests/server/test_job_reliability.py` and `tests/server/test_cancellation.py`.

## Not measured or not done

See "Open items" in `PROJECT_OVERVIEW.md`.
