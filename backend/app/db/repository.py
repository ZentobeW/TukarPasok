"""PostgreSQL / Supabase data access repository for TukarPasok.

All state transitions for approval and dispatch pass through the database
BEFORE UPDATE trigger `trg_enforce_hitl_before_dispatch`.
"""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
import json
from typing import Any

from psycopg.types.json import Jsonb

from app.config import settings
from app.db.connection import get_conn


def _to_json_safe(obj: Any) -> Any:
    if isinstance(obj, Decimal):
        return float(obj)
    if isinstance(obj, datetime):
        return obj.isoformat()
    if isinstance(obj, dict):
        return {k: _to_json_safe(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_to_json_safe(v) for v in obj]
    return obj


def fetch_latest_fx() -> dict[str, Any]:
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                select pair, rate_idr, breach_threshold_idr, source, captured_at
                from public.fx_snapshots
                where pair = 'USD_IDR'
                order by captured_at desc, id desc
                limit 1
                """
            )
            row = cur.fetchone()
    if not row:
        return {
            "pair": "USD_IDR",
            "rate_idr": settings.fx_fallback_usd_idr,
            "breach_threshold_idr": settings.fx_breach_threshold_usd_idr,
            "source": "FALLBACK_CONFIG",
        }
    result = dict(row)
    result["breach_threshold_idr"] = settings.fx_breach_threshold_usd_idr
    return result


def insert_fx_snapshot(
    *,
    rate_idr: Decimal,
    breach_threshold_idr: Decimal,
    source: str,
) -> dict[str, Any]:
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                insert into public.fx_snapshots (pair, rate_idr, breach_threshold_idr, source)
                values ('USD_IDR', %s, %s, %s)
                returning pair, rate_idr, breach_threshold_idr, source, captured_at
                """,
                (rate_idr, breach_threshold_idr, source),
            )
            row = cur.fetchone()
        conn.commit()
    return dict(row)


def fetch_all_boms_with_items() -> list[dict[str, Any]]:
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                select
                  id, bom_code, factory_name, factory_region, product_name, vertical,
                  batch_units, selling_price_per_unit_idr, baseline_fx_idr,
                  target_margin_floor_pct, ship_deadline_days, is_synthetic
                from public.boms
                order by id asc
                """
            )
            boms = [dict(r) for r in cur.fetchall()]
            if not boms:
                return []

            cur.execute(
                """
                select
                  id, bom_id, sku_code, material_name, material_category, origin_type,
                  is_buyer_nominated, nomination_note, unit_of_measure, qty_per_batch,
                  unit_cost_usd, unit_cost_idr, spec_metric_name, spec_target_value,
                  spec_unit, import_lead_days
                from public.bom_items
                order by bom_id asc, id asc
                """
            )
            items = [dict(r) for r in cur.fetchall()]

    by_bom: dict[int, list[dict[str, Any]]] = {}
    for item in items:
        by_bom.setdefault(item["bom_id"], []).append(item)
    for bom in boms:
        bom["items"] = by_bom.get(bom["id"], [])
    return boms


def fetch_bom_by_code(bom_code: str) -> dict[str, Any] | None:
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                select
                  id, bom_code, factory_name, factory_region, product_name, vertical,
                  batch_units, selling_price_per_unit_idr, baseline_fx_idr,
                  target_margin_floor_pct, ship_deadline_days, is_synthetic
                from public.boms
                where bom_code = %s
                """,
                (bom_code,),
            )
            bom = cur.fetchone()
            if not bom:
                return None
            bom_dict = dict(bom)
            cur.execute(
                """
                select
                  id, bom_id, sku_code, material_name, material_category, origin_type,
                  is_buyer_nominated, nomination_note, unit_of_measure, qty_per_batch,
                  unit_cost_usd, unit_cost_idr, spec_metric_name, spec_target_value,
                  spec_unit, import_lead_days
                from public.bom_items
                where bom_id = %s
                order by id asc
                """,
                (bom_dict["id"],),
            )
            bom_dict["items"] = [dict(r) for r in cur.fetchall()]
            return bom_dict


def fetch_suppliers(material_category: str | None = None) -> list[dict[str, Any]]:
    with get_conn() as conn:
        with conn.cursor() as cur:
            if material_category:
                cur.execute(
                    """
                    select
                      id, supplier_code, supplier_name, region, material_category,
                      material_label, spec_aliases, unit_of_measure, unit_price_idr,
                      moq_qty, max_capacity_qty, lead_days, spec_metric_name,
                      spec_value, spec_unit, otd_rate_pct, defect_rate_pct,
                      has_tkdn_cert, sample_lead_days, webhook_channel, is_active, is_synthetic
                    from public.domestic_suppliers
                    where is_active = true and material_category = %s
                    order by unit_price_idr asc, lead_days asc
                    """,
                    (material_category,),
                )
            else:
                cur.execute(
                    """
                    select
                      id, supplier_code, supplier_name, region, material_category,
                      material_label, spec_aliases, unit_of_measure, unit_price_idr,
                      moq_qty, max_capacity_qty, lead_days, spec_metric_name,
                      spec_value, spec_unit, otd_rate_pct, defect_rate_pct,
                      has_tkdn_cert, sample_lead_days, webhook_channel, is_active, is_synthetic
                    from public.domestic_suppliers
                    where is_active = true
                    order by id asc
                    """
                )
            return [dict(r) for r in cur.fetchall()]


def fetch_active_policies(session_id: str) -> list[dict[str, Any]]:
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                select id, session_id, rule_label, rule_type, rule_value_json, created_by, created_at
                from public.approver_policies
                where session_id = %s and is_active = true
                order by id asc
                """,
                (session_id,),
            )
            return [dict(r) for r in cur.fetchall()]


def insert_approver_policy(
    *,
    session_id: str,
    rule_label: str,
    rule_type: str,
    rule_value: dict[str, Any],
    created_by: str,
) -> dict[str, Any]:
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                insert into public.approver_policies (
                  session_id, rule_label, rule_type, rule_value_json, created_by, is_active
                )
                values (%s, %s, %s, %s, %s, true)
                returning id, session_id, rule_label, rule_type, rule_value_json, created_by, created_at
                """,
                (session_id, rule_label, rule_type, Jsonb(_to_json_safe(rule_value)), created_by),
            )
            row = cur.fetchone()
        conn.commit()
    return dict(row)


def create_run_record(
    *,
    session_id: str,
    run_code: str,
    bom_id: int,
    submitted_by: str,
    submitted_by_role: str,
    trigger_type: str,
    raw_signal_text: str,
    prompt_injection_detected: bool,
    fx_rate_idr: Decimal,
    supplier_price_hike_pct: Decimal,
    import_delay_days: int,
    status: str,
    lifecycle_stage: str,
    baseline_cogs_per_unit_idr: Decimal,
    shocked_cogs_per_unit_idr: Decimal,
    proposed_cogs_per_unit_idr: Decimal | None,
    baseline_margin_pct: Decimal,
    shocked_margin_pct: Decimal,
    proposed_margin_pct: Decimal | None,
    active_constraints: dict[str, Any],
    agent_summary: str,
    allocations: list[dict[str, Any]],
    trace_steps: list[dict[str, Any]],
) -> int:
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                insert into public.procurement_runs (
                  session_id, run_code, bom_id, submitted_by, submitted_by_role,
                  trigger_type, raw_signal_text, prompt_injection_detected,
                  fx_rate_idr, supplier_price_hike_pct, import_delay_days,
                  status, lifecycle_stage, replan_iteration,
                  baseline_cogs_per_unit_idr, shocked_cogs_per_unit_idr, proposed_cogs_per_unit_idr,
                  baseline_margin_pct, shocked_margin_pct, proposed_margin_pct,
                  active_constraints_json, agent_summary
                )
                values (
                  %s, %s, %s, %s, %s,
                  %s, %s, %s,
                  %s, %s, %s,
                  %s, %s, 0,
                  %s, %s, %s,
                  %s, %s, %s,
                  %s, %s
                )
                returning id
                """,
                (
                    session_id,
                    run_code,
                    bom_id,
                    submitted_by,
                    submitted_by_role,
                    trigger_type,
                    raw_signal_text,
                    prompt_injection_detected,
                    fx_rate_idr,
                    supplier_price_hike_pct,
                    import_delay_days,
                    status,
                    lifecycle_stage,
                    baseline_cogs_per_unit_idr,
                    shocked_cogs_per_unit_idr,
                    proposed_cogs_per_unit_idr,
                    baseline_margin_pct,
                    shocked_margin_pct,
                    proposed_margin_pct,
                    Jsonb(_to_json_safe(active_constraints)),
                    agent_summary,
                ),
            )
            run_id = cur.fetchone()["id"]

            for alloc in allocations:
                cur.execute(
                    """
                    insert into public.allocation_plans (
                      run_id, iteration, supplier_id, allocated_qty, unit_price_idr,
                      subtotal_idr, spec_delta_pct, lead_days, is_active
                    )
                    values (%s, 0, %s, %s, %s, %s, %s, %s, true)
                    """,
                    (
                        run_id,
                        alloc["supplier_id"],
                        alloc["allocated_qty"],
                        alloc["unit_price_idr"],
                        alloc["subtotal_idr"],
                        alloc["spec_delta_pct"],
                        alloc["lead_days"],
                    ),
                )

            for step in trace_steps:
                cur.execute(
                    """
                    insert into public.agent_trace_steps (
                      run_id, step_order, step_type, tool_name, summary, payload_json, latency_ms
                    )
                    values (%s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        run_id,
                        step["step_order"],
                        step["step_type"],
                        step.get("tool_name"),
                        step["summary"],
                        Jsonb(_to_json_safe(step.get("payload_json", {}))),
                        int(step.get("latency_ms", 0)),
                    ),
                )
        conn.commit()
    return int(run_id)


def fetch_run_by_code(run_code: str) -> dict[str, Any] | None:
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                select r.*, b.bom_code, b.factory_name, b.factory_region, b.product_name,
                       b.batch_units, b.selling_price_per_unit_idr, b.baseline_fx_idr,
                       b.target_margin_floor_pct, b.ship_deadline_days
                from public.procurement_runs r
                join public.boms b on b.id = r.bom_id
                where r.run_code = %s
                """,
                (run_code,),
            )
            run = cur.fetchone()
            if not run:
                return None
            run_dict = dict(run)

            cur.execute(
                """
                select
                  ap.id, ap.iteration, ap.allocated_qty, ap.unit_price_idr,
                  ap.subtotal_idr, ap.spec_delta_pct, ap.lead_days, ap.is_active,
                  s.id as supplier_id, s.supplier_code, s.supplier_name, s.region,
                  s.unit_of_measure, s.moq_qty, s.max_capacity_qty,
                  s.spec_value, s.spec_unit, s.otd_rate_pct, s.defect_rate_pct,
                  s.has_tkdn_cert, s.sample_lead_days
                from public.allocation_plans ap
                join public.domestic_suppliers s on s.id = ap.supplier_id
                where ap.run_id = %s and ap.is_active = true
                order by ap.id asc
                """,
                (run_dict["id"],),
            )
            run_dict["allocations"] = [dict(r) for r in cur.fetchall()]

            cur.execute(
                """
                select step_order, step_type, tool_name, summary, payload_json, latency_ms, created_at
                from public.agent_trace_steps
                where run_id = %s
                order by step_order asc, id asc
                """,
                (run_dict["id"],),
            )
            run_dict["trace_steps"] = [dict(r) for r in cur.fetchall()]

            cur.execute(
                """
                select rfq_code, pdf_path, webhook_target, webhook_status,
                       vendor_payload_json, vendor_reply_json, dispatched_at
                from public.rfq_dispatches
                where run_id = %s
                order by id desc
                limit 1
                """,
                (run_dict["id"],),
            )
            disp = cur.fetchone()
            run_dict["dispatch"] = dict(disp) if disp else None
            return run_dict


def update_run_replan(
    *,
    run_id: int,
    next_iteration: int,
    status: str,
    lifecycle_stage: str,
    proposed_cogs_per_unit_idr: Decimal | None,
    proposed_margin_pct: Decimal | None,
    active_constraints: dict[str, Any],
    agent_summary: str,
    hitl_notes: str | None,
    allocations: list[dict[str, Any]],
    new_trace_steps: list[dict[str, Any]],
) -> None:
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "update public.allocation_plans set is_active = false where run_id = %s and is_active = true",
                (run_id,),
            )
            cur.execute(
                """
                update public.procurement_runs
                set
                  replan_iteration = %s,
                  status = %s,
                  lifecycle_stage = %s,
                  proposed_cogs_per_unit_idr = %s,
                  proposed_margin_pct = %s,
                  active_constraints_json = %s,
                  agent_summary = %s,
                  hitl_decision = 'REJECTED_WITH_CONSTRAINT',
                  hitl_notes = %s
                where id = %s
                """,
                (
                    next_iteration,
                    status,
                    lifecycle_stage,
                    proposed_cogs_per_unit_idr,
                    proposed_margin_pct,
                    Jsonb(_to_json_safe(active_constraints)),
                    agent_summary,
                    hitl_notes,
                    run_id,
                ),
            )
            for alloc in allocations:
                cur.execute(
                    """
                    insert into public.allocation_plans (
                      run_id, iteration, supplier_id, allocated_qty, unit_price_idr,
                      subtotal_idr, spec_delta_pct, lead_days, is_active
                    )
                    values (%s, %s, %s, %s, %s, %s, %s, %s, true)
                    """,
                    (
                        run_id,
                        next_iteration,
                        alloc["supplier_id"],
                        alloc["allocated_qty"],
                        alloc["unit_price_idr"],
                        alloc["subtotal_idr"],
                        alloc["spec_delta_pct"],
                        alloc["lead_days"],
                    ),
                )
            for step in new_trace_steps:
                cur.execute(
                    """
                    insert into public.agent_trace_steps (
                      run_id, step_order, step_type, tool_name, summary, payload_json, latency_ms
                    )
                    values (%s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        run_id,
                        step["step_order"],
                        step["step_type"],
                        step.get("tool_name"),
                        step["summary"],
                        Jsonb(_to_json_safe(step.get("payload_json", {}))),
                        int(step.get("latency_ms", 0)),
                    ),
                )
        conn.commit()


class RunNotAwaitingApproval(Exception):
    """Raised when an approval targets a run that is no longer WAITING_APPROVAL."""


def approve_and_dispatch_in_db(
    *,
    run_id: int,
    hitl_decision: str,
    reviewer_name: str,
    reviewer_role: str,
    hitl_notes: str | None,
    proposed_cogs_per_unit_idr: Decimal | None,
    proposed_margin_pct: Decimal | None,
    edited_allocations: list[dict[str, Any]] | None,
    next_iteration: int,
    rfq_code: str,
    pdf_path: str,
    webhook_target: str,
    webhook_status: str,
    vendor_payload: dict[str, Any],
    new_trace_steps: list[dict[str, Any]],
) -> datetime:
    """Executes the two-step state transition verified by trg_enforce_hitl_before_dispatch.

    Step 1: UPDATE status -> APPROVED_BY_HUMAN with APPROVER signature.
    Step 2: UPDATE status -> DISPATCHED (trigger rejects if Step 1 was skipped or role != APPROVER).
    """
    approved_at = datetime.now(timezone.utc)
    with get_conn() as conn:
        with conn.cursor() as cur:
            if edited_allocations is not None:
                cur.execute(
                    "update public.allocation_plans set is_active = false where run_id = %s and is_active = true",
                    (run_id,),
                )
                for alloc in edited_allocations:
                    cur.execute(
                        """
                        insert into public.allocation_plans (
                          run_id, iteration, supplier_id, allocated_qty, unit_price_idr,
                          subtotal_idr, spec_delta_pct, lead_days, is_active
                        )
                        values (%s, %s, %s, %s, %s, %s, %s, %s, true)
                        """,
                        (
                            run_id,
                            next_iteration,
                            alloc["supplier_id"],
                            alloc["allocated_qty"],
                            alloc["unit_price_idr"],
                            alloc["subtotal_idr"],
                            alloc["spec_delta_pct"],
                            alloc["lead_days"],
                        ),
                    )

            # Step 1: Record Manager approval
            cur.execute(
                """
                update public.procurement_runs
                set
                  status = 'APPROVED_BY_HUMAN',
                  hitl_decision = %s,
                  hitl_notes = %s,
                  approved_by = %s,
                  approved_by_role = %s,
                  approved_at = %s,
                  proposed_cogs_per_unit_idr = coalesce(%s, proposed_cogs_per_unit_idr),
                  proposed_margin_pct = coalesce(%s, proposed_margin_pct)
                where id = %s and status = 'WAITING_APPROVAL'
                """,
                (
                    hitl_decision,
                    hitl_notes,
                    reviewer_name,
                    reviewer_role,
                    approved_at,
                    proposed_cogs_per_unit_idr,
                    proposed_margin_pct,
                    run_id,
                ),
            )
            if cur.rowcount != 1:
                # Another request approved it first, or it left WAITING_APPROVAL.
                conn.rollback()
                raise RunNotAwaitingApproval(run_id)

            # Step 2: Transition APPROVED_BY_HUMAN -> DISPATCHED (enforced by PostgreSQL trigger!)
            cur.execute(
                """
                update public.procurement_runs
                set
                  status = 'DISPATCHED',
                  lifecycle_stage = 'SAMPLE_REQUESTED'
                where id = %s
                """,
                (run_id,),
            )

            cur.execute(
                """
                insert into public.rfq_dispatches (
                  run_id, rfq_code, pdf_path, webhook_target, webhook_status, vendor_payload_json
                )
                values (%s, %s, %s, %s, %s, %s)
                """,
                (
                    run_id,
                    rfq_code,
                    pdf_path,
                    webhook_target,
                    webhook_status,
                    Jsonb(_to_json_safe(vendor_payload)),
                ),
            )

            for step in new_trace_steps:
                cur.execute(
                    """
                    insert into public.agent_trace_steps (
                      run_id, step_order, step_type, tool_name, summary, payload_json, latency_ms
                    )
                    values (%s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        run_id,
                        step["step_order"],
                        step["step_type"],
                        step.get("tool_name"),
                        step["summary"],
                        Jsonb(_to_json_safe(step.get("payload_json", {}))),
                        int(step.get("latency_ms", 0)),
                    ),
                )
        conn.commit()
    return approved_at


def record_webhook_result(
    *,
    run_id: int,
    rfq_code: str,
    webhook_target: str,
    webhook_status: str,
    trace_step: dict[str, Any],
) -> None:
    """Stores the outcome of the Sample-RFQ webhook, sent after approval was committed."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                update public.rfq_dispatches
                set webhook_target = %s, webhook_status = %s
                where run_id = %s and rfq_code = %s
                """,
                (webhook_target, webhook_status, run_id, rfq_code),
            )
            cur.execute(
                """
                insert into public.agent_trace_steps (
                  run_id, step_order, step_type, tool_name, summary, payload_json, latency_ms
                )
                values (%s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    run_id,
                    trace_step["step_order"],
                    trace_step["step_type"],
                    trace_step.get("tool_name"),
                    trace_step["summary"],
                    Jsonb(_to_json_safe(trace_step.get("payload_json", {}))),
                    int(trace_step.get("latency_ms", 0)),
                ),
            )
        conn.commit()


def fetch_run_code_by_rfq_code(rfq_code: str) -> str | None:
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                select r.run_code
                from public.rfq_dispatches d
                join public.procurement_runs r on r.id = d.run_id
                where d.rfq_code = %s
                limit 1
                """,
                (rfq_code,),
            )
            row = cur.fetchone()
    return str(row["run_code"]) if row else None


def record_vendor_reply_in_db(
    *,
    run_id: int,
    reply_payload: dict[str, Any],
    trace_step: dict[str, Any],
    lifecycle_stage: str = "SAMPLE_CONFIRMED",
) -> None:
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                update public.procurement_runs
                set lifecycle_stage = %s
                where id = %s
                """,
                (lifecycle_stage, run_id),
            )
            cur.execute(
                """
                update public.rfq_dispatches
                set vendor_reply_json = %s
                where run_id = %s
                """,
                (Jsonb(_to_json_safe(reply_payload)), run_id),
            )
            cur.execute(
                """
                insert into public.agent_trace_steps (
                  run_id, step_order, step_type, tool_name, summary, payload_json, latency_ms
                )
                values (%s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    run_id,
                    trace_step["step_order"],
                    trace_step["step_type"],
                    trace_step.get("tool_name"),
                    trace_step["summary"],
                    Jsonb(_to_json_safe(trace_step.get("payload_json", {}))),
                    int(trace_step.get("latency_ms", 0)),
                ),
            )
        conn.commit()


def fetch_runs_for_session(session_id: str, limit: int = 20) -> list[dict[str, Any]]:
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                select
                  r.run_code,
                  r.session_id,
                  b.bom_code,
                  b.product_name,
                  b.factory_name,
                  r.status,
                  r.lifecycle_stage,
                  r.fx_rate_idr,
                  r.supplier_price_hike_pct,
                  r.import_delay_days,
                  r.baseline_margin_pct,
                  r.shocked_margin_pct,
                  r.proposed_margin_pct,
                  r.submitted_by,
                  r.approved_by,
                  r.agent_summary,
                  r.created_at,
                  d.rfq_code,
                  d.webhook_status,
                  d.vendor_reply_json
                from public.procurement_runs r
                join public.boms b on b.id = r.bom_id
                left join lateral (
                  select rfq_code, webhook_status, vendor_reply_json
                  from public.rfq_dispatches
                  where run_id = r.id
                  order by id desc
                  limit 1
                ) d on true
                where r.session_id = %s
                order by r.created_at desc, r.id desc
                limit %s
                """,
                (session_id, limit),
            )
            return [dict(r) for r in cur.fetchall()]


def insert_domestic_supplier(
    *,
    supplier_code: str,
    supplier_name: str,
    region: str,
    material_category: str,
    material_label: str,
    unit_of_measure: str,
    unit_price_idr: Decimal,
    moq_qty: Decimal,
    max_capacity_qty: Decimal,
    lead_days: int,
    spec_metric_name: str,
    spec_value: Decimal,
    spec_unit: str,
    otd_rate_pct: Decimal,
    defect_rate_pct: Decimal,
    has_tkdn_cert: bool,
    sample_lead_days: int,
) -> dict[str, Any]:
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                insert into public.domestic_suppliers (
                  supplier_code, supplier_name, region, material_category, material_label,
                  spec_aliases, unit_of_measure, unit_price_idr, moq_qty, max_capacity_qty,
                  lead_days, spec_metric_name, spec_value, spec_unit,
                  otd_rate_pct, defect_rate_pct, has_tkdn_cert, sample_lead_days,
                  is_active, is_synthetic
                )
                values (
                  %s, %s, %s, %s, %s,
                  array[%s]::text[], %s, %s, %s, %s,
                  %s, %s, %s, %s,
                  %s, %s, %s, %s,
                  true, true
                )
                returning
                  id, supplier_code, supplier_name, region, material_category,
                  material_label, spec_aliases, unit_of_measure, unit_price_idr,
                  moq_qty, max_capacity_qty, lead_days, spec_metric_name,
                  spec_value, spec_unit, otd_rate_pct, defect_rate_pct,
                  has_tkdn_cert, sample_lead_days, is_active, is_synthetic
                """,
                (
                    supplier_code,
                    supplier_name,
                    region,
                    material_category,
                    material_label,
                    material_label,
                    unit_of_measure,
                    unit_price_idr,
                    moq_qty,
                    max_capacity_qty,
                    lead_days,
                    spec_metric_name,
                    spec_value,
                    spec_unit,
                    otd_rate_pct,
                    defect_rate_pct,
                    has_tkdn_cert,
                    sample_lead_days,
                ),
            )
            row = cur.fetchone()
        conn.commit()
    return dict(row)


def reset_session_data(session_id: str) -> dict[str, int]:
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "delete from public.procurement_runs where session_id = %s",
                (session_id,),
            )
            runs_deleted = cur.rowcount or 0
            cur.execute(
                "delete from public.approver_policies where session_id = %s",
                (session_id,),
            )
            policies_deleted = cur.rowcount or 0
        conn.commit()
    return {"runs_deleted": runs_deleted, "policies_deleted": policies_deleted}
