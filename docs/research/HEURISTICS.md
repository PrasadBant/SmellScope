# The Five Dataset Smell Heuristics

SmellScope reimplements the five CSV heuristics of Flood et al. (EuroS&P 2024). The definitions below describe what `smellscope/core/heuristics.py` actually computes (methodology version 1.1.1, see `METHODOLOGY_CHANGELOG.md`; under the default `development` policy every heuristic sees train + validation rows only, and HDF is scored on validation). Parameters live in `config/heuristics.yaml`.

All five are computed per attack class. Each returns `None` with a reason string when its inputs are insufficient; it never returns 0 as a stand-in.

---

## 1. UGT — Unclear Ground Truth

**Definition.** Fraction of a class's flows whose destination port is in the background-port set BG (`heuristics.bg_ports`, from Flood et al. Table 4: 0, 53, 67, 68, 111, 123, 137, 161, 179, 389, 427, 520, 1723, 1900).

$$\text{UGT}_C = \frac{|\{f \in C : \text{dport}(f) \in BG\}|}{|C|}$$

**Requires** a mapped destination-port column. Flows with a missing or non-numeric port are *unknown*, not "non-background": they are excluded from the denominator, and a class with no usable ports is not applicable.
**Interpretation.** Attack labels on traffic to background-service ports may be unreliable. It is evidence of label ambiguity, not proof of mislabelling.

## 2. WL — Wrong Labels

**Definition.** Edited Nearest Neighbour with k = 4 on the class versus benign flows. A class sample counts as mislabelled when fewer than 2 of its 4 nearest neighbours (excluding itself) belong to its own class. A 2/2 tie counts as mislabelled, as in Flood et al. The query row is removed from its own neighbour list by identity (not by position), so exact duplicate flows are handled correctly. A tie-neutral variant is reported as `wl_no_tie_bias`.

$$\text{WL}_C = \frac{|\{x \in C : \text{own-class neighbours of } x \le 2 \text{ of } 4\}|}{|C|}$$

**Requires** at least 5 samples across class and benign. Classes above `subsample_cap` (5,000 rows) are stratified-subsampled with the run seed; the subsampling is a documented approximation.

## 3. HDF — Highly Dependent Features

**Definition.** The maximum, over features, of the F1 score on the held-out evaluation partition of a single-feature Random Forest (`heuristics.hdf.n_estimators` = 30, `max_depth` = 8 by default; both are read from the configuration) separating the class from benign. The top feature is reported with the score.

$$\text{HDF}_C = \max_j \; F1\big(\text{RF}_j(X_j),\, y_C\big)$$

**Requires** at least one class sample in both train and evaluation partitions. Above 100 features, 100 are sampled with the run seed (disclosed approximation).
**Interpretation.** A high HDF means one feature nearly separates the class. A genuine signature (for example SYN rate in a SYN flood) can also score 1.0, which is why feature controllability (Category D) is considered before a shortcut is suspected.

## 4. PDD — Poor Data Diversity

**Definition.** KMeans on the class with the elbow chosen by maximum orthogonal distance to the chord from (2, inertia₂) to (K_max, inertia_Kmax). PDD is the cluster-size-weighted mean pairwise cosine similarity (up to 100 sampled pairs per cluster).

**Interpretation.** Higher means the class is made of very similar flows. Requires at least 4 class samples.

## 5. TC — Traffic Collapse

**Definition.** Using the same clustering as PDD: the maximum, over clusters, of the fraction of sampled pairs with cosine similarity above 0.95 (`tc_cosine_threshold`).

**Interpretation.** A high value indicates a cluster of near-duplicate flows. This is not a temporal measure and does not use timestamps.

---

## Thresholds: two separate things

| Purpose | Where | Values | Nature |
|---|---|---|---|
| **Preregistered suspicion flag** (SFI) | `sfi:` in `config/heuristics.yaml` | HDF ≥ 0.90, z ≥ 2.0, ΔSFI > 0, category eligibility | Frozen scientific criterion. Changes require a methodology version bump |
| **Operational triage** | `triage:` in `config/heuristics.yaml` | UGT 0.10, WL 0.30, HDF 0.60, PDD 0.25, TC 0.85, SFI 0.15, GGI 0.10 | Used for UI emphasis, recommendation eligibility and score shaping. **Not** scientific claims of shortcut learning |

The 0.60 HDF figure is a triage band. It never raises the SFI suspicion flag.
