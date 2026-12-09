export type VerticalType = "GARMENT" | "FOOTWEAR" | "PACKAGED_FNB";

export interface BomLineItem {
  skuCode: string;
  materialName: string;
  materialCategory: string;
  originType: "IMPORTED" | "LOCAL";
  unitOfMeasure: string;
  qtyPerBatch: number;
  unitCostUsd: number | null;
  unitCostIdr: number | null;
  specMetricName: string;
  specTargetValue: number;
  specUnit: string;
  importLeadDays: number;
}

export interface FactoryBom {
  bomCode: string;
  factoryName: string;
  factoryRegion: string;
  productName: string;
  vertical: VerticalType;
  batchUnits: number;
  unitLabel: string;
  sellingPricePerUnitIdr: number;
  baselineFxIdr: number;
  targetMarginFloorPct: number;
  shipDeadlineDays: number;
  defaultShockNotice: string;
  defaultConstraintPreset: string;
  items: BomLineItem[];
}

export interface DomesticSupplier {
  supplierCode: string;
  supplierName: string;
  region: string;
  materialCategory: string;
  materialLabel: string;
  unitOfMeasure: string;
  unitPriceIdr: number;
  moqQty: number;
  maxCapacityQty: number;
  leadDays: number;
  specMetricName: string;
  specValue: number;
  specUnit: string;
  tkdnPct: number;
  defectRatePct: number;
  sampleLeadDays: number;
}

export const FX_BENCHMARK = {
  pair: "USD / IDR",
  rateIdr: 18417,
  baselineIdr: 16200,
  breachThresholdIdr: 18350,
  sourceLabel: "Synthetic JISDOR Benchmark Snapshot",
};

export const SYNTHETIC_BOMS: FactoryBom[] = [
  {
    bomCode: "BOM-GARMENT-01",
    factoryName: "PT Bandung Apparel Sejahtera (Synthetic)",
    factoryRegion: "Bandung, Jawa Barat",
    productName: "Export-Grade Combed 30s Polo Shirt",
    vertical: "GARMENT",
    batchUnits: 5000,
    unitLabel: "pcs",
    sellingPricePerUnitIdr: 92000,
    baselineFxIdr: 16200,
    targetMarginFloorPct: 15.0,
    shipDeadlineDays: 10,
    defaultShockNotice:
      "Pak, benang combed 30s impor naik 14% mulai Senin karena kurs USD/IDR 18.417, kapal dari pelabuhan asal telat 12 hari. Mohon konfirmasi hari ini.",
    defaultConstraintPreset:
      "Tolak PT Sinar Benang Nusantara, max selisih GSM 2%, kirim max 7 hari, utamakan Jawa Barat",
    items: [
      {
        skuCode: "IMP-COT-30S",
        materialName: "Imported Combed Cotton 30s Jersey Fabric",
        materialCategory: "COMBED_COTTON_30S",
        originType: "IMPORTED",
        unitOfMeasure: "kg",
        qtyPerBatch: 1250,
        unitCostUsd: 5.4,
        unitCostIdr: null,
        specMetricName: "Fabric Weight",
        specTargetValue: 180,
        specUnit: "GSM",
        importLeadDays: 18,
      },
      {
        skuCode: "LOC-GAR-CMT",
        materialName: "Local Sewing, Buttons, Rib Collar & Packaging",
        materialCategory: "LOCAL_CMT_TRIMS",
        originType: "LOCAL",
        unitOfMeasure: "pcs",
        qtyPerBatch: 5000,
        unitCostUsd: null,
        unitCostIdr: 53200,
        specMetricName: "Stitch Quality",
        specTargetValue: 12,
        specUnit: "SPI",
        importLeadDays: 5,
      },
    ],
  },
  {
    bomCode: "BOM-FOOTWEAR-02",
    factoryName: "PT Tangerang Footwear Industri (Synthetic)",
    factoryRegion: "Tangerang, Banten",
    productName: "Lightweight Runner EVA Midsole Batch",
    vertical: "FOOTWEAR",
    batchUnits: 3000,
    unitLabel: "pairs",
    sellingPricePerUnitIdr: 165000,
    baselineFxIdr: 16200,
    targetMarginFloorPct: 16.0,
    shipDeadlineDays: 9,
    defaultShockNotice:
      "Update harga EVA foam sheet impor: naik 11% mengikuti kurs 18.417, estimasi barang masuk mundur 9 hari di Tanjung Priok.",
    defaultConstraintPreset:
      "Tolak PT Gresik Solusi Karet, max selisih 2%, kirim max 6 hari",
    items: [
      {
        skuCode: "IMP-EVA-45C",
        materialName: "Imported High-Rebound EVA Foam Sheet",
        materialCategory: "EVA_FOAM_SHEET",
        originType: "IMPORTED",
        unitOfMeasure: "sheet",
        qtyPerBatch: 900,
        unitCostUsd: 9.8,
        unitCostIdr: null,
        specMetricName: "Foam Hardness",
        specTargetValue: 45,
        specUnit: "Shore-C",
        importLeadDays: 16,
      },
      {
        skuCode: "LOC-FTW-ASM",
        materialName: "Local Mesh Upper, Adhesive, Outsole & Labor",
        materialCategory: "LOCAL_FOOTWEAR_ASM",
        originType: "LOCAL",
        unitOfMeasure: "pair",
        qtyPerBatch: 3000,
        unitCostUsd: null,
        unitCostIdr: 88500,
        specMetricName: "Peel Strength",
        specTargetValue: 3.5,
        specUnit: "N/mm",
        importLeadDays: 5,
      },
    ],
  },
  {
    bomCode: "BOM-BEVERAGE-03",
    factoryName: "PT Sidoarjo Kemasan Nusantara (Synthetic)",
    factoryRegion: "Sidoarjo, Jawa Timur",
    productName: "RTD Green Tea 350ml PET Bottle Run",
    vertical: "PACKAGED_FNB",
    batchUnits: 50000,
    unitLabel: "bottles",
    sellingPricePerUnitIdr: 4200,
    baselineFxIdr: 16200,
    targetMarginFloorPct: 14.0,
    shipDeadlineDays: 8,
    defaultShockNotice:
      "Notifikasi vendor resin PET 0.80 IV impor: penyesuaian harga +16% dengan kurs 18.417 dan keterlambatan kontainer 10 hari.",
    defaultConstraintPreset:
      "Tolak PT Cilegon Petro Resin, kirim max 5 hari",
    items: [
      {
        skuCode: "IMP-PET-080",
        materialName: "Imported Food-Grade Bottle PET Resin (0.80 IV)",
        materialCategory: "FOOD_GRADE_PET_RESIN",
        originType: "IMPORTED",
        unitOfMeasure: "kg",
        qtyPerBatch: 1500,
        unitCostUsd: 1.55,
        unitCostIdr: null,
        specMetricName: "Intrinsic Viscosity",
        specTargetValue: 0.8,
        specUnit: "IV",
        importLeadDays: 14,
      },
      {
        skuCode: "LOC-FNB-FILL",
        materialName: "Local Tea Extract, Caps, Labels & Bottling Line",
        materialCategory: "LOCAL_FNB_FILL",
        originType: "LOCAL",
        unitOfMeasure: "bottle",
        qtyPerBatch: 50000,
        unitCostUsd: null,
        unitCostIdr: 2820,
        specMetricName: "Brix Standard",
        specTargetValue: 8.5,
        specUnit: "Brix",
        importLeadDays: 4,
      },
    ],
  },
];

export const SYNTHETIC_SUPPLIERS: DomesticSupplier[] = [
  {
    supplierCode: "SUP-JBR-01",
    supplierName: "PT Sinar Benang Nusantara (Synthetic)",
    region: "Bandung, Jawa Barat",
    materialCategory: "COMBED_COTTON_30S",
    materialLabel: "Combed 30s Reactive Knit",
    unitOfMeasure: "kg",
    unitPriceIdr: 92000,
    moqQty: 300,
    maxCapacityQty: 800,
    leadDays: 6,
    specMetricName: "Fabric Weight",
    specValue: 178,
    specUnit: "GSM",
    tkdnPct: 86.5,
    defectRatePct: 1.9,
    sampleLeadDays: 2,
  },
  {
    supplierCode: "SUP-JBR-02",
    supplierName: "PT Kahatex Prima Lokal (Synthetic)",
    region: "Sumedang, Jawa Barat",
    materialCategory: "COMBED_COTTON_30S",
    materialLabel: "Combed 30s Export Spec",
    unitOfMeasure: "kg",
    unitPriceIdr: 95500,
    moqQty: 300,
    maxCapacityQty: 900,
    leadDays: 6,
    specMetricName: "Fabric Weight",
    specValue: 180,
    specUnit: "GSM",
    tkdnPct: 91.2,
    defectRatePct: 0.8,
    sampleLeadDays: 2,
  },
  {
    supplierCode: "SUP-JTG-03",
    supplierName: "PT Solo Tekstil Mandiri (Synthetic)",
    region: "Surakarta, Jawa Tengah",
    materialCategory: "COMBED_COTTON_30S",
    materialLabel: "Combed 30s Standard Knit",
    unitOfMeasure: "kg",
    unitPriceIdr: 93500,
    moqQty: 250,
    maxCapacityQty: 1000,
    leadDays: 8,
    specMetricName: "Fabric Weight",
    specValue: 176,
    specUnit: "GSM",
    tkdnPct: 84.0,
    defectRatePct: 1.4,
    sampleLeadDays: 3,
  },
  {
    supplierCode: "SUP-JBR-04",
    supplierName: "PT Cikarang Knit Jaya (Synthetic)",
    region: "Bekasi, Jawa Barat",
    materialCategory: "COMBED_COTTON_30S",
    materialLabel: "Combed 30s Bio-Wash Spec",
    unitOfMeasure: "kg",
    unitPriceIdr: 97800,
    moqQty: 200,
    maxCapacityQty: 700,
    leadDays: 5,
    specMetricName: "Fabric Weight",
    specValue: 181,
    specUnit: "GSM",
    tkdnPct: 89.0,
    defectRatePct: 0.6,
    sampleLeadDays: 1,
  },
  {
    supplierCode: "SUP-BTN-05",
    supplierName: "PT Banten Polimer Sentosa (Synthetic)",
    region: "Tangerang, Banten",
    materialCategory: "EVA_FOAM_SHEET",
    materialLabel: "EVA High-Rebound 45C Domestic",
    unitOfMeasure: "sheet",
    unitPriceIdr: 162000,
    moqQty: 200,
    maxCapacityQty: 550,
    leadDays: 5,
    specMetricName: "Foam Hardness",
    specValue: 45,
    specUnit: "Shore-C",
    tkdnPct: 82.0,
    defectRatePct: 0.9,
    sampleLeadDays: 2,
  },
  {
    supplierCode: "SUP-JBR-06",
    supplierName: "PT Karawang Busa Karya (Synthetic)",
    region: "Karawang, Jawa Barat",
    materialCategory: "EVA_FOAM_SHEET",
    materialLabel: "EVA Athletic Sheet 44.5C",
    unitOfMeasure: "sheet",
    unitPriceIdr: 166500,
    moqQty: 200,
    maxCapacityQty: 600,
    leadDays: 6,
    specMetricName: "Foam Hardness",
    specValue: 44.5,
    specUnit: "Shore-C",
    tkdnPct: 85.4,
    defectRatePct: 0.7,
    sampleLeadDays: 2,
  },
  {
    supplierCode: "SUP-JTM-07",
    supplierName: "PT Gresik Solusi Karet (Synthetic)",
    region: "Gresik, Jawa Timur",
    materialCategory: "EVA_FOAM_SHEET",
    materialLabel: "EVA Industrial Sheet 47C",
    unitOfMeasure: "sheet",
    unitPriceIdr: 158000,
    moqQty: 250,
    maxCapacityQty: 700,
    leadDays: 8,
    specMetricName: "Foam Hardness",
    specValue: 47,
    specUnit: "Shore-C",
    tkdnPct: 79.5,
    defectRatePct: 1.6,
    sampleLeadDays: 3,
  },
  {
    supplierCode: "SUP-BTN-08",
    supplierName: "PT Cilegon Petro Resin (Synthetic)",
    region: "Cilegon, Banten",
    materialCategory: "FOOD_GRADE_PET_RESIN",
    materialLabel: "Bottle-Grade PET 0.80 IV",
    unitOfMeasure: "kg",
    unitPriceIdr: 26400,
    moqQty: 400,
    maxCapacityQty: 1000,
    leadDays: 4,
    specMetricName: "Intrinsic Viscosity",
    specValue: 0.8,
    specUnit: "IV",
    tkdnPct: 88.0,
    defectRatePct: 0.5,
    sampleLeadDays: 1,
  },
  {
    supplierCode: "SUP-JTM-09",
    supplierName: "PT Pasuruan Polimer Lokal (Synthetic)",
    region: "Pasuruan, Jawa Timur",
    materialCategory: "FOOD_GRADE_PET_RESIN",
    materialLabel: "Food-Grade PET 0.79 IV",
    unitOfMeasure: "kg",
    unitPriceIdr: 27100,
    moqQty: 300,
    maxCapacityQty: 900,
    leadDays: 5,
    specMetricName: "Intrinsic Viscosity",
    specValue: 0.79,
    specUnit: "IV",
    tkdnPct: 86.0,
    defectRatePct: 0.7,
    sampleLeadDays: 2,
  },
  {
    supplierCode: "SUP-JBR-10",
    supplierName: "PT Bekasi Kemas Resin (Synthetic)",
    region: "Bekasi, Jawa Barat",
    materialCategory: "FOOD_GRADE_PET_RESIN",
    materialLabel: "PET Resin Clear 0.81 IV",
    unitOfMeasure: "kg",
    unitPriceIdr: 27800,
    moqQty: 300,
    maxCapacityQty: 800,
    leadDays: 4,
    specMetricName: "Intrinsic Viscosity",
    specValue: 0.81,
    specUnit: "IV",
    tkdnPct: 90.2,
    defectRatePct: 0.4,
    sampleLeadDays: 1,
  },
];
