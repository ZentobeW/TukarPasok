from datetime import datetime
from decimal import Decimal
from typing import Any, Literal
from pydantic import BaseModel, Field


RunStatus = Literal[
    "CREATED",
    "ANALYZING",
    "WAITING_APPROVAL",
    "REPLANNING",
    "APPROVED_BY_HUMAN",
    "DISPATCHED",
    "CANCELLED",
]

LifecycleStage = Literal[
    "AUDIT_PENDING",
    "AWAITING_HITL",
    "SAMPLE_REQUESTED",
    "SAMPLE_APPROVED",
    "BULK_PO_READY",
]

HitlActionType = Literal["APPROVE", "APPROVE_WITH_EDIT", "REJECT_WITH_CONSTRAINT"]


class ShockRunRequest(BaseModel):
    bom_code: str = Field(..., examples=["BOM-GARMENT-01"])
    raw_signal_text: str = Field(
        ...,
        examples=[
            "Pak, benang combed 30s impor naik 14% per Senin gara-gara kurs 18.417, kapal telat 12 hari."
        ],
    )
    fx_rate_override_idr: Decimal | None = Field(default=None, gt=0)


class SplitEditItem(BaseModel):
    supplier_code: str
    allocated_qty: Decimal = Field(..., gt=0)


class HitlDecisionRequest(BaseModel):
    action: HitlActionType
    reviewer_name: str = Field(default="Demo Procurement Lead")
    constraint_note: str | None = Field(
        default=None,
        description="Natural-language rejection constraints when action == REJECT_WITH_CONSTRAINT.",
    )
    edited_allocations: list[SplitEditItem] | None = Field(
        default=None,
        description="Manual split quantity overrides when action == APPROVE_WITH_EDIT.",
    )


class SupplierAllocationOut(BaseModel):
    supplier_code: str
    supplier_name: str
    region: str
    allocated_qty: Decimal
    unit_of_measure: str
    unit_price_idr: Decimal
    subtotal_idr: Decimal
    spec_value: Decimal
    spec_unit: str
    spec_delta_pct: Decimal
    lead_days: int
    tkdn_pct: Decimal
    defect_rate_pct: Decimal


class TraceStepOut(BaseModel):
    step_order: int
    step_type: Literal[
        "REASONING", "TOOL_CALL", "TOOL_RESULT", "HITL_LOCK", "HUMAN_DECISION", "DISPATCH"
    ]
    tool_name: str | None = None
    summary: str
    payload_json: dict[str, Any] = Field(default_factory=dict)
    latency_ms: int = 0
    created_at: datetime | None = None


class ProcurementRunResponse(BaseModel):
    run_code: str
    bom_code: str
    status: RunStatus
    lifecycle_stage: LifecycleStage
    replan_iteration: int
    fx_rate_idr: Decimal
    baseline_cogs_per_unit_idr: Decimal | None = None
    shocked_cogs_per_unit_idr: Decimal | None = None
    proposed_cogs_per_unit_idr: Decimal | None = None
    baseline_margin_pct: Decimal | None = None
    shocked_margin_pct: Decimal | None = None
    proposed_margin_pct: Decimal | None = None
    allocations: list[SupplierAllocationOut] = Field(default_factory=list)
    trace_steps: list[TraceStepOut] = Field(default_factory=list)
    agent_summary: str | None = None
    pdf_url: str | None = None
