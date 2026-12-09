"""Deterministic BOM margin-shock calculator and multi-vendor split-order solver.

All arithmetic uses exact decimal.Decimal so LLM hallucinations can never corrupt
Rupiah unit COGS, gross margin percentages, or MOQ/capacity allocations.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal, ROUND_HALF_UP


Q2 = Decimal("0.01")
HUNDRED = Decimal("100")


def _q2(value: Decimal) -> Decimal:
    return value.quantize(Q2, rounding=ROUND_HALF_UP)


@dataclass(frozen=True)
class BomItemInput:
    sku_code: str
    material_category: str
    origin_type: str  # "IMPORTED" or "LOCAL"
    qty_per_batch: Decimal
    unit_cost_usd: Decimal | None = None
    unit_cost_idr: Decimal | None = None
    spec_target_value: Decimal = Decimal("0")


@dataclass(frozen=True)
class SupplierCandidate:
    supplier_code: str
    supplier_name: str
    region: str
    unit_price_idr: Decimal
    moq_qty: Decimal
    max_capacity_qty: Decimal
    lead_days: int
    spec_value: Decimal
    tkdn_pct: Decimal
    defect_rate_pct: Decimal


@dataclass(frozen=True)
class MarginShockResult:
    baseline_cogs_per_unit_idr: Decimal
    shocked_cogs_per_unit_idr: Decimal
    baseline_margin_pct: Decimal
    shocked_margin_pct: Decimal
    margin_drop_pts: Decimal
    breaches_margin_floor: bool
    exposed_import_skus: list[str]


@dataclass(frozen=True)
class AllocationLine:
    supplier_code: str
    supplier_name: str
    region: str
    allocated_qty: Decimal
    unit_price_idr: Decimal
    subtotal_idr: Decimal
    spec_delta_pct: Decimal
    lead_days: int
    tkdn_pct: Decimal
    defect_rate_pct: Decimal


@dataclass(frozen=True)
class SplitAllocationResult:
    feasible: bool
    strategy: str  # "SINGLE_MILL" | "SPLIT_ORDER" | "INFEASIBLE"
    allocations: list[AllocationLine] = field(default_factory=list)
    total_allocated_qty: Decimal = Decimal("0.00")
    total_material_cost_idr: Decimal = Decimal("0.00")
    blended_unit_price_idr: Decimal = Decimal("0.00")
    max_delivery_days: int = 0
    proposed_cogs_per_unit_idr: Decimal = Decimal("0.00")
    proposed_margin_pct: Decimal = Decimal("0.00")
    margin_recovered_pts: Decimal = Decimal("0.00")
    conflict_notes: list[str] = field(default_factory=list)


def compute_spec_delta_pct(actual: Decimal, target: Decimal) -> Decimal:
    if target == 0:
        return Decimal("0.00")
    return _q2(((actual - target) / target) * HUNDRED)


def compute_bom_margin_shock(
    *,
    batch_units: int,
    selling_price_per_unit_idr: Decimal,
    baseline_fx_idr: Decimal,
    shocked_fx_idr: Decimal,
    target_margin_floor_pct: Decimal,
    items: list[BomItemInput],
    supplier_price_hike_pct: Decimal = Decimal("0.00"),
) -> MarginShockResult:
    """Computes exact baseline vs. shocked unit COGS and gross margin."""
    if batch_units <= 0 or selling_price_per_unit_idr <= 0:
        raise ValueError("batch_units and selling_price_per_unit_idr must be positive.")

    units = Decimal(batch_units)
    hike_multiplier = Decimal("1") + (supplier_price_hike_pct / HUNDRED)

    baseline_total = Decimal("0")
    shocked_total = Decimal("0")
    exposed_skus: list[str] = []

    for item in items:
        if item.origin_type == "IMPORTED":
            if item.unit_cost_usd is None:
                raise ValueError(f"Imported item {item.sku_code} is missing unit_cost_usd.")
            exposed_skus.append(item.sku_code)
            baseline_total += item.qty_per_batch * item.unit_cost_usd * baseline_fx_idr
            shocked_total += (
                item.qty_per_batch * item.unit_cost_usd * hike_multiplier * shocked_fx_idr
            )
        else:
            if item.unit_cost_idr is None:
                raise ValueError(f"Local item {item.sku_code} is missing unit_cost_idr.")
            local_total = item.qty_per_batch * item.unit_cost_idr
            baseline_total += local_total
            shocked_total += local_total

    baseline_cogs = _q2(baseline_total / units)
    shocked_cogs = _q2(shocked_total / units)

    baseline_margin = _q2(
        ((selling_price_per_unit_idr - baseline_cogs) / selling_price_per_unit_idr) * HUNDRED
    )
    shocked_margin = _q2(
        ((selling_price_per_unit_idr - shocked_cogs) / selling_price_per_unit_idr) * HUNDRED
    )
    margin_drop = _q2(shocked_margin - baseline_margin)

    return MarginShockResult(
        baseline_cogs_per_unit_idr=baseline_cogs,
        shocked_cogs_per_unit_idr=shocked_cogs,
        baseline_margin_pct=baseline_margin,
        shocked_margin_pct=shocked_margin,
        margin_drop_pts=margin_drop,
        breaches_margin_floor=shocked_margin < target_margin_floor_pct,
        exposed_import_skus=exposed_skus,
    )


def optimize_split_allocation(
    *,
    required_qty: Decimal,
    target_spec_value: Decimal,
    max_lead_days: int,
    candidates: list[SupplierCandidate],
    batch_units: int,
    selling_price_per_unit_idr: Decimal,
    other_local_batch_cost_idr: Decimal,
    shocked_margin_pct: Decimal,
    max_spec_delta_pct: Decimal | None = None,
    excluded_supplier_codes: set[str] | None = None,
    preferred_region_substring: str | None = None,
) -> SplitAllocationResult:
    """Deterministically solves lowest-cost single-mill or multi-vendor split allocation.

    Respects MOQ, max capacity, lead-time deadline, spec-delta bounds, and exclusions.
    """
    excluded = excluded_supplier_codes or set()
    conflict_notes: list[str] = []

    eligible: list[tuple[SupplierCandidate, Decimal]] = []
    for c in candidates:
        if c.supplier_code in excluded:
            conflict_notes.append(f"Excluded {c.supplier_name} per human constraint.")
            continue
        if c.lead_days > max_lead_days:
            conflict_notes.append(
                f"Skipped {c.supplier_name}: lead time {c.lead_days}d exceeds {max_lead_days}d deadline."
            )
            continue
        delta_pct = compute_spec_delta_pct(c.spec_value, target_spec_value)
        if max_spec_delta_pct is not None and abs(delta_pct) > max_spec_delta_pct:
            conflict_notes.append(
                f"Skipped {c.supplier_name}: spec delta {delta_pct}% exceeds +/-{max_spec_delta_pct}% bound."
            )
            continue
        if preferred_region_substring and (
            preferred_region_substring.lower() not in c.region.lower()
        ):
            conflict_notes.append(
                f"Skipped {c.supplier_name}: region '{c.region}' outside '{preferred_region_substring}'."
            )
            continue
        eligible.append((c, delta_pct))

    if not eligible:
        conflict_notes.append("No eligible domestic suppliers satisfy all active constraints.")
        return SplitAllocationResult(feasible=False, strategy="INFEASIBLE", conflict_notes=conflict_notes)

    eligible.sort(key=lambda pair: (pair[0].unit_price_idr, pair[0].lead_days, pair[0].defect_rate_pct))

    # 1. Try cheapest single-mill fulfillment first.
    for cand, delta_pct in eligible:
        if cand.moq_qty <= required_qty <= cand.max_capacity_qty:
            subtotal = _q2(required_qty * cand.unit_price_idr)
            line = AllocationLine(
                supplier_code=cand.supplier_code,
                supplier_name=cand.supplier_name,
                region=cand.region,
                allocated_qty=_q2(required_qty),
                unit_price_idr=_q2(cand.unit_price_idr),
                subtotal_idr=subtotal,
                spec_delta_pct=delta_pct,
                lead_days=cand.lead_days,
                tkdn_pct=cand.tkdn_pct,
                defect_rate_pct=cand.defect_rate_pct,
            )
            return _finalize_plan(
                strategy="SINGLE_MILL",
                lines=[line],
                batch_units=batch_units,
                selling_price_per_unit_idr=selling_price_per_unit_idr,
                other_local_batch_cost_idr=other_local_batch_cost_idr,
                shocked_margin_pct=shocked_margin_pct,
                conflict_notes=conflict_notes,
            )

    conflict_notes.append(
        "No single eligible domestic mill covers full batch quantity within MOQ/capacity; decomposing into split order."
    )

    # 2. Greedy multi-vendor split with MOQ repair for final remainder.
    remaining = required_qty
    picked: list[tuple[SupplierCandidate, Decimal, Decimal]] = []

    for cand, delta_pct in eligible:
        if remaining <= 0:
            break
        take = min(remaining, cand.max_capacity_qty)
        if take < cand.moq_qty:
            # Attempt to borrow deficit from the previous mill if it stays >= its MOQ.
            deficit = cand.moq_qty - take
            if picked and (picked[-1][2] - deficit) >= picked[-1][0].moq_qty and cand.moq_qty <= cand.max_capacity_qty:
                prev_cand, prev_delta, prev_qty = picked[-1]
                picked[-1] = (prev_cand, prev_delta, prev_qty - deficit)
                take = cand.moq_qty
            else:
                conflict_notes.append(
                    f"Cannot allocate {take} to {cand.supplier_name} (below MOQ {cand.moq_qty})."
                )
                continue
        picked.append((cand, delta_pct, take))
        remaining = required_qty - sum(item[2] for item in picked)

    if remaining != Decimal("0"):
        conflict_notes.append(
            f"Combined eligible domestic capacity is short by {_q2(remaining)} units."
        )
        return SplitAllocationResult(feasible=False, strategy="INFEASIBLE", conflict_notes=conflict_notes)

    lines = [
        AllocationLine(
            supplier_code=cand.supplier_code,
            supplier_name=cand.supplier_name,
            region=cand.region,
            allocated_qty=_q2(qty),
            unit_price_idr=_q2(cand.unit_price_idr),
            subtotal_idr=_q2(qty * cand.unit_price_idr),
            spec_delta_pct=delta_pct,
            lead_days=cand.lead_days,
            tkdn_pct=cand.tkdn_pct,
            defect_rate_pct=cand.defect_rate_pct,
        )
        for cand, delta_pct, qty in picked
    ]

    return _finalize_plan(
        strategy="SPLIT_ORDER",
        lines=lines,
        batch_units=batch_units,
        selling_price_per_unit_idr=selling_price_per_unit_idr,
        other_local_batch_cost_idr=other_local_batch_cost_idr,
        shocked_margin_pct=shocked_margin_pct,
        conflict_notes=conflict_notes,
    )


def _finalize_plan(
    *,
    strategy: str,
    lines: list[AllocationLine],
    batch_units: int,
    selling_price_per_unit_idr: Decimal,
    other_local_batch_cost_idr: Decimal,
    shocked_margin_pct: Decimal,
    conflict_notes: list[str],
) -> SplitAllocationResult:
    total_qty = _q2(sum((l.allocated_qty for l in lines), Decimal("0")))
    total_mat_cost = _q2(sum((l.subtotal_idr for l in lines), Decimal("0")))
    blended = _q2(total_mat_cost / total_qty)
    max_days = max(l.lead_days for l in lines)

    proposed_cogs = _q2((other_local_batch_cost_idr + total_mat_cost) / Decimal(batch_units))
    proposed_margin = _q2(
        ((selling_price_per_unit_idr - proposed_cogs) / selling_price_per_unit_idr) * HUNDRED
    )
    recovered_pts = _q2(proposed_margin - shocked_margin_pct)

    return SplitAllocationResult(
        feasible=True,
        strategy=strategy,
        allocations=lines,
        total_allocated_qty=total_qty,
        total_material_cost_idr=total_mat_cost,
        blended_unit_price_idr=blended,
        max_delivery_days=max_days,
        proposed_cogs_per_unit_idr=proposed_cogs,
        proposed_margin_pct=proposed_margin,
        margin_recovered_pts=recovered_pts,
        conflict_notes=conflict_notes,
    )
