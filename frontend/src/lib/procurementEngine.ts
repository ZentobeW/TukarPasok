import type { DomesticSupplier, FactoryBom } from "@/data/syntheticDataset";

export interface ParsedShockSignal {
  fxRateIdr: number;
  supplierPriceHikePct: number;
  importDelayDays: number;
}

export interface ParsedHumanConstraint {
  excludedSupplierCodes: string[];
  maxSpecDeltaPct: number | null;
  maxLeadDays: number | null;
  preferredRegion: string | null;
  rawText: string;
}

export interface MarginShockSummary {
  baselineCogsPerUnitIdr: number;
  shockedCogsPerUnitIdr: number;
  baselineMarginPct: number;
  shockedMarginPct: number;
  marginDropPts: number;
  breachesFloor: boolean;
  exposedSku: string;
  exposedCategory: string;
  requiredQty: number;
  unitOfMeasure: string;
  targetSpecValue: number;
  specMetricName: string;
  specUnit: string;
  otherLocalBatchCostIdr: number;
}

export interface AllocationLineItem {
  supplierCode: string;
  supplierName: string;
  region: string;
  allocatedQty: number;
  moqQty: number;
  maxCapacityQty: number;
  unitOfMeasure: string;
  unitPriceIdr: number;
  subtotalIdr: number;
  specValue: number;
  specUnit: string;
  specDeltaPct: number;
  leadDays: number;
  tkdnPct: number;
  defectRatePct: number;
  sampleLeadDays: number;
}

export interface SplitPlanOutcome {
  feasible: boolean;
  strategy: "SINGLE_MILL" | "SPLIT_ORDER" | "INFEASIBLE";
  allocations: AllocationLineItem[];
  totalAllocatedQty: number;
  totalMaterialCostIdr: number;
  blendedUnitPriceIdr: number;
  maxDeliveryDays: number;
  proposedCogsPerUnitIdr: number;
  proposedMarginPct: number;
  marginRecoveredPts: number;
  conflictNotes: string[];
}

export interface TraceStep {
  id: string;
  stepOrder: number;
  stepType:
    | "REASONING"
    | "TOOL_CALL"
    | "TOOL_RESULT"
    | "HITL_LOCK"
    | "HUMAN_DECISION"
    | "DISPATCH";
  toolName: string | null;
  summary: string;
  payload: Record<string, unknown>;
  latencyMs: number;
  timestamp: string;
}

export type RunStatus =
  | "IDLE"
  | "ANALYZING"
  | "WAITING_APPROVAL"
  | "REPLANNING"
  | "DISPATCHED"
  | "INFEASIBLE";

export interface DispatchReceipt {
  rfqCode: string;
  approvedBy: string;
  approvedAt: string;
  decisionType: "APPROVED" | "APPROVED_WITH_EDIT";
  lifecycleStage: "SAMPLE_REQUESTED";
  webhookTarget: string;
  webhookStatus: "SANDBOX_LOGGED";
  vendorPayloads: Array<{
    supplierCode: string;
    supplierName: string;
    requestedSampleDays: number;
    targetBatchQty: number;
    unitOfMeasure: string;
    quotedUnitPriceIdr: number;
  }>;
}

export interface ProcurementRunState {
  runCode: string;
  bomCode: string;
  status: RunStatus;
  replanIteration: number;
  rawSignalText: string;
  signal: ParsedShockSignal;
  shock: MarginShockSummary;
  plan: SplitPlanOutcome;
  activeConstraints: ParsedHumanConstraint[];
  traceSteps: TraceStep[];
  dispatch: DispatchReceipt | null;
  errorMessage: string | null;
}

export function round2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function formatIdr(amount: number): string {
  return `Rp${Math.round(amount).toLocaleString("id-ID")}`;
}

export function formatIdrPrecise(amount: number): string {
  return `Rp${round2(amount).toLocaleString("id-ID", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function parseUnstructuredSignal(
  rawText: string,
  fxOverride: number
): ParsedShockSignal {
  const hikeMatch = rawText.match(/(?:naik|\+|hike|up)\s*(\d+(?:[.,]\d+)?)\s*%/i);
  const genericPctMatch = rawText.match(/(\d+(?:[.,]\d+)?)\s*%/);
  const rawPct = hikeMatch?.[1] ?? genericPctMatch?.[1] ?? "0";
  const supplierPriceHikePct = Number(rawPct.replace(",", "."));

  const delayMatch = rawText.match(
    /(?:telat|mundur|keterlambatan|delay|late)[^0-9]{0,20}(\d+)\s*(?:hari|days?)/i
  );
  const importDelayDays = delayMatch ? Number(delayMatch[1]) : 0;

  let fxRateIdr = fxOverride;
  const fxMatch = rawText.match(/1[6-9][.,]\d{3}/);
  if (fxMatch && (!fxOverride || fxOverride <= 0)) {
    fxRateIdr = Number(fxMatch[0].replace(/[.,]/g, ""));
  }

  return {
    fxRateIdr: round2(fxRateIdr),
    supplierPriceHikePct: round2(supplierPriceHikePct),
    importDelayDays,
  };
}

export function parseHumanConstraint(
  rawText: string,
  categorySuppliers: DomesticSupplier[]
): ParsedHumanConstraint {
  const lower = rawText.toLowerCase();
  const excluded: string[] = [];

  for (const sup of categorySuppliers) {
    const cleanName = sup.supplierName
      .replace("(Synthetic)", "")
      .replace(/^PT\s+/i, "")
      .trim()
      .toLowerCase();
    const firstTwoWords = cleanName.split(/\s+/).slice(0, 2).join(" ");
    const codeMatch = lower.includes(sup.supplierCode.toLowerCase());
    const nameMatch =
      (cleanName.length >= 4 && lower.includes(cleanName)) ||
      (firstTwoWords.length >= 5 && lower.includes(firstTwoWords));

    if (
      (codeMatch || nameMatch) &&
      /(tolak|exclude|hindari|jangan|reject|skip|drop|no\s)/i.test(lower)
    ) {
      excluded.push(sup.supplierCode);
    }
  }

  const specMatch = lower.match(
    /(?:gsm|spec|selisih|delta|toleransi)[^0-9]{0,18}(\d+(?:[.,]\d+)?)\s*%/i
  );
  const maxSpecDeltaPct = specMatch ? Number(specMatch[1].replace(",", ".")) : null;

  const leadMatch = lower.match(
    /(?:max|maks|maksimal|under|<=|kirim|deliver|lead)[^0-9]{0,14}(\d+)\s*(?:hari|days?|d\b)/i
  );
  const maxLeadDays = leadMatch ? Number(leadMatch[1]) : null;

  let preferredRegion: string | null = null;
  if (lower.includes("jawa barat") || lower.includes("jabar") || lower.includes("west java")) {
    preferredRegion = "Jawa Barat";
  } else if (lower.includes("banten") || lower.includes("tangerang")) {
    preferredRegion = "Banten";
  } else if (lower.includes("jawa timur") || lower.includes("jatim")) {
    preferredRegion = "Jawa Timur";
  } else if (lower.includes("jawa tengah") || lower.includes("jateng")) {
    preferredRegion = "Jawa Tengah";
  }

  return {
    excludedSupplierCodes: excluded,
    maxSpecDeltaPct,
    maxLeadDays,
    preferredRegion,
    rawText,
  };
}

export function computeBomMarginShock(
  bom: FactoryBom,
  fxRateIdr: number,
  supplierPriceHikePct: number
): MarginShockSummary {
  const hikeMultiplier = 1 + supplierPriceHikePct / 100;
  let baselineTotal = 0;
  let shockedTotal = 0;
  let otherLocalBatchCostIdr = 0;

  const exposedItem = bom.items.find((i) => i.originType === "IMPORTED") ?? bom.items[0];

  for (const item of bom.items) {
    if (item.originType === "IMPORTED" && item.unitCostUsd !== null) {
      baselineTotal += item.qtyPerBatch * item.unitCostUsd * bom.baselineFxIdr;
      shockedTotal += item.qtyPerBatch * item.unitCostUsd * hikeMultiplier * fxRateIdr;
    } else if (item.unitCostIdr !== null) {
      const localCost = item.qtyPerBatch * item.unitCostIdr;
      baselineTotal += localCost;
      shockedTotal += localCost;
      otherLocalBatchCostIdr += localCost;
    }
  }

  const baselineCogs = round2(baselineTotal / bom.batchUnits);
  const shockedCogs = round2(shockedTotal / bom.batchUnits);
  const baselineMargin = round2(
    ((bom.sellingPricePerUnitIdr - baselineCogs) / bom.sellingPricePerUnitIdr) * 100
  );
  const shockedMargin = round2(
    ((bom.sellingPricePerUnitIdr - shockedCogs) / bom.sellingPricePerUnitIdr) * 100
  );

  return {
    baselineCogsPerUnitIdr: baselineCogs,
    shockedCogsPerUnitIdr: shockedCogs,
    baselineMarginPct: baselineMargin,
    shockedMarginPct: shockedMargin,
    marginDropPts: round2(shockedMargin - baselineMargin),
    breachesFloor: shockedMargin < bom.targetMarginFloorPct,
    exposedSku: exposedItem.skuCode,
    exposedCategory: exposedItem.materialCategory,
    requiredQty: exposedItem.qtyPerBatch,
    unitOfMeasure: exposedItem.unitOfMeasure,
    targetSpecValue: exposedItem.specTargetValue,
    specMetricName: exposedItem.specMetricName,
    specUnit: exposedItem.specUnit,
    otherLocalBatchCostIdr,
  };
}

function finalizeSplitOutcome(
  strategy: "SINGLE_MILL" | "SPLIT_ORDER",
  lines: AllocationLineItem[],
  bom: FactoryBom,
  shock: MarginShockSummary,
  conflictNotes: string[]
): SplitPlanOutcome {
  const totalAllocatedQty = round2(lines.reduce((acc, l) => acc + l.allocatedQty, 0));
  const totalMaterialCostIdr = round2(lines.reduce((acc, l) => acc + l.subtotalIdr, 0));
  const blendedUnitPriceIdr = round2(totalMaterialCostIdr / totalAllocatedQty);
  const maxDeliveryDays = Math.max(...lines.map((l) => l.leadDays));

  const proposedCogsPerUnitIdr = round2(
    (shock.otherLocalBatchCostIdr + totalMaterialCostIdr) / bom.batchUnits
  );
  const proposedMarginPct = round2(
    ((bom.sellingPricePerUnitIdr - proposedCogsPerUnitIdr) / bom.sellingPricePerUnitIdr) * 100
  );
  const marginRecoveredPts = round2(proposedMarginPct - shock.shockedMarginPct);

  return {
    feasible: true,
    strategy,
    allocations: lines,
    totalAllocatedQty,
    totalMaterialCostIdr,
    blendedUnitPriceIdr,
    maxDeliveryDays,
    proposedCogsPerUnitIdr,
    proposedMarginPct,
    marginRecoveredPts,
    conflictNotes,
  };
}

export function solveSplitAllocation(
  bom: FactoryBom,
  shock: MarginShockSummary,
  allSuppliers: DomesticSupplier[],
  constraints: ParsedHumanConstraint[]
): SplitPlanOutcome {
  const excludedSet = new Set<string>();
  let effectiveMaxLead = bom.shipDeadlineDays;
  let effectiveMaxSpecDelta: number | null = null;
  let effectiveRegion: string | null = null;

  for (const c of constraints) {
    for (const code of c.excludedSupplierCodes) excludedSet.add(code);
    if (c.maxLeadDays !== null) {
      effectiveMaxLead = Math.min(effectiveMaxLead, c.maxLeadDays);
    }
    if (c.maxSpecDeltaPct !== null) {
      effectiveMaxSpecDelta =
        effectiveMaxSpecDelta === null
          ? c.maxSpecDeltaPct
          : Math.min(effectiveMaxSpecDelta, c.maxSpecDeltaPct);
    }
    if (c.preferredRegion) {
      effectiveRegion = c.preferredRegion;
    }
  }

  const categoryMills = allSuppliers.filter(
    (s) => s.materialCategory === shock.exposedCategory
  );
  const conflictNotes: string[] = [];
  const eligible: Array<{ supplier: DomesticSupplier; deltaPct: number }> = [];

  for (const sup of categoryMills) {
    if (excludedSet.has(sup.supplierCode)) {
      conflictNotes.push(`Excluded ${sup.supplierName} per reviewer constraint.`);
      continue;
    }
    if (sup.leadDays > effectiveMaxLead) {
      conflictNotes.push(
        `Skipped ${sup.supplierName}: lead time ${sup.leadDays}d exceeds ${effectiveMaxLead}d cap.`
      );
      continue;
    }
    const deltaPct = round2(
      ((sup.specValue - shock.targetSpecValue) / shock.targetSpecValue) * 100
    );
    if (effectiveMaxSpecDelta !== null && Math.abs(deltaPct) > effectiveMaxSpecDelta) {
      conflictNotes.push(
        `Skipped ${sup.supplierName}: spec delta ${deltaPct}% exceeds +/-${effectiveMaxSpecDelta}%.`
      );
      continue;
    }
    if (effectiveRegion && !sup.region.toLowerCase().includes(effectiveRegion.toLowerCase())) {
      conflictNotes.push(
        `Skipped ${sup.supplierName}: region ${sup.region} outside ${effectiveRegion}.`
      );
      continue;
    }
    eligible.push({ supplier: sup, deltaPct });
  }

  if (eligible.length === 0) {
    conflictNotes.push("No eligible domestic mills satisfy all active constraints.");
    return {
      feasible: false,
      strategy: "INFEASIBLE",
      allocations: [],
      totalAllocatedQty: 0,
      totalMaterialCostIdr: 0,
      blendedUnitPriceIdr: 0,
      maxDeliveryDays: 0,
      proposedCogsPerUnitIdr: shock.shockedCogsPerUnitIdr,
      proposedMarginPct: shock.shockedMarginPct,
      marginRecoveredPts: 0,
      conflictNotes,
    };
  }

  eligible.sort((a, b) => {
    if (a.supplier.unitPriceIdr !== b.supplier.unitPriceIdr) {
      return a.supplier.unitPriceIdr - b.supplier.unitPriceIdr;
    }
    if (a.supplier.leadDays !== b.supplier.leadDays) {
      return a.supplier.leadDays - b.supplier.leadDays;
    }
    return a.supplier.defectRatePct - b.supplier.defectRatePct;
  });

  // Single-mill pass
  for (const { supplier, deltaPct } of eligible) {
    if (supplier.moqQty <= shock.requiredQty && shock.requiredQty <= supplier.maxCapacityQty) {
      const line: AllocationLineItem = {
        supplierCode: supplier.supplierCode,
        supplierName: supplier.supplierName,
        region: supplier.region,
        allocatedQty: shock.requiredQty,
        moqQty: supplier.moqQty,
        maxCapacityQty: supplier.maxCapacityQty,
        unitOfMeasure: supplier.unitOfMeasure,
        unitPriceIdr: supplier.unitPriceIdr,
        subtotalIdr: round2(shock.requiredQty * supplier.unitPriceIdr),
        specValue: supplier.specValue,
        specUnit: supplier.specUnit,
        specDeltaPct: deltaPct,
        leadDays: supplier.leadDays,
        tkdnPct: supplier.tkdnPct,
        defectRatePct: supplier.defectRatePct,
        sampleLeadDays: supplier.sampleLeadDays,
      };
      return finalizeSplitOutcome("SINGLE_MILL", [line], bom, shock, conflictNotes);
    }
  }

  conflictNotes.push(
    `No single eligible mill covers ${shock.requiredQty.toLocaleString("id-ID")} ${shock.unitOfMeasure}; decomposing into split order.`
  );

  let remaining = shock.requiredQty;
  const picked: Array<{ supplier: DomesticSupplier; deltaPct: number; qty: number }> = [];

  for (const { supplier, deltaPct } of eligible) {
    if (remaining <= 0) break;
    let take = Math.min(remaining, supplier.maxCapacityQty);

    if (take < supplier.moqQty) {
      const deficit = supplier.moqQty - take;
      const prev = picked[picked.length - 1];
      if (
        prev &&
        prev.qty - deficit >= prev.supplier.moqQty &&
        supplier.moqQty <= supplier.maxCapacityQty
      ) {
        prev.qty = round2(prev.qty - deficit);
        take = supplier.moqQty;
      } else {
        conflictNotes.push(
          `Skipped ${supplier.supplierName}: remainder ${take} below MOQ ${supplier.moqQty}.`
        );
        continue;
      }
    }

    picked.push({ supplier, deltaPct, qty: round2(take) });
    remaining = round2(shock.requiredQty - picked.reduce((acc, p) => acc + p.qty, 0));
  }

  if (remaining > 0) {
    conflictNotes.push(
      `Combined eligible mill capacity is short by ${remaining.toLocaleString("id-ID")} ${shock.unitOfMeasure}.`
    );
    return {
      feasible: false,
      strategy: "INFEASIBLE",
      allocations: [],
      totalAllocatedQty: 0,
      totalMaterialCostIdr: 0,
      blendedUnitPriceIdr: 0,
      maxDeliveryDays: 0,
      proposedCogsPerUnitIdr: shock.shockedCogsPerUnitIdr,
      proposedMarginPct: shock.shockedMarginPct,
      marginRecoveredPts: 0,
      conflictNotes,
    };
  }

  const lines: AllocationLineItem[] = picked.map(({ supplier, deltaPct, qty }) => ({
    supplierCode: supplier.supplierCode,
    supplierName: supplier.supplierName,
    region: supplier.region,
    allocatedQty: qty,
    moqQty: supplier.moqQty,
    maxCapacityQty: supplier.maxCapacityQty,
    unitOfMeasure: supplier.unitOfMeasure,
    unitPriceIdr: supplier.unitPriceIdr,
    subtotalIdr: round2(qty * supplier.unitPriceIdr),
    specValue: supplier.specValue,
    specUnit: supplier.specUnit,
    specDeltaPct: deltaPct,
    leadDays: supplier.leadDays,
    tkdnPct: supplier.tkdnPct,
    defectRatePct: supplier.defectRatePct,
    sampleLeadDays: supplier.sampleLeadDays,
  }));

  return finalizeSplitOutcome("SPLIT_ORDER", lines, bom, shock, conflictNotes);
}

export function recalculateEditedSplit(
  bom: FactoryBom,
  shock: MarginShockSummary,
  currentLines: AllocationLineItem[],
  qtyBySupplier: Record<string, number>
): { valid: boolean; error: string | null; outcome: SplitPlanOutcome | null } {
  const updated: AllocationLineItem[] = [];

  for (const line of currentLines) {
    const nextQty = Number(qtyBySupplier[line.supplierCode] ?? line.allocatedQty);
    if (!Number.isFinite(nextQty) || nextQty < 0) {
      return { valid: false, error: `Invalid quantity for ${line.supplierName}.`, outcome: null };
    }
    if (nextQty === 0) continue;
    if (nextQty < line.moqQty) {
      return {
        valid: false,
        error: `${line.supplierName} requires at least MOQ ${line.moqQty} ${line.unitOfMeasure}.`,
        outcome: null,
      };
    }
    if (nextQty > line.maxCapacityQty) {
      return {
        valid: false,
        error: `${line.supplierName} exceeds max capacity ${line.maxCapacityQty} ${line.unitOfMeasure}.`,
        outcome: null,
      };
    }
    updated.push({
      ...line,
      allocatedQty: round2(nextQty),
      subtotalIdr: round2(nextQty * line.unitPriceIdr),
    });
  }

  const total = round2(updated.reduce((acc, l) => acc + l.allocatedQty, 0));
  if (total !== shock.requiredQty) {
    return {
      valid: false,
      error: `Total split must equal ${shock.requiredQty.toLocaleString("id-ID")} ${shock.unitOfMeasure} (currently ${total.toLocaleString("id-ID")}).`,
      outcome: null,
    };
  }

  return {
    valid: true,
    error: null,
    outcome: finalizeSplitOutcome(
      updated.length === 1 ? "SINGLE_MILL" : "SPLIT_ORDER",
      updated,
      bom,
      shock,
      ["Quantities adjusted manually by Procurement Lead before HITL sign-off."]
    ),
  };
}
