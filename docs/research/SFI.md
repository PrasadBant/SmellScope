# Shortcut Fragility Index (SFI) & Monte Carlo Null Calibration

## 1. Motivation
Standard feature importance metrics (e.g. Gini importance, permutation importance) indicate which features a model uses, but they do NOT indicate whether the model's reliance on that feature represents an artificial dataset shortcut or legitimate attack behavior.

The **Null-Calibrated Shortcut Fragility Index (SFI)** quantifies how catastrophically a model's recall drops when candidate features are perturbed relative to an empirical null distribution of random feature perturbations.

---

## 2. Mathematical Definition

Let $M$ be a trained classifier, and let $R(M, D)$ be the recall on evaluation set $D$.
For a candidate feature $j$ and perturbation level $\delta \in [0, 1]$, we define the empirical fragility:

$$\text{Fragility}(j, \delta) = R(M, D) - R(M, \tilde{D}_j(\delta))$$

Where $\tilde{D}_j(\delta)$ represents the dataset with feature $j$ perturbed or masked by fraction $\delta$.

Integrating across $\delta \in [0, 1]$ yields the raw fragility area:
$$\text{SFI}_{\text{top}} = \int_0^1 \text{Fragility}(j^*, \delta) \, d\delta$$

---

## 3. Monte Carlo Null Calibration

To determine whether the observed fragility is statistically anomalous, SmellScope generates a Monte Carlo null distribution by drawing $B$ random feature subsets of equal size (preregistered default $B = 50$, fallback 20 logged in `degradations`) $S_b$:

$$\text{SFI}_{\text{null}, b} = \int_0^1 \text{Fragility}(S_b, \delta) \, d\delta$$

From this distribution, we compute the sample mean $\mu_{\text{null}}$ and sample standard deviation $\sigma_{\text{null}}$.
The calibrated z-score is:

$$z = \frac{\text{SFI}_{\text{top}} - \mu_{\text{null}}}{\sigma_{\text{null}}}$$

---

## 4. Suspicion Criteria

These follow `PREREGISTRATION.md` §3 and `sfi.py`. The flag is raised only if **all three** hold:

1. **High dominance (HDF).** $\text{HDF} \ge 0.90$ (`sfi.hdf_high`). A missing HDF never satisfies this.
2. **Excess fragility.** $\Delta\text{SFI} > 0$ and $z \ge 2.0$ (`sfi.z_threshold`).
3. **Category eligibility.**
   - Any top feature in **Category A** or **B** (identifier/metadata or host fingerprint): eligible.
   - Only **Category C** features: flagged with the note *needs context*.
   - Only **Category D** features (protocol mechanism): never flagged.

The 0.60 HDF figure used elsewhere is an operational *triage* band (see `HEURISTICS.md`), not part of this criterion.

**Documented deviation from the preregistration.** If the null distribution has zero variance ($\sigma_{\text{null}} < 10^{-9}$), $z$ is undefined; the implementation then treats excess fragility as satisfied when $\Delta\text{SFI} > 0.05$. The preregistration required $\sigma_{\text{null}} > 0$. This degenerate-case rule is retained and disclosed in `METHODOLOGY_CHANGELOG.md`.
