"""Partition policy for audit diagnostics.

``development`` (default): every diagnostic uses only the train and validation partitions. The locked
test partition cannot influence any diagnostic, so it cannot influence recommendations derived from them.

``legacy_preregistered``: reproduces methodology 1.0.0, where HDF and SFI were evaluated on the locked
test partition and UGT/WL/PDD/TC/GGI read every row. Kept only so the preregistered experiments (E1, E2,
E5) stay reproducible. See docs/research/METHODOLOGY_CHANGELOG.md.
"""
from __future__ import annotations

from typing import Any, Mapping, Optional

from smellscope.core.errors import E_SPLIT_INVALID, SmellScopeError

POLICIES = ("development", "legacy_preregistered")
DEFAULT_POLICY = "development"


def partition_policy(cfg: Optional[Mapping[str, Any]]) -> str:
    """Return the validated partition policy named in ``cfg['diagnostics']['partition_policy']``."""
    policy = ((cfg or {}).get("diagnostics") or {}).get("partition_policy", DEFAULT_POLICY)
    if policy not in POLICIES:
        raise SmellScopeError(
            code=E_SPLIT_INVALID,
            message=f"Unknown diagnostics.partition_policy '{policy}'; expected one of {POLICIES}",
            details={"partition_policy": str(policy)},
        )
    return policy
