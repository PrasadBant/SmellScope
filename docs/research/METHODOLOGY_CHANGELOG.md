# Methodology Changelog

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
