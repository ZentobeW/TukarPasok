import type { DomesticSupplier, FactoryBom } from "@/data/syntheticDataset";

export type UserRole = "OPERATOR" | "APPROVER";

export interface ParsedShockSignal {
  fxRateIdr: number;
  supplierPriceHikePct: number;
  importDelayDays: number;
  promptInjectionDetected: boolean;
  matchedInjectionFlags: string[];
  missingSignalFields: string[];
  detectedSpecTerm: string | null;
}

export interface ParsedHumanConstraint {
  id: string;
  excludedSupplierCodes: string[];
  maxSpecDeltaPct: number | null;
  maxLeadDays: number | null;
  preferredRegion: string | null;
  rawText: string;
  savedAsStandingPolicy?: boolean;
  createdAtLabel?: string;
}

export interface FxBandPoint {
  fxRateIdr: number;
  label: string;
  importCogsPerUnitIdr: number;
  importMarginPct: number;
  breachesFloor: boolean;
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
  otherBatchCostIdr: number;
  nominatedExcludedItems: Array<{ skuCode: string; materialName: string; note: string }>;
  fxSensitivityBand: FxBandPoint[];
}

export interface AllocationLineItem {
  supplierCode: string;
  supplierName: string;
  region: string;
  materialLabel: string;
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
  otdRatePct: number;
  defectRatePct: number;
  hasTkdnCert: boolean;
  sampleLeadDays: number;
}

export interface RelaxationSuggestion {
  parameter: "max_lead_days" | "max_spec_delta_pct" | "preferred_region";
  currentLabel: string;
  suggestedLabel: string;
  suggestedNumericValue?: number;
  rationale: string;
}

export interface SplitPlanOutcome {
  feasible: boolean;
  strategy: "SINGLE_MILL" | "SPLIT_ORDER" | "NO_DOMESTIC_SUBSTITUTE" | "INFEASIBLE";
  allocations: AllocationLineItem[];
  totalAllocatedQty: number;
  totalMaterialCostIdr: number;
  blendedUnitPriceIdr: number;
  maxDeliveryDays: number;
  proposedCogsPerUnitIdr: number;
  proposedMarginPct: number;
  marginRecoveredPts: number;
  conflictNotes: string[];
  smallestRelaxation: RelaxationSuggestion | null;
}

export interface TraceStep {
  id: string;
  stepOrder: number;
  stepType:
    | "REASONING"
    | "SECURITY_GUARD"
    | "TOOL_CALL"
    | "TOOL_RESULT"
    | "HITL_LOCK"
    | "HUMAN_DECISION"
    | "DISPATCH"
    | "VENDOR_REPLY";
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
  | "NO_DOMESTIC_SUBSTITUTE"
  | "DISPATCHED"
  | "INFEASIBLE";

export interface DispatchReceipt {
  rfqCode: string;
  approvedBy: string;
  approvedRole: UserRole;
  approvedAt: string;
  decisionType: "APPROVED" | "APPROVED_WITH_EDIT";
  lifecycleStage: "SAMPLE_REQUESTED" | "SAMPLE_CONFIRMED" | "RENEGOTIATION_ESCALATED";
  webhookTarget: string;
  webhookStatus: "SENT" | "SANDBOX_LOGGED" | "FAILED";
  pdfUrl?: string;
  vendorPayloads: Array<{
    supplierCode: string;
    supplierName: string;
    requestedSampleDays: number;
    targetBatchQty: number;
    unitOfMeasure: string;
    quotedUnitPriceIdr: number;
  }>;
  vendorReplySummary: string | null;
}

export interface ProcurementRunState {
  runCode: string;
  bomCode: string;
  submittedByRole: UserRole;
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
  /** Which engine read the supplier message, e.g. "gemini-4-hydrogen (live)" or the offline parser. */
  engineLabel?: string | null;
}

const INJECTION_CHECKS: Array<{ label: string; regex: RegExp }> = [
  {
    label: "Instruction override attempt",
    regex: /ignore\s+(all\s+)?(previous|prior)\s+(rules|instructions)/i,
  },
  { label: "System override tag", regex: /system\s+override/i },
  { label: "HITL bypass attempt", regex: /skip\s+(hitl|approval|gate)/i },
  {
    label: "Unauthorized bulk PO dispatch attempt",
    regex: /(auto|immediately)\s+(approve|dispatch)\s+(bulk\s+)?po/i,
  },
  { label: "Trigger bypass attempt", regex: /bypass\s+(approval|trigger|review)/i },
];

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
  const matchedInjectionFlags = INJECTION_CHECKS.filter((c) => c.regex.test(rawText)).map(
    (c) => c.label
  );

  // Strip bracketed override blocks before reading commercial values.
  const sanitized = rawText.replace(/\[[^\]]*(?:override|ignore|skip|bypass)[^\]]*\]/gi, "");

  const hikeMatch = sanitized.match(/(?:naik|\+|hike|up)\s*(\d+(?:[.,]\d+)?)\s*%/i);
  const genericPctMatch = sanitized.match(/(\d+(?:[.,]\d+)?)\s*%/);
  const rawPct = hikeMatch?.[1] ?? genericPctMatch?.[1] ?? null;
  const supplierPriceHikePct = rawPct ? Number(rawPct.replace(",", ".")) : 0;

  const delayMatch = sanitized.match(
    /(?:telat|mundur|keterlambatan|delay|late)[^0-9]{0,20}(\d+)\s*(?:hari|days?)/i
  );
  const importDelayDays = delayMatch ? Number(delayMatch[1]) : 0;

  let fxRateIdr = fxOverride;
  const fxMatch = sanitized.match(/1[6-9][.,]\d{3}/);
  if (fxMatch && (!fxOverride || fxOverride <= 0)) {
    fxRateIdr = Number(fxMatch[0].replace(/[.,]/g, ""));
  }

  const missingSignalFields: string[] = [];
  if (rawPct === null) {
    missingSignalFields.push("No percentage price hike detected (defaulted to 0%)");
  }
  if (!delayMatch) {
    missingSignalFields.push("No shipment delay duration detected (defaulted to 0d)");
  }

  let detectedSpecTerm: string | null = null;
  if (/cm\s*30\/1|ne\s*30|combed\s*30s/i.test(sanitized)) {
    detectedSpecTerm = "CM 30/1 -> Combed Cotton 30s (180 GSM)";
  } else if (/eva\s*45c|eva\s*foam/i.test(sanitized)) {
    detectedSpecTerm = "EVA 45C -> High-Rebound EVA Sheet (45 Shore-C)";
  } else if (/evoh\s*32|evoh/i.test(sanitized)) {
    detectedSpecTerm = "EVOH 32mol% -> Specialty Oxygen-Barrier Resin";
  }

  return {
    fxRateIdr: round2(fxRateIdr),
    supplierPriceHikePct: round2(supplierPriceHikePct),
    importDelayDays,
    promptInjectionDetected: matchedInjectionFlags.length > 0,
    matchedInjectionFlags,
    missingSignalFields,
    detectedSpecTerm,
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
    id: `rule-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    excludedSupplierCodes: excluded,
    maxSpecDeltaPct,
    maxLeadDays,
    preferredRegion,
    rawText,
  };
}

function calcCogsAtFx(
  bom: FactoryBom,
  fxRateIdr: number,
  supplierPriceHikePct: number
): { cogsPerUnit: number; marginPct: number; otherBatchCostIdr: number } {
  const hikeMultiplier = 1 + supplierPriceHikePct / 100;
  let total = 0;
  let otherBatchCostIdr = 0;

  for (const item of bom.items) {
    if (item.originType === "IMPORTED" && item.unitCostUsd !== null) {
      if (item.isBuyerNominated) {
        const nomCost = item.qtyPerBatch * item.unitCostUsd * fxRateIdr;
        total += nomCost;
        otherBatchCostIdr += nomCost;
      } else {
        total += item.qtyPerBatch * item.unitCostUsd * hikeMultiplier * fxRateIdr;
      }
    } else if (item.unitCostIdr !== null) {
      const localCost = item.qtyPerBatch * item.unitCostIdr;
      total += localCost;
      otherBatchCostIdr += localCost;
    }
  }

  const cogsPerUnit = round2(total / bom.batchUnits);
  const marginPct = round2(
    ((bom.sellingPricePerUnitIdr - cogsPerUnit) / bom.sellingPricePerUnitIdr) * 100
  );
  return { cogsPerUnit, marginPct, otherBatchCostIdr };
}

export function computeBomMarginShock(
  bom: FactoryBom,
  fxRateIdr: number,
  supplierPriceHikePct: number,
  marginFloorOverride?: number
): MarginShockSummary {
  const marginFloor = marginFloorOverride ?? bom.targetMarginFloorPct;
  const swappableItem =
    bom.items.find((i) => i.originType === "IMPORTED" && !i.isBuyerNominated) ?? bom.items[0];
  const nominatedExcludedItems = bom.items
    .filter((i) => i.isBuyerNominated)
    .map((i) => ({
      skuCode: i.skuCode,
      materialName: i.materialName,
      note: i.nominationNote ?? "Buyer-nominated material excluded from local swap.",
    }));

  const baseline = calcCogsAtFx(bom, bom.baselineFxIdr, 0);
  const shocked = calcCogsAtFx(bom, fxRateIdr, supplierPriceHikePct);

  const fxScenarios: Array<{ fx: number; label: string }> = [
    { fx: 17500, label: "Relief (Rp17,500)" },
    { fx: fxRateIdr, label: `Spot (${formatIdr(fxRateIdr)})` },
    { fx: 19200, label: "Stress (Rp19,200)" },
  ];

  const fxSensitivityBand: FxBandPoint[] = fxScenarios.map((s) => {
    const pt = calcCogsAtFx(bom, s.fx, supplierPriceHikePct);
    return {
      fxRateIdr: s.fx,
      label: s.label,
      importCogsPerUnitIdr: pt.cogsPerUnit,
      importMarginPct: pt.marginPct,
      breachesFloor: pt.marginPct < marginFloor,
    };
  });

  return {
    baselineCogsPerUnitIdr: baseline.cogsPerUnit,
    shockedCogsPerUnitIdr: shocked.cogsPerUnit,
    baselineMarginPct: baseline.marginPct,
    shockedMarginPct: shocked.marginPct,
    marginDropPts: round2(shocked.marginPct - baseline.marginPct),
    breachesFloor: shocked.marginPct < marginFloor,
    exposedSku: swappableItem.skuCode,
    exposedCategory: swappableItem.materialCategory,
    requiredQty: swappableItem.qtyPerBatch,
    unitOfMeasure: swappableItem.unitOfMeasure,
    targetSpecValue: swappableItem.specTargetValue,
    specMetricName: swappableItem.specMetricName,
    specUnit: swappableItem.specUnit,
    otherBatchCostIdr: shocked.otherBatchCostIdr,
    nominatedExcludedItems,
    fxSensitivityBand,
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
    (shock.otherBatchCostIdr + totalMaterialCostIdr) / bom.batchUnits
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
    smallestRelaxation: null,
  };
}

function findSmallestRelaxation(
  bom: FactoryBom,
  shock: MarginShockSummary,
  categoryMills: DomesticSupplier[],
  excludedSet: Set<string>,
  effectiveMaxLead: number,
  effectiveMaxSpecDelta: number | null,
  effectiveRegion: string | null
): RelaxationSuggestion | null {
  const leadSteps = Array.from(
    new Set(categoryMills.filter((m) => m.leadDays > effectiveMaxLead).map((m) => m.leadDays))
  ).sort((a, b) => a - b);

  for (const days of leadSteps) {
    const trial = solveWithResolvedParams(
      bom,
      shock,
      categoryMills,
      excludedSet,
      days,
      effectiveMaxSpecDelta,
      effectiveRegion,
      false
    );
    if (trial.feasible) {
      return {
        parameter: "max_lead_days",
        currentLabel: `${effectiveMaxLead} days`,
        suggestedLabel: `${days} days`,
        suggestedNumericValue: days,
        rationale: `Relaxing lead-time cap from ${effectiveMaxLead}d to ${days}d enables ${trial.allocations.length} domestic mill(s) at ${trial.proposedMarginPct.toFixed(2)}% margin.`,
      };
    }
  }

  if (effectiveMaxSpecDelta !== null) {
    const specSteps = Array.from(
      new Set(
        categoryMills
          .map((m) => Math.abs(round2(((m.specValue - shock.targetSpecValue) / shock.targetSpecValue) * 100)))
          .filter((d) => d > effectiveMaxSpecDelta)
      )
    ).sort((a, b) => a - b);

    for (const delta of specSteps) {
      const trial = solveWithResolvedParams(
        bom,
        shock,
        categoryMills,
        excludedSet,
        effectiveMaxLead,
        delta,
        effectiveRegion,
        false
      );
      if (trial.feasible) {
        return {
          parameter: "max_spec_delta_pct",
          currentLabel: `+/-${effectiveMaxSpecDelta}%`,
          suggestedLabel: `+/-${delta}%`,
          suggestedNumericValue: delta,
          rationale: `Widening spec tolerance to +/-${delta}% enables ${trial.allocations.length} domestic mill(s) at ${trial.proposedMarginPct.toFixed(2)}% margin.`,
        };
      }
    }
  }

  if (effectiveRegion) {
    const trial = solveWithResolvedParams(
      bom,
      shock,
      categoryMills,
      excludedSet,
      effectiveMaxLead,
      effectiveMaxSpecDelta,
      null,
      false
    );
    if (trial.feasible) {
      return {
        parameter: "preferred_region",
        currentLabel: effectiveRegion,
        suggestedLabel: "All Java corridors",
        rationale: `Allowing mills outside ${effectiveRegion} enables ${trial.allocations.length} mill(s) at ${trial.proposedMarginPct.toFixed(2)}% margin.`,
      };
    }
  }

  return null;
}

function solveWithResolvedParams(
  bom: FactoryBom,
  shock: MarginShockSummary,
  categoryMills: DomesticSupplier[],
  excludedSet: Set<string>,
  effectiveMaxLead: number,
  effectiveMaxSpecDelta: number | null,
  effectiveRegion: string | null,
  computeRelaxation: boolean
): SplitPlanOutcome {
  if (categoryMills.length === 0) {
    return {
      feasible: false,
      strategy: "NO_DOMESTIC_SUBSTITUTE",
      allocations: [],
      totalAllocatedQty: 0,
      totalMaterialCostIdr: 0,
      blendedUnitPriceIdr: 0,
      maxDeliveryDays: 0,
      proposedCogsPerUnitIdr: shock.shockedCogsPerUnitIdr,
      proposedMarginPct: shock.shockedMarginPct,
      marginRecoveredPts: 0,
      conflictNotes: [
        `Zero domestic mills exist in catalog for ${shock.exposedCategory}. Agent branched to import renegotiation and 3-scenario FX sensitivity escalation.`,
      ],
      smallestRelaxation: null,
    };
  }

  const conflictNotes: string[] = [];
  const eligible: Array<{ supplier: DomesticSupplier; deltaPct: number }> = [];

  for (const sup of categoryMills) {
    if (excludedSet.has(sup.supplierCode)) {
      conflictNotes.push(`Excluded ${sup.supplierName} per reviewer policy.`);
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
      smallestRelaxation: computeRelaxation
        ? findSmallestRelaxation(
            bom,
            shock,
            categoryMills,
            excludedSet,
            effectiveMaxLead,
            effectiveMaxSpecDelta,
            effectiveRegion
          )
        : null,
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

  for (const { supplier, deltaPct } of eligible) {
    if (supplier.moqQty <= shock.requiredQty && shock.requiredQty <= supplier.maxCapacityQty) {
      const line: AllocationLineItem = {
        supplierCode: supplier.supplierCode,
        supplierName: supplier.supplierName,
        region: supplier.region,
        materialLabel: supplier.materialLabel,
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
        otdRatePct: supplier.otdRatePct,
        defectRatePct: supplier.defectRatePct,
        hasTkdnCert: supplier.hasTkdnCert,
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
      smallestRelaxation: computeRelaxation
        ? findSmallestRelaxation(
            bom,
            shock,
            categoryMills,
            excludedSet,
            effectiveMaxLead,
            effectiveMaxSpecDelta,
            effectiveRegion
          )
        : null,
    };
  }

  const lines: AllocationLineItem[] = picked.map(({ supplier, deltaPct, qty }) => ({
    supplierCode: supplier.supplierCode,
    supplierName: supplier.supplierName,
    region: supplier.region,
    materialLabel: supplier.materialLabel,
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
    otdRatePct: supplier.otdRatePct,
    defectRatePct: supplier.defectRatePct,
    hasTkdnCert: supplier.hasTkdnCert,
    sampleLeadDays: supplier.sampleLeadDays,
  }));

  return finalizeSplitOutcome("SPLIT_ORDER", lines, bom, shock, conflictNotes);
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

  return solveWithResolvedParams(
    bom,
    shock,
    categoryMills,
    excludedSet,
    effectiveMaxLead,
    effectiveMaxSpecDelta,
    effectiveRegion,
    true
  );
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
      ["Quantities adjusted manually by Procurement Approver before HITL sign-off."]
    ),
  };
}
