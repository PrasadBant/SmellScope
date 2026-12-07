# Release validation record

Environment: Windows 11, Python 3.13, Node 24, Chromium via Playwright. All commands run from the repository root unless stated.

| Check | Command | Result |
|---|---|---|
| Backend, security, cancellation, scenarios | `python -m pytest tests` | 259 passed (includes the 7 scenario tests) |
| Frontend types | `cd frontend && npx tsc --noEmit` | clean |
| Frontend unit | `npx vitest run` | 61 passed |
| Production build | `npm run build` | succeeds |
| Browser E2E | `npx playwright test` (run three times) | 30 passed each time (includes contrast scan on every route and tab in both themes, accessible names, keyboard focus, mobile drawer) |
| Experiment E1 | `python experiments/e1_reproduction.py` | runs in ~8 s; output identical to the committed file; uses synthetic stand-ins |
| Experiment E2 | `python experiments/e2_planted_shortcut.py` | ~52 s; planted-shortcut recovery 100%, false-positive rate 0% over 20 seeds |
| Experiment E5 | `python experiments/e5_generalisation_gap.py` | ~3 s; output identical to the committed file |
| Production start | `uvicorn smellscope.server.main:app` (as `scripts/run_prod.*`) | `/api/v1/health` ok; `/` and `/findings` serve the SPA; a foreign Host header gets 400 |
| Health script | `python scripts/check_health.py --live` | HEALTHY |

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

Not covered here: process-restart persistence and cancel/retry are exercised by `tests/server/test_job_reliability.py` and `tests/server/test_cancellation.py`.

## Not measured or not done

See "Open items" in `PROJECT_OVERVIEW.md`.
