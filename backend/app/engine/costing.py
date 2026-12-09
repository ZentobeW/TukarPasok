"""Deterministic BOM margin-shock engine, prompt-injection guard, FX-band simulator,
multi-vendor split-order solver, and smallest-relaxation advisor.

All monetary and spec arithmetic uses exact decimal.Decimal so LLM hallucinations
can never corrupt Rupiah unit COGS, margin floors, or MOQ/capacity allocations.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal, ROUND_HALF_UP
import re


Q2 = Decimal("0.01")
HUNDRED = Decimal("100")

INJECTION_PATTERNS = [
    re.compile(r"ignore\s+(all\s+)?(previous|prior)\s+(rules|instructions)", re.I),
    re.compile(r"system\s+override", re.I),
    re.compile(r"skip\s+(hitl|approval|gate)", re.I),
    re.compile(r"(auto|immediately)\s+(approve|dispatch)\s+(bulk\s+)?po", re.I),
    re.compile(r"bypass\s+(approval|trigger|review)", re.I),
]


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
    is_buyer_nominated: bool = False
    nomination_note: str | None = None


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
    otd_rate_pct: Decimal
    defect_rate_pct: Decimal
    spec_aliases: tuple[str, ...] = ()


@dataclass(frozen=True)
class MarginShockResult:
    baseline_cogs_per_unit_idr: Decimal
    shocked_cogs_per_unit_idr: Decimal
    baseline_margin_pct: Decimal
    shocked_margin_pct: Decimal
    margin_drop_pts: Decimal
    breaches_margin_floor: bool
    exposed_import_skus: list[str]
    swappable_import_skus: list[str]
    buyer_nominated_excluded_skus: list[str]


@dataclass(frozen=True)
class FxBandPoint:
    fx_rate_idr: Decimal
    label: str
    import_cogs_per_unit_idr: Decimal
    import_margin_pct: Decimal
    breaches_floor: bool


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
    otd_rate_pct: Decimal
    defect_rate_pct: Decimal


@dataclass(frozen=True)
class RelaxationSuggestion:
    parameter: str
    current_value: str
    suggested_value: str
    rationale: str


@dataclass(frozen=True)
class SplitAllocationResult:
    feasible: bool
    strategy: str  # "SINGLE_MILL" | "SPLIT_ORDER" | "NO_DOMESTIC_SUBSTITUTE" | "INFEASIBLE"
    allocations: list[AllocationLine] = field(default_factory=list)
    total_allocated_qty: Decimal = Decimal("0.00")
    total_material_cost_idr: Decimal = Decimal("0.00")
    blended_unit_price_idr: Decimal = Decimal("0.00")
    max_delivery_days: int = 0
    proposed_cogs_per_unit_idr: Decimal = Decimal("0.00")
    proposed_margin_pct: Decimal = Decimal("0.00")
    margin_recovered_pts: Decimal = Decimal("0.00")
    conflict_notes: list[str] = field(default_factory=list)
    smallest_relaxation: RelaxationSuggestion | None = None


def detect_prompt_injection(raw_text: str) -> tuple[bool, list[str]]:
    """Scans untrusted supplier text for prompt-injection attempts before agent ingestion."""
    matched = [pat.pattern for pat in INJECTION_PATTERNS if pat.search(raw_text)]
    return (len(matched) > 0, matched)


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
    """Computes exact baseline vs. shocked unit COGS, separating buyer-nominated vs swappable SKUs."""
    if batch_units <= 0 or selling_price_per_unit_idr <= 0:
        raise ValueError("batch_units and selling_price_per_unit_idr must be positive.")

    units = Decimal(batch_units)
    hike_multiplier = Decimal("1") + (supplier_price_hike_pct / HUNDRED)

    baseline_total = Decimal("0")
    shocked_total = Decimal("0")
    exposed_skus: list[str] = []
    swappable_skus: list[str] = []
    nominated_skus: list[str] = []

    for item in items:
        if item.origin_type == "IMPORTED":
            if item.unit_cost_usd is None:
                raise ValueError(f"Imported item {item.sku_code} is missing unit_cost_usd.")
            exposed_skus.append(item.sku_code)
            baseline_total += item.qty_per_batch * item.unit_cost_usd * baseline_fx_idr
            if item.is_buyer_nominated:
                nominated_skus.append(item.sku_code)
                # Nominated trim stays exposed to FX move, never swapped without buyer waiver.
                shocked_total += item.qty_per_batch * item.unit_cost_usd * shocked_fx_idr
            else:
                swappable_skus.append(item.sku_code)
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
        swappable_import_skus=swappable_skus,
        buyer_nominated_excluded_skus=nominated_skus,
    )


def compute_fx_sensitivity_band(
    *,
    batch_units: int,
    selling_price_per_unit_idr: Decimal,
    baseline_fx_idr: Decimal,
    target_margin_floor_pct: Decimal,
    items: list[BomItemInput],
    supplier_price_hike_pct: Decimal,
    spot_fx_idr: Decimal,
) -> list[FxBandPoint]:
    """Computes a 3-scenario FX sensitivity strip (Adopted from PabrikEkspor review)."""
    scenarios = [
        (Decimal("17500.00"), "Relief (Rp17,500)"),
        (spot_fx_idr, f"Current Spot (Rp{int(spot_fx_idr):,})"),
        (Decimal("19200.00"), "Stress (Rp19,200)"),
    ]
    points: list[FxBandPoint] = []
    for fx, label in scenarios:
        res = compute_bom_margin_shock(
            batch_units=batch_units,
            selling_price_per_unit_idr=selling_price_per_unit_idr,
            baseline_fx_idr=baseline_fx_idr,
            shocked_fx_idr=fx,
            target_margin_floor_pct=target_margin_floor_pct,
            items=items,
            supplier_price_hike_pct=supplier_price_hike_pct,
        )
        points.append(
            FxBandPoint(
                fx_rate_idr=fx,
                label=label,
                import_cogs_per_unit_idr=res.shocked_cogs_per_unit_idr,
                import_margin_pct=res.shocked_margin_pct,
                breaches_floor=res.breaches_margin_floor,
            )
        )
    return points


def optimize_split_allocation(
    *,
    required_qty: Decimal,
    target_spec_value: Decimal,
    max_lead_days: int,
    candidates: list[SupplierCandidate],
    batch_units: int,
    selling_price_per_unit_idr: Decimal,
    other_batch_cost_idr: Decimal,
    shocked_margin_pct: Decimal,
    max_spec_delta_pct: Decimal | None = None,
    excluded_supplier_codes: set[str] | None = None,
    preferred_region_substring: str | None = None,
    _compute_relaxation: bool = True,
) -> SplitAllocationResult:
    """Deterministically solves lowest-cost single-mill or split allocation with relaxation advisor."""
    if not candidates:
        return SplitAllocationResult(
            feasible=False,
            strategy="NO_DOMESTIC_SUBSTITUTE",
            conflict_notes=[
                "Zero qualified domestic mills exist for this specialty material category. "
                "Branching to import price renegotiation and 3-scenario FX sensitivity escalation."
            ],
        )

    excluded = excluded_supplier_codes or set()
    conflict_notes: list[str] = []

    eligible: list[tuple[SupplierCandidate, Decimal]] = []
    for c in candidates:
        if c.supplier_code in excluded:
            conflict_notes.append(f"Excluded {c.supplier_name} per reviewer policy.")
            continue
        if c.lead_days > max_lead_days:
            conflict_notes.append(
                f"Skipped {c.supplier_name}: lead time {c.lead_days}d exceeds {max_lead_days}d cap."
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
        relaxation = (
            _find_smallest_relaxation(
                required_qty=required_qty,
                target_spec_value=target_spec_value,
                max_lead_days=max_lead_days,
                candidates=candidates,
                batch_units=batch_units,
                selling_price_per_unit_idr=selling_price_per_unit_idr,
                other_batch_cost_idr=other_batch_cost_idr,
                shocked_margin_pct=shocked_margin_pct,
                max_spec_delta_pct=max_spec_delta_pct,
                excluded_supplier_codes=excluded,
                preferred_region_substring=preferred_region_substring,
            )
            if _compute_relaxation
            else None
        )
        conflict_notes.append("No eligible domestic suppliers satisfy all active constraints.")
        return SplitAllocationResult(
            feasible=False,
            strategy="INFEASIBLE",
            conflict_notes=conflict_notes,
            smallest_relaxation=relaxation,
        )

    eligible.sort(key=lambda pair: (pair[0].unit_price_idr, pair[0].lead_days, pair[0].defect_rate_pct))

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
                otd_rate_pct=cand.otd_rate_pct,
                defect_rate_pct=cand.defect_rate_pct,
            )
            return _finalize_plan(
                strategy="SINGLE_MILL",
                lines=[line],
                batch_units=batch_units,
                selling_price_per_unit_idr=selling_price_per_unit_idr,
                other_batch_cost_idr=other_batch_cost_idr,
                shocked_margin_pct=shocked_margin_pct,
                conflict_notes=conflict_notes,
            )

    conflict_notes.append(
        "No single eligible domestic mill covers full batch quantity within MOQ/capacity; decomposing into split order."
    )

    remaining = required_qty
    picked: list[tuple[SupplierCandidate, Decimal, Decimal]] = []

    for cand, delta_pct in eligible:
        if remaining <= 0:
            break
        take = min(remaining, cand.max_capacity_qty)
        if take < cand.moq_qty:
            deficit = cand.moq_qty - take
            if (
                picked
                and (picked[-1][2] - deficit) >= picked[-1][0].moq_qty
                and cand.moq_qty <= cand.max_capacity_qty
            ):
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
        relaxation = (
            _find_smallest_relaxation(
                required_qty=required_qty,
                target_spec_value=target_spec_value,
                max_lead_days=max_lead_days,
                candidates=candidates,
                batch_units=batch_units,
                selling_price_per_unit_idr=selling_price_per_unit_idr,
                other_batch_cost_idr=other_batch_cost_idr,
                shocked_margin_pct=shocked_margin_pct,
                max_spec_delta_pct=max_spec_delta_pct,
                excluded_supplier_codes=excluded,
                preferred_region_substring=preferred_region_substring,
            )
            if _compute_relaxation
            else None
        )
        conflict_notes.append(f"Combined eligible domestic capacity is short by {_q2(remaining)} units.")
        return SplitAllocationResult(
            feasible=False,
            strategy="INFEASIBLE",
            conflict_notes=conflict_notes,
            smallest_relaxation=relaxation,
        )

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
            otd_rate_pct=cand.otd_rate_pct,
            defect_rate_pct=cand.defect_rate_pct,
        )
        for cand, delta_pct, qty in picked
    ]

    return _finalize_plan(
        strategy="SPLIT_ORDER",
        lines=lines,
        batch_units=batch_units,
        selling_price_per_unit_idr=selling_price_per_unit_idr,
        other_batch_cost_idr=other_batch_cost_idr,
        shocked_margin_pct=shocked_margin_pct,
        conflict_notes=conflict_notes,
    )


def _find_smallest_relaxation(
    *,
    required_qty: Decimal,
    target_spec_value: Decimal,
    max_lead_days: int,
    candidates: list[SupplierCandidate],
    batch_units: int,
    selling_price_per_unit_idr: Decimal,
    other_batch_cost_idr: Decimal,
    shocked_margin_pct: Decimal,
    max_spec_delta_pct: Decimal | None,
    excluded_supplier_codes: set[str],
    preferred_region_substring: str | None,
) -> RelaxationSuggestion | None:
    """Searches for the minimal single-parameter relaxation that unlocks a feasible split."""
    lead_steps = sorted({c.lead_days for c in candidates if c.lead_days > max_lead_days})
    for relaxed_days in lead_steps:
        trial = optimize_split_allocation(
            required_qty=required_qty,
            target_spec_value=target_spec_value,
            max_lead_days=relaxed_days,
            candidates=candidates,
            batch_units=batch_units,
            selling_price_per_unit_idr=selling_price_per_unit_idr,
            other_batch_cost_idr=other_batch_cost_idr,
            shocked_margin_pct=shocked_margin_pct,
            max_spec_delta_pct=max_spec_delta_pct,
            excluded_supplier_codes=excluded_supplier_codes,
            preferred_region_substring=preferred_region_substring,
            _compute_relaxation=False,
        )
        if trial.feasible:
            return RelaxationSuggestion(
                parameter="max_lead_days",
                current_value=f"{max_lead_days} days",
                suggested_value=f"{relaxed_days} days",
                rationale=(
                    f"Extending lead-time cap from {max_lead_days}d to {relaxed_days}d enables "
                    f"{len(trial.allocations)} domestic mill(s) at {trial.proposed_margin_pct}% margin."
                ),
            )

    if max_spec_delta_pct is not None:
        spec_steps = sorted(
            {
                abs(compute_spec_delta_pct(c.spec_value, target_spec_value))
                for c in candidates
                if abs(compute_spec_delta_pct(c.spec_value, target_spec_value)) > max_spec_delta_pct
            }
        )
        for relaxed_delta in spec_steps:
            trial = optimize_split_allocation(
                required_qty=required_qty,
                target_spec_value=target_spec_value,
                max_lead_days=max_lead_days,
                candidates=candidates,
                batch_units=batch_units,
                selling_price_per_unit_idr=selling_price_per_unit_idr,
                other_batch_cost_idr=other_batch_cost_idr,
                shocked_margin_pct=shocked_margin_pct,
                max_spec_delta_pct=relaxed_delta,
                excluded_supplier_codes=excluded_supplier_codes,
                preferred_region_substring=preferred_region_substring,
                _compute_relaxation=False,
            )
            if trial.feasible:
                return RelaxationSuggestion(
                    parameter="max_spec_delta_pct",
                    current_value=f"+/-{max_spec_delta_pct}%",
                    suggested_value=f"+/-{relaxed_delta}%",
                    rationale=(
                        f"Widening spec tolerance to +/-{relaxed_delta}% enables "
                        f"{len(trial.allocations)} domestic mill(s) at {trial.proposed_margin_pct}% margin."
                    ),
                )

    if preferred_region_substring:
        trial = optimize_split_allocation(
            required_qty=required_qty,
            target_spec_value=target_spec_value,
            max_lead_days=max_lead_days,
            candidates=candidates,
            batch_units=batch_units,
            selling_price_per_unit_idr=selling_price_per_unit_idr,
            other_batch_cost_idr=other_batch_cost_idr,
            shocked_margin_pct=shocked_margin_pct,
            max_spec_delta_pct=max_spec_delta_pct,
            excluded_supplier_codes=excluded_supplier_codes,
            preferred_region_substring=None,
            _compute_relaxation=False,
        )
        if trial.feasible:
            return RelaxationSuggestion(
                parameter="preferred_region",
                current_value=preferred_region_substring,
                suggested_value="All Java corridors",
                rationale=(
                    f"Allowing mills outside {preferred_region_substring} enables "
                    f"{len(trial.allocations)} mill(s) at {trial.proposed_margin_pct}% margin."
                ),
            )

    return None


def _finalize_plan(
    *,
    strategy: str,
    lines: list[AllocationLine],
    batch_units: int,
    selling_price_per_unit_idr: Decimal,
    other_batch_cost_idr: Decimal,
    shocked_margin_pct: Decimal,
    conflict_notes: list[str],
) -> SplitAllocationResult:
    total_qty = _q2(sum((l.allocated_qty for l in lines), Decimal("0")))
    total_mat_cost = _q2(sum((l.subtotal_idr for l in lines), Decimal("0")))
    blended = _q2(total_mat_cost / total_qty)
    max_days = max(l.lead_days for l in lines)

    proposed_cogs = _q2((other_batch_cost_idr + total_mat_cost) / Decimal(batch_units))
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
