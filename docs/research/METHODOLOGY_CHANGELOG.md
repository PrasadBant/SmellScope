# Methodology Changelog

Current version: **1.1.1** (`config/heuristics.yaml`). The preregistration (`PREREGISTRATION.md`) is a frozen historical record and is not edited; version 1.0.0 behaviour remains reproducible with `diagnostics.partition_policy: legacy_preregistered`.

The scoring methodology is versioned in `config/heuristics.yaml` (`methodology.version`). Results from different versions are not directly comparable. Preregistered criteria (`PREREGISTRATION.md`, frozen 2026-11-18) are never changed silently: any change needs an entry here with the previous definition, revised definition, reason, evidence, and impact on historical results.

## 1.0.0 — baseline (preregistered)

Computation unchanged by the 2026-12-07 documentation reconciliation. The reconciliation changed documents and configuration layout only:

| Item | Previous | Now | Reason | Impact on historical results |
|---|---|---|---|---|
| `HEURISTICS.md` metric definitions | Described five metrics that were never implemented (ghost traffic, TCP window repetition, ROC-AUC HDF, Wasserstein PDD, temporal TC) | Matches `core/heuristics.py` (Flood et al. reimplementation) | Document contradicted code, `CORE_IMPLEMENTATION.md` and the preregistration | None. Code was always the preregistered methodology |
| README metric table | Described importance-share HDF, 3σ PDD, time-of-day TC, "z > 2.5 / 100 runs" SFI | Matches code and config | Same | None |
| `SFI.md` suspicion criteria | HDF ≥ 0.60, Category A only, z > 2.0, B ≥ 100 | HDF ≥ 0.90, A/B eligible, C needs context, D never; B = 50 default | Preregistration and `sfi.py` are authoritative | None |
| Operational HDF 0.60 and other bands | Hard-coded in `recommender.py`, `audits.py`, `shortcut_risk_score.py`, `score_config.py` | One `triage:` block in `config/heuristics.yaml` (same values) | Remove duplicated sources of truth. 0.60 is a triage band, never the suspicion flag | None. Values identical. `config_hash` of new runs differs because the config gained `methodology` and `triage` blocks |

### Disclosed deviation from the preregistration (retained)

When the SFI null distribution has zero variance, `z` is undefined and `sfi.py` accepts ΔSFI > 0.05 as excess fragility. The preregistration required σ_null > 0. The rule is retained because it only affects degenerate cases, and is disclosed here and in `SFI.md`.

### Disclosed approximations (unchanged)

WL subsamples to 5,000 rows per class pair; HDF samples 100 features when more exist. Both are seeded and recorded in the heuristic configuration.

## 1.1.0 — development-partition diagnostics (2026-12-07)

**Previous (1.0.0).** HDF was scored on the locked test partition, and SFI measured recall decay on it. UGT, WL, PDD, TC and GGI read every row, including locked-test rows, and the GGI preprocessor was fitted on all of them. Diagnostics feed remediation recommendations, so locked-test content could influence what is recommended.

**Revised (1.1.0, policy `development`, the new default).**

| Diagnostic | Rows used |
|---|---|
| UGT, WL, PDD, TC, GGI | train + validation only |
| HDF | single-feature forests fitted on train, F1 and top feature taken on **validation** |
| SFI | features ranked by permutation importance on **train**, recall decay measured on **validation**, null model on the same validation rows |

No threshold, formula, seed, null size, or flag rule changed. Only the rows each diagnostic may see.

**Reason.** Locked-test isolation is a non-negotiable research-integrity requirement: the locked test must not influence feature selection, thresholds, or remediation recommendations.

**Evidence.** `tests/core/test_locked_test_isolation.py` scrambles only the locked-test rows (features and labels) and asserts that every diagnostic (UGT, WL, HDF, PDD, TC, SFI top features, SFI value, z, flag, GGI) is unchanged under `development`, and that the same scrambling does change results under `legacy_preregistered` (so the test can detect a leak).

**Impact on historical results.** Values from 1.0.0 runs are not comparable to 1.1.0 values: HDF and SFI are now measured on validation rather than the locked test, and UGT/WL/PDD/TC/GGI exclude test rows. Each audit result records `meta.partition_policy` and `meta.methodology_version`. E2 is pinned to `legacy_preregistered` so the preregistered experiment still reproduces. The recorded E1/E2/E5 result files were not regenerated.

**Locked test.** Superseded by the final-evaluation work (still methodology 1.1.x): under `development` the audit baseline (`baseline.val`), the perfect-accuracy investigation and the before/after comparison are measured on validation, `baseline.test` is empty, and the locked test is scored only by the explicit final evaluation, which records every protocol.

**Known limitations.** GGI cross-validation fits its preprocessor on all development rows before folding, so fold-level leakage inside the development set is possible (the locked test is unaffected). With small classes the validation partition may have fewer than `sfi.min_test_examples` class rows, in which case SFI is reported not applicable instead of being computed on too little evidence.

## 1.1.1 — taxonomy wiring and diagnostic corrections (2026-12-07)

These are implementation corrections: the code now does what the preregistration and `SFI.md` already specified. No threshold, null size, seed or flag rule changed.

| Change | Before | After |
|---|---|---|
| Taxonomy in app audits | the dataset schema never reached the per-class audit, and the UI-label `taxonomy:` mapping in `config/ui.yaml` shadowed the taxonomy files, so **every feature was `UNMAPPED`** and category eligibility never applied outside experiments | schema is passed to the audit; a `taxonomy` override applies only if it contains category definitions; taxonomy files are located relative to the package |
| UGT, missing ports | missing/non-numeric ports counted as non-background | excluded from the denominator; no usable ports → not applicable |
| WL, neighbour list | query row dropped by position | dropped by identity (matters only for exact duplicate flows) |
| GGI, folds | folds without an attack example scored F1 = 0, inflating the gap on rare classes | such folds are skipped; none left → not applicable |
| Configuration | `heuristics.hdf.n_estimators/max_depth` and `sfi.quantiles` were read by nobody | read at runtime (defaults unchanged, so results are unchanged) |

**Impact.** App audits from 1.1.0 and earlier report `UNMAPPED` categories and may differ on SFI category eligibility; they are not comparable. UGT, WL and GGI values change only on data with missing ports, duplicate flows or folds lacking attack rows. E1/E2/E5 result files were not regenerated; E2 sets its schema explicitly and is unaffected by the wiring fix.

**Unused configuration.** `sfi.n_null_fallback` and `heuristics.enn.tie_bias`/`k` are descriptive: the fallback is not implemented and ENN is fixed at k = 4 with tie bias toward mislabelled.
