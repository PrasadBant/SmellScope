"""Deterministic reference datasets with known ground truth for validating the diagnostics.

Every builder returns a CIC-IDS-2017-shaped frame (``Label`` column, benign label ``BENIGN``) generated from a
fixed seed, so the expected diagnostic outcome is a property of the construction, not of a particular run.
They are *synthetic*: they show that each diagnostic and the preregistered SFI decision rule behave as
specified on controlled inputs. They say nothing about how often real benchmark datasets contain shortcuts.

Case summary (target class ``Attack``):

=====================  =================================  ===========  ============  ===========================
name                   construction                       HDF          category      expected SFI flag
=====================  =================================  ===========  ============  ===========================
shortcut_eligible      only Destination Port (A) differs  1.0          A             raised
shortcut_redundant     port separates, but so do 3 more   1.0          A             not raised (z small)
shortcut_ineligible    SYN/RST/ACK flag counts (D) differ  1.0          D             not raised (category D)
shortcut_weak          port overlaps heavily              < 0.90       A             not raised (HDF below 0.90)
no_shortcut            labels independent of features     low          -             not raised
low_power              port shortcut, 12 attack rows      n/a          -             not evaluated (inconclusive)
=====================  =================================  ===========  ============  ===========================
"""
from __future__ import annotations

import numpy as np
import pandas as pd

LABEL = "Label"
BENIGN = "BENIGN"
ATTACK = "Attack"

REFERENCE_CASES = (
    "shortcut_eligible",
    "shortcut_redundant",
    "shortcut_ineligible",
    "shortcut_weak",
    "no_shortcut",
    "low_power",
)


def _base(n_benign: int, n_attack: int, seed: int) -> tuple[pd.DataFrame, np.random.Generator]:
    rng = np.random.default_rng(seed)
    n = n_benign + n_attack
    df = pd.DataFrame({
        "Destination Port": rng.choice([80, 443, 8080, 22, 25], size=n).astype(float),
        "Flow Duration": rng.uniform(10, 1000, size=n),
        "Total Fwd Packets": rng.normal(50, 10, size=n),
        "Flow IAT Mean": rng.exponential(100, size=n),
        "Init_Win_bytes_backward": rng.choice([8192, 29200, 65535], size=n).astype(float),
        "SYN Flag Count": rng.choice([0, 1], size=n).astype(float),
        "RST Flag Count": rng.choice([0, 1], size=n).astype(float),
        "ACK Flag Count": rng.choice([0, 1], size=n).astype(float),
        LABEL: [BENIGN] * n_benign + [ATTACK] * n_attack,
    })
    return df, rng


def build_reference_case(name: str, seed: int = 7) -> pd.DataFrame:
    """Build one named reference dataset (see module docstring)."""
    if name not in REFERENCE_CASES:
        raise ValueError(f"Unknown reference case '{name}'. Choose from {REFERENCE_CASES}.")
    n_attack = 12 if name == "low_power" else 400
    df, rng = _base(800, n_attack, seed)
    atk = (df[LABEL] == ATTACK).to_numpy()
    k = int(atk.sum())

    if name in ("shortcut_eligible", "low_power"):
        # A weak, honest behavioural signal that overlaps benign traffic. It gives borderline predictions,
        # so the random-feature null distribution has real spread and z is defined.
        df.loc[atk, "Total Fwd Packets"] = rng.normal(58, 10, size=k)
        df.loc[atk, "Flow Duration"] = rng.uniform(150, 1000, size=k)
    if name in ("shortcut_eligible", "low_power"):
        # Category A shortcut. 10% of attack flows keep an ordinary port (HDF stays above 0.90) so the null distribution has spread.
        ordinary = rng.random(k) < 0.10
        df.loc[atk, "Destination Port"] = np.where(ordinary, rng.choice([80, 443, 8080, 22, 25], size=k),
                                                   rng.normal(4444, 20, size=k))
    elif name == "shortcut_redundant":
        df.loc[atk, "Destination Port"] = rng.normal(4444, 20, size=k)
        df.loc[atk, "Flow Duration"] = rng.uniform(5000, 6000, size=k)          # independent redundant signals
        df.loc[atk, "Total Fwd Packets"] = rng.normal(200, 5, size=k)
        df.loc[atk, "Flow IAT Mean"] = rng.uniform(900, 1000, size=k)
    elif name == "shortcut_ineligible":
        # Category D protocol-mechanism signal (a flood's flag pattern). SYN count separates the class (10% of
        # attack flows keep ordinary counts); RST and ACK carry weak overlapping signal. All informative
        # features are category D, so fragility is real but the rule must not call it a dataset shortcut.
        ordinary = rng.random(k) < 0.10
        df["SYN Flag Count"] = rng.choice([0.0, 1.0, 2.0, 3.0], size=len(df))
        df.loc[atk, "SYN Flag Count"] = np.where(ordinary, rng.choice([0.0, 1.0, 2.0, 3.0], size=k),
                                                 rng.normal(4.2, 0.25, size=k))
        df.loc[atk, "RST Flag Count"] = rng.normal(1.2, 1.0, size=k)
        df.loc[atk, "ACK Flag Count"] = rng.normal(1.2, 1.0, size=k)
    elif name == "shortcut_weak":
        # Attack ports are 40% drawn from the benign set: the best single feature cannot reach F1 0.90.
        shared = rng.random(k) < 0.40
        ports = np.where(shared, rng.choice([80, 443, 8080, 22, 25], size=k), rng.normal(4444, 20, size=k))
        df.loc[atk, "Destination Port"] = ports
    # no_shortcut: everything stays independent of the label.
    df["__row_id"] = np.arange(len(df), dtype=int)
    # Shuffle rows deterministically so partition order carries no information.
    return df.sample(frac=1.0, random_state=seed).reset_index(drop=True).assign(__row_id=lambda d: np.arange(len(d)))
