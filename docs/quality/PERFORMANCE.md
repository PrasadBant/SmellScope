# Performance measurements

Method: `run_audit` on `data/samples/cic2017_sample_planted.csv` (360 rows, classes PortScan and DDoS), three consecutive
runs in one process, wall-clock seconds, Windows 11 laptop, default configuration. The first run includes process warm-up.
Result equivalence is checked by hashing the per-class `paper`, `sfi`, `ggi` and `baseline` blocks.

| Change | Before (runs 1/2/3) | After (runs 1/2/3) | Result hash |
|---|---|---|---|
| SFI: random forest set to `n_jobs=1` after fitting (prediction is independent of `n_jobs`; the Monte Carlo null makes hundreds of tiny predict calls, and profiling showed joblib pool start-up/teardown was ~70% of SFI time) | 16.0 / 10.2 / 10.1 | 10.7 / 4.9 / 4.8 | identical (`a9521b37bf179802`) |

Profile after the change (single class): SFI 4.8 s, HDF 2.5 s of a 9.1 s run under cProfile. HDF's per-feature
process pool is the next candidate; it has not been changed because no measurement yet shows it dominates on realistic
dataset sizes. Sample size, Monte Carlo draw count and tree counts are unchanged.
