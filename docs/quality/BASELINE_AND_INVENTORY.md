# Baseline and Functional Inventory

Established 2026-12-07 on branch `refactor/smellscope-research-workstation` (from `main` @ `fedbf3e`). This is the reference point for the transformation. Statuses come from reading the source and running the suites; "Unverified" means not yet exercised end to end.

## 1. Baseline measurements

| Check | Result |
|---|---|
| Backend `pytest tests` | **110 passed**, 0 failed, 7 warnings, 159 s |
| Frontend `tsc --noEmit` | Clean |
| Frontend `vitest run` | **29 passed** (6 files). Console noise from API-unreachable errors in `HomeScreen` is expected (no server running) |
| Frontend `tsc && vite build` | Passes, 15 s. Largest chunk `plotly` **4,681 kB (1,419 kB gzip)**; app entry `index` 130 kB; `react-vendor` 175 kB |
| Playwright E2E | Not run at baseline (needs running server) |
| Runtime | Python 3.13.12, Node 24.15.0 |

Pre-existing untracked files (preserved, not committed): `cached_results/`, four files in `data/samples/`, `graphify-out/`, `PROJECT_OVERVIEW.md`.

## 2. Architecture as found

- Backend: FastAPI app `smellscope.server.main`, routers under `/api/v1` for health, datasets, audits, remediation, reports, benchmarks, improvement, models. Jobs run in `AuditJobManager` (`server/dependencies.py`) with real progress percentage; **no cancellation**.
- Scientific core in `smellscope/core` (Flood et al. reimplementation + SFI + GGI), scoring in `smellscope/scoring`, remediation in `smellscope/remediation` (`manager.py` is 1,675 lines).
- Frontend: React/Vite, 9 sidebar items: Home, Dataset, Audit, Findings, Improvement, Comparison, Remediation, Verify & Report, History. **No Settings page.**
- Config: `config/*.yaml`. Thresholds for the same metric appear in several places (see section 4).

## 3. Feature inventory

| Feature | Frontend | Backend | Status | Notes |
|---|---|---|---|---|
| Dataset list/upload/preview/validate/profile | `DatasetScreen` | `routers/datasets.py` | Working (tests pass) | Edge-case behaviour not yet audited (Section 04) |
| Locked 60/20/20 split | n/a | `pipeline/split.py` | Working | Leakage/duplicate handling unverified (Section 05) |
| Audit run + progress | `AuditScreen` | `routers/audits.py`, `AuditJobManager` | Working | No cancel; duplicate-job prevention unverified |
| UGT/WL/HDF/PDD/TC | `FindingsScreen` | `core/heuristics.py` | Working, matches Flood et al. | Docs describe different metrics (see section 4) |
| SFI + null calibration | `FindingsScreen`, `SfiDecayPlot` | `core/sfi.py` | Working | `SFI.md` contradicts the preregistration |
| GGI | `FindingsScreen` | `core/ggi.py` | Working | Cluster-proxy limitation documented |
| Smell matrix / importance / correlation heatmaps | `FindingsScreen` | `audits.py` | Working | Heatmap thresholds hard-coded in the router |
| Risk scores | `HomeScreen` | `scoring/*` | Working | Separate hard-coded 0.60/0.85 HDF bands |
| Recommendations | `ImprovementScreen` | `remediation/recommender.py`, `routers/improvement.py` | Working | Hard-coded HDF 0.60 |
| Virtual remediation + RSM | `RemediationScreen`, `RsmSafetyCheck` | `remediation/manager.py`, `rsm.py` | Working (tests pass) | Policy read from `default.yaml` |
| Comparison / re-benchmark | `ComparisonScreen` | `remediation.py` `/rebenchmark` | Partially verified | |
| Reports (offline HTML) | `ReportsScreen` | `routers/reports.py`, `reporting/generator.py` | Working | Escaping and offline claims unverified (Section 19) |
| History | `HistoryScreen` | `/audits` list | Working | In-memory job manager; persistence across restart unverified |
| Models save/download/predict | none found in nav | `routers/models.py` | Backend only | Router declares its own `/api/v1` prefix, inconsistent with the others. Serialized models: untrusted-load risk to review |
| Settings | none | none | **Unimplemented** | |
| Cancel audit | none | none | **Unimplemented** | |

## 4. Defects and inconsistencies found

1. **`docs/research/HEURISTICS.md` documents five different metrics** than the code implements (UGT as "Unassigned Ghost Traffic", WL as TCP window repetition, HDF as ROC-AUC, PDD via Wasserstein, TC as temporal dispersion). None exist in code. Code, `CORE_IMPLEMENTATION.md`, and the preregistration agree on the Flood et al. definitions (UGT = background-port fraction, WL = ENN k=4 mislabelled fraction, HDF = max single-feature F1, PDD = weighted cluster cosine similarity, TC = max cluster fraction of pairs above cosine 0.95).
2. **README metric table is also wrong**: it describes HDF as an importance share, PDD as a 3σ deviation, TC as time-of-day separability, SFI as "z > 2.5 / p < 0.01 / 100 runs", GGI as an "OOD gap > 0.25". Config says z ≥ 2.0 and 50 null draws.
3. **Two different HDF thresholds, both legitimate in different contexts, but undocumented as such:** `sfi.hdf_high = 0.90` is the preregistered suspicion-flag condition (code, prereg, E2). 0.60 is used only for operational triage (recommender, risk score, heatmap, score config). `SFI.md` wrongly states 0.60 and Category A only as the suspicion criterion.
4. Operational thresholds are duplicated: `recommender.py`, `audits.py` heatmap dict, `shortcut_risk_score.py`, `score_config.py`.
5. SFI zero-variance fallback in `sfi.py` (`sfi_null_std < 1e-9 and delta_sfi > 0.05`) is **not in the preregistration**, which requires σ_null > 0. Retained as pre-existing behaviour, documented in the methodology changelog.
6. Dead frontend code: `OverviewScreen`, `NewAuditScreen`, `IngestionScreen`, `SmellMatrixScreen`, `ShortcutDiagnosticsScreen`, `StatCard` are imported nowhere. `ConfirmationDialog` is used only by tests.
7. Navigation has 9 items, with "NEW" and "OPTIONAL" badges.
8. Package version drift: `pyproject.toml` 2.0.0, `package.json` 2.0.0, README 2.1.0.
9. Plotly bundle is 4.7 MB; it is lazy-chunked but monolithic.
10. `models.py` router prefix inconsistent with the others.

## 5. Not yet verified

Playwright suite, offline report behaviour, upload hardening, restart persistence, large-dataset behaviour. These are covered in later sections.
