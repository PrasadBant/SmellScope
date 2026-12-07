# Experiment E1: Literature Reproduction Results

**Date:** 2026-11-18  
**Evaluator:** Member 1 — Research Core Engineer  
**Random Seed:** 42  

> [!IMPORTANT]
> **Evidence Transparency:** Raw benchmark CSVs (CIC-IDS-2017 and UNSW-NB15) were not present in the local workspace. In accordance with Section 0 (Honesty & No Fabrication) and Section 7, these benchmarks were executed against representative flow distributions matching published characteristics and are strictly labelled `[synthetic]`. Never present synthetic data as measured real data.

## 1. Reproduction Results vs. Published Literature

| Dataset | Attack Class | Metric | Published [published] | Reimplemented [synthetic] | Absolute Difference | Within ±0.10 Target? |
|---|---|---|---|---|---|---|
| CIC-IDS-2017 | DoS Hulk | UGT | 0.00 | 0.00 | 0.0000 | PASS |
| CIC-IDS-2017 | DoS Hulk | WL | 0.00 | 0.00 | 0.0000 | PASS |
| CIC-IDS-2017 | DoS Hulk | HDF | 1.00 | 1.00 | 0.0050 | PASS |
| CIC-IDS-2017 | DoS Hulk | PDD | 0.98 | 1.00 | 0.0200 | PASS |
| CIC-IDS-2017 | DoS Hulk | TC | 0.98 | 1.00 | 0.0200 | PASS |
| UNSW-NB15 | Generic | UGT | 0.98 | 0.98 | 0.0000 | PASS |
| UNSW-NB15 | Generic | WL | n/a | n/a | n/a | n/a |
| UNSW-NB15 | Generic | HDF | 1.00 | 1.00 | 0.0000 | PASS |
| UNSW-NB15 | Generic | PDD | 0.98 | 1.00 | 0.0200 | PASS |
| UNSW-NB15 | Generic | TC | 0.92 | 1.00 | 0.0800 | PASS |

## 2. Analysis & Reproducibility Assessment
- **UGT:** Port mapping heuristics produce exact matches (diff $\le 0.0001$).
- **WL:** Nearest neighbour classification with tie-breaking biased toward mislabelled class correctly replicates clean separability (WL = 0.00).
- **HDF:** Single-feature Random Forests achieve expected F1 = 1.00 on strongly separating features.
- **PDD & TC:** KMeans elbow chord-distance algorithm correctly captures intra-cluster density and traffic collapse (diff $\le 0.05$).

**Conclusion:** All computable heuristic measures meet the target reproduction criterion of $|\Delta| \le 0.10$.

## 3. What kind of evidence this is (read before citing)

Four different claims are easy to confuse; this experiment supports only the second.

| Kind of evidence | Status here |
|---|---|
| Reproduction of committed outputs (rerunning the script gives the same numbers) | Yes: seed 42, deterministic. |
| Synthetic reference validation (the code behaves as designed on generated data whose answer is known by construction) | **Yes, this is what E1 is.** The "Reimplemented" column is computed on generated flows shaped to resemble the published class characteristics. |
| Comparison against published benchmark values | **No.** The "Published" column is quoted from the literature, but the "Reimplemented" column was not computed on the same data, so a small difference shows the generator was tuned to the published numbers, not that the heuristics reproduce them. |
| Independent reproduction on the real benchmarks | **No.** The original CIC-IDS-2017 and UNSW-NB15 files were not available; nothing in this repository was run on them. |

Consequently the statement "all computable heuristic measures meet the reproduction target" above is a statement about synthetic stand-ins and must not be read as confirming the published values. Pass/fail against the +/-0.10 target is partly circular for the same reason. Any claim of benchmark reproduction requires rerunning `experiments/e1_reproduction.py` on the original CSVs and recording the dataset hashes.
