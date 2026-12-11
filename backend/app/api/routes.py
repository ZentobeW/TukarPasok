"""Live FastAPI routes wired to Supabase PostgreSQL, Gemini 4 Hydrogen,
deterministic Decimal costing engine, ReportLab PDF, and Telegram/Webhook dispatch.
"""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
import time
import uuid
from typing import Any

from fastapi import APIRouter, BackgroundTasks, File, HTTPException, Query, Response, UploadFile
import psycopg

from app.agent.orchestrator import (
    ALLOWED_UPLOAD_MIMES,
    MAX_UPLOAD_BYTES,
    ParsedSignalOutput,
    get_orchestrator_metadata,
    parse_manager_constraint,
    parse_supplier_document,
    parse_supplier_signal,
)
from app.config import settings
from app.identity import persona_for
from app.db.connection import check_db_health
from app.db.repository import (
    approve_and_dispatch_in_db,
    create_run_record,
    fetch_active_policies,
    fetch_all_boms_with_items,
    fetch_bom_by_code,
    fetch_latest_fx,
    fetch_run_by_code,
    fetch_runs_for_session,
    fetch_suppliers,
    insert_approver_policy,
    insert_domestic_supplier,
    insert_fx_snapshot,
    record_vendor_reply_in_db,
    record_webhook_result,
    RunNotAwaitingApproval,
    reset_session_data,
    update_run_replan,
)
from app.engine.costing import (
    BomItemInput,
    SupplierCandidate,
    compute_bom_margin_shock,
    compute_fx_sensitivity_band,
    compute_spec_delta_pct,
    optimize_split_allocation,
)
from app.schemas.procurement import (
    CreateSupplierRequest,
    DispatchOut,
    FxBandPointOut,
    HitlDecisionRequest,
    ProcurementRunResponse,
    RelaxationOut,
    ShockRunRequest,
    SupplierAllocationOut,
    TraceStepOut,
)
from app.services.fx_feed import fetch_live_usd_idr_sync
from app.services.pdf_generator import build_sample_rfq_pdf_bytes
from app.services.telegram_sync import handle_telegram_update, poll_telegram_updates_once
from app.services.webhook import dispatch_sample_rfq_webhook

router = APIRouter(prefix="/api", tags=["tukarpasok"])


def _to_bom_inputs(items: list[dict[str, Any]]) -> list[BomItemInput]:
    return [
        BomItemInput(
            sku_code=item["sku_code"],
            material_category=item["material_category"],
            origin_type=item["origin_type"],
            qty_per_batch=Decimal(str(item["qty_per_batch"])),
            unit_cost_usd=(
                Decimal(str(item["unit_cost_usd"])) if item.get("unit_cost_usd") is not None else None
            ),
            unit_cost_idr=(
                Decimal(str(item["unit_cost_idr"])) if item.get("unit_cost_idr") is not None else None
            ),
            spec_target_value=Decimal(str(item["spec_target_value"])),
            is_buyer_nominated=bool(item.get("is_buyer_nominated", False)),
            nomination_note=item.get("nomination_note"),
        )
        for item in items
    ]


def _to_supplier_candidates(rows: list[dict[str, Any]]) -> list[SupplierCandidate]:
    return [
        SupplierCandidate(
            supplier_code=r["supplier_code"],
            supplier_name=r["supplier_name"],
            region=r["region"],
            unit_price_idr=Decimal(str(r["unit_price_idr"])),
            moq_qty=Decimal(str(r["moq_qty"])),
            max_capacity_qty=Decimal(str(r["max_capacity_qty"])),
            lead_days=int(r["lead_days"]),
            spec_value=Decimal(str(r["spec_value"])),
            otd_rate_pct=Decimal(str(r["otd_rate_pct"])),
            defect_rate_pct=Decimal(str(r["defect_rate_pct"])),
            spec_aliases=tuple(r.get("spec_aliases") or ()),
        )
        for r in rows
    ]


def _compute_other_batch_cost(items: list[dict[str, Any]], swappable_sku: str, shocked_fx: Decimal) -> Decimal:
    total = Decimal("0.00")
    for item in items:
        if item["sku_code"] == swappable_sku:
            continue
        qty = Decimal(str(item["qty_per_batch"]))
        if item["origin_type"] == "IMPORTED":
            total += qty * Decimal(str(item["unit_cost_usd"])) * shocked_fx
        else:
            total += qty * Decimal(str(item["unit_cost_idr"]))
    return total


def _merge_policies_into_constraints(
    policies: list[dict[str, Any]],
    base_max_lead: int,
) -> dict[str, Any]:
    excluded: set[str] = set()
    max_spec: Decimal | None = None
    max_lead = base_max_lead
    preferred_region: str | None = None

    for pol in policies:
        val = pol.get("rule_value_json") or {}
        rtype = pol.get("rule_type")
        if rtype == "EXCLUDE_SUPPLIER" and val.get("supplier_code"):
            excluded.add(str(val["supplier_code"]))
        elif rtype == "MAX_SPEC_DELTA" and val.get("max_spec_delta_pct") is not None:
            candidate = Decimal(str(val["max_spec_delta_pct"]))
            max_spec = candidate if max_spec is None else min(max_spec, candidate)
        elif rtype == "MAX_LEAD_DAYS" and val.get("max_lead_days") is not None:
            max_lead = min(max_lead, int(val["max_lead_days"]))
        elif rtype == "PREFERRED_REGION" and val.get("region"):
            preferred_region = str(val["region"])

    return {
        "excluded_supplier_codes": sorted(excluded),
        "max_spec_delta_pct": float(max_spec) if max_spec is not None else None,
        "max_lead_days": max_lead,
        "preferred_region": preferred_region,
    }


def _build_run_response(
    *,
    run_code: str,
    session_id: str,
    submitted_by: str,
    submitted_by_role: str,
    bom: dict[str, Any],
    swappable_item: dict[str, Any],
    raw_signal_text: str,
    prompt_injection_detected: bool,
    fx_rate_idr: Decimal,
    fx_breach_threshold_idr: Decimal,
    supplier_price_hike_pct: Decimal,
    import_delay_days: int,
    status: str,
    lifecycle_stage: str,
    replan_iteration: int,
    shock: Any,
    fx_band: list[Any],
    plan: Any,
    suppliers_by_code: dict[str, dict[str, Any]],
    active_constraints: dict[str, Any],
    trace_steps: list[dict[str, Any]],
    agent_summary: str,
    dispatch: DispatchOut | None = None,
    gemini_engine: str | None = None,
) -> ProcurementRunResponse:
    alloc_out = [
        SupplierAllocationOut(
            supplier_code=line.supplier_code,
            supplier_name=line.supplier_name,
            region=line.region,
            allocated_qty=line.allocated_qty,
            unit_of_measure=swappable_item["unit_of_measure"],
            unit_price_idr=line.unit_price_idr,
            subtotal_idr=line.subtotal_idr,
            moq_qty=Decimal(str(suppliers_by_code[line.supplier_code]["moq_qty"])),
            max_capacity_qty=Decimal(str(suppliers_by_code[line.supplier_code]["max_capacity_qty"])),
            spec_value=Decimal(str(suppliers_by_code[line.supplier_code]["spec_value"])),
            spec_unit=suppliers_by_code[line.supplier_code]["spec_unit"],
            spec_delta_pct=line.spec_delta_pct,
            lead_days=line.lead_days,
            sample_lead_days=int(suppliers_by_code[line.supplier_code]["sample_lead_days"]),
            otd_rate_pct=line.otd_rate_pct,
            defect_rate_pct=line.defect_rate_pct,
            has_tkdn_cert=bool(suppliers_by_code[line.supplier_code]["has_tkdn_cert"]),
        )
        for line in plan.allocations
    ]

    return ProcurementRunResponse(
        run_code=run_code,
        session_id=session_id,
        submitted_by=submitted_by,
        submitted_by_role=submitted_by_role,
        bom_code=bom["bom_code"],
        status=status,
        lifecycle_stage=lifecycle_stage,
        replan_iteration=replan_iteration,
        raw_signal_text=raw_signal_text,
        prompt_injection_detected=prompt_injection_detected,
        fx_rate_idr=fx_rate_idr,
        fx_breach_threshold_idr=fx_breach_threshold_idr,
        fx_threshold_breached=fx_rate_idr >= fx_breach_threshold_idr,
        supplier_price_hike_pct=supplier_price_hike_pct,
        import_delay_days=import_delay_days,
        material_category=swappable_item["material_category"],
        material_name=swappable_item["material_name"],
        unit_of_measure=swappable_item["unit_of_measure"],
        required_qty=Decimal(str(swappable_item["qty_per_batch"])),
        spec_metric_name=swappable_item["spec_metric_name"],
        target_spec_value=Decimal(str(swappable_item["spec_target_value"])),
        spec_unit=swappable_item["spec_unit"],
        baseline_cogs_per_unit_idr=shock.baseline_cogs_per_unit_idr,
        shocked_cogs_per_unit_idr=shock.shocked_cogs_per_unit_idr,
        proposed_cogs_per_unit_idr=plan.proposed_cogs_per_unit_idr if plan.feasible else None,
        baseline_margin_pct=shock.baseline_margin_pct,
        shocked_margin_pct=shock.shocked_margin_pct,
        proposed_margin_pct=plan.proposed_margin_pct if plan.feasible else None,
        margin_drop_pts=shock.margin_drop_pts,
        margin_recovered_pts=plan.margin_recovered_pts if plan.feasible else Decimal("0.00"),
        breaches_margin_floor=shock.breaches_margin_floor,
        buyer_nominated_excluded_skus=shock.buyer_nominated_excluded_skus,
        fx_sensitivity_band=[
            FxBandPointOut(
                fx_rate_idr=pt.fx_rate_idr,
                label=pt.label,
                import_cogs_per_unit_idr=pt.import_cogs_per_unit_idr,
                import_margin_pct=pt.import_margin_pct,
                breaches_floor=pt.breaches_floor,
            )
            for pt in fx_band
        ],
        strategy=plan.strategy,
        feasible=plan.feasible,
        max_delivery_days=plan.max_delivery_days,
        blended_unit_price_idr=plan.blended_unit_price_idr,
        total_material_cost_idr=plan.total_material_cost_idr,
        conflict_notes=plan.conflict_notes,
        smallest_relaxation=(
            RelaxationOut(
                parameter=plan.smallest_relaxation.parameter,
                current_value=plan.smallest_relaxation.current_value,
                suggested_value=plan.smallest_relaxation.suggested_value,
                rationale=plan.smallest_relaxation.rationale,
            )
            if plan.smallest_relaxation
            else None
        ),
        active_constraints=active_constraints,
        allocations=alloc_out,
        trace_steps=[TraceStepOut(**s) for s in trace_steps],
        agent_summary=agent_summary,
        dispatch=dispatch,
        gemini_engine=gemini_engine,
    )


@router.get("/health")
async def health_check() -> dict[str, Any]:
    db_status = check_db_health()
    return {
        "status": "ok" if db_status["connected"] and db_status["schema_ready"] else "degraded",
        "service": "tukarpasok-backend",
        "env": settings.app_env,
        "gemini_configured": bool(
            settings.gemini_api_key and not settings.gemini_api_key.startswith("your_")
        ),
        "database": db_status,
        "orchestrator": get_orchestrator_metadata(),
    }


def _persist_fx_snapshot_safe(rate: Decimal, threshold: Decimal, source: str) -> None:
    try:
        insert_fx_snapshot(
            rate_idr=rate,
            breach_threshold_idr=threshold,
            source=source,
        )
    except Exception:
        pass


@router.get("/fx/live")
def get_live_fx(
    response: Response,
    background_tasks: BackgroundTasks,
    breach_threshold_idr: Decimal | None = Query(default=None, gt=0),
) -> dict[str, Any]:
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    live_data = fetch_live_usd_idr_sync()
    threshold = breach_threshold_idr or settings.fx_breach_threshold_usd_idr
    rate = Decimal(str(live_data["rate_idr"]))
    if live_data["live"]:
        background_tasks.add_task(
            _persist_fx_snapshot_safe,
            rate,
            threshold,
            str(live_data["source"]),
        )
    return {
        "pair": "USD_IDR",
        "rate_idr": float(rate),
        "breach_threshold_idr": float(threshold),
        "breached": rate >= threshold,
        "source": live_data["source"],
        "live": bool(live_data["live"]),
        "captured_at": live_data["captured_at"],
        "provider_updated_at": live_data.get("provider_updated_at"),
    }


@router.post("/signals/extract-file")
async def extract_supplier_file(file: UploadFile = File(...)) -> dict[str, Any]:
    """Reads an uploaded WhatsApp screenshot, photo quote, or supplier PDF via Gemini multimodal."""
    mime = (file.content_type or "").lower().split(";")[0].strip()
    filename = file.filename or "supplier-notice"
    if not mime or mime == "application/octet-stream":
        lower = filename.lower()
        if lower.endswith(".png"):
            mime = "image/png"
        elif lower.endswith((".jpg", ".jpeg")):
            mime = "image/jpeg"
        elif lower.endswith(".webp"):
            mime = "image/webp"
        elif lower.endswith(".pdf"):
            mime = "application/pdf"

    if mime not in ALLOWED_UPLOAD_MIMES:
        raise HTTPException(
            status_code=400,
            detail="Unsupported file format. Please upload a PNG, JPG, WEBP screenshot, or PDF.",
        )

    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File is too large. Maximum size is 8 MB.")

    try:
        bom_catalog = fetch_all_boms_with_items()
    except Exception:
        bom_catalog = []

    try:
        import anyio

        parsed = await anyio.to_thread.run_sync(
            lambda: parse_supplier_document(
                file_bytes=raw_bytes,
                mime_type=mime,
                filename=filename,
                bom_catalog=bom_catalog,
            )
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        err_text = str(exc)
        if "429" in err_text or "RESOURCE_EXHAUSTED" in err_text:
            raise HTTPException(
                status_code=429,
                detail="Gemini free-tier quota is temporarily full across all models. Wait ~30 seconds and retry, or paste the message text directly.",
            ) from exc
        detail = err_text.splitlines()[0][:160]
        raise HTTPException(
            status_code=502,
            detail=f"Gemini could not read the uploaded file ({detail}). Try a clearer screenshot or paste the text.",
        ) from exc

    return {
        "filename": filename,
        "mime_type": mime,
        "extracted_text": parsed.extracted_text,
        "fx_rate_idr": float(parsed.fx_rate_idr) if parsed.fx_rate_idr is not None else None,
        "supplier_price_hike_pct": float(parsed.supplier_price_hike_pct),
        "import_delay_days": parsed.import_delay_days,
        "material_mentioned": parsed.material_mentioned,
        "suggested_bom_code": parsed.suggested_bom_code,
        "prompt_injection_detected": parsed.prompt_injection_detected,
        "injection_patterns": parsed.injection_patterns,
        "short_summary": parsed.short_summary,
        "engine": parsed.engine,
        "latency_ms": parsed.latency_ms,
    }


@router.get("/boms")
def list_boms(session_id: str = Query(default="default", max_length=64)) -> dict[str, Any]:
    try:
        fx = fetch_latest_fx()
        boms = fetch_all_boms_with_items()
        suppliers = fetch_suppliers()
        policies = fetch_active_policies(session_id)
        return {
            "fx_snapshot": fx,
            "boms": boms,
            "domestic_suppliers": suppliers,
            "active_policies": policies,
        }
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Supabase/PostgreSQL unavailable: {exc}") from exc


@router.post("/shocks/run", response_model=ProcurementRunResponse)
def trigger_shock_run(payload: ShockRunRequest) -> ProcurementRunResponse:
    try:
        bom = fetch_bom_by_code(payload.bom_code)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Database query failed: {exc}") from exc

    if not bom:
        raise HTTPException(status_code=404, detail=f"BOM '{payload.bom_code}' not found.")

    swappable_item = next(
        (i for i in bom["items"] if i["origin_type"] == "IMPORTED" and not i["is_buyer_nominated"]),
        None,
    )
    if not swappable_item:
        raise HTTPException(status_code=400, detail="BOM has no swappable imported material.")

    submitter = persona_for(payload.submitted_by_role)
    fx_snapshot = fetch_latest_fx()
    fallback_fx = Decimal(str(fx_snapshot["rate_idr"]))

    # 1. Reuse multimodal Gemini extraction when provided (saves a 2nd API call),
    #    otherwise parse text with Gemini + deterministic prompt-injection defense.
    if payload.pre_parsed_signal is not None:
        from app.engine.costing import detect_prompt_injection

        pre = payload.pre_parsed_signal
        regex_injected, regex_patterns = detect_prompt_injection(payload.raw_signal_text)
        fx_val = payload.fx_rate_override_idr or pre.fx_rate_idr or fallback_fx
        parsed = ParsedSignalOutput(
            fx_rate_idr=fx_val,
            supplier_price_hike_pct=pre.supplier_price_hike_pct,
            import_delay_days=pre.import_delay_days,
            prompt_injection_detected=regex_injected or pre.prompt_injection_detected,
            injection_patterns=regex_patterns,
            material_mentioned=pre.material_mentioned,
            short_summary=pre.short_summary
            or f"Read uploaded file: +{pre.supplier_price_hike_pct}% hike, +{pre.import_delay_days}d delay.",
            engine=pre.engine,
            interaction_id=None,
            latency_ms=pre.latency_ms,
        )
    else:
        parsed = parse_supplier_signal(
            payload.raw_signal_text,
            fallback_fx=fallback_fx,
            override_fx=payload.fx_rate_override_idr,
        )

    margin_floor = payload.margin_floor_override_pct or Decimal(str(bom["target_margin_floor_pct"]))
    fx_threshold = payload.fx_breach_threshold_idr or settings.fx_breach_threshold_usd_idr

    # 2. Deterministic Decimal costing shock + 3-scenario FX sensitivity band
    t_cost = time.perf_counter()
    bom_inputs = _to_bom_inputs(bom["items"])
    shock = compute_bom_margin_shock(
        batch_units=int(bom["batch_units"]),
        selling_price_per_unit_idr=Decimal(str(bom["selling_price_per_unit_idr"])),
        baseline_fx_idr=Decimal(str(bom["baseline_fx_idr"])),
        shocked_fx_idr=parsed.fx_rate_idr,
        target_margin_floor_pct=margin_floor,
        items=bom_inputs,
        supplier_price_hike_pct=parsed.supplier_price_hike_pct,
    )
    fx_band = compute_fx_sensitivity_band(
        batch_units=int(bom["batch_units"]),
        selling_price_per_unit_idr=Decimal(str(bom["selling_price_per_unit_idr"])),
        baseline_fx_idr=Decimal(str(bom["baseline_fx_idr"])),
        target_margin_floor_pct=margin_floor,
        items=bom_inputs,
        supplier_price_hike_pct=parsed.supplier_price_hike_pct,
        spot_fx_idr=parsed.fx_rate_idr,
    )
    cost_ms = max(1, int((time.perf_counter() - t_cost) * 1000))

    # 3. Query Supabase domestic mills & merge standing session policies
    t_sup = time.perf_counter()
    supplier_rows = fetch_suppliers(swappable_item["material_category"])
    policies = fetch_active_policies(payload.session_id)
    active_constraints = _merge_policies_into_constraints(policies, int(bom["ship_deadline_days"]))
    sup_ms = max(1, int((time.perf_counter() - t_sup) * 1000))

    # 4. Deterministic split-order optimization
    t_opt = time.perf_counter()
    other_cost = _compute_other_batch_cost(bom["items"], swappable_item["sku_code"], parsed.fx_rate_idr)
    plan = optimize_split_allocation(
        required_qty=Decimal(str(swappable_item["qty_per_batch"])),
        target_spec_value=Decimal(str(swappable_item["spec_target_value"])),
        max_lead_days=int(active_constraints["max_lead_days"]),
        candidates=_to_supplier_candidates(supplier_rows),
        batch_units=int(bom["batch_units"]),
        selling_price_per_unit_idr=Decimal(str(bom["selling_price_per_unit_idr"])),
        other_batch_cost_idr=other_cost,
        shocked_margin_pct=shock.shocked_margin_pct,
        max_spec_delta_pct=(
            Decimal(str(active_constraints["max_spec_delta_pct"]))
            if active_constraints["max_spec_delta_pct"] is not None
            else None
        ),
        excluded_supplier_codes=set(active_constraints["excluded_supplier_codes"]),
        preferred_region_substring=active_constraints["preferred_region"],
    )
    opt_ms = max(1, int((time.perf_counter() - t_opt) * 1000))

    if plan.strategy == "NO_DOMESTIC_SUBSTITUTE":
        status = "NO_DOMESTIC_SUBSTITUTE"
        lifecycle = "RENEGOTIATION_ESCALATED"
        summary = (
            f"No qualified Indonesian mill produces {swappable_item['material_name']}. "
            f"Recommend negotiating a 50/50 FX sharing clause above Rp 18.000/USD."
        )
    elif not plan.feasible:
        status = "INFEASIBLE"
        lifecycle = "AWAITING_HITL"
        summary = (
            plan.smallest_relaxation.rationale
            if plan.smallest_relaxation
            else "No local mills satisfy all current delivery and quality limits."
        )
    else:
        status = "WAITING_APPROVAL"
        lifecycle = "AWAITING_HITL"
        summary = (
            f"Local mill plan ({len(plan.allocations)} mill(s)) recovers profit margin from "
            f"{shock.shocked_margin_pct}% to {plan.proposed_margin_pct}%. Waiting for Manager approval."
        )

    trace_steps: list[dict[str, Any]] = [
        {
            "step_order": 1,
            "step_type": "REASONING",
            "tool_name": "parse_supplier_signal",
            "summary": parsed.short_summary,
            "payload_json": {
                "engine": parsed.engine,
                "interaction_id": parsed.interaction_id,
                "fx_rate_idr": float(parsed.fx_rate_idr),
                "supplier_price_hike_pct": float(parsed.supplier_price_hike_pct),
                "import_delay_days": parsed.import_delay_days,
                "material_mentioned": parsed.material_mentioned,
            },
            "latency_ms": parsed.latency_ms,
        }
    ]
    step_idx = 2
    if parsed.prompt_injection_detected:
        trace_steps.append(
            {
                "step_order": step_idx,
                "step_type": "SECURITY_GUARD",
                "tool_name": "detect_prompt_injection",
                "summary": "Blocked suspicious instruction inside supplier message trying to skip approval.",
                "payload_json": {
                    "action": "IGNORED_UNTRUSTED_COMMAND",
                    "matched_patterns": parsed.injection_patterns,
                    "hitl_lock_intact": True,
                },
                "latency_ms": 2,
            }
        )
        step_idx += 1

    trace_steps.extend(
        [
            {
                "step_order": step_idx,
                "step_type": "TOOL_CALL",
                "tool_name": "compute_bom_margin_shock",
                "summary": (
                    f"Margin drops from {shock.baseline_margin_pct}% to {shock.shocked_margin_pct}% "
                    f"(unit cost Rp {int(shock.baseline_cogs_per_unit_idr):,} -> Rp {int(shock.shocked_cogs_per_unit_idr):,})."
                ),
                "payload_json": {
                    "baseline_cogs_per_unit_idr": float(shock.baseline_cogs_per_unit_idr),
                    "shocked_cogs_per_unit_idr": float(shock.shocked_cogs_per_unit_idr),
                    "baseline_margin_pct": float(shock.baseline_margin_pct),
                    "shocked_margin_pct": float(shock.shocked_margin_pct),
                    "buyer_nominated_excluded_skus": shock.buyer_nominated_excluded_skus,
                    "fx_sensitivity_band": [
                        {"label": p.label, "import_margin_pct": float(p.import_margin_pct)}
                        for p in fx_band
                    ],
                },
                "latency_ms": cost_ms,
            },
            {
                "step_order": step_idx + 1,
                "step_type": "TOOL_RESULT",
                "tool_name": "query_local_substitutes",
                "summary": (
                    f"Checked Supabase mill directory: found {len(supplier_rows)} Indonesian mill(s) "
                    f"for {swappable_item['material_category']}."
                ),
                "payload_json": {
                    "material_category": swappable_item["material_category"],
                    "matched_suppliers": len(supplier_rows),
                    "active_policies_applied": len(policies),
                },
                "latency_ms": sup_ms,
            },
            {
                "step_order": step_idx + 2,
                "step_type": "TOOL_RESULT",
                "tool_name": "optimize_split_allocation",
                "summary": summary,
                "payload_json": {
                    "strategy": plan.strategy,
                    "feasible": plan.feasible,
                    "allocations": [
                        {
                            "supplier_name": a.supplier_name.replace(" (Synthetic)", ""),
                            "allocated_qty": float(a.allocated_qty),
                            "unit_price_idr": float(a.unit_price_idr),
                            "lead_days": a.lead_days,
                        }
                        for a in plan.allocations
                    ],
                    "smallest_relaxation": (
                        {
                            "parameter": plan.smallest_relaxation.parameter,
                            "suggested_value": plan.smallest_relaxation.suggested_value,
                            "rationale": plan.smallest_relaxation.rationale,
                        }
                        if plan.smallest_relaxation
                        else None
                    ),
                },
                "latency_ms": opt_ms,
            },
            {
                "step_order": step_idx + 3,
                "step_type": "HITL_LOCK",
                "tool_name": "trg_enforce_hitl_before_dispatch",
                "summary": "Database approval lock active. Waiting for Manager sign-off before sending any sample request.",
                "payload_json": {
                    "status": status,
                    "db_trigger": "trg_enforce_hitl_before_dispatch",
                    "requires_role": "APPROVER",
                },
                "latency_ms": 1,
            },
        ]
    )

    suppliers_by_code = {r["supplier_code"]: r for r in supplier_rows}
    db_allocs = [
        {
            "supplier_id": suppliers_by_code[line.supplier_code]["id"],
            "allocated_qty": line.allocated_qty,
            "unit_price_idr": line.unit_price_idr,
            "subtotal_idr": line.subtotal_idr,
            "spec_delta_pct": line.spec_delta_pct,
            "lead_days": line.lead_days,
        }
        for line in plan.allocations
    ]

    run_code = f"RUN-{datetime.now(timezone.utc).strftime('%y%m%d')}-{uuid.uuid4().hex[:6].upper()}"
    create_run_record(
        session_id=payload.session_id,
        run_code=run_code,
        bom_id=int(bom["id"]),
        submitted_by=submitter.name,
        submitted_by_role=submitter.role,
        trigger_type="COMBINED" if parsed.supplier_price_hike_pct > 0 else "FX_SHOCK",
        raw_signal_text=payload.raw_signal_text,
        prompt_injection_detected=parsed.prompt_injection_detected,
        fx_rate_idr=parsed.fx_rate_idr,
        supplier_price_hike_pct=parsed.supplier_price_hike_pct,
        import_delay_days=parsed.import_delay_days,
        status=status,
        lifecycle_stage=lifecycle,
        baseline_cogs_per_unit_idr=shock.baseline_cogs_per_unit_idr,
        shocked_cogs_per_unit_idr=shock.shocked_cogs_per_unit_idr,
        proposed_cogs_per_unit_idr=plan.proposed_cogs_per_unit_idr if plan.feasible else None,
        baseline_margin_pct=shock.baseline_margin_pct,
        shocked_margin_pct=shock.shocked_margin_pct,
        proposed_margin_pct=plan.proposed_margin_pct if plan.feasible else None,
        active_constraints=active_constraints,
        agent_summary=summary,
        allocations=db_allocs,
        trace_steps=trace_steps,
    )

    return _build_run_response(
        run_code=run_code,
        session_id=payload.session_id,
        submitted_by=submitter.name,
        submitted_by_role=submitter.role,
        bom=bom,
        swappable_item=swappable_item,
        raw_signal_text=payload.raw_signal_text,
        prompt_injection_detected=parsed.prompt_injection_detected,
        fx_rate_idr=parsed.fx_rate_idr,
        fx_breach_threshold_idr=fx_threshold,
        supplier_price_hike_pct=parsed.supplier_price_hike_pct,
        import_delay_days=parsed.import_delay_days,
        status=status,
        lifecycle_stage=lifecycle,
        replan_iteration=0,
        shock=shock,
        fx_band=fx_band,
        plan=plan,
        suppliers_by_code=suppliers_by_code,
        active_constraints=active_constraints,
        trace_steps=trace_steps,
        agent_summary=summary,
        gemini_engine=parsed.engine,
    )


@router.post("/runs/{run_code}/hitl", response_model=ProcurementRunResponse)
async def submit_hitl_decision(run_code: str, payload: HitlDecisionRequest) -> ProcurementRunResponse:
    if payload.reviewer_role != "APPROVER":
        raise HTTPException(
            status_code=403,
            detail="Separation of duties enforced: only a Manager (APPROVER role) can approve, edit, or request changes.",
        )

    run = fetch_run_by_code(run_code)
    if not run:
        raise HTTPException(status_code=404, detail=f"Run '{run_code}' not found.")

    # Approvals only apply to a plan locked at the HITL gate; change requests also
    # apply to an infeasible plan (relaxation). Anything else is already decided.
    allowed_statuses = (
        {"WAITING_APPROVAL", "INFEASIBLE"}
        if payload.action == "REJECT_WITH_CONSTRAINT"
        else {"WAITING_APPROVAL"}
    )
    if run["status"] not in allowed_statuses:
        raise HTTPException(
            status_code=409,
            detail=f"Run '{run_code}' is {run['status']}; {payload.action} is not allowed in this state.",
        )

    reviewer = persona_for(payload.reviewer_role)
    if payload.action != "REJECT_WITH_CONSTRAINT" and run["submitted_by"] == reviewer.name:
        raise HTTPException(
            status_code=403,
            detail=(
                "Separation of duties: you submitted this run, so you cannot approve it. "
                "Submit the run as PPIC Operator, then approve it as Manager."
            ),
        )

    bom = fetch_bom_by_code(run["bom_code"])
    if not bom:
        raise HTTPException(status_code=404, detail="BOM not found.")

    swappable_item = next(
        (i for i in bom["items"] if i["origin_type"] == "IMPORTED" and not i["is_buyer_nominated"]),
        None,
    )
    if not swappable_item:
        raise HTTPException(status_code=400, detail="Swappable imported material not found.")

    supplier_rows = fetch_suppliers(swappable_item["material_category"])
    suppliers_by_code = {r["supplier_code"]: r for r in supplier_rows}
    fx_rate = Decimal(str(run["fx_rate_idr"]))
    hike_pct = Decimal(str(run["supplier_price_hike_pct"]))
    margin_floor = Decimal(str(bom["target_margin_floor_pct"]))
    bom_inputs = _to_bom_inputs(bom["items"])

    shock = compute_bom_margin_shock(
        batch_units=int(bom["batch_units"]),
        selling_price_per_unit_idr=Decimal(str(bom["selling_price_per_unit_idr"])),
        baseline_fx_idr=Decimal(str(bom["baseline_fx_idr"])),
        shocked_fx_idr=fx_rate,
        target_margin_floor_pct=margin_floor,
        items=bom_inputs,
        supplier_price_hike_pct=hike_pct,
    )
    fx_band = compute_fx_sensitivity_band(
        batch_units=int(bom["batch_units"]),
        selling_price_per_unit_idr=Decimal(str(bom["selling_price_per_unit_idr"])),
        baseline_fx_idr=Decimal(str(bom["baseline_fx_idr"])),
        target_margin_floor_pct=margin_floor,
        items=bom_inputs,
        supplier_price_hike_pct=hike_pct,
        spot_fx_idr=fx_rate,
    )
    other_cost = _compute_other_batch_cost(bom["items"], swappable_item["sku_code"], fx_rate)

    next_step_order = (max((s["step_order"] for s in run["trace_steps"]), default=0)) + 1
    next_iteration = int(run["replan_iteration"]) + 1
    current_constraints = dict(run.get("active_constraints_json") or {})

    if payload.action == "REJECT_WITH_CONSTRAINT":
        if not payload.constraint_note and payload.relaxed_max_lead_days is None and payload.relaxed_max_spec_delta_pct is None and not payload.clear_preferred_region:
            raise HTTPException(status_code=400, detail="Please enter what should be changed.")

        excluded = set(current_constraints.get("excluded_supplier_codes") or [])
        max_spec = (
            Decimal(str(current_constraints["max_spec_delta_pct"]))
            if current_constraints.get("max_spec_delta_pct") is not None
            else None
        )
        max_lead = int(current_constraints.get("max_lead_days") or bom["ship_deadline_days"])
        preferred_region = current_constraints.get("preferred_region")
        engine_label = "constraint-relaxation"
        note_summary = payload.constraint_note or "Applied relaxation update."
        parse_ms = 2

        if payload.constraint_note:
            parsed_c = parse_manager_constraint(payload.constraint_note, supplier_rows)
            excluded.update(parsed_c.excluded_supplier_codes)
            if parsed_c.max_spec_delta_pct is not None:
                max_spec = parsed_c.max_spec_delta_pct
            if parsed_c.max_lead_days is not None:
                max_lead = parsed_c.max_lead_days
            if parsed_c.preferred_region:
                preferred_region = parsed_c.preferred_region
            engine_label = parsed_c.engine
            note_summary = parsed_c.summary
            parse_ms = parsed_c.latency_ms

            if payload.save_as_policy:
                for code in parsed_c.excluded_supplier_codes:
                    insert_approver_policy(
                        session_id=payload.session_id,
                        rule_label=f"Skip {code}",
                        rule_type="EXCLUDE_SUPPLIER",
                        rule_value={"supplier_code": code},
                        created_by=reviewer.name,
                    )
                if parsed_c.max_spec_delta_pct is not None:
                    insert_approver_policy(
                        session_id=payload.session_id,
                        rule_label=f"Max spec variance +/-{parsed_c.max_spec_delta_pct}%",
                        rule_type="MAX_SPEC_DELTA",
                        rule_value={"max_spec_delta_pct": float(parsed_c.max_spec_delta_pct)},
                        created_by=reviewer.name,
                    )
                if parsed_c.max_lead_days is not None:
                    insert_approver_policy(
                        session_id=payload.session_id,
                        rule_label=f"Delivery max {parsed_c.max_lead_days} days",
                        rule_type="MAX_LEAD_DAYS",
                        rule_value={"max_lead_days": parsed_c.max_lead_days},
                        created_by=reviewer.name,
                    )

        if payload.relaxed_max_lead_days is not None:
            max_lead = payload.relaxed_max_lead_days
        if payload.relaxed_max_spec_delta_pct is not None:
            max_spec = payload.relaxed_max_spec_delta_pct
        if payload.clear_preferred_region:
            preferred_region = None

        updated_constraints = {
            "excluded_supplier_codes": sorted(excluded),
            "max_spec_delta_pct": float(max_spec) if max_spec is not None else None,
            "max_lead_days": max_lead,
            "preferred_region": preferred_region,
        }

        plan = optimize_split_allocation(
            required_qty=Decimal(str(swappable_item["qty_per_batch"])),
            target_spec_value=Decimal(str(swappable_item["spec_target_value"])),
            max_lead_days=max_lead,
            candidates=_to_supplier_candidates(supplier_rows),
            batch_units=int(bom["batch_units"]),
            selling_price_per_unit_idr=Decimal(str(bom["selling_price_per_unit_idr"])),
            other_batch_cost_idr=other_cost,
            shocked_margin_pct=shock.shocked_margin_pct,
            max_spec_delta_pct=max_spec,
            excluded_supplier_codes=excluded,
            preferred_region_substring=preferred_region,
        )

        new_status = "WAITING_APPROVAL" if plan.feasible else "INFEASIBLE"
        summary = (
            f"Replanned with {len(plan.allocations)} mill(s) at {plan.proposed_margin_pct}% margin."
            if plan.feasible
            else (
                plan.smallest_relaxation.rationale
                if plan.smallest_relaxation
                else "No local mills fit all active limits."
            )
        )

        new_steps = [
            {
                "step_order": next_step_order,
                "step_type": "HUMAN_DECISION",
                "tool_name": "parse_manager_constraint",
                "summary": f"{reviewer.name}: {note_summary}",
                "payload_json": {
                    "engine": engine_label,
                    "reviewer": reviewer.name,
                    "constraints": updated_constraints,
                },
                "latency_ms": parse_ms,
            },
            {
                "step_order": next_step_order + 1,
                "step_type": "TOOL_RESULT",
                "tool_name": "optimize_split_allocation",
                "summary": summary,
                "payload_json": {
                    "strategy": plan.strategy,
                    "feasible": plan.feasible,
                    "allocations": [
                        {
                            "supplier_name": a.supplier_name.replace(" (Synthetic)", ""),
                            "allocated_qty": float(a.allocated_qty),
                            "unit_price_idr": float(a.unit_price_idr),
                            "lead_days": a.lead_days,
                        }
                        for a in plan.allocations
                    ],
                    "smallest_relaxation": (
                        {
                            "parameter": plan.smallest_relaxation.parameter,
                            "suggested_value": plan.smallest_relaxation.suggested_value,
                            "rationale": plan.smallest_relaxation.rationale,
                        }
                        if plan.smallest_relaxation
                        else None
                    ),
                },
                "latency_ms": 4,
            },
        ]

        db_allocs = [
            {
                "supplier_id": suppliers_by_code[line.supplier_code]["id"],
                "allocated_qty": line.allocated_qty,
                "unit_price_idr": line.unit_price_idr,
                "subtotal_idr": line.subtotal_idr,
                "spec_delta_pct": line.spec_delta_pct,
                "lead_days": line.lead_days,
            }
            for line in plan.allocations
        ]

        update_run_replan(
            run_id=int(run["id"]),
            next_iteration=next_iteration,
            status=new_status,
            lifecycle_stage="AWAITING_HITL",
            proposed_cogs_per_unit_idr=plan.proposed_cogs_per_unit_idr if plan.feasible else None,
            proposed_margin_pct=plan.proposed_margin_pct if plan.feasible else None,
            active_constraints=updated_constraints,
            agent_summary=summary,
            hitl_notes=payload.constraint_note,
            allocations=db_allocs,
            new_trace_steps=new_steps,
        )

        refreshed = fetch_run_by_code(run_code) or run
        return _build_run_response(
            run_code=run_code,
            session_id=refreshed["session_id"],
            submitted_by=refreshed["submitted_by"],
            submitted_by_role=refreshed["submitted_by_role"],
            bom=bom,
            swappable_item=swappable_item,
            raw_signal_text=refreshed["raw_signal_text"],
            prompt_injection_detected=bool(refreshed["prompt_injection_detected"]),
            fx_rate_idr=fx_rate,
            fx_breach_threshold_idr=settings.fx_breach_threshold_usd_idr,
            supplier_price_hike_pct=hike_pct,
            import_delay_days=int(refreshed["import_delay_days"]),
            status=new_status,
            lifecycle_stage="AWAITING_HITL",
            replan_iteration=next_iteration,
            shock=shock,
            fx_band=fx_band,
            plan=plan,
            suppliers_by_code=suppliers_by_code,
            active_constraints=updated_constraints,
            trace_steps=refreshed["trace_steps"],
            agent_summary=summary,
            gemini_engine=engine_label,
        )

    # APPROVE or APPROVE_WITH_EDIT
    required_qty = Decimal(str(swappable_item["qty_per_batch"]))
    edited_db_allocs: list[dict[str, Any]] | None = None
    final_alloc_lines = []

    if payload.action == "APPROVE_WITH_EDIT" and payload.edited_allocations:
        total_edited = sum((item.allocated_qty for item in payload.edited_allocations), Decimal("0"))
        if total_edited != required_qty:
            raise HTTPException(
                status_code=400,
                detail=f"Manual quantities sum to {total_edited}, expected {required_qty}.",
            )
        edited_db_allocs = []
        for item in payload.edited_allocations:
            if item.allocated_qty <= 0:
                continue
            sup = suppliers_by_code.get(item.supplier_code)
            if not sup:
                raise HTTPException(status_code=400, detail=f"Unknown supplier {item.supplier_code}.")
            moq = Decimal(str(sup["moq_qty"]))
            cap = Decimal(str(sup["max_capacity_qty"]))
            if item.allocated_qty < moq or item.allocated_qty > cap:
                raise HTTPException(
                    status_code=400,
                    detail=f"{sup['supplier_name']} requires between {moq} and {cap}.",
                )
            unit_p = Decimal(str(sup["unit_price_idr"]))
            sub = (item.allocated_qty * unit_p).quantize(Decimal("0.01"))
            delta = compute_spec_delta_pct(
                Decimal(str(sup["spec_value"])),
                Decimal(str(swappable_item["spec_target_value"])),
            )
            edited_db_allocs.append(
                {
                    "supplier_id": sup["id"],
                    "allocated_qty": item.allocated_qty,
                    "unit_price_idr": unit_p,
                    "subtotal_idr": sub,
                    "spec_delta_pct": delta,
                    "lead_days": int(sup["lead_days"]),
                }
            )
            final_alloc_lines.append((sup, item.allocated_qty, unit_p, sub, delta))
    else:
        for a in run["allocations"]:
            sup = suppliers_by_code[a["supplier_code"]]
            final_alloc_lines.append(
                (
                    sup,
                    Decimal(str(a["allocated_qty"])),
                    Decimal(str(a["unit_price_idr"])),
                    Decimal(str(a["subtotal_idr"])),
                    Decimal(str(a["spec_delta_pct"])),
                )
            )

    if not final_alloc_lines:
        raise HTTPException(status_code=400, detail="No active mill allocations available to approve.")

    total_mat_cost = sum((x[3] for x in final_alloc_lines), Decimal("0.00"))
    proposed_cogs = ((other_cost + total_mat_cost) / Decimal(int(bom["batch_units"]))).quantize(
        Decimal("0.01")
    )
    sell_price = Decimal(str(bom["selling_price_per_unit_idr"]))
    proposed_margin = (((sell_price - proposed_cogs) / sell_price) * Decimal("100")).quantize(
        Decimal("0.01")
    )

    rfq_code = f"SRFQ-{datetime.now(timezone.utc).strftime('%y%m%d')}-{uuid.uuid4().hex[:5].upper()}"
    approved_stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    vendor_payload = {
        "rfq_code": rfq_code,
        "run_code": run_code,
        "bom_code": bom["bom_code"],
        "product_name": bom["product_name"],
        "approved_by": reviewer.name,
        "shocked_margin_pct": float(shock.shocked_margin_pct),
        "proposed_margin_pct": float(proposed_margin),
        "mills": [
            {
                "supplier_code": sup["supplier_code"],
                "supplier_name": sup["supplier_name"],
                "region": sup["region"],
                "allocated_qty": float(qty),
                "unit_of_measure": swappable_item["unit_of_measure"],
                "unit_price_idr": float(unit_p),
                "subtotal_idr": float(sub),
                "lead_days": int(sup["lead_days"]),
                "sample_lead_days": int(sup["sample_lead_days"]),
            }
            for sup, qty, unit_p, sub, _ in final_alloc_lines
        ],
    }

    pdf_url = f"/api/runs/{run_code}/pdf"

    decision_label = "APPROVED_WITH_EDIT" if payload.action == "APPROVE_WITH_EDIT" else "APPROVED"
    decision_step = {
        "step_order": next_step_order,
        "step_type": "HUMAN_DECISION",
        "tool_name": "submit_hitl_decision",
        "summary": f"{reviewer.name} approved the local mill split ({decision_label}).",
        "payload_json": {
            "reviewer": reviewer.name,
            "role": payload.reviewer_role,
            "decision": decision_label,
        },
        "latency_ms": 2,
    }

    # 1. Commit the approval first. The PostgreSQL HITL trigger validates the
    #    DISPATCHED transition here; nothing leaves the system if it rejects.
    try:
        approved_at = approve_and_dispatch_in_db(
            run_id=int(run["id"]),
            hitl_decision=decision_label,
            reviewer_name=reviewer.name,
            reviewer_role=payload.reviewer_role,
            hitl_notes=payload.constraint_note,
            proposed_cogs_per_unit_idr=proposed_cogs,
            proposed_margin_pct=proposed_margin,
            edited_allocations=edited_db_allocs,
            next_iteration=next_iteration,
            rfq_code=rfq_code,
            pdf_path=pdf_url,
            webhook_target="PENDING",
            webhook_status="PENDING",
            vendor_payload=vendor_payload,
            new_trace_steps=[decision_step],
        )
    except psycopg.errors.RaiseException as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except RunNotAwaitingApproval as exc:
        raise HTTPException(
            status_code=409,
            detail=f"Run '{run_code}' was already decided by another request.",
        ) from exc

    # 2. Only after the approval is committed, generate the A4 PDF and send the Sample-RFQ to the mills.
    t_hook = time.perf_counter()
    try:
        pdf_bytes = build_sample_rfq_pdf_bytes(
            {
                "rfq_code": rfq_code,
                "bom_code": bom["bom_code"],
                "product_name": bom["product_name"],
                "factory_name": bom["factory_name"],
                "factory_region": bom["factory_region"],
                "approved_by": reviewer.name,
                "approved_at": approved_at.strftime("%Y-%m-%d %H:%M UTC"),
                "lifecycle_stage": "SAMPLE_REQUESTED",
                "baseline_cogs_per_unit_idr": shock.baseline_cogs_per_unit_idr,
                "shocked_cogs_per_unit_idr": shock.shocked_cogs_per_unit_idr,
                "proposed_cogs_per_unit_idr": proposed_cogs,
                "baseline_margin_pct": shock.baseline_margin_pct,
                "shocked_margin_pct": shock.shocked_margin_pct,
                "proposed_margin_pct": proposed_margin,
                "allocations": vendor_payload["mills"],
            }
        )
        webhook_res = await dispatch_sample_rfq_webhook(vendor_payload, pdf_bytes=pdf_bytes)
    except Exception as exc:
        webhook_res = {
            "webhook_target": f"DISPATCH_ERROR: {str(exc).splitlines()[0][:120]}",
            "webhook_status": "FAILED",
        }
    hook_ms = max(1, int((time.perf_counter() - t_hook) * 1000))

    record_webhook_result(
        run_id=int(run["id"]),
        rfq_code=rfq_code,
        webhook_target=webhook_res["webhook_target"],
        webhook_status=webhook_res["webhook_status"],
        trace_step={
            "step_order": next_step_order + 1,
            "step_type": "DISPATCH",
            "tool_name": "stage_sample_rfq_dispatch",
            "summary": f"Sent sample request {rfq_code} via {webhook_res['webhook_target']} ({webhook_res['webhook_status']}).",
            "payload_json": {
                "rfq_code": rfq_code,
                "webhook_target": webhook_res["webhook_target"],
                "webhook_status": webhook_res["webhook_status"],
                "lifecycle_stage": "SAMPLE_REQUESTED",
            },
            "latency_ms": hook_ms,
        },
    )

    refreshed = fetch_run_by_code(run_code) or run
    # Build plan-like object from final lines for clean response serialization
    from app.engine.costing import AllocationLine, SplitAllocationResult

    plan_lines = [
        AllocationLine(
            supplier_code=sup["supplier_code"],
            supplier_name=sup["supplier_name"],
            region=sup["region"],
            allocated_qty=qty,
            unit_price_idr=unit_p,
            subtotal_idr=sub,
            spec_delta_pct=delta,
            lead_days=int(sup["lead_days"]),
            otd_rate_pct=Decimal(str(sup["otd_rate_pct"])),
            defect_rate_pct=Decimal(str(sup["defect_rate_pct"])),
        )
        for sup, qty, unit_p, sub, delta in final_alloc_lines
    ]
    final_plan = SplitAllocationResult(
        feasible=True,
        strategy="SINGLE_MILL" if len(plan_lines) == 1 else "SPLIT_ORDER",
        allocations=plan_lines,
        total_allocated_qty=sum((l.allocated_qty for l in plan_lines), Decimal("0.00")),
        total_material_cost_idr=total_mat_cost,
        blended_unit_price_idr=(total_mat_cost / required_qty).quantize(Decimal("0.01")),
        max_delivery_days=max(l.lead_days for l in plan_lines),
        proposed_cogs_per_unit_idr=proposed_cogs,
        proposed_margin_pct=proposed_margin,
        margin_recovered_pts=(proposed_margin - shock.shocked_margin_pct).quantize(Decimal("0.01")),
    )

    dispatch_out = DispatchOut(
        rfq_code=rfq_code,
        pdf_url=pdf_url,
        webhook_target=webhook_res["webhook_target"],
        webhook_status=webhook_res["webhook_status"],
        approved_by=reviewer.name,
        approved_at=approved_at,
        lifecycle_stage="SAMPLE_REQUESTED",
        vendor_payload_json=vendor_payload,
        vendor_reply_summary=None,
    )

    return _build_run_response(
        run_code=run_code,
        session_id=refreshed["session_id"],
        submitted_by=refreshed["submitted_by"],
        submitted_by_role=refreshed["submitted_by_role"],
        bom=bom,
        swappable_item=swappable_item,
        raw_signal_text=refreshed["raw_signal_text"],
        prompt_injection_detected=bool(refreshed["prompt_injection_detected"]),
        fx_rate_idr=fx_rate,
        fx_breach_threshold_idr=settings.fx_breach_threshold_usd_idr,
        supplier_price_hike_pct=hike_pct,
        import_delay_days=int(refreshed["import_delay_days"]),
        status="DISPATCHED",
        lifecycle_stage="SAMPLE_REQUESTED",
        replan_iteration=int(refreshed["replan_iteration"]),
        shock=shock,
        fx_band=fx_band,
        plan=final_plan,
        suppliers_by_code=suppliers_by_code,
        active_constraints=current_constraints,
        trace_steps=refreshed["trace_steps"],
        agent_summary=f"Approved by {reviewer.name}. Sample request {rfq_code} sent.",
        dispatch=dispatch_out,
    )


_CATEGORY_DEFAULTS: dict[str, dict[str, str]] = {
    "COMBED_COTTON_30S": {
        "unit_of_measure": "kg",
        "spec_metric_name": "Fabric Weight",
        "spec_unit": "GSM",
        "default_label": "Combed 30s Local Mill Knit",
    },
    "EVA_FOAM_SHEET": {
        "unit_of_measure": "sheet",
        "spec_metric_name": "Foam Hardness",
        "spec_unit": "Shore-C",
        "default_label": "High-Rebound EVA Sheet",
    },
    "SPECIALTY_EVOH_RESIN": {
        "unit_of_measure": "kg",
        "spec_metric_name": "Ethylene Content",
        "spec_unit": "mol%",
        "default_label": "Domestic EVOH Barrier Resin",
    },
}


@router.post("/suppliers")
def create_domestic_supplier(payload: CreateSupplierRequest) -> dict[str, Any]:
    if payload.max_capacity_qty < payload.moq_qty:
        raise HTTPException(
            status_code=400,
            detail="Max capacity must be greater than or equal to minimum order quantity (MOQ).",
        )
    meta = _CATEGORY_DEFAULTS[payload.material_category]
    code = f"SUP-USR-{uuid.uuid4().hex[:5].upper()}"
    name = payload.supplier_name.strip()
    if "(Synthetic)" not in name and "(Custom)" not in name:
        name = f"{name} (Custom)"
    try:
        row = insert_domestic_supplier(
            supplier_code=code,
            supplier_name=name,
            region=payload.region.strip(),
            material_category=payload.material_category,
            material_label=(payload.material_label or meta["default_label"]).strip(),
            unit_of_measure=meta["unit_of_measure"],
            unit_price_idr=payload.unit_price_idr,
            moq_qty=payload.moq_qty,
            max_capacity_qty=payload.max_capacity_qty,
            lead_days=payload.lead_days,
            spec_metric_name=meta["spec_metric_name"],
            spec_value=payload.spec_value,
            spec_unit=meta["spec_unit"],
            otd_rate_pct=payload.otd_rate_pct,
            defect_rate_pct=payload.defect_rate_pct,
            has_tkdn_cert=payload.has_tkdn_cert,
            sample_lead_days=payload.sample_lead_days,
        )
        return {"supplier": row}
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not save supplier to Supabase: {exc}") from exc


@router.get("/runs")
def list_session_runs(
    session_id: str = Query(default="default", max_length=64),
    limit: int = Query(default=20, ge=1, le=50),
) -> dict[str, Any]:
    try:
        rows = fetch_runs_for_session(session_id, limit=limit)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Could not load run history: {exc}") from exc

    items = []
    for r in rows:
        reply_json = r.get("vendor_reply_json") or {}
        items.append(
            {
                "run_code": r["run_code"],
                "bom_code": r["bom_code"],
                "product_name": r["product_name"],
                "factory_name": r["factory_name"],
                "status": r["status"],
                "lifecycle_stage": r["lifecycle_stage"],
                "fx_rate_idr": float(r["fx_rate_idr"]),
                "supplier_price_hike_pct": float(r["supplier_price_hike_pct"]),
                "import_delay_days": int(r["import_delay_days"]),
                "baseline_margin_pct": float(r["baseline_margin_pct"]) if r["baseline_margin_pct"] is not None else None,
                "shocked_margin_pct": float(r["shocked_margin_pct"]) if r["shocked_margin_pct"] is not None else None,
                "proposed_margin_pct": float(r["proposed_margin_pct"]) if r["proposed_margin_pct"] is not None else None,
                "submitted_by": r["submitted_by"],
                "approved_by": r["approved_by"],
                "agent_summary": r["agent_summary"],
                "rfq_code": r.get("rfq_code"),
                "pdf_url": f"/api/runs/{r['run_code']}/pdf" if r.get("rfq_code") else None,
                "vendor_reply_summary": reply_json.get("summary") if isinstance(reply_json, dict) else None,
                "created_at": r["created_at"].isoformat() if r.get("created_at") else None,
            }
        )
    return {"session_id": session_id, "runs": items}


@router.get("/runs/{run_code}", response_model=ProcurementRunResponse)
def get_single_run(run_code: str) -> ProcurementRunResponse:
    run = fetch_run_by_code(run_code)
    if not run:
        raise HTTPException(status_code=404, detail=f"Run '{run_code}' not found.")

    bom = fetch_bom_by_code(run["bom_code"])
    if not bom:
        raise HTTPException(status_code=404, detail="BOM not found.")

    swappable_item = next(
        (i for i in bom["items"] if i["origin_type"] == "IMPORTED" and not i["is_buyer_nominated"]),
        None,
    )
    if not swappable_item:
        raise HTTPException(status_code=400, detail="Swappable imported material not found.")

    supplier_rows = fetch_suppliers(swappable_item["material_category"])
    suppliers_by_code = {r["supplier_code"]: r for r in supplier_rows}
    fx_rate = Decimal(str(run["fx_rate_idr"]))
    hike_pct = Decimal(str(run["supplier_price_hike_pct"]))
    margin_floor = Decimal(str(bom["target_margin_floor_pct"]))
    bom_inputs = _to_bom_inputs(bom["items"])

    shock = compute_bom_margin_shock(
        batch_units=int(bom["batch_units"]),
        selling_price_per_unit_idr=Decimal(str(bom["selling_price_per_unit_idr"])),
        baseline_fx_idr=Decimal(str(bom["baseline_fx_idr"])),
        shocked_fx_idr=fx_rate,
        target_margin_floor_pct=margin_floor,
        items=bom_inputs,
        supplier_price_hike_pct=hike_pct,
    )
    fx_band = compute_fx_sensitivity_band(
        batch_units=int(bom["batch_units"]),
        selling_price_per_unit_idr=Decimal(str(bom["selling_price_per_unit_idr"])),
        baseline_fx_idr=Decimal(str(bom["baseline_fx_idr"])),
        target_margin_floor_pct=margin_floor,
        items=bom_inputs,
        supplier_price_hike_pct=hike_pct,
        spot_fx_idr=fx_rate,
    )

    from app.engine.costing import AllocationLine, SplitAllocationResult

    plan_lines: list[AllocationLine] = []
    for a in run["allocations"]:
        if a["supplier_code"] not in suppliers_by_code:
            suppliers_by_code[a["supplier_code"]] = a
        plan_lines.append(
            AllocationLine(
                supplier_code=a["supplier_code"],
                supplier_name=a["supplier_name"],
                region=a["region"],
                allocated_qty=Decimal(str(a["allocated_qty"])),
                unit_price_idr=Decimal(str(a["unit_price_idr"])),
                subtotal_idr=Decimal(str(a["subtotal_idr"])),
                spec_delta_pct=Decimal(str(a["spec_delta_pct"])),
                lead_days=int(a["lead_days"]),
                otd_rate_pct=Decimal(str(a["otd_rate_pct"])),
                defect_rate_pct=Decimal(str(a["defect_rate_pct"])),
            )
        )

    total_qty = sum((l.allocated_qty for l in plan_lines), Decimal("0.00"))
    total_mat = sum((l.subtotal_idr for l in plan_lines), Decimal("0.00"))
    proposed_cogs = (
        Decimal(str(run["proposed_cogs_per_unit_idr"]))
        if run.get("proposed_cogs_per_unit_idr") is not None
        else Decimal("0.00")
    )
    proposed_margin = (
        Decimal(str(run["proposed_margin_pct"]))
        if run.get("proposed_margin_pct") is not None
        else Decimal("0.00")
    )
    feasible = len(plan_lines) > 0 and run["status"] not in ("NO_DOMESTIC_SUBSTITUTE", "INFEASIBLE")
    strategy = (
        "NO_DOMESTIC_SUBSTITUTE"
        if run["status"] == "NO_DOMESTIC_SUBSTITUTE"
        else ("INFEASIBLE" if not feasible else ("SINGLE_MILL" if len(plan_lines) == 1 else "SPLIT_ORDER"))
    )
    hydrated_plan = SplitAllocationResult(
        feasible=feasible,
        strategy=strategy,
        allocations=plan_lines,
        total_allocated_qty=total_qty,
        total_material_cost_idr=total_mat,
        blended_unit_price_idr=(total_mat / total_qty).quantize(Decimal("0.01")) if total_qty > 0 else Decimal("0.00"),
        max_delivery_days=max((l.lead_days for l in plan_lines), default=0),
        proposed_cogs_per_unit_idr=proposed_cogs,
        proposed_margin_pct=proposed_margin,
        margin_recovered_pts=(proposed_margin - shock.shocked_margin_pct).quantize(Decimal("0.01")) if feasible else Decimal("0.00"),
    )

    disp = run.get("dispatch")
    reply_json = (disp or {}).get("vendor_reply_json") or {}
    dispatch_out = (
        DispatchOut(
            rfq_code=disp["rfq_code"],
            pdf_url=disp["pdf_path"],
            webhook_target=disp["webhook_target"],
            webhook_status=disp["webhook_status"],
            approved_by=run.get("approved_by") or "Manager",
            approved_at=run.get("approved_at"),
            lifecycle_stage=run["lifecycle_stage"],
            vendor_payload_json=disp.get("vendor_payload_json") or {},
            vendor_reply_summary=reply_json.get("summary") if isinstance(reply_json, dict) else None,
        )
        if disp
        else None
    )

    first_payload = (run["trace_steps"][0].get("payload_json") or {}) if run["trace_steps"] else {}
    return _build_run_response(
        run_code=run["run_code"],
        session_id=run["session_id"],
        submitted_by=run["submitted_by"],
        submitted_by_role=run["submitted_by_role"],
        bom=bom,
        swappable_item=swappable_item,
        raw_signal_text=run["raw_signal_text"],
        prompt_injection_detected=bool(run["prompt_injection_detected"]),
        fx_rate_idr=fx_rate,
        fx_breach_threshold_idr=settings.fx_breach_threshold_usd_idr,
        supplier_price_hike_pct=hike_pct,
        import_delay_days=int(run["import_delay_days"]),
        status=run["status"],
        lifecycle_stage=run["lifecycle_stage"],
        replan_iteration=int(run["replan_iteration"]),
        shock=shock,
        fx_band=fx_band,
        plan=hydrated_plan,
        suppliers_by_code=suppliers_by_code,
        active_constraints=run.get("active_constraints_json") or {},
        trace_steps=run["trace_steps"],
        agent_summary=run.get("agent_summary") or "",
        dispatch=dispatch_out,
        gemini_engine=first_payload.get("engine"),
    )


@router.get("/runs/{run_code}/status")
async def get_run_live_status(run_code: str) -> dict[str, Any]:
    """Returns live dispatch & Telegram reply status for a run (triggers instant poll when awaiting reply)."""
    run = fetch_run_by_code(run_code)
    if not run:
        raise HTTPException(status_code=404, detail=f"Run '{run_code}' not found.")

    if run["lifecycle_stage"] == "SAMPLE_REQUESTED" and settings.telegram_bot_token.strip():
        updates = await poll_telegram_updates_once()
        if updates:
            run = fetch_run_by_code(run_code) or run

    disp = run.get("dispatch") or {}
    reply_json = disp.get("vendor_reply_json") or {}
    return {
        "run_code": run_code,
        "status": run["status"],
        "lifecycle_stage": run["lifecycle_stage"],
        "rfq_code": disp.get("rfq_code"),
        "webhook_target": disp.get("webhook_target"),
        "webhook_status": disp.get("webhook_status"),
        "vendor_reply_summary": reply_json.get("summary") if isinstance(reply_json, dict) else None,
        "vendor_reply_channel": reply_json.get("channel") if isinstance(reply_json, dict) else None,
        "vendor_reply_responder": reply_json.get("responder") if isinstance(reply_json, dict) else None,
        "trace_steps": [
            {
                "step_order": s["step_order"],
                "step_type": s["step_type"],
                "tool_name": s["tool_name"],
                "summary": s["summary"],
                "payload_json": s["payload_json"],
                "latency_ms": s["latency_ms"],
                "created_at": s["created_at"].isoformat() if s.get("created_at") else None,
            }
            for s in run["trace_steps"]
        ],
    }


@router.post("/webhooks/telegram")
async def receive_telegram_webhook(update: dict[str, Any]) -> dict[str, Any]:
    """Optional Telegram webhook endpoint for cloud deployments (Render / Cloud Run)."""
    return await handle_telegram_update(update)


@router.post("/runs/{run_code}/vendor-reply")
async def simulate_vendor_reply(run_code: str) -> dict[str, Any]:
    run = fetch_run_by_code(run_code)
    if not run or not run.get("dispatch"):
        raise HTTPException(status_code=404, detail="Dispatched run not found.")

    mills = [a["supplier_name"].replace(" (Synthetic)", "") for a in run["allocations"]]
    sample_days = max((int(a["sample_lead_days"]) for a in run["allocations"]), default=2)
    reply_summary = (
        f"Confirmed by {', '.join(mills)}: physical swatch / sample scheduled for courier dispatch "
        f"(ETA {sample_days} business days). Bulk production remains held until QC sign-off."
    )
    next_order = max((s["step_order"] for s in run["trace_steps"]), default=0) + 1
    record_vendor_reply_in_db(
        run_id=int(run["id"]),
        reply_payload={"summary": reply_summary, "eta_days": sample_days},
        trace_step={
            "step_order": next_order,
            "step_type": "VENDOR_REPLY",
            "tool_name": "receive_vendor_webhook",
            "summary": reply_summary,
            "payload_json": {
                "rfq_code": run["dispatch"]["rfq_code"],
                "eta_days": sample_days,
                "lifecycle_stage": "SAMPLE_CONFIRMED",
            },
            "latency_ms": 12,
        },
    )
    return {
        "run_code": run_code,
        "lifecycle_stage": "SAMPLE_CONFIRMED",
        "vendor_reply_summary": reply_summary,
    }


@router.get("/runs/{run_code}/pdf")
async def download_sample_rfq_pdf(run_code: str) -> Response:
    run = fetch_run_by_code(run_code)
    if not run or not run.get("dispatch"):
        raise HTTPException(status_code=404, detail="Approved Sample Request not found.")

    pdf_bytes = build_sample_rfq_pdf_bytes(
        {
            "rfq_code": run["dispatch"]["rfq_code"],
            "bom_code": run["bom_code"],
            "product_name": run["product_name"],
            "factory_name": run["factory_name"],
            "factory_region": run["factory_region"],
            "approved_by": run["approved_by"],
            "approved_at": (
                run["approved_at"].strftime("%Y-%m-%d %H:%M UTC") if run.get("approved_at") else ""
            ),
            "lifecycle_stage": run["lifecycle_stage"],
            "baseline_cogs_per_unit_idr": run["baseline_cogs_per_unit_idr"],
            "shocked_cogs_per_unit_idr": run["shocked_cogs_per_unit_idr"],
            "proposed_cogs_per_unit_idr": run["proposed_cogs_per_unit_idr"],
            "baseline_margin_pct": run["baseline_margin_pct"],
            "shocked_margin_pct": run["shocked_margin_pct"],
            "proposed_margin_pct": run["proposed_margin_pct"],
            "allocations": run["allocations"],
        }
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'inline; filename="{run["dispatch"]["rfq_code"]}.pdf"'
        },
    )


@router.post("/demo/reset")
async def reset_demo_state(session_id: str = Query(default="default", max_length=64)) -> dict[str, Any]:
    result = reset_session_data(session_id)
    return {"status": "reset", "session_id": session_id, **result}
