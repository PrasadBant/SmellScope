# Generalisation Gap Index (GGI)

## 1. Overview
The **Generalisation Gap Index (GGI)** evaluates whether a classifier trained on a benchmark dataset is learning generalizable attack patterns or merely memorizing specific tool signatures and collection environment parameters.

---

## 2. Evaluation Formulation (as implemented in `smellscope/core/ggi.py`)

GGI compares two cross-validated macro-style F1 scores of the attack class against benign traffic, using one fold per group:

1. **Random folds ($F_{1,\text{random}}$)**: stratified K-fold with K = number of groups, shuffled with the run seed.
2. **Group-held-out folds ($F_{1,\text{grouped}}$)**: `GroupKFold` with the same K, so every fold's test rows belong to groups never seen in training.

$$\text{gap} = F_{1,\text{random}} - F_{1,\text{grouped}}$$

The value is reported as computed and **may be negative**; it is not clipped at 0. Folds whose test rows contain no attack example have no defined F1 and are skipped (not scored as 0); if no fold remains the result is not applicable.

**Groups.** Real provenance (a mapped `group` column with at least `ggi.min_groups` = 3 distinct values) is used when present (`grouping: provenance`). Otherwise the attack class's KMeans clusters from PDD are the groups (`grouping: cluster_proxy`), with benign rows spread across the same group ids. A cluster proxy measures internal sub-distribution shift, not generalisation across capture environments. Below `min_groups` the result is not applicable.

**Not implemented.** The Local Overfitting Ratio (`lor`) is always `null`.

## 3. Interpretation

Operational triage uses `triage.GGI = 0.10` (`config/heuristics.yaml`). These bands are for UI emphasis, not preregistered claims:

- **gap < 0.10**: no strong evidence that the signal depends on group membership.
- **gap ≥ 0.10**: performance drops on unseen groups; inspect which groups (capture days, tools, sub-clusters) the model relies on.

**Known limitation.** The preprocessor is fitted on all development rows before folding, so fold-level preprocessing leakage within the development set is possible (the locked test is unaffected).
