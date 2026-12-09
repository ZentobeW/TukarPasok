"""Unit tests for deterministic Decimal BOM margin shock & split-order solver."""

from decimal import Decimal

from app.engine.costing import (
    BomItemInput,
    SupplierCandidate,
    compute_bom_margin_shock,
    optimize_split_allocation,
)


GARMENT_BOM_ITEMS = [
    BomItemInput(
        sku_code="IMP-COT-30S",
        material_category="COMBED_COTTON_30S",
        origin_type="IMPORTED",
        qty_per_batch=Decimal("1250.00"),
        unit_cost_usd=Decimal("5.4000"),
        spec_target_value=Decimal("180.00"),
    ),
    BomItemInput(
        sku_code="LOC-GAR-CMT",
        material_category="LOCAL_CMT_TRIMS",
        origin_type="LOCAL",
        qty_per_batch=Decimal("5000.00"),
        unit_cost_idr=Decimal("53200.00"),
        spec_target_value=Decimal("12.00"),
    ),
]

GARMENT_DOMESTIC_MILLS = [
    SupplierCandidate(
        supplier_code="SUP-JBR-01",
        supplier_name="PT Sinar Benang Nusantara (Synthetic)",
        region="Bandung, Jawa Barat",
        unit_price_idr=Decimal("92000.00"),
        moq_qty=Decimal("300.00"),
        max_capacity_qty=Decimal("800.00"),
        lead_days=6,
        spec_value=Decimal("178.00"),
        tkdn_pct=Decimal("86.50"),
        defect_rate_pct=Decimal("1.90"),
    ),
    SupplierCandidate(
        supplier_code="SUP-JBR-02",
        supplier_name="PT Kahatex Prima Lokal (Synthetic)",
        region="Sumedang, Jawa Barat",
        unit_price_idr=Decimal("95500.00"),
        moq_qty=Decimal("300.00"),
        max_capacity_qty=Decimal("900.00"),
        lead_days=6,
        spec_value=Decimal("180.00"),
        tkdn_pct=Decimal("91.20"),
        defect_rate_pct=Decimal("0.80"),
    ),
    SupplierCandidate(
        supplier_code="SUP-JTG-03",
        supplier_name="PT Solo Tekstil Mandiri (Synthetic)",
        region="Surakarta, Jawa Tengah",
        unit_price_idr=Decimal("93500.00"),
        moq_qty=Decimal("250.00"),
        max_capacity_qty=Decimal("1000.00"),
        lead_days=8,
        spec_value=Decimal("176.00"),
        tkdn_pct=Decimal("84.00"),
        defect_rate_pct=Decimal("1.40"),
    ),
    SupplierCandidate(
        supplier_code="SUP-JBR-04",
        supplier_name="PT Cikarang Knit Jaya (Synthetic)",
        region="Bekasi, Jawa Barat",
        unit_price_idr=Decimal("97800.00"),
        moq_qty=Decimal("200.00"),
        max_capacity_qty=Decimal("700.00"),
        lead_days=5,
        spec_value=Decimal("181.00"),
        tkdn_pct=Decimal("89.00"),
        defect_rate_pct=Decimal("0.60"),
    ),
]


def test_bom_garment_fx_and_supplier_hike_shock() -> None:
    result = compute_bom_margin_shock(
        batch_units=5000,
        selling_price_per_unit_idr=Decimal("92000.00"),
        baseline_fx_idr=Decimal("16200.00"),
        shocked_fx_idr=Decimal("18417.00"),
        target_margin_floor_pct=Decimal("15.00"),
        items=GARMENT_BOM_ITEMS,
        supplier_price_hike_pct=Decimal("14.00"),
    )

    assert result.baseline_cogs_per_unit_idr == Decimal("75070.00")
    assert result.baseline_margin_pct == Decimal("18.40")
    assert result.shocked_cogs_per_unit_idr == Decimal("81543.76")
    assert result.shocked_margin_pct == Decimal("11.37")
    assert result.margin_drop_pts == Decimal("-7.03")
    assert result.breaches_margin_floor is True
    assert result.exposed_import_skus == ["IMP-COT-30S"]


def test_initial_split_order_allocation_recovers_margin() -> None:
    plan = optimize_split_allocation(
        required_qty=Decimal("1250.00"),
        target_spec_value=Decimal("180.00"),
        max_lead_days=10,
        candidates=GARMENT_DOMESTIC_MILLS,
        batch_units=5000,
        selling_price_per_unit_idr=Decimal("92000.00"),
        other_local_batch_cost_idr=Decimal("266000000.00"),
        shocked_margin_pct=Decimal("11.37"),
    )

    assert plan.feasible is True
    assert plan.strategy == "SPLIT_ORDER"
    assert plan.total_allocated_qty == Decimal("1250.00")
    assert [(a.supplier_code, a.allocated_qty) for a in plan.allocations] == [
        ("SUP-JBR-01", Decimal("800.00")),
        ("SUP-JTG-03", Decimal("450.00")),
    ]
    assert plan.proposed_cogs_per_unit_idr == Decimal("76335.00")
    assert plan.proposed_margin_pct == Decimal("17.03")
    assert plan.margin_recovered_pts == Decimal("5.66")


def test_hitl_rejection_constraint_triggers_adaptive_replan() -> None:
    """Simulates human HITL rejection:
    'Tolak PT Sinar Benang Nusantara, max selisih GSM 2%, kirim max 7 hari'
    """
    plan = optimize_split_allocation(
        required_qty=Decimal("1250.00"),
        target_spec_value=Decimal("180.00"),
        max_lead_days=7,
        candidates=GARMENT_DOMESTIC_MILLS,
        batch_units=5000,
        selling_price_per_unit_idr=Decimal("92000.00"),
        other_local_batch_cost_idr=Decimal("266000000.00"),
        shocked_margin_pct=Decimal("11.37"),
        max_spec_delta_pct=Decimal("2.00"),
        excluded_supplier_codes={"SUP-JBR-01"},
        preferred_region_substring="Jawa Barat",
    )

    assert plan.feasible is True
    assert plan.strategy == "SPLIT_ORDER"
    assert [(a.supplier_code, a.allocated_qty) for a in plan.allocations] == [
        ("SUP-JBR-02", Decimal("900.00")),
        ("SUP-JBR-04", Decimal("350.00")),
    ]
    assert plan.max_delivery_days == 6
    assert plan.proposed_cogs_per_unit_idr == Decimal("77236.00")
    assert plan.proposed_margin_pct == Decimal("16.05")
    assert plan.margin_recovered_pts == Decimal("4.68")


def test_infeasible_constraints_return_graceful_explanation() -> None:
    plan = optimize_split_allocation(
        required_qty=Decimal("1250.00"),
        target_spec_value=Decimal("180.00"),
        max_lead_days=3,
        candidates=GARMENT_DOMESTIC_MILLS,
        batch_units=5000,
        selling_price_per_unit_idr=Decimal("92000.00"),
        other_local_batch_cost_idr=Decimal("266000000.00"),
        shocked_margin_pct=Decimal("11.37"),
    )

    assert plan.feasible is False
    assert plan.strategy == "INFEASIBLE"
    assert len(plan.conflict_notes) >= 4
