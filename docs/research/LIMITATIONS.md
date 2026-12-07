# Scientific Limitations & Scope Boundary

SmellScope is engineered to solve a specific scientific auditing challenge. Understanding its limitations is vital for proper academic and industrial application.

---

## 1. Non-Detection Disclaimer

SmellScope is **NOT an active intrusion detection system**:
- It does not process PCAP files in real-time.
- It does not integrate with network firewalls or SIEM agents.
- It cannot detect active cyber threats on enterprise endpoints.
- It is an offline statistical auditor of dataset quality and benchmark integrity.

---

## 2. Classifier Inductive Bias

While SmellScope uses balanced Random Forest and Logistic Regression models as standardized baseline probes, a dataset smell may affect different model families (e.g. Deep Neural Networks, Transformers, GNNs) with varying degrees of severity.

---

## 3. Heuristic Preconditions

Certain heuristics require specific metadata:
- **UGT** requires a destination port column (`dst_port` or `Destination Port`).
- **TC** requires a timestamp column (`timestamp` or `Timestamp`).
When these columns are absent from custom datasets, the corresponding heuristic gracefully yields `N/A` without interrupting the remaining heuristics or the SFI pipeline.

---

## 4. Remediation vs Real-World Retraining

Dataset remediation (R1 feature ablation, R2 flow filtering) is intended to demonstrate shortcut vulnerability and test what-if hypotheses. In actual operational deployments, mitigating dataset shortcuts ideally requires improving data collection procedures at the physical testbed layer rather than post-hoc mathematical filtering alone.

---

## 5. What a clean result does and does not mean

- An unflagged class is **not** certified safe. SFI tests one family of shortcuts (features whose removal collapses recall) at a stated power; a class with fewer than `min_test_examples` evaluation samples is reported as not evaluated, with the reason, and is never scored as zero.
- Development comparisons are measured on the validation partition. Only the final evaluation scores the locked test, once per partition scope; repeating it is a replay.
- One seed and one split underlie every result. Differences smaller than seed-to-seed variation are not evidence of improvement.
- Rows are capped at 20,000 per class (seeded sample) for tractability; the cap and the number of rows analysed are disclosed in Findings and in the report.
- Bundled benchmarks are subsets or synthetic generators, so E1 compares reimplemented heuristics on synthetic stand-ins against published values; it is not a reproduction on the original corpora.
- **E2 is a narrow validation.** 20 seeds, one planted feature at maximum strength (noise std 0.01), and a clean control with no separating feature at all. All 20 planted detections used the disclosed zero-variance fallback (delta > 0.05), not z >= 2.0, and HDF alone matches SFI on these data, so E2 does not show SFI outperforming HDF alone and says nothing about weaker shortcuts, correlated features or real traffic. It also runs the legacy preregistered partition policy, which differs from the application's default. Details: `E2_results.md` section 4.
- **E1 is synthetic reference validation**, not reproduction of published results: see `E1_results.md` section 3.
- **No claim in the application, README or report should state that SmellScope detects shortcuts in real benchmark data with a measured accuracy.** The evidence supports: the implementation behaves as specified on generated data with known answers.
