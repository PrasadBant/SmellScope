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

---

# Application-stage benchmark (final pass)

Reproduce with `python scripts/benchmark_stages.py --sizes 5000:3,50000:2,200000:1 --out bench.json`. The script starts a fresh
uvicorn server whose runs, uploads and final-evaluation records live in a temporary directory, generates seeded synthetic data
(70% benign, 15% DDoS shifted on one feature, 15% PortScan shifted on two; 2% duplicate rows so a deduplication repair exists)
and drives every stage through the HTTP API. The final evaluation scores only that generated dataset's own locked partition, once,
and its result is never used for tuning. Process-tree RSS and CPU were sampled every 200 ms (worker processes included); while an
audit ran, `GET /health` was requested every 100 ms.

Environment: Windows 11 (10.0.26300), 12 logical CPUs, 15.7 GB RAM, Python 3.13.12, pandas 2.2.3, numpy 2.2.3, scikit-learn 1.6.1,
FastAPI 0.136.1. Configuration: methodology 1.1.1, development partition policy, seed 42 (+ repetition index), default thresholds
and Monte Carlo draw counts. Wall-clock seconds, median (min–max) over repetitions; the 200,000-row size has one repetition, so
no variability is available for it. The first repetition after a server start is the cold one; the others are warm. In this
data warm and cold differed by under 7% for the audit (e.g. 18.3 s cold vs 17.2/17.0 s warm at 5,000 rows).

## Before the optimisation below

| Stage | 5,100 rows in file (3 reps) | 51,000 (2 reps) | 204,000 (1 rep) |
|---|---|---|---|
| Rows analysed after the per-class cap | 5,100 | 35,286 | 60,000 |
| Upload CSV | 0.038 (0.037–0.039) | 0.189 (0.185–0.193) | 0.713 |
| Upload Parquet | 0.051 (0.021–0.058) | 0.121 (0.106–0.135) | 0.352 |
| Validate (load, schema, split inputs) | 0.053 (0.052–0.109) | 0.369 (0.360–0.377) | 1.215 |
| Profile | 0.018 (0.014–0.033) | 0.093 (0.090–0.096) | 0.150 |
| **Audit, 2 attack classes** | **17.2 (17.0–18.3)** | **70.2 (69.3–71.1)** | **103.4** |
| Recommendations | 0.019 (0.017–0.043) | 0.079 (0.069–0.089) | 0.134 |
| Repair preview | 0.445 (0.407–0.450) | 0.791 (0.763–0.818) | 1.418 |
| Repair apply (virtual view) | 0.156 (0.155–0.195) | 0.788 (0.787–0.789) | 1.309 |
| **Comparison (includes a full re-audit of the corrected view)** | **14.9 (14.3–15.2)** | **70.6 (70.4–70.9)** | **108.4** |
| Final evaluation (first, once) | 1.0 (1.0–1.0) | 5.1 (4.8–5.3) | 8.0 |
| Final evaluation (replay) | 0.035 (0.015–0.036) | 0.015 (0.013–0.018) | 0.038 |
| Report generate / download | 0.053 / 0.024 | 0.104 / 0.014 | 0.213 / 0.014 |
| History list | 0.019 (0.002–0.019) | 0.007 (0.002–0.012) | 0.002 |
| Server start to healthy | 3.3 | 3.2 | 3.2 |

| Resource (peak over repetitions) | 5,100 | 51,000 | 204,000 |
|---|---|---|---|
| Peak process-tree RSS: audit / comparison / final eval | 917 / 915 / 883 MB | 1,165 / 1,249 / 1,055 MB | 1,314 / 1,482 / 1,153 MB |
| CPU during audit, mean / peak, % of the 12-thread machine | 13–16 / 31–33 | 23–24 / 36 | 24 / 37 |
| `/health` during the audit, p50 / p95 / max (ms) | 46–52 / 83–92 / 143–193 | 43–44 / 89–90 / 1,146–1,358 | 41 / 70 / 1,983 |
| `/health` failures during the audit | 0 of 104–117 | 0 of 415–420 | 0 of 596 |

## Where the time goes

* Ingestion, profiling, partitioning, repair preview/apply, final evaluation, report generation and history are all under 10 s
  even at 204,000 rows (60,000 analysed) and are not bottlenecks.
* The audit dominates, and so does the comparison, because the comparison re-audits the corrected view in full (a real re-audit,
  never an estimate). Their costs are equal to within measurement noise.
* The audit audits attack classes one after another. Per-class time at 5,000 rows was 8.4 s (DDoS) and 7.0 s (PortScan); the
  machine was 13–16% busy, so most cores were idle.
* Idle `GET /health` takes about 31–43 ms because it performs real checks (configuration load and four write probes). The shell
  calls it every 15 s, so this was measured and left alone.

## Optimisation: audit classes concurrently

`run_audit` now audits independent classes in a small thread pool (`execution.class_workers`, default "auto" = at most 3, never more
than the number of classes or half the logical CPUs; `1` restores strictly serial behaviour). All randomness in the diagnostics is
seeded per call with local generators (verified: no global RNG state), so a class's result cannot depend on which other classes
run or when. Results, logs and errors are recorded in the dataset's class order regardless of completion order. Each worker runs
in a copy of the caller's context so cooperative cancellation reaches it, and the pool is joined before a cancellation propagates.
No Monte Carlo draw count, threshold, row sample or model setting was changed.

Scientific equivalence: SHA-256 of every class's `paper`, `sfi`, `ggi` and `baseline` blocks is identical with 1 and with 3
workers on 2 classes x 5,000 rows (`effa3a5c4321ce77`), 6 classes x 600 rows (`a3de3504497b83ea`) and 3 classes x 6,000 rows
(`7f68c3c27f1334a3`); `tests/test_class_concurrency.py` asserts equality and class order, and that no class worker survives a
cancellation.

| Stage (HTTP, medians, same data) | Before | After | Change |
|---|---|---|---|
| Audit, 5,100 rows (3 reps) | 17.2 s | 12.3 s (12.2–14.6) | -29% |
| Comparison, 5,100 rows | 14.9 s | 11.4 s (11.4–11.7) | -23% |
| Audit, 51,000 rows (2 reps) | 70.2 s | 53.5 s (52.2–54.8) | -24% |
| Comparison, 51,000 rows | 70.6 s | 55.7 s | -21% |
| Final evaluation | 1.0 s / 5.1 s | 0.9 s / 5.1 s | unchanged |

Scaling is limited because the Monte Carlo loops hold Python's GIL: 6 classes at 600 rows took 28.7 s serially and 23.5 s
concurrently (-18%), and 3 classes x 6,000 rows 63.2 s vs 47.2 s (-25%).

**Cost.** Concurrency competes with the API threads for the interpreter lock. During a 51,000-row audit `/health` p95 rose from
about 90 ms to 277-328 ms and the worst probe from about 1.2-1.4 s to 1.2-1.4 s (unchanged within noise); no probe failed. The
UI is unaffected at that scale, but a very busy run makes the API slower to answer. Set `execution.class_workers: 1` to trade
speed for responsiveness.

## Not done

* The audit is still CPU-bound in Python loops. Process-level parallelism could scale further but would change the cancellation
  model and memory use; it was not attempted.
* The 200,000-row size was measured once and was not re-measured after the optimisation.
* Dataset preprocessing has no separate runtime: imputation and scaling are fitted inside each model run and are part of the
  audit/comparison timings above.
* CPU utilisation is sampled from the process tree and is approximate (200 ms sampling, per-process `cpu_percent`).
