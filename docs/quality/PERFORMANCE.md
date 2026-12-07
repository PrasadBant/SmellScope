# Performance measurements

Environment: Windows 11, 12 logical cores, Python 3.13, scikit-learn as pinned in `requirements.txt`, default
configuration (methodology 1.1.1, development partition policy, seed 42), each measurement in a fresh process unless
stated. Results are wall-clock seconds; memory is peak resident set size of the process. Nothing was sampled, shortened
or relaxed to obtain these numbers: Monte Carlo draw counts, tree counts, thresholds and sample sizes are unchanged.
Scientific equivalence is checked by hashing the per-class `paper`, `sfi`, `ggi` and `baseline` blocks before and after.

## Stage costs (two attack classes, synthetic 21-feature data, cold process)

Datasets were generated for this benchmark (seeded; 70% benign, 15% DDoS, 15% PortScan, DDoS shifted on one feature). The loader
caps each class at 20,000 rows (`sampling.max_rows_per_class`, seeded, and now disclosed in Findings and the report), so the
50,000-row file is analysed as 35,051 rows and the 200,000-row file as 60,000.

| File rows | Rows analysed | App import (startup) | CSV ingest | Parquet ingest | Split | Profile | Audit, 2 classes | Peak RSS |
|---|---|---|---|---|---|---|---|---|
| 5,000 | 5,000 | 2.4 | 0.04 | 0.02 | 0.01 | 0.01 | 13.7 | 231 MB |
| 50,000 | 35,051 | 2.4 | 0.26 | 0.09 | 0.04 | 0.07 | 74.0 -> 53.9 | 424 MB |
| 200,000 | 60,000 | 2.3 | 0.90 | 0.26 | 0.06 | 0.10 | 116.0 | 620 MB |

Ingestion, profiling and partitioning are negligible (< 1 s). The audit dominates (> 95% of pipeline time) and scales with
rows analysed. Parquet ingestion is 3-4x faster than CSV.

## Changes

| Change | Before | After | Result hash |
|---|---|---|---|
| SFI random forest predicts with `n_jobs=1` instead of `-1` when the evaluation set is small. Profiling showed joblib pool start-up/teardown was ~70% of SFI time on a 360-row dataset (hundreds of tiny predict calls in the Monte Carlo null) | 360 rows, 2 classes: 16.0 / 10.2 / 10.1 s (runs 1-3) | 10.7 / 4.9 / 4.8 s | identical (`a9521b37bf179802`) |
| The same setting was first applied unconditionally; measuring the 35k-row case showed that this made large evaluation sets slower (single-thread predict 258 ms vs 49 ms threaded at 20,000 rows). The setting is now adaptive: single thread below 1,500 rows, threaded above (measured crossover) | 35k rows, 2 classes: 74.0 s (unconditional `n_jobs=1`) | 53.9 s | identical (small-data hash unchanged; predictions do not depend on `n_jobs`) |

Predict timings used for the crossover (100 trees, 21 features): 100 rows 8 ms vs 20 ms; 2,000 rows 36 ms vs 26 ms; 5,000 rows 76 ms vs 27 ms; 20,000 rows 258 ms vs 49 ms (single thread vs threaded).

## Where the remaining time goes (35k rows, one class, cProfile)

SFI 15.1 s (random-forest fit, permutation importance, Monte Carlo null predictions), GGI 7.7 s (cross-validated forests), remainder
HDF / PDD / baseline. These are the prescribed computations at the preregistered draw counts; reducing them would reduce
statistical power and was not done.

## Not measured

Remediation preview/apply, validation comparison, final evaluation, report generation, history loading and API
responsiveness under load were not benchmarked in this pass; the functional suites exercise them with small data only. CPU
utilization was not recorded. No claim is made about them.
