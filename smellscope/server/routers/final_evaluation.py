"""Final locked-test evaluation endpoints (the only code path that reads the locked test partition)."""
from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from smellscope.core.errors import SmellScopeError
from smellscope.evaluation.final import E_PROTOCOL_FINALIZED
from smellscope.server.dependencies import remediation_session_manager

router = APIRouter(prefix="/audits/{run_id}", tags=["Final evaluation"])


class FinalEvaluationRequest(BaseModel):
    target_class: Optional[str] = None
    new_protocol: bool = False   # explicitly open a new independent protocol on an already-used partition
    replicate: bool = False      # recompute a finalized protocol to verify reproducibility


@router.get("/final-evaluation")
def get_final_evaluations(run_id: str) -> Dict[str, Any]:
    """All recorded protocols for this run's locked test partition."""
    try:
        return remediation_session_manager.get_final_evaluations(run_id)
    except SmellScopeError as sse:
        raise HTTPException(status_code=404, detail={"code": sse.code, "message": sse.message})


@router.post("/final-evaluation")
def run_final_evaluation_action(run_id: str, req: FinalEvaluationRequest) -> Dict[str, Any]:
    """Evaluate the original and (if any) remediated training view on the locked test partition, once."""
    try:
        return remediation_session_manager.execute_final_evaluation(
            run_id, target_class=req.target_class, new_protocol=req.new_protocol, replicate=req.replicate,
        )
    except SmellScopeError as sse:
        status = 409 if sse.code == E_PROTOCOL_FINALIZED else 400
        raise HTTPException(status_code=status, detail={"code": sse.code, "message": sse.message, "details": sse.details})
