"""Pydantic request and response contracts for TukarPasok FastAPI."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Any, Literal

from pydantic import BaseModel, Field


RunStatus = Literal[
    "CREATED",
    "ANALYZING",
    "WAITING_APPROVAL",
    "REPLANNING",
    "NO_DOMESTIC_SUBSTITUTE",
    "INFEASIBLE",
    "APPROVED_BY_HUMAN",
    "DISPATCHED",
    "CANCELLED",
]

LifecycleStage = Literal[
    "AUDIT_PENDING",
    "AWAITING_HITL",
    "RENEGOTIATION_ESCALATED",
    "SAMPLE_REQUESTED",
    "SAMPLE_CONFIRMED",
    "BULK_PO_READY",
]

UserRole = Literal["OPERATOR", "APPROVER"]
HitlActionType = Literal["APPROVE", "APPROVE_WITH_EDIT", "REJECT_WITH_CONSTRAINT"]


class PreParsedSignalInput(BaseModel):
    fx_rate_idr: Decimal | None = Field(default=None, gt=0)
    supplier_price_hike_pct: Decimal = Field(default=Decimal("0"), ge=0, le=200)
    import_delay_days: int = Field(default=0, ge=0, le=120)
    material_mentioned: str = Field(default="")
    prompt_injection_detected: bool = Field(default=False)
    short_summary: str = Field(default="")
    engine: str = Field(default="gemini-multimodal")
    latency_ms: int = Field(default=0, ge=0)


class ShockRunRequest(BaseModel):
    bom_code: str = Field(..., examples=["BOM-GARMENT-01"])
    raw_signal_text: str = Field(
        ...,
        max_length=2000,
        examples=[
            "Pak, benang combed 30s impor naik 14% per Senin gara-gara kurs 18.417, kapal telat 12 hari."
        ],
    )
    session_id: str = Field(default="default", max_length=64)
    fx_rate_override_idr: Decimal | None = Field(default=None, gt=0)
    fx_breach_threshold_idr: Decimal | None = Field(default=None, gt=0)
    margin_floor_override_pct: Decimal | None = Field(default=None, gt=0, le=90)
    submitted_by_role: UserRole = Field(
        default="OPERATOR",
        description="Demo persona submitting the run; the server assigns the name.",
    )
    pre_parsed_signal: PreParsedSignalInput | None = Field(default=None)


class CreateSupplierRequest(BaseModel):
    supplier_name: str = Field(..., min_length=2, max_length=120)
    region: str = Field(..., min_length=2, max_length=80)
    material_category: Literal["COMBED_COTTON_30S", "EVA_FOAM_SHEET", "SPECIALTY_EVOH_RESIN"]
    material_label: str | None = Field(default=None, max_length=120)
    unit_price_idr: Decimal = Field(..., gt=0)
    moq_qty: Decimal = Field(..., gt=0)
    max_capacity_qty: Decimal = Field(..., gt=0)
    lead_days: int = Field(..., ge=1, le=90)
    spec_value: Decimal = Field(..., gt=0)
    sample_lead_days: int = Field(default=2, ge=1, le=30)
    otd_rate_pct: Decimal = Field(default=Decimal("95.0"), ge=0, le=100)
    defect_rate_pct: Decimal = Field(default=Decimal("1.0"), ge=0, le=100)
    has_tkdn_cert: bool = Field(default=True)


class SplitEditItem(BaseModel):
    supplier_code: str
    allocated_qty: Decimal = Field(..., ge=0)


class HitlDecisionRequest(BaseModel):
    action: HitlActionType
    session_id: str = Field(default="default", max_length=64)
    reviewer_role: UserRole = Field(
        default="APPROVER",
        description="Demo persona deciding; the server assigns the name.",
    )
    constraint_note: str | None = Field(
        default=None,
        max_length=1000,
        description="Natural-language rejection constraints when action == REJECT_WITH_CONSTRAINT.",
    )
    save_as_policy: bool = Field(default=False)
    edited_allocations: list[SplitEditItem] | None = Field(
        default=None,
        description="Manual split quantity overrides when action == APPROVE_WITH_EDIT.",
    )
    relaxed_max_lead_days: int | None = Field(default=None, gt=0)
    relaxed_max_spec_delta_pct: Decimal | None = Field(default=None, ge=0)
    clear_preferred_region: bool = Field(default=False)


class SupplierAllocationOut(BaseModel):
    supplier_code: str
    supplier_name: str
    region: str
    allocated_qty: Decimal
    unit_of_measure: str
    unit_price_idr: Decimal
    subtotal_idr: Decimal
    moq_qty: Decimal
    max_capacity_qty: Decimal
    spec_value: Decimal
    spec_unit: str
    spec_delta_pct: Decimal
    lead_days: int
    sample_lead_days: int
    otd_rate_pct: Decimal
    defect_rate_pct: Decimal
    has_tkdn_cert: bool


class FxBandPointOut(BaseModel):
    fx_rate_idr: Decimal
    label: str
    import_cogs_per_unit_idr: Decimal
    import_margin_pct: Decimal
    breaches_floor: bool


class RelaxationOut(BaseModel):
    parameter: str
    current_value: str
    suggested_value: str
    rationale: str


class TraceStepOut(BaseModel):
    step_order: int
    step_type: Literal[
        "REASONING",
        "SECURITY_GUARD",
        "TOOL_CALL",
        "TOOL_RESULT",
        "HITL_LOCK",
        "HUMAN_DECISION",
        "DISPATCH",
        "VENDOR_REPLY",
    ]
    tool_name: str | None = None
    summary: str
    payload_json: dict[str, Any] = Field(default_factory=dict)
    latency_ms: int = 0
    created_at: datetime | None = None


class DispatchOut(BaseModel):
    rfq_code: str
    pdf_url: str
    webhook_target: str
    webhook_status: str
    approved_by: str
    approved_at: datetime | None = None
    lifecycle_stage: LifecycleStage
    vendor_payload_json: dict[str, Any] = Field(default_factory=dict)
    vendor_reply_summary: str | None = None


class ProcurementRunResponse(BaseModel):
    run_code: str
    session_id: str
    bom_code: str
    submitted_by: str = ""
    submitted_by_role: UserRole = "OPERATOR"
    status: RunStatus
    lifecycle_stage: LifecycleStage
    replan_iteration: int
    raw_signal_text: str
    prompt_injection_detected: bool = False
    fx_rate_idr: Decimal
    fx_breach_threshold_idr: Decimal = Decimal("18350.00")
    fx_threshold_breached: bool = False
    supplier_price_hike_pct: Decimal = Decimal("0.00")
    import_delay_days: int = 0
    material_category: str = ""
    material_name: str = ""
    unit_of_measure: str = ""
    required_qty: Decimal = Decimal("0.00")
    spec_metric_name: str = ""
    target_spec_value: Decimal = Decimal("0.00")
    spec_unit: str = ""
    baseline_cogs_per_unit_idr: Decimal | None = None
    shocked_cogs_per_unit_idr: Decimal | None = None
    proposed_cogs_per_unit_idr: Decimal | None = None
    baseline_margin_pct: Decimal | None = None
    shocked_margin_pct: Decimal | None = None
    proposed_margin_pct: Decimal | None = None
    margin_drop_pts: Decimal = Decimal("0.00")
    margin_recovered_pts: Decimal = Decimal("0.00")
    breaches_margin_floor: bool = False
    buyer_nominated_excluded_skus: list[str] = Field(default_factory=list)
    fx_sensitivity_band: list[FxBandPointOut] = Field(default_factory=list)
    strategy: str = "SPLIT_ORDER"
    feasible: bool = False
    max_delivery_days: int = 0
    blended_unit_price_idr: Decimal = Decimal("0.00")
    total_material_cost_idr: Decimal = Decimal("0.00")
    conflict_notes: list[str] = Field(default_factory=list)
    smallest_relaxation: RelaxationOut | None = None
    active_constraints: dict[str, Any] = Field(default_factory=dict)
    allocations: list[SupplierAllocationOut] = Field(default_factory=list)
    trace_steps: list[TraceStepOut] = Field(default_factory=list)
    agent_summary: str | None = None
    dispatch: DispatchOut | None = None
    gemini_engine: str | None = None
