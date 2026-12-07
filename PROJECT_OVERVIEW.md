# SmellScope — Project Overview

*Last updated: 2026-12-07. Status and open items are listed in section 8.*

---

## 1. In one paragraph

SmellScope is an offline audit tool for machine-learning datasets used in network intrusion detection (NIDS) research. Before a model is trained, it checks whether the dataset contains shortcuts a model could cheat with (generator artifacts, leaked identifiers, time-of-capture signals) instead of learning real attack behaviour. It produces evidence-backed findings, proposes non-destructive fixes, and writes self-contained offline reports. It is a research and validation tool, not a live intrusion detector.

## 2. The problem

NIDS models often score above 99% on academic benchmarks and then fail on real networks. A common cause is **shortcut learning**: the model keys on accidents of how the data was captured rather than on malicious behaviour. Three common forms:

- **Synthetic traffic artifacts.** Attack scripts and benign traffic come from different tools, leaving differences in TCP window sizes, TTLs, or packet timing.
- **Protocol and metadata leakage.** IP addresses, port bindings, or flow identifiers line up perfectly with the label inside one testbed.
- **Temporal and partition skew.** Benign traffic is captured on one day and attacks on another, so the model learns the time of day.

SmellScope exists so researchers and reviewers can measure these risks before trusting a benchmark.

## 3. Who it is for

- Cybersecurity researchers building or evaluating NIDS models
- Dataset creators who want to check their own benchmark before release
- Peer reviewers who need an objective check on reported results

## 4. How it works

The workflow has five stages:

1. **Dataset.** Pick a built-in benchmark (for example a CIC-IDS-2017 subset or a synthetic dataset with planted artifacts) or upload a `.csv` or `.parquet` file. The tool profiles the schema, missing values, and class balance.
2. **Audit.** Diagnostics run on every attack class. The data is split into 60% train, 20% validation, and 20% locked test. All diagnostics and model fits use only the training part.
3. **Findings.** Two views: a *Basic* view with traffic-light risk scores and plain-English explanations, and an *Advanced* view with the exact statistics, feature tags, and Monte Carlo null envelopes.
4. **Improvement (optional).** Evidence-backed recommendations, staged as virtual changes. Three selection shortcuts: *Select All Safe*, *Select Recommended*, *Select High Priority*.
5. **Verify and report.** Compare original and improved data side by side, score baseline models on the untouched locked test set, and export a standalone HTML report.

### The diagnostics

| Metric | Detects |
|---|---|
| UGT — Unrealistic Generalization | Near-perfect accuracy from very low-entropy or single-feature signals |
| WL — Weak Labelling | Features that track the packet generator rather than the attack |
| HDF — High Dominant Feature | One feature carrying most of the model's importance |
| PDD — Packet Distribution Distortion | Unnatural inter-arrival or payload distributions |
| TC — Temporal Correlation | Separation of classes by capture time |
| SFI — Shortcut Fragility Index | Performance collapse under controlled feature perturbation |
| GGI — Generalization Gap Index | Gap between in-distribution and stress-test accuracy |

Features are also tagged by how an attacker could control them: *attacker-controllable*, *environment-dependent*, or *protocol-constrained*.

### Safety guardrails

Automated cleaning can remove real attack signal or fake a balanced dataset. The **Remediation Safety Monitor (RSM)** blocks changes that destroy a minority attack class, drop a class below statistical validity, or remove more than about 15% of rows. It also keeps the locked test partition bit-for-bit identical, and only allows a fix if the current audit supports it.

### Principles

- **Locked test set.** Hashed and never used for training or automated transformation.
- **Provenance.** SHA-256 hashes on datasets, partitions, models, and audit outputs.
- **Non-destructive.** Fixes are virtual views. Raw data is never overwritten.
- **Local only.** No telemetry, no external CDNs, no cloud APIs.

## 5. Architecture

```
 Browser (React + TypeScript)  ──REST /api/v1──>  FastAPI server
                                                        │
                                                        ▼
                         ┌──────────────────────────────────────────────┐
                         │ Pipeline: load · profile · locked split      │
                         │ Core: heuristics · SFI · GGI · eval          │
                         │ Scoring: risk, quality, suitability          │
                         │ Remediation: recommender · manager · RSM     │
                         │ Reporting: offline HTML                      │
                         └──────────────────────────────────────────────┘
                                                        │
                                                        ▼
                                    Local storage: data/ · runs/ · reports/
```

- **Backend:** Python 3.11+, FastAPI, Pydantic v2, pandas, NumPy, scikit-learn, PyYAML, joblib, PyArrow.
- **Frontend:** React 18, TypeScript 5.6, Vite 5.4, Tailwind CSS 3.4, Plotly.js (code-split).
- **Tests:** Pytest (backend), Vitest (frontend components), Playwright (end-to-end).
- **Config:** YAML files in `config/` hold heuristic thresholds, split ratios, taxonomy mappings, and UI text.

Main folders:

| Folder | Contents |
|---|---|
| `smellscope/core/` | The scientific diagnostics |
| `smellscope/pipeline/` | Loading, profiling, splitting, orchestration |
| `smellscope/remediation/` | Recommendations, virtual views, RSM checks |
| `smellscope/scoring/` | Risk and quality scores |
| `smellscope/server/` | REST API and routers |
| `frontend/` | The web workstation |
| `experiments/` | Reproduction and validation experiments (E1, E2, E5) |
| `docs/` | Architecture, research, operations, testing, and archived reports |

## 6. Running it

```powershell
.\scripts\setup.ps1      # install dependencies
.\scripts\start.ps1      # dev: API on :8000, UI on http://localhost:5173
.\scripts\start.ps1 -Prod  # single port: http://127.0.0.1:8000
.\scripts\check.ps1 -Live  # health and dependency check
```

Tests: `python -m pytest tests -v`, then `npm run typecheck` and `npm test` in `frontend/`.

API docs (Swagger) are at `http://127.0.0.1:8000/docs` while the server runs.

## 7. Scope and limits

- It audits **datasets**. It does not inspect live traffic and cannot block attacks.
- Results depend on the chosen diagnostics and their thresholds. The two uses of HDF (a 0.60 triage band and the 0.90 preregistered suspicion rule) are now documented separately and single-sourced in `config/heuristics.yaml`.
- Built-in benchmarks are subsets or synthetic samples, not full published corpora. With small samples the suspicion test has limited power, and the UI says so.
- Synthetic results are labelled `[synthetic]` throughout. Missing results are shown as "Not evaluated", never as zero or a placeholder score.

## 8. Current status and open items

**Status:** Version 2.1.0, methodology 1.1.1. Work is on branch `refactor/smellscope-research-workstation`; nothing has been pushed.

**Verified (see `docs/quality/VALIDATION.md` for commands and results):** 259 backend tests, 61 frontend unit tests, 30 Playwright tests, `tsc` clean, production build, production startup and health check. Experiments E1, E2 and E5 reproduce their committed outputs.

**Main changes in this refactor**

- **Research integrity.** Diagnostics use train + validation only; the locked test set is read only by the recorded final evaluation, which is keyed by partition scope (split hash plus dataset fingerprint) and replays rather than re-scoring. Verdict text names the partition that was measured.
- **Jobs.** Audits are cancellable at stage boundaries and inside the Monte Carlo and fold loops; the job state machine rejects invalid transitions; results are written atomically with `results.json` last, so a half-written run is never listed as complete.
- **Security.** Host-header allow-list, validated run and model ids, bounded and sanitised upload names, escaped reports. See `docs/quality/SECURITY.md`.
- **Frontend.** Seven workspaces from one token file with component-level WCAG AA contrast checked by an E2E scan in both themes, a responsive navigation drawer below 1024 px, and screens split into small modules.
- **Performance.** Measured, equivalence-checked changes only; see `docs/quality/PERFORMANCE.md`.
- **Repository.** The untested Streamlit fallback and a duplicate sample file were removed; dependency lists were corrected.

**Open items (honest list)**

1. **Untracked files left for the owner:** `cached_results/`, `data/samples/sample_cicids2017.csv`, `sample_flows.csv`, `synthetic_planted_sample.{csv,parquet}`. Nothing references them; they were neither committed nor deleted.
2. **Real benchmark corpora are not bundled.** Experiment E1 therefore compares against published values using synthetic stand-ins and labels them `[synthetic]`.
3. **Performance** of remediation preview/apply, comparison, final evaluation, report generation and CPU use was not benchmarked; only the audit stage was.
4. **Dataset preprocessing** has no strict end-to-end test beyond the upload/health-check path.
5. **Visual review:** all pages were captured at 1280x720, 1366x768, 1440x900, 1920x1080, tablet and mobile in both themes and checked automatically for overflow, console errors and contrast; only a subset was inspected by eye.
6. **Repository URL** in the README (`github.com/PrasadBant/SmellScope`) is unconfirmed.
7. **Archive clutter** remains in `docs/archive/`.

## 9. Knowledge graph

A knowledge graph of the whole repo is in `graphify-out/`. Open `graphify-out/graph.html` in a browser, or read `graphify-out/GRAPH_REPORT.md`. It covers 234 files (154 code, 80 docs), 1,906 nodes, and 4,161 edges, grouped into 154 communities. Only the 20 largest communities have names.

Caveats: cohesion is low (0.05–0.15), and the build flagged 447 dangling edges that need investigation before the graph is relied on.

## 10. Glossary

- **NIDS** — Network Intrusion Detection System
- **Shortcut learning** — a model succeeds by exploiting artifacts instead of the real signal
- **Locked split** — the 20% test partition held back and never used for training or transformation
- **RSM** — Remediation Safety Monitor, the guardrails on automated data changes
- **Virtual view** — a non-destructive, inspectable version of a dataset with proposed changes applied
- **Null envelope** — the range of values produced by randomised baselines, used to judge whether a result is significant
