-- ==============================================================================
-- TukarPasok v2.1 — Synthetic Java Industrial Seed Dataset
-- 100% synthetic/fictional company & mill records (Guidebook Section 07 Rule 9)
-- Includes:
--   * BOM-GARMENT-01: Factory-controlled Combed 30s + Buyer-nominated YKK zipper
--   * BOM-FOOTWEAR-02: Factory-controlled EVA foam (used for Prompt Injection defense test)
--   * BOM-BEVERAGE-03: Specialty EVOH Barrier Resin (zero domestic substitutes -> adaptive fallback!)
-- ==============================================================================

truncate table
  public.rfq_dispatches,
  public.agent_trace_steps,
  public.allocation_plans,
  public.procurement_runs,
  public.approver_policies,
  public.bom_items,
  public.boms,
  public.domestic_suppliers,
  public.fx_snapshots
restart identity cascade;

insert into public.fx_snapshots (pair, rate_idr, breach_threshold_idr, source)
values
  ('USD_IDR', 16200.00, 18350.00, 'SYNTHETIC_BASELINE_BUDGET'),
  ('USD_IDR', 18417.00, 18350.00, 'SYNTHETIC_DEMO_FX_SNAPSHOT');

insert into public.boms (
  bom_code, factory_name, factory_region, product_name, vertical,
  batch_units, selling_price_per_unit_idr, baseline_fx_idr,
  target_margin_floor_pct, ship_deadline_days
)
values
  (
    'BOM-GARMENT-01',
    'PT Bandung Apparel Sejahtera (Synthetic)',
    'Bandung, Jawa Barat',
    'Domestic-Brand Combed 30s Polo Batch',
    'GARMENT',
    5000,
    92000.00,
    16200.00,
    15.00,
    10
  ),
  (
    'BOM-FOOTWEAR-02',
    'PT Tangerang Footwear Industri (Synthetic)',
    'Tangerang, Banten',
    'Lightweight Runner EVA Midsole Batch',
    'FOOTWEAR',
    3000,
    165000.00,
    16200.00,
    16.00,
    9
  ),
  (
    'BOM-BEVERAGE-03',
    'PT Sidoarjo Kemasan Nusantara (Synthetic)',
    'Sidoarjo, Jawa Timur',
    'Multi-Layer EVOH Barrier Pouch Run',
    'PACKAGED_FNB',
    50000,
    4200.00,
    16200.00,
    14.00,
    8
  );

-- BOM 1: Factory-controlled cotton fabric + Buyer-nominated zipper (must NOT be swapped) + local sewing
insert into public.bom_items (
  bom_id, sku_code, material_name, material_category, origin_type,
  is_buyer_nominated, nomination_note,
  unit_of_measure, qty_per_batch, unit_cost_usd, unit_cost_idr,
  spec_metric_name, spec_target_value, spec_unit, import_lead_days
)
select
  id, 'IMP-COT-30S', 'Imported Combed Cotton 30s Jersey Fabric (CM 30/1)', 'COMBED_COTTON_30S', 'IMPORTED',
  false, null,
  'kg', 1250.00, 5.4000, null,
  'Fabric Weight', 180.00, 'GSM', 18
from public.boms where bom_code = 'BOM-GARMENT-01';

insert into public.bom_items (
  bom_id, sku_code, material_name, material_category, origin_type,
  is_buyer_nominated, nomination_note,
  unit_of_measure, qty_per_batch, unit_cost_usd, unit_cost_idr,
  spec_metric_name, spec_target_value, spec_unit, import_lead_days
)
select
  id, 'NOM-ZIP-03', 'Buyer-Nominated Placket Trim & Branded Labels', 'BRANDED_TRIM_NOMINATED', 'IMPORTED',
  true, 'Buyer-nominated trim. Substitution prohibited without formal brand waiver.',
  'pcs', 5000.00, 0.2500, null,
  'Tensile Grade', 45.00, 'N', 14
from public.boms where bom_code = 'BOM-GARMENT-01';

insert into public.bom_items (
  bom_id, sku_code, material_name, material_category, origin_type,
  is_buyer_nominated, nomination_note,
  unit_of_measure, qty_per_batch, unit_cost_usd, unit_cost_idr,
  spec_metric_name, spec_target_value, spec_unit, import_lead_days
)
select
  id, 'LOC-GAR-CMT', 'Local Sewing, Rib Collar & Carton Packaging', 'LOCAL_CMT_TRIMS', 'LOCAL',
  false, null,
  'pcs', 5000.00, null, 49150.00,
  'Stitch Quality', 12.00, 'SPI', 5
from public.boms where bom_code = 'BOM-GARMENT-01';

-- BOM 2: Footwear EVA Foam
insert into public.bom_items (
  bom_id, sku_code, material_name, material_category, origin_type,
  is_buyer_nominated, nomination_note,
  unit_of_measure, qty_per_batch, unit_cost_usd, unit_cost_idr,
  spec_metric_name, spec_target_value, spec_unit, import_lead_days
)
select
  id, 'IMP-EVA-45C', 'Imported High-Rebound EVA Foam Sheet', 'EVA_FOAM_SHEET', 'IMPORTED',
  false, null,
  'sheet', 900.00, 9.8000, null,
  'Foam Hardness', 45.00, 'Shore-C', 16
from public.boms where bom_code = 'BOM-FOOTWEAR-02';

insert into public.bom_items (
  bom_id, sku_code, material_name, material_category, origin_type,
  is_buyer_nominated, nomination_note,
  unit_of_measure, qty_per_batch, unit_cost_usd, unit_cost_idr,
  spec_metric_name, spec_target_value, spec_unit, import_lead_days
)
select
  id, 'LOC-FTW-ASM', 'Local Mesh Upper, Adhesive, Outsole & Labor', 'LOCAL_FOOTWEAR_ASM', 'LOCAL',
  false, null,
  'pair', 3000.00, null, 88500.00,
  'Peel Strength', 3.50, 'N/mm', 5
from public.boms where bom_code = 'BOM-FOOTWEAR-02';

-- BOM 3: Specialty EVOH Barrier Resin (deliberately ZERO domestic mills seeded to prove adaptive fallback)
insert into public.bom_items (
  bom_id, sku_code, material_name, material_category, origin_type,
  is_buyer_nominated, nomination_note,
  unit_of_measure, qty_per_batch, unit_cost_usd, unit_cost_idr,
  spec_metric_name, spec_target_value, spec_unit, import_lead_days
)
select
  id, 'IMP-EVOH-32', 'Imported Specialty EVOH 32mol% Oxygen-Barrier Resin', 'SPECIALTY_EVOH_RESIN', 'IMPORTED',
  false, null,
  'kg', 1500.00, 1.5500, null,
  'Ethylene Content', 32.00, 'mol%', 21
from public.boms where bom_code = 'BOM-BEVERAGE-03';

insert into public.bom_items (
  bom_id, sku_code, material_name, material_category, origin_type,
  is_buyer_nominated, nomination_note,
  unit_of_measure, qty_per_batch, unit_cost_usd, unit_cost_idr,
  spec_metric_name, spec_target_value, spec_unit, import_lead_days
)
select
  id, 'LOC-FNB-FILL', 'Local Film Lamination, Tea Extract & Filling Line', 'LOCAL_FNB_FILL', 'LOCAL',
  false, null,
  'pouch', 50000.00, null, 2820.00,
  'Seal Strength', 38.00, 'N/15mm', 4
from public.boms where bom_code = 'BOM-BEVERAGE-03';

-- Domestic Mill Catalog (Synthetic Demo Data)
-- Note: SPECIALTY_EVOH_RESIN intentionally has 0 domestic rows so the agent branches into renegotiation/FX-band escalation.
insert into public.domestic_suppliers (
  supplier_code, supplier_name, region, material_category, material_label, spec_aliases,
  unit_of_measure, unit_price_idr, moq_qty, max_capacity_qty, lead_days,
  spec_metric_name, spec_value, spec_unit, otd_rate_pct, defect_rate_pct, has_tkdn_cert, sample_lead_days
)
values
  (
    'SUP-JBR-01', 'PT Sinar Benang Nusantara (Synthetic)', 'Bandung, Jawa Barat',
    'COMBED_COTTON_30S', 'CM 30/1 Reactive Knit', array['Combed 30s', 'CM 30/1', 'Ne 30 Cotton'],
    'kg', 92000.00, 300.00, 800.00, 6,
    'Fabric Weight', 178.00, 'GSM', 93.50, 1.90, true, 2
  ),
  (
    'SUP-JBR-02', 'PT Kahatex Prima Lokal (Synthetic)', 'Sumedang, Jawa Barat',
    'COMBED_COTTON_30S', 'Ne 30/1 Combed Export Spec', array['Combed 30s', 'CM 30/1', 'Ne 30/1'],
    'kg', 95500.00, 300.00, 900.00, 6,
    'Fabric Weight', 180.00, 'GSM', 97.40, 0.80, true, 2
  ),
  (
    'SUP-JTG-03', 'PT Solo Tekstil Mandiri (Synthetic)', 'Surakarta, Jawa Tengah',
    'COMBED_COTTON_30S', 'Carded-Combed 30s Standard Knit', array['Combed 30s', 'Cotton 30s'],
    'kg', 93500.00, 250.00, 1000.00, 8,
    'Fabric Weight', 176.00, 'GSM', 94.00, 1.40, false, 3
  ),
  (
    'SUP-JBR-04', 'PT Cikarang Knit Jaya (Synthetic)', 'Bekasi, Jawa Barat',
    'COMBED_COTTON_30S', 'CM 30/1 Bio-Wash Jersey', array['Combed 30s', 'CM 30/1', 'Bio-Wash 30s'],
    'kg', 97800.00, 200.00, 700.00, 5,
    'Fabric Weight', 181.00, 'GSM', 98.20, 0.60, true, 1
  ),
  (
    'SUP-BTN-05', 'PT Banten Polimer Sentosa (Synthetic)', 'Tangerang, Banten',
    'EVA_FOAM_SHEET', 'EVA High-Rebound 45C Domestic', array['EVA 45C', 'High-Rebound EVA'],
    'sheet', 162000.00, 200.00, 550.00, 5,
    'Foam Hardness', 45.00, 'Shore-C', 96.00, 0.90, false, 2
  ),
  (
    'SUP-JBR-06', 'PT Karawang Busa Karya (Synthetic)', 'Karawang, Jawa Barat',
    'EVA_FOAM_SHEET', 'EVA Athletic Sheet 44.5C', array['EVA 45C', 'EVA 44.5C'],
    'sheet', 166500.00, 200.00, 600.00, 6,
    'Foam Hardness', 44.50, 'Shore-C', 97.10, 0.70, true, 2
  ),
  (
    'SUP-JTM-07', 'PT Gresik Solusi Karet (Synthetic)', 'Gresik, Jawa Timur',
    'EVA_FOAM_SHEET', 'EVA Industrial Sheet 47C', array['EVA 47C', 'EVA Sheet'],
    'sheet', 158000.00, 250.00, 700.00, 8,
    'Foam Hardness', 47.00, 'Shore-C', 92.50, 1.60, false, 3
  );
