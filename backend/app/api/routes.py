"""API route contracts for TukarPasok v2."""

from fastapi import APIRouter, HTTPException

from app.agent.orchestrator import get_orchestrator_metadata
from app.config import settings
from app.schemas.procurement import HitlDecisionRequest, ShockRunRequest

router = APIRouter(prefix="/api", tags=["tukarpasok"])


@router.get("/health")
async def health_check() -> dict:
    return {
        "status": "ok",
        "service": "tukarpasok-backend",
        "env": settings.app_env,
        "gemini_configured": bool(settings.gemini_api_key),
        "orchestrator": get_orchestrator_metadata(),
    }


@router.get("/boms")
async def list_boms() -> dict:
    raise HTTPException(
        status_code=501,
        detail="Phase 1 TODO: Query public.boms + latest fx_snapshots from PostgreSQL.",
    )


@router.post("/shocks/run")
async def trigger_shock_run(payload: ShockRunRequest) -> dict:
    raise HTTPException(
        status_code=501,
        detail=f"Phase 2 TODO: Start Gemini 4 Hydrogen agent run for {payload.bom_code}.",
    )


@router.post("/runs/{run_code}/hitl")
async def submit_hitl_decision(run_code: str, payload: HitlDecisionRequest) -> dict:
    raise HTTPException(
        status_code=501,
        detail=f"Phase 2 TODO: Process HITL decision '{payload.action}' for run {run_code}.",
    )


@router.post("/demo/reset")
async def reset_demo_state() -> dict:
    raise HTTPException(
        status_code=501,
        detail="Phase 1 TODO: Clear transient procurement_runs and restore clean seed state.",
    )
