# SmellScope: consolidated final assessment

Branch `refactor/smellscope-research-workstation`. Everything below is traceable to a commit, a test, a file or a measurement named next to it.
Ratings in section 13 are the author's judgement against stated evidence; they are **not** a measured outcome and do not claim perfection.

## 1. Status of the final brief's sections

| # | Section | Status | Commit |
|---|---|---|---|
| 01 | Stale results and request lifecycle | Done; mutation-checked for the Dataset case (the test fails without the guard) | `441e25a` |
| 02 | Preprocessing verification | Done; two real loader defects fixed (blank label became class "nan"; ragged CSV accepted) | `cecb152` |
| 03 | Backend benchmarks and optimisation | Done; hashes identical before and after | `5857cfc` |
| 04 | Frontend consolidation | Done | `a9fcabb` |
| 05 | Final visual and accessibility refinement | Done; 3 real defects fixed (see 5) | `5c4fdbb` |
| 06 | Security and persistence acceptance | Done; 2 real defects fixed (restart) | `eb28ef0` |
| 07 | Artifact retention and repository metadata | Done; nothing deleted or ignored | `a30966f` |
| 08 | Research validation limits | Done; E2 report corrected | `e11df9e` |
| 09 | Integrated regression | Done; some launcher scripts could not run as written (see 12) | `bec9af5` |
| 10 | This document | Done | next commit |

## 2. Architecture, before and after

* Before: a Streamlit app alongside the API, hard-coded displays and scores, shared mutable per-process state without a job state machine, no cancellation.
* After: FastAPI + Pydantic v2 backend serving a React/TypeScript SPA (seven workspaces); one job state machine (`QUEUED/RUNNING/COMPLETED/CANCELLED/FAILED`, terminal states immutable); cooperative cancellation; results persisted atomically with `results.json` written last; the frontend has a single request-guard hook, shared number formatting and extracted components. Streamlit, jinja2 and the legacy app were removed (`48ada78`).
* Not changed: the process model (single process, in-memory registry rebuilt from disk on restart), no database, no authentication.

## 3. Scientific correctness

* Partition policy `development` (train+val only) is the default; the locked test is scored only by an explicit final evaluation, keyed by partition scope, replayed instead of re-scored (`tests/server/test_final_evaluation.py`).
* Preregistered SFI flag rule and thresholds are unchanged. A documented deviation (zero-variance null fallback, delta > 0.05) exists and is disclosed in `SFI.md` and `METHODOLOGY_CHANGELOG.md`; E2 now states that it, not z >= 2.0, produced all 20 planted detections.
* Preprocessing is fitted on the rows it is given only; a spy test shows no locked-test row reaches a fit (`tests/test_preprocessing_integrity.py`). **Known limitation:** GGI and PDD/TC fit on the pooled development rows of a class before folds/clustering.
* Missing results are "Not evaluated" with a reason, never zero. This round removed the "CLEAN" label (not flagged is not safe).
* E1 and E2 validate the implementation on synthetic data with known answers; neither is evidence on real benchmarks (`E1_results.md` s.3, `E2_results.md` s.4).

## 4. Acceptance matrix

Full matrices: `docs/quality/FUNCTIONAL_ACCEPTANCE.md` (per control, per workspace) and `VALIDATION.md` (scenarios 1-7, checks). Summary of outcome classes:

| Area | Evidence | Result |
|---|---|---|
| Seven scientific scenarios, real backend | `tests/workflows/test_scenarios.py` | 7/7 pass |
| Locked-test integrity and replay | `test_final_evaluation.py`, scenario 7 | pass |
| RSM block/warn/ack | `test_rsm.py`, `test_rsm_api.py`, scenario 6, `e2e/rsm.spec.ts` | pass |
| Cancel/complete races, late publication | `test_cancellation.py`, `test_job_reliability.py`, `e2e/lifecycle.spec.ts` | pass |
| Restart and history | `test_restart_recovery.py` | pass |
| Offline report, escaping | `test_security.py`, `e2e/reports.spec.ts` | pass |

## 5. Frontend improvements

* Request lifecycle: `useRequestGuard` (newer request aborts older; stale replies ignored), applied to Dataset, Findings, Comparison, Improvement, Remediation, Final Evaluation and Audit; previous selection's data cleared immediately.
* Shared formatting (`utils/format.ts`): missing values render "N/A", never 0.
* Responsive: mobile navigation drawer under 1024 px; content width capped on Improvement, Comparison, History.
* Accessibility: component-level contrast scan over every route and tab in both themes passes; accessible names and keyboard focus specs pass. Automated checks only: no screen-reader testing was done.
* This round's defects fixed: "CLEAN" label implied safety; Remediation offered a hard-coded feature list (including columns absent from the dataset) with one pre-selected, now only features this audit flagged and nothing pre-selected (the spec asserts the offered features equal the audit's); "1 Classes".

## 6. Backend improvements

* Defects fixed: wrong-dataset fallback after restart; history lost on restart; blank-label and ragged-CSV loader bugs; late publication and invalid state transitions (earlier commits `74e5b09`, `441e25a`).
* Concurrent class auditing with seeded per-call RNG (`execution.class_workers`, "auto" = min(3, cpu/2), 1 = serial); results recorded in class order.
* Upload limits (413 on oversize, default 1024 MB), filename sanitising, run-id validation, loopback-only Host and CORS.

## 7. Performance, before and after (`PERFORMANCE.md`)

Same data, same machine, HTTP medians; scientific output hashes identical.

| Stage | Before | After | Change |
|---|---|---|---|
| Audit, 5,100 rows | 17.2 s | 12.3 s | -29% |
| Comparison, 5,100 rows | 14.9 s | 11.4 s | -23% |
| Audit, 51,000 rows | 70.2 s | 53.5 s | -24% |
| Comparison, 51,000 rows | 70.6 s | 55.7 s | -21% |
| Final evaluation | 1.0 s / 5.1 s | 0.9 s / 5.1 s | unchanged |

Trade-off, measured: `/health` p95 during a 51k-row audit rose from about 90 ms to 277-328 ms (GIL contention). The 200k-row case was not re-measured after optimisation. Monte Carlo draws, sample sizes and thresholds were not reduced.

## 8. Screenshots

All seven workspaces (Overview, Dataset, Audit & Findings, Improvement, Verification, Reports & History, Settings, plus sub-tabs where they exist) in both themes at 1440x900 and 390x844: `docs/screenshots/` (40 images). The full six-viewport matrix (1280x720, 1366x768, 1440x900, 1920x1080, 820x1180, 390x844) was regenerated during Section 05 and swept for horizontal overflow and console errors: none found. Those extra viewports are not committed.
Caveat: pages were visually inspected on a representative subset, not exhaustively frame by frame.

## 9. Exact test results (`VALIDATION.md`)

| Suite | Passed | Failed | Skipped |
|---|---|---|---|
| Backend `pytest tests` | 270 | 0 | 0 |
| Frontend unit `vitest` | 71 | 0 | 0 |
| Playwright (two consecutive full runs, isolated storage) | 38 and 38 | 0 | 0 |
| `tsc --noEmit` | clean | | |
| `npm run build` | ok | | |

One backend run failed mid-session because my new restart test cleared shared in-process singletons; it was a test-isolation bug in the new test (fixed by restoring state), not a product defect. No assertion was weakened to pass.

## 10. Security, cancellation, persistence and research integrity

* Verified: upload type/size/empty/garbage handling; filename traversal; run-id traversal; HTML report escaping of hostile class labels, column names and file names (also in a real browser); no `dangerouslySetInnerHTML`/`eval`/`pickle` except the model registry's own `joblib`; safe YAML; CORS limited to local origins (new test); foreign Host header returns 400; error responses carry no traceback or server path (`test_security.py`, `SECURITY.md`).
* Persistence: `results.json` written last and atomically; a crash during the write, or a truncated file, never restores as a run (new test).
* Dependencies: `pip-audit` clean; `npm audit --omit=dev` reports react-router advisories judged unreachable in a client-only SPA, deferred because the fix is a breaking major upgrade (`SECURITY.md`).
* Research integrity: locked-test isolation, replay, RSM and the preregistered criteria are unchanged and tested.

## 11. Commit history of this pass (latest first)

`bec9af5` test(release) final integrated acceptance; `e11df9e` docs(science); `a30966f` chore(repo); `eb28ef0` test(security); `5c4fdbb` fix(ux); `a9fcabb` refactor(frontend); `5857cfc` perf(system); `cecb152` test(dataset); `441e25a` fix(state). Earlier work on the branch: `git log main..HEAD`. Not pushed in this pass.

## 12. Limitations and blockers

* Ports 8000 and 5173 were held by unrelated applications on the test machine, so `run_prod.ps1`, `run_dev.*` and `check_health.py --live` could not be run as written; the same commands were run on free ports. `setup.ps1` was not run (it installs dependencies).
* E1 uses synthetic stand-ins; the original CIC-IDS-2017 and UNSW-NB15 files were unavailable. E2 is 20 seeds, one planted feature at maximum strength, and a clean control with no separating feature.
* GGI/PDD/TC fit on pooled development rows. One seed and one split underlie any single run.
* Runs saved before `dataset.registry_id` existed restore for reading but cannot be repaired after a restart.
* `cached_results/` and three sample files remain untracked and unclassified beyond "uncertain/duplicate" (owner's decision).
* No authentication; the server must stay on loopback.
* The 200k-row timing was not re-measured after optimisation; GIL limits further in-process speedup.

## 13. Evidence-based quality assessment

| Dimension | /10 | Evidence | Remaining limitation | Deduction reason | Reference |
|---|---|---|---|---|---|
| Architecture | 8 | One job state machine, one request guard, atomic persistence, no legacy app | Single process, in-memory registry, no DB | Cannot scale beyond one machine; restart state is rebuilt, not durable | `dependencies.py`, `orchestrator.py` |
| Scientific correctness | 7.5 | Preregistered rule intact; reference cases; leakage spy test; honest N/A | GGI/PDD/TC fit on pooled dev rows; zero-variance fallback deviation | Two disclosed methodological compromises | `test_preprocessing_integrity.py`, `SFI.md` |
| Backend engineering | 8 | 270 tests, race/cancel/restart coverage, benchmarked | Health latency rises under load (measured) | Concurrency capped by the GIL | `PERFORMANCE.md`, `test_cancellation.py` |
| Frontend engineering | 8 | Typed, 71 unit tests, request guard, shared formatting | Largest screens still 400+ lines; one lifecycle test is not mutation-sensitive | Some components remain big | `request_guard.test.tsx` |
| UI design | 7.5 | Tokens, both themes, six viewports swept, 40 screenshots | Inspected a subset frame by frame; subjective | Judgement, not measurement | `docs/screenshots/` |
| UX simplicity | 7 | Seven workspaces, honest empty states, nothing pre-selected | Findings and Improvement are still dense for first-time users | No user study was run | `FUNCTIONAL_ACCEPTANCE.md` |
| Functional completeness | 8 | Per-control matrix, 7 scenarios, 38 browser tests | Repair after restart needs the original upload | Restart limitation for old runs | `VALIDATION.md` |
| Performance | 7 | 21-29% faster at equal output hash; stage table | `/health` p95 regression under load; 200k not re-measured | Trade-off and a missing measurement | `PERFORMANCE.md` |
| Reliability | 8 | Two identical full browser runs; terminal-state immutability; interrupted-write test | Launcher scripts not run as written here | Port conflict prevented full proof | `test_job_reliability.py`, `VALIDATION.md` |
| Security | 7.5 | Hostile-input tests, CORS, traversal, escaping, pip-audit clean | react-router advisories deferred; no auth; joblib model load | Documented residual risks for a local tool | `SECURITY.md` |
| Research integrity | 8 | Locked-test replay, RSM, E2 report corrected to measured claims | E1/E2 synthetic only; no real-benchmark replication | Evidence is narrow by construction | `E1_results.md`, `E2_results.md` |
| Maintainability | 7.5 | Smaller modules, shared helpers, docs, register of decisions | Some long files; CRLF/LF warnings | Not exhaustively refactored | `git log main..HEAD` |
| Documentation | 8 | Validation record, security, performance, limitations, evidence boundaries | Several older docs under `docs/archive` are historical | Archive may mislead if read alone | `docs/quality/`, `docs/research/` |

No dimension is rated 10: each has at least one measured or documented limitation above.
