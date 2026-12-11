import { SYNTHETIC_BOMS, SYNTHETIC_SUPPLIERS, FX_BENCHMARK } from "@/data/syntheticDataset";
import {
  computeBomMarginShock,
  formatIdr,
  parseUnstructuredSignal,
  solveSplitAllocation,
  type ProcurementRunState,
  type RunStatus,
  type TraceStep,
} from "@/lib/procurementEngine";

export function nowStamp(): string {
  return new Date().toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function makeCode(prefix: string): string {
  const suffix = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${suffix}`;
}

export function formatCompactMillions(amountIdr: number): string {
  const millions = Math.abs(amountIdr) / 1_000_000;
  const sign = amountIdr >= 0 ? "+" : "-";
  return `${sign}Rp ${millions.toFixed(1)}M`;
}

export function friendlyStatusLabel(status: RunStatus | undefined): string {
  switch (status) {
    case "ANALYZING":
      return "Checking prices...";
    case "REPLANNING":
      return "Updating mill plan...";
    case "WAITING_APPROVAL":
      return "Waiting for approval";
    case "DISPATCHED":
      return "Sample requested";
    case "INFEASIBLE":
      return "Needs adjustment";
    case "NO_DOMESTIC_SUBSTITUTE":
      return "No local mill found";
    default:
      return "Ready to check";
  }
}

export function friendlyStepTitle(stepType: TraceStep["stepType"]): string {
  switch (stepType) {
    case "SECURITY_GUARD":
      return "Safety check";
    case "REASONING":
      return "Read message";
    case "TOOL_CALL":
      return "Checked records";
    case "TOOL_RESULT":
      return "Calculated plan";
    case "HITL_LOCK":
      return "Paused for approval";
    case "HUMAN_DECISION":
      return "Manager decision";
    case "DISPATCH":
      return "Sent sample request";
    case "VENDOR_REPLY":
      return "Supplier replied";
  }
}

export function buildHumanBreakdown(step: TraceStep): Array<{ label: string; value: string }> {
  const p = step.payload;
  const rows: Array<{ label: string; value: string }> = [];

  if (typeof p.extracted_fx_idr === "number") {
    rows.push({ label: "USD exchange rate used", value: formatIdr(p.extracted_fx_idr) });
  }
  if (typeof p.supplier_price_hike_pct === "number") {
    rows.push({ label: "Supplier price increase", value: `+${p.supplier_price_hike_pct}%` });
  }
  if (typeof p.import_delay_days === "number") {
    rows.push({
      label: "Shipment delay",
      value: p.import_delay_days > 0 ? `${p.import_delay_days} days late` : "No delay mentioned",
    });
  }
  if (typeof p.spec_alias === "string" && p.spec_alias) {
    rows.push({ label: "Material matched", value: p.spec_alias });
  }
  if (Array.isArray(p.matched_flags) && p.matched_flags.length > 0) {
    rows.push({ label: "What was blocked", value: p.matched_flags.map(String).join(", ") });
    rows.push({ label: "Approval lock", value: "Still protected (nothing sent automatically)" });
  }
  if (Array.isArray(p.excluded_skus) && p.excluded_skus.length > 0) {
    const names = p.excluded_skus
      .map((item) =>
        typeof item === "object" && item !== null && "materialName" in item
          ? String((item as { materialName: unknown }).materialName)
          : String(item)
      )
      .join(", ");
    rows.push({ label: "Protected buyer items", value: names });
    rows.push({ label: "Reason", value: "Requires buyer approval before any change" });
  }
  if (typeof p.baseline_margin_pct === "number") {
    rows.push({ label: "Original profit margin", value: `${p.baseline_margin_pct.toFixed(1)}%` });
  }
  if (typeof p.shocked_margin_pct === "number") {
    rows.push({
      label: "Profit margin after hike",
      value: `${p.shocked_margin_pct.toFixed(1)}%`,
    });
  }
  if (Array.isArray(p.fx_sensitivity_band) && p.fx_sensitivity_band.length > 0) {
    const bandText = p.fx_sensitivity_band
      .map((pt) => {
        const o = pt as { label?: string; importMarginPct?: number };
        return `${o.label ?? ""}: ${typeof o.importMarginPct === "number" ? o.importMarginPct.toFixed(1) : "?"}%`;
      })
      .join(" | ");
    rows.push({ label: "If USD rate moves", value: bandText });
  }
  if (typeof p.required_qty === "number") {
    rows.push({
      label: "Quantity needed",
      value: p.required_qty.toLocaleString("id-ID"),
    });
  }
  if (typeof p.blended_unit_price_idr === "number" && p.blended_unit_price_idr > 0) {
    rows.push({
      label: "Average local mill price",
      value: formatIdr(p.blended_unit_price_idr),
    });
  }
  if (Array.isArray(p.allocations) && p.allocations.length > 0) {
    const allocText = p.allocations
      .map((a) => {
        const o = a as { supplier?: string; qty?: number; unit_price_idr?: number };
        const found = SYNTHETIC_SUPPLIERS.find((s) => s.supplierCode === o.supplier);
        const name = found ? found.supplierName.replace(" (Synthetic)", "") : o.supplier ?? "Mill";
        return `${name}: ${(o.qty ?? 0).toLocaleString("id-ID")} at ${formatIdr(o.unit_price_idr ?? 0)}`;
      })
      .join(" + ");
    rows.push({ label: "Mill split plan", value: allocText });
  }
  if (typeof p.smallest_relaxation === "object" && p.smallest_relaxation !== null) {
    const rel = p.smallest_relaxation as {
      currentLabel?: string;
      suggestedLabel?: string;
      rationale?: string;
    };
    rows.push({
      label: "Closest working adjustment",
      value: `Change ${rel.currentLabel ?? ""} to ${rel.suggestedLabel ?? ""}`,
    });
    if (rel.rationale) {
      rows.push({ label: "Effect", value: rel.rationale });
    }
  }
  if (Array.isArray(p.applied_rules) && p.applied_rules.length > 0) {
    rows.push({ label: "Applied manager rules", value: p.applied_rules.map(String).join("; ") });
  }
  if (typeof p.db_status === "string") {
    rows.push({
      label: "Current approval lock",
      value:
        p.db_status === "WAITING_APPROVAL"
          ? "Locked until Manager clicks Approve"
          : "Paused until limits are adjusted",
    });
  }
  if (typeof p.approved_by === "string") {
    rows.push({
      label: "Confirmed by",
      value: `${p.approved_by.replace(" (Synthetic)", "")} (Manager)`,
    });
  }
  if (typeof p.rfq_code === "string") {
    rows.push({ label: "Sample request number", value: p.rfq_code });
  }
  if (typeof p.sample_eta_days === "number") {
    rows.push({ label: "Expected sample arrival", value: `${p.sample_eta_days} business day(s)` });
  }
  if (typeof p.branch === "string" && p.branch === "NO_DOMESTIC_SUBSTITUTE_ESCALATION") {
    rows.push({
      label: "Recommended action",
      value: "Negotiate 50/50 currency-risk sharing with the current import supplier",
    });
  }

  if (rows.length === 0) {
    rows.push({ label: "Outcome", value: step.summary });
  }

  return rows;
}

export function buildInitialGarmentRun(fxRateOverrideIdr?: number): ProcurementRunState {
  const bom = SYNTHETIC_BOMS[0];
  const rawSignalText = bom.defaultShockNotice;
  const resolvedFx =
    typeof fxRateOverrideIdr === "number" && Number.isFinite(fxRateOverrideIdr) && fxRateOverrideIdr >= 10000
      ? fxRateOverrideIdr
      : FX_BENCHMARK.rateIdr;
  const signal = parseUnstructuredSignal(rawSignalText, resolvedFx);
  const shock = computeBomMarginShock(bom, signal.fxRateIdr, signal.supplierPriceHikePct);
  const plan = solveSplitAllocation(bom, shock, SYNTHETIC_SUPPLIERS, []);
  const runCode = "RUN-TP-2601";

  const traceSteps: TraceStep[] = [
    {
      id: `${runCode}-s-1`,
      stepOrder: 1,
      stepType: "REASONING",
      toolName: "parse_signal_and_spec_aliases",
      summary: `Read supplier message (+${signal.supplierPriceHikePct}% price hike, ${signal.importDelayDays}-day delay) and matched CM 30/1 to Combed Cotton 30s (180 GSM).`,
      payload: {
        extracted_fx_idr: signal.fxRateIdr,
        supplier_price_hike_pct: signal.supplierPriceHikePct,
        import_delay_days: signal.importDelayDays,
        spec_alias: signal.detectedSpecTerm,
      },
      latencyMs: 168,
      timestamp: "09:42:04",
    },
    {
      id: `${runCode}-s-2`,
      stepOrder: 2,
      stepType: "TOOL_CALL",
      toolName: "check_buyer_nomination_policy",
      summary:
        "Kept buyer-required branded labels untouched because only the buyer can approve changing them.",
      payload: { excluded_skus: shock.nominatedExcludedItems, swappable_sku: shock.exposedSku },
      latencyMs: 22,
      timestamp: "09:42:04",
    },
    {
      id: `${runCode}-s-3`,
      stepOrder: 3,
      stepType: "TOOL_RESULT",
      toolName: "compute_bom_margin_shock",
      summary: `Recalculated exact unit cost from ${formatIdr(shock.baselineCogsPerUnitIdr)} to ${formatIdr(shock.shockedCogsPerUnitIdr)}, dropping profit margin from ${shock.baselineMarginPct.toFixed(1)}% to ${shock.shockedMarginPct.toFixed(1)}%.`,
      payload: {
        baseline_margin_pct: shock.baselineMarginPct,
        shocked_margin_pct: shock.shockedMarginPct,
        fx_sensitivity_band: shock.fxSensitivityBand,
      },
      latencyMs: 18,
      timestamp: "09:42:05",
    },
    {
      id: `${runCode}-s-4`,
      stepOrder: 4,
      stepType: "TOOL_CALL",
      toolName: "query_local_substitutes",
      summary: `Found 4 Indonesian mills supplying matching fabric within your ${bom.shipDeadlineDays}-day shipping window.`,
      payload: { material_category: shock.exposedCategory, required_qty: shock.requiredQty },
      latencyMs: 49,
      timestamp: "09:42:05",
    },
    {
      id: `${runCode}-s-5`,
      stepOrder: 5,
      stepType: "TOOL_RESULT",
      toolName: "optimize_split_allocation",
      summary: `No single mill had enough stock, so the order was split across ${plan.allocations.length} local mills, bringing margin back to ${plan.proposedMarginPct.toFixed(1)}%.`,
      payload: {
        strategy: plan.strategy,
        blended_unit_price_idr: plan.blendedUnitPriceIdr,
        allocations: plan.allocations.map((a) => ({
          supplier: a.supplierCode,
          qty: a.allocatedQty,
          unit_price_idr: a.unitPriceIdr,
        })),
      },
      latencyMs: 31,
      timestamp: "09:42:05",
    },
    {
      id: `${runCode}-s-6`,
      stepOrder: 6,
      stepType: "HITL_LOCK",
      toolName: "trg_enforce_hitl_before_dispatch",
      summary:
        "Paused before sending anything to mills. Waiting for an Approver to review and confirm.",
      payload: {
        db_status: "WAITING_APPROVAL",
        required_role: "APPROVER",
        trigger: "trg_enforce_hitl_before_dispatch",
      },
      latencyMs: 11,
      timestamp: "09:42:06",
    },
  ];

  return {
    runCode,
    bomCode: bom.bomCode,
    submittedByRole: "OPERATOR",
    status: "WAITING_APPROVAL",
    replanIteration: 0,
    rawSignalText,
    signal,
    shock,
    plan,
    activeConstraints: [],
    traceSteps,
    dispatch: null,
    errorMessage: null,
  };
}
