-- ==============================================================================
-- TukarPasok v2 — Authentic Synthetic Java Industrial Seed Dataset
-- 100% synthetic/fictional company & supplier records (Guidebook p. 13 Rule 9)
-- ==============================================================================

truncate table
  public.rfq_dispatches,
  public.agent_trace_steps,
  public.allocation_plans,
  public.procurement_runs,
  public.bom_items,
  public.boms,
  public.domestic_suppliers,
  public.fx_snapshots
restart identity cascade;

-- 1. FX Benchmark Snapshots
insert into public.fx_snapshots (pair, rate_idr, breach_threshold_idr, source)
values
  ('USD_IDR', 16200.00, 18350.00, 'BASELINE_BUDGET_REF'),
  ('USD_IDR', 18417.00, 18350.00, 'SYNTHETIC_JISDOR_SHOCK_SNAPSHOT');

-- 2. Three Authentic Synthetic Java Mid-Size Factory BOMs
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
    'Export-Grade Combed 30s Polo Shirt',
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
    'RTD Green Tea 350ml PET Bottle Run',
    'PACKAGED_FNB',
    50000,
    4200.00,
    16200.00,
    14.00,
    8
  );

-- 3. Multi-Level BOM Items (Imported Exposed Inputs + Local Components)
-- BOM 1: Garment (5,000 pcs -> 1,250 kg Combed Cotton 30s imported + local labor/trims)
insert into public.bom_items (
  bom_id, sku_code, material_name, material_category, origin_type,
  unit_of_measure, qty_per_batch, unit_cost_usd, unit_cost_idr,
  spec_metric_name, spec_target_value, spec_unit, import_lead_days
)
select
  id, 'IMP-COT-30S', 'Imported Combed Cotton 30s Jersey Fabric', 'COMBED_COTTON_30S', 'IMPORTED',
  'kg', 1250.00, 5.4000, null,
  'Fabric Weight', 180.00, 'GSM', 18
from public.boms where bom_code = 'BOM-GARMENT-01';

insert into public.bom_items (
  bom_id, sku_code, material_name, material_category, origin_type,
  unit_of_measure, qty_per_batch, unit_cost_usd, unit_cost_idr,
  spec_metric_name, spec_target_value, spec_unit, import_lead_days
)
select
  id, 'LOC-GAR-CMT', 'Local Sewing, Buttons, Rib Collar & Packaging', 'LOCAL_CMT_TRIMS', 'LOCAL',
  'pcs', 5000.00, null, 53200.00,
  'Stitch Quality', 12.00, 'SPI', 5
from public.boms where bom_code = 'BOM-GARMENT-01';

-- BOM 2: Footwear (3,000 pairs -> 900 sheets EVA Foam imported + local upper/assembly)
insert into public.bom_items (
  bom_id, sku_code, material_name, material_category, origin_type,
  unit_of_measure, qty_per_batch, unit_cost_usd, unit_cost_idr,
  spec_metric_name, spec_target_value, spec_unit, import_lead_days
)
select
  id, 'IMP-EVA-45C', 'Imported High-Rebound EVA Foam Sheet', 'EVA_FOAM_SHEET', 'IMPORTED',
  'sheet', 900.00, 9.8000, null,
  'Foam Hardness', 45.00, 'Shore-C', 16
from public.boms where bom_code = 'BOM-FOOTWEAR-02';

insert into public.bom_items (
  bom_id, sku_code, material_name, material_category, origin_type,
  unit_of_measure, qty_per_batch, unit_cost_usd, unit_cost_idr,
  spec_metric_name, spec_target_value, spec_unit, import_lead_days
)
select
  id, 'LOC-FTW-ASM', 'Local Mesh Upper, Adhesive, Outsole & Labor', 'LOCAL_FOOTWEAR_ASM', 'LOCAL',
  'pair', 3000.00, null, 88500.00,
  'Peel Strength', 3.50, 'N/mm', 5
from public.boms where bom_code = 'BOM-FOOTWEAR-02';

-- BOM 3: Packaged F&B (50,000 bottles -> 1,500 kg Food-Grade PET Resin imported + local tea/filling)
insert into public.bom_items (
  bom_id, sku_code, material_name, material_category, origin_type,
  unit_of_measure, qty_per_batch, unit_cost_usd, unit_cost_idr,
  spec_metric_name, spec_target_value, spec_unit, import_lead_days
)
select
  id, 'IMP-PET-080', 'Imported Food-Grade Bottle PET Resin (0.80 IV)', 'FOOD_GRADE_PET_RESIN', 'IMPORTED',
  'kg', 1500.00, 1.5500, null,
  'Intrinsic Viscosity', 0.80, 'IV', 14
from public.boms where bom_code = 'BOM-BEVERAGE-03';

insert into public.bom_items (
  bom_id, sku_code, material_name, material_category, origin_type,
  unit_of_measure, qty_per_batch, unit_cost_usd, unit_cost_idr,
  spec_metric_name, spec_target_value, spec_unit, import_lead_days
)
select
  id, 'LOC-FNB-FILL', 'Local Tea Extract, Caps, Labels & Bottling Line', 'LOCAL_FNB_FILL', 'LOCAL',
  'bottle', 50000.00, null, 2820.00,
  'Brix Standard', 8.50, 'Brix', 4
from public.boms where bom_code = 'BOM-BEVERAGE-03';

-- 4. Verified Domestic Indonesian Suppliers (10 Synthetic Java Mills)
-- Designed so BOM-GARMENT-01 (1,250 kg) triggers a realistic multi-vendor split order,
-- and rejecting PT Sinar Benang + max 2% GSM + <= 7 days cleanly re-solves to Kahatex + Cikarang!
insert into public.domestic_suppliers (
  supplier_code, supplier_name, region, material_category, material_label,
  unit_of_measure, unit_price_idr, moq_qty, max_capacity_qty, lead_days,
  spec_metric_name, spec_value, spec_unit, tkdn_pct, defect_rate_pct, sample_lead_days
)
values
  -- Category: COMBED_COTTON_30S (Target: 180 GSM, Need: 1,250 kg)
  (
    'SUP-JBR-01', 'PT Sinar Benang Nusantara (Synthetic)', 'Bandung, Jawa Barat',
    'COMBED_COTTON_30S', 'Combed 30s Reactive Knit', 'kg',
    92000.00, 300.00, 800.00, 6,
    'Fabric Weight', 178.00, 'GSM', 86.50, 1.90, 2
  ),
  (
    'SUP-JBR-02', 'PT Kahatex Prima Lokal (Synthetic)', 'Sumedang, Jawa Barat',
    'COMBED_COTTON_30S', 'Combed 30s Export Spec', 'kg',
    95500.00, 300.00, 900.00, 6,
    'Fabric Weight', 180.00, 'GSM', 91.20, 0.80, 2
  ),
  (
    'SUP-JTG-03', 'PT Solo Tekstil Mandiri (Synthetic)', 'Surakarta, Jawa Tengah',
    'COMBED_COTTON_30S', 'Combed 30s Standard Knit', 'kg',
    93500.00, 250.00, 1000.00, 8,
    'Fabric Weight', 176.00, 'GSM', 84.00, 1.40, 3
  ),
  (
    'SUP-JBR-04', 'PT Cikarang Knit Jaya (Synthetic)', 'Bekasi, Jawa Barat',
    'COMBED_COTTON_30S', 'Combed 30s Bio-Wash Spec', 'kg',
    97800.00, 200.00, 700.00, 5,
    'Fabric Weight', 181.00, 'GSM', 89.00, 0.60, 1
  ),

  -- Category: EVA_FOAM_SHEET (Target: 45 Shore-C, Need: 900 sheets)
  (
    'SUP-BTN-05', 'PT Banten Polimer Sentosa (Synthetic)', 'Tangerang, Banten',
    'EVA_FOAM_SHEET', 'EVA High-Rebound 45C Domestic', 'sheet',
    162000.00, 200.00, 550.00, 5,
    'Foam Hardness', 45.00, 'Shore-C', 82.00, 0.90, 2
  ),
  (
    'SUP-JBR-06', 'PT Karawang Busa Karya (Synthetic)', 'Karawang, Jawa Barat',
    'EVA_FOAM_SHEET', 'EVA Athletic Sheet 44C', 'sheet',
    166500.00, 200.00, 600.00, 6,
    'Foam Hardness', 44.50, 'Shore-C', 85.40, 0.70, 2
  ),
  (
    'SUP-JTM-07', 'PT Gresik Solusi Karet (Synthetic)', 'Gresik, Jawa Timur',
    'EVA_FOAM_SHEET', 'EVA Industrial Sheet 47C', 'sheet',
    158000.00, 250.00, 700.00, 8,
    'Foam Hardness', 47.00, 'Shore-C', 79.50, 1.60, 3
  ),

  -- Category: FOOD_GRADE_PET_RESIN (Target: 0.80 IV, Need: 1,500 kg)
  (
    'SUP-BTN-08', 'PT Cilegon Petro Resin (Synthetic)', 'Cilegon, Banten',
    'FOOD_GRADE_PET_RESIN', 'Bottle-Grade PET 0.80 IV', 'kg',
    26400.00, 400.00, 1000.00, 4,
    'Intrinsic Viscosity', 0.80, 'IV', 88.00, 0.50, 1
  ),
  (
    'SUP-JTM-09', 'PT Pasuruan Polimer Lokal (Synthetic)', 'Pasuruan, Jawa Timur',
    'FOOD_GRADE_PET_RESIN', 'Food-Grade PET 0.79 IV', 'kg',
    27100.00, 300.00, 900.00, 5,
    'Intrinsic Viscosity', 0.79, 'IV', 86.00, 0.70, 2
  ),
  (
    'SUP-JBR-10', 'PT Bekasi Kemas Resin (Synthetic)', 'Bekasi, Jawa Barat',
    'FOOD_GRADE_PET_RESIN', 'PET Resin Clear 0.81 IV', 'kg',
    27800.00, 300.00, 800.00, 4,
    'Intrinsic Viscosity', 0.81, 'IV', 90.20, 0.40, 1
  );
