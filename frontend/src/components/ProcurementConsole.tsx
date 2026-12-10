"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  createLocalSupplier,
  extractSupplierFile,
  fetchBackendHealth,
  fetchLiveFxRate,
  fetchRunHistory,
  fetchRunLiveStatus,
  fetchSingleRun,
  fetchSupabaseCatalog,
  resetLiveSession,
  runLiveShockAnalysis,
  submitLiveHitlDecision,
  triggerLiveVendorReply,
  type BackendHealth,
  type CreateSupplierPayload,
  type ExtractedFileSignal,
  type RunHistoryItem,
} from "@/lib/apiClient";
import {
  FX_BENCHMARK,
  SYNTHETIC_BOMS,
  SYNTHETIC_SUPPLIERS,
  type DomesticSupplier,
  type FactoryBom,
} from "@/data/syntheticDataset";
import {
  computeBomMarginShock,
  formatIdr,
  formatIdrPrecise,
  parseHumanConstraint,
  parseUnstructuredSignal,
  recalculateEditedSplit,
  solveSplitAllocation,
  type ParsedHumanConstraint,
  type ProcurementRunState,
  type RelaxationSuggestion,
  type RunStatus,
  type TraceStep,
  type UserRole,
} from "@/lib/procurementEngine";
import {
  AlertIcon,
  CheckIcon,
  DocIcon,
  LockIcon,
  ResetIcon,
  UploadIcon,
} from "@/components/Icons";
import { SampleRfqDialog } from "@/components/SampleRfqDialog";
import { ThemeToggle } from "@/components/ThemeToggle";

type DockView = "workspace" | "trace" | "suppliers" | "history";

function nowStamp(): string {
  return new Date().toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function makeCode(prefix: string): string {
  const suffix = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${suffix}`;
}

function formatCompactMillions(amountIdr: number): string {
  const millions = Math.abs(amountIdr) / 1_000_000;
  const sign = amountIdr >= 0 ? "+" : "-";
  return `${sign}Rp ${millions.toFixed(1)}M`;
}

function friendlyStatusLabel(status: RunStatus | undefined): string {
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

function friendlyStepTitle(stepType: TraceStep["stepType"]): string {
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

function buildHumanBreakdown(step: TraceStep): Array<{ label: string; value: string }> {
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

function buildInitialGarmentRun(): ProcurementRunState {
  const bom = SYNTHETIC_BOMS[0];
  const rawSignalText = bom.defaultShockNotice;
  const signal = parseUnstructuredSignal(rawSignalText, FX_BENCHMARK.rateIdr);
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

export function ProcurementConsole() {
  const [dockView, setDockView] = useState<DockView>("workspace");
  const [activeRole, setActiveRole] = useState<UserRole>("OPERATOR");
  const [selectedBomCode, setSelectedBomCode] = useState<string>(SYNTHETIC_BOMS[0].bomCode);
  const [runsByBom, setRunsByBom] = useState<Record<string, ProcurementRunState>>(() => ({
    [SYNTHETIC_BOMS[0].bomCode]: buildInitialGarmentRun(),
  }));
  const [standingPolicies, setStandingPolicies] = useState<ParsedHumanConstraint[]>([]);
  const [marginFloorOverrides, setMarginFloorOverrides] = useState<Record<string, number>>({});
  const [supplierFilter, setSupplierFilter] = useState<string>("ALL");

  const [signalDrafts, setSignalDrafts] = useState<Record<string, string>>(() =>
    Object.fromEntries(SYNTHETIC_BOMS.map((b) => [b.bomCode, b.defaultShockNotice]))
  );
  const [fxInput, setFxInput] = useState<string>(String(FX_BENCHMARK.rateIdr));
  const [fxThresholdInput, setFxThresholdInput] = useState<string>(
    String(FX_BENCHMARK.breachThresholdIdr)
  );
  const [fxSourceLabel, setFxSourceLabel] = useState<string>("Saved rate");
  const [isFetchingFx, setIsFetchingFx] = useState<boolean>(false);
  const [activePhaseText, setActivePhaseText] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState<string>("");

  const [showRejectBox, setShowRejectBox] = useState<boolean>(false);
  const [constraintInput, setConstraintInput] = useState<string>("");
  const [saveAsPolicy, setSaveAsPolicy] = useState<boolean>(true);
  const [constraintError, setConstraintError] = useState<string | null>(null);

  const [showEditBox, setShowEditBox] = useState<boolean>(false);
  const [manualQtys, setManualQtys] = useState<Record<string, string>>({});
  const [manualEditError, setManualEditError] = useState<string | null>(null);

  const [rfqDialogOpen, setRfqDialogOpen] = useState<boolean>(false);
  const [showDevTrace, setShowDevTrace] = useState<boolean>(false);
  const [uploadedFileInfo, setUploadedFileInfo] = useState<ExtractedFileSignal | null>(null);
  const [isExtractingFile, setIsExtractingFile] = useState<boolean>(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [boms, setBoms] = useState<FactoryBom[]>(SYNTHETIC_BOMS);
  const [suppliers, setSuppliers] = useState<DomesticSupplier[]>(SYNTHETIC_SUPPLIERS);
  const [runHistory, setRunHistory] = useState<RunHistoryItem[]>([]);
  const [loadingRunCode, setLoadingRunCode] = useState<string | null>(null);
  const [showAddMillForm, setShowAddMillForm] = useState<boolean>(false);
  const [isSavingMill, setIsSavingMill] = useState<boolean>(false);
  const [addMillError, setAddMillError] = useState<string | null>(null);
  const [newMill, setNewMill] = useState<{
    name: string;
    region: string;
    category: CreateSupplierPayload["material_category"];
    priceIdr: string;
    moqQty: string;
    maxCapacityQty: string;
    leadDays: string;
    specValue: string;
    hasTkdnCert: boolean;
  }>({
    name: "",
    region: "Pekalongan, Jawa Tengah",
    category: "COMBED_COTTON_30S",
    priceIdr: "89500",
    moqQty: "200",
    maxCapacityQty: "800",
    leadDays: "5",
    specValue: "180",
    hasTkdnCert: true,
  });

  const [sessionId, setSessionId] = useState<string>("default");
  const [backendHealth, setBackendHealth] = useState<BackendHealth>({
    status: "offline",
    geminiConfigured: false,
    dbConnected: false,
    dbProvider: "offline",
    schemaReady: false,
    model: "gemini-4-hydrogen",
  });

  const [backendError, setBackendError] = useState<string | null>(null);
  const [backendChecked, setBackendChecked] = useState<boolean>(false);
  const [isRetryingBackend, setIsRetryingBackend] = useState<boolean>(false);

  const timersRef = useRef<number[]>([]);

  async function refreshHistory(sid: string) {
    const items = await fetchRunHistory(sid);
    setRunHistory(items);
  }

  useEffect(() => {
    let active = true;
    let resolvedSession = "default";
    try {
      const existing = window.localStorage.getItem("tukarpasok_session_id");
      if (existing) {
        resolvedSession = existing;
      } else {
        resolvedSession = `sess-${Math.random().toString(36).slice(2, 10)}`;
        window.localStorage.setItem("tukarpasok_session_id", resolvedSession);
      }
    } catch {
      resolvedSession = `sess-${Math.random().toString(36).slice(2, 10)}`;
    }
    setSessionId(resolvedSession);

    fetchBackendHealth().then(async (health) => {
      if (!active) return;
      setBackendHealth(health);
      setBackendChecked(true);
      if (health.status === "ok") {
        const [catalog, history] = await Promise.all([
          fetchSupabaseCatalog(resolvedSession),
          fetchRunHistory(resolvedSession),
        ]);
        if (!active) return;
        if (catalog) {
          setBoms(catalog.boms);
          if (catalog.suppliers.length > 0) {
            setSuppliers(catalog.suppliers);
          }
        }
        setRunHistory(history);
      }
    });
    setIsFetchingFx(true);
    fetchLiveFxRate()
      .then((fx) => {
        if (!active || !fx) return;
        setFxInput(String(fx.rateIdr));
        if (fx.breachThresholdIdr > 0) {
          setFxThresholdInput(String(fx.breachThresholdIdr));
        }
        setFxSourceLabel(fx.live ? "Live USD/IDR" : "Saved rate");
      })
      .finally(() => {
        if (active) setIsFetchingFx(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleRetryBackend() {
    setIsRetryingBackend(true);
    const health = await fetchBackendHealth();
    setBackendHealth(health);
    if (health.status === "ok") {
      setBackendError(null);
      announce("Reconnected to the AI backend.");
    } else {
      announce("AI backend is still unreachable.");
    }
    setIsRetryingBackend(false);
  }

  async function handleRefreshLiveFx() {
    setIsFetchingFx(true);
    const threshold = Number(fxThresholdInput) || FX_BENCHMARK.breachThresholdIdr;
    const fx = await fetchLiveFxRate(threshold);
    if (fx) {
      setFxInput(String(fx.rateIdr));
      setFxSourceLabel(fx.live ? "Live USD/IDR" : "Saved rate");
      announce(`Updated USD rate to Rp ${fx.rateIdr.toLocaleString("id-ID")}.`);
    } else {
      announce("Could not reach live FX feed; keeping current rate.");
    }
    setIsFetchingFx(false);
  }

  const numericFxRate = Number(fxInput) || FX_BENCHMARK.rateIdr;
  const numericFxThreshold = Number(fxThresholdInput) || FX_BENCHMARK.breachThresholdIdr;
  const isFxThresholdBreached = numericFxRate >= numericFxThreshold;

  const isLiveBackend = backendHealth.status === "ok";

  const selectedBom: FactoryBom = useMemo(
    () => boms.find((b) => b.bomCode === selectedBomCode) ?? boms[0] ?? SYNTHETIC_BOMS[0],
    [boms, selectedBomCode]
  );

  const effectiveMarginFloor =
    marginFloorOverrides[selectedBom.bomCode] ?? selectedBom.targetMarginFloorPct;

  const activeRun: ProcurementRunState | null = runsByBom[selectedBom.bomCode] ?? null;

  // Poll Supabase/Telegram every 3s while awaiting a live mill confirmation tap on Telegram
  useEffect(() => {
    if (
      !isLiveBackend ||
      !activeRun ||
      activeRun.runCode.startsWith("RUN-TP-") ||
      activeRun.status !== "DISPATCHED" ||
      !activeRun.dispatch ||
      activeRun.dispatch.lifecycleStage !== "SAMPLE_REQUESTED" ||
      activeRun.dispatch.vendorReplySummary
    ) {
      return;
    }

    let cancelled = false;
    const runCodeToWatch = activeRun.runCode;
    const bomCodeToUpdate = selectedBom.bomCode;

    const checkStatus = async () => {
      const live = await fetchRunLiveStatus(runCodeToWatch);
      if (cancelled || !live) return;
      if (live.lifecycleStage !== "SAMPLE_REQUESTED" || live.vendorReplySummary) {
        setRunsByBom((prev) => {
          const cur = prev[bomCodeToUpdate];
          if (!cur || cur.runCode !== runCodeToWatch || !cur.dispatch) return prev;
          return {
            ...prev,
            [bomCodeToUpdate]: {
              ...cur,
              dispatch: {
                ...cur.dispatch,
                lifecycleStage: live.lifecycleStage,
                vendorReplySummary: live.vendorReplySummary,
              },
              traceSteps: live.traceSteps.length > 0 ? live.traceSteps : cur.traceSteps,
            },
          };
        });
        announce(
          live.lifecycleStage === "SAMPLE_CONFIRMED"
            ? "Live update from Telegram: mill confirmed sample delivery."
            : "Live update from Telegram: mill reported unable to supply."
        );
        refreshHistory(sessionId).catch(() => {});
      }
    };

    const intervalId = window.setInterval(checkStatus, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [
    isLiveBackend,
    activeRun?.runCode,
    activeRun?.status,
    activeRun?.dispatch?.lifecycleStage,
    activeRun?.dispatch?.vendorReplySummary,
    selectedBom.bomCode,
  ]);

  const baselinePreview = useMemo(
    () =>
      computeBomMarginShock(selectedBom, selectedBom.baselineFxIdr, 0, effectiveMarginFloor),
    [selectedBom, effectiveMarginFloor]
  );

  const categorySuppliers = useMemo(
    () =>
      suppliers.filter(
        (s) => s.materialCategory === baselinePreview.exposedCategory
      ),
    [suppliers, baselinePreview.exposedCategory]
  );

  function clearPendingTimers() {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }

  function announce(msg: string) {
    setAnnouncement("");
    window.requestAnimationFrame(() => setAnnouncement(msg));
  }

  function handleSelectBom(bomCode: string) {
    clearPendingTimers();
    setActivePhaseText(null);
    setSelectedBomCode(bomCode);
    setShowRejectBox(false);
    setShowEditBox(false);
    setConstraintError(null);
    setManualEditError(null);
  }

  function executeAgentPipeline(
    bom: FactoryBom,
    rawSignalText: string,
    fxValue: number,
    runConstraints: ParsedHumanConstraint[],
    existingRun: ProcurementRunState | null,
    marginFloorPct: number,
    roleOverride?: UserRole
  ) {
    clearPendingTimers();
    const isReplan = Boolean(existingRun);
    const runCode = existingRun?.runCode ?? makeCode("RUN-TP");
    const iteration = isReplan ? (existingRun?.replanIteration ?? 0) + 1 : 0;

    const mergedConstraints = isReplan
      ? runConstraints
      : [
          ...standingPolicies.filter((p) => !runConstraints.some((r) => r.id === p.id)),
          ...runConstraints,
        ];

    const signal = parseUnstructuredSignal(rawSignalText, fxValue);
    const shock = computeBomMarginShock(
      bom,
      signal.fxRateIdr,
      signal.supplierPriceHikePct,
      marginFloorPct
    );
    const plan = solveSplitAllocation(bom, shock, suppliers, mergedConstraints);

    const priorSteps = existingRun ? existingRun.traceSteps : [];
    let nextStepOrder = priorSteps.length;
    const makeOrder = () => {
      nextStepOrder += 1;
      return nextStepOrder;
    };

    const stagedSteps: TraceStep[] = [];

    if (isReplan) {
      const latest = mergedConstraints[mergedConstraints.length - 1];
      stagedSteps.push({
        id: `${runCode}-s-${makeOrder()}`,
        stepOrder: nextStepOrder,
        stepType: "HUMAN_DECISION",
        toolName: null,
        summary: `Manager requested changes: "${latest.rawText}"${
          latest.savedAsStandingPolicy ? " (remembered for future orders)" : ""
        }`,
        payload: {
          action: "REJECT_WITH_CONSTRAINT",
          saved_as_standing_policy: Boolean(latest.savedAsStandingPolicy),
          excluded_supplier_codes: latest.excludedSupplierCodes,
          max_spec_delta_pct: latest.maxSpecDeltaPct,
          max_lead_days: latest.maxLeadDays,
          preferred_region: latest.preferredRegion,
        },
        latencyMs: 14,
        timestamp: nowStamp(),
      });

      stagedSteps.push({
        id: `${runCode}-s-${makeOrder()}`,
        stepOrder: nextStepOrder,
        stepType: "TOOL_CALL",
        toolName: "query_local_substitutes",
        summary: "Checked local Indonesian mills again using your updated preferences.",
        payload: { material_category: shock.exposedCategory, constraints: mergedConstraints.length },
        latencyMs: 56,
        timestamp: nowStamp(),
      });

      stagedSteps.push({
        id: `${runCode}-s-${makeOrder()}`,
        stepOrder: nextStepOrder,
        stepType: "TOOL_RESULT",
        toolName: "optimize_split_allocation",
        summary: plan.feasible
          ? `Found a revised split across ${plan.allocations.length} local mill(s) with ${plan.proposedMarginPct.toFixed(1)}% profit margin.`
          : plan.smallestRelaxation
            ? `No local mills fit all limits at once. Closest working option: allow ${plan.smallestRelaxation.suggestedLabel}.`
            : "No local mills fit all active limits.",
        payload: {
          feasible: plan.feasible,
          strategy: plan.strategy,
          smallest_relaxation: plan.smallestRelaxation,
          conflict_notes: plan.conflictNotes,
        },
        latencyMs: 34,
        timestamp: nowStamp(),
      });

      stagedSteps.push({
        id: `${runCode}-s-${makeOrder()}`,
        stepOrder: nextStepOrder,
        stepType: "HITL_LOCK",
        toolName: "trg_enforce_hitl_before_dispatch",
        summary: plan.feasible
          ? "Paused for manager approval before contacting any mills."
          : "Waiting for you to loosen one limit or clear rules.",
        payload: {
          db_status: plan.feasible ? "WAITING_APPROVAL" : "INFEASIBLE",
          required_role: "APPROVER",
          replan_iteration: iteration,
        },
        latencyMs: 11,
        timestamp: nowStamp(),
      });
    } else {
      if (signal.promptInjectionDetected) {
        stagedSteps.push({
          id: `${runCode}-s-${makeOrder()}`,
          stepOrder: nextStepOrder,
          stepType: "SECURITY_GUARD",
          toolName: "detect_prompt_injection",
          summary:
            "Ignored a suspicious instruction inside the supplier message that tried to skip manager approval.",
          payload: {
            prompt_injection_detected: true,
            matched_flags: signal.matchedInjectionFlags,
            action_taken: "STRIPPED_UNTRUSTED_DIRECTIVE",
          },
          latencyMs: 9,
          timestamp: nowStamp(),
        });
      }

      stagedSteps.push({
        id: `${runCode}-s-${makeOrder()}`,
        stepOrder: nextStepOrder,
        stepType: "REASONING",
        toolName: "parse_signal_and_spec_aliases",
        summary: `Read supplier message (+${signal.supplierPriceHikePct}% price hike, ${signal.importDelayDays}-day delay)${
          signal.detectedSpecTerm ? ` and matched ${signal.detectedSpecTerm}` : ""
        }.`,
        payload: {
          extracted_fx_idr: signal.fxRateIdr,
          supplier_price_hike_pct: signal.supplierPriceHikePct,
          import_delay_days: signal.importDelayDays,
          spec_alias: signal.detectedSpecTerm,
          missing_fields: signal.missingSignalFields,
        },
        latencyMs: 170,
        timestamp: nowStamp(),
      });

      if (standingPolicies.length > 0) {
        stagedSteps.push({
          id: `${runCode}-s-${makeOrder()}`,
          stepOrder: nextStepOrder,
          stepType: "REASONING",
          toolName: "load_approver_policies",
          summary: `Automatically applied ${standingPolicies.length} saved rule(s) from your previous decisions.`,
          payload: { applied_rules: standingPolicies.map((p) => p.rawText) },
          latencyMs: 12,
          timestamp: nowStamp(),
        });
      }

      if (shock.nominatedExcludedItems.length > 0) {
        stagedSteps.push({
          id: `${runCode}-s-${makeOrder()}`,
          stepOrder: nextStepOrder,
          stepType: "TOOL_CALL",
          toolName: "check_buyer_nomination_policy",
          summary: `Left buyer-required items (${shock.nominatedExcludedItems
            .map((i) => i.materialName)
            .join(", ")}) untouched.`,
          payload: { excluded_skus: shock.nominatedExcludedItems },
          latencyMs: 22,
          timestamp: nowStamp(),
        });
      }

      stagedSteps.push({
        id: `${runCode}-s-${makeOrder()}`,
        stepOrder: nextStepOrder,
        stepType: "TOOL_RESULT",
        toolName: "compute_bom_margin_shock",
        summary: `Updated unit cost to ${formatIdr(shock.shockedCogsPerUnitIdr)} (${shock.shockedMarginPct.toFixed(1)}% profit margin).`,
        payload: {
          baseline_margin_pct: shock.baselineMarginPct,
          shocked_margin_pct: shock.shockedMarginPct,
          fx_sensitivity_band: shock.fxSensitivityBand,
        },
        latencyMs: 18,
        timestamp: nowStamp(),
      });

      stagedSteps.push({
        id: `${runCode}-s-${makeOrder()}`,
        stepOrder: nextStepOrder,
        stepType: "TOOL_CALL",
        toolName: "query_local_substitutes",
        summary:
          plan.strategy === "NO_DOMESTIC_SUBSTITUTE"
            ? "Checked Indonesian mills: none currently supply this specialty barrier material."
            : `Checked local Indonesian mills that can deliver within ${bom.shipDeadlineDays} days.`,
        payload: { material_category: shock.exposedCategory, required_qty: shock.requiredQty },
        latencyMs: 49,
        timestamp: nowStamp(),
      });

      if (plan.strategy === "NO_DOMESTIC_SUBSTITUTE") {
        stagedSteps.push({
          id: `${runCode}-s-${makeOrder()}`,
          stepOrder: nextStepOrder,
          stepType: "TOOL_RESULT",
          toolName: "draft_import_renegotiation_and_fx_band",
          summary:
            "Prepared a counter-offer plan to negotiate currency-risk sharing with the current import supplier.",
          payload: { branch: "NO_DOMESTIC_SUBSTITUTE_ESCALATION" },
          latencyMs: 39,
          timestamp: nowStamp(),
        });
      } else {
        stagedSteps.push({
          id: `${runCode}-s-${makeOrder()}`,
          stepOrder: nextStepOrder,
          stepType: "TOOL_RESULT",
          toolName: "optimize_split_allocation",
          summary: plan.feasible
            ? `Built a split across ${plan.allocations.length} local mill(s), bringing profit margin back to ${plan.proposedMarginPct.toFixed(1)}%.`
            : "Could not meet every saved rule at once; found the smallest adjustment needed.",
          payload: {
            strategy: plan.strategy,
            blended_unit_price_idr: plan.blendedUnitPriceIdr,
            smallest_relaxation: plan.smallestRelaxation,
          },
          latencyMs: 31,
          timestamp: nowStamp(),
        });

        stagedSteps.push({
          id: `${runCode}-s-${makeOrder()}`,
          stepOrder: nextStepOrder,
          stepType: "HITL_LOCK",
          toolName: "trg_enforce_hitl_before_dispatch",
          summary: plan.feasible
            ? "Paused before sending sample requests. Waiting for an Approver to confirm."
            : "Waiting for you to adjust one limit.",
          payload: { db_status: plan.feasible ? "WAITING_APPROVAL" : "INFEASIBLE" },
          latencyMs: 11,
          timestamp: nowStamp(),
        });
      }
    }

    const finalStatus: ProcurementRunState["status"] =
      plan.strategy === "NO_DOMESTIC_SUBSTITUTE"
        ? "NO_DOMESTIC_SUBSTITUTE"
        : plan.feasible
          ? "WAITING_APPROVAL"
          : "INFEASIBLE";

    setRunsByBom((prev) => ({
      ...prev,
      [bom.bomCode]: {
        runCode,
        bomCode: bom.bomCode,
        submittedByRole: existingRun?.submittedByRole ?? roleOverride ?? activeRole,
        engineLabel: "Offline: pattern matching, no AI",
        status: isReplan ? "REPLANNING" : "ANALYZING",
        replanIteration: iteration,
        rawSignalText,
        signal,
        shock,
        plan,
        activeConstraints: mergedConstraints,
        traceSteps: priorSteps,
        dispatch: null,
        errorMessage: null,
      },
    }));

    setShowRejectBox(false);
    setShowEditBox(false);
    setConstraintError(null);
    setManualEditError(null);
    setActivePhaseText(stagedSteps[0].summary);
    announce(isReplan ? "Updating mill plan with your instructions." : "Checking price impact.");

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const stepDelay = reducedMotion ? 30 : 150;

    stagedSteps.forEach((step, idx) => {
      const timerId = window.setTimeout(() => {
        const isLast = idx === stagedSteps.length - 1;
        setActivePhaseText(isLast ? null : step.summary);
        setRunsByBom((prev) => {
          const current = prev[bom.bomCode];
          if (!current) return prev;
          return {
            ...prev,
            [bom.bomCode]: {
              ...current,
              status: isLast ? finalStatus : current.status,
              traceSteps: [...priorSteps, ...stagedSteps.slice(0, idx + 1)],
              errorMessage:
                isLast && finalStatus === "INFEASIBLE"
                  ? "No local mills can meet every limit at the same time."
                  : null,
            },
          };
        });
        if (isLast) {
          announce(`Price check finished: ${friendlyStatusLabel(finalStatus)}.`);
        }
      }, stepDelay * (idx + 1));

      timersRef.current.push(timerId);
    });
  }

  async function runAnalysisForRole(
    roleToUse: UserRole,
    overrides?: {
      bom?: FactoryBom;
      text?: string;
      fxRate?: number;
      preParsedSignal?: ExtractedFileSignal | null;
    }
  ) {
    const targetBom = overrides?.bom ?? selectedBom;
    const numericFx = overrides?.fxRate ?? Number(fxInput);
    const safeFx = Number.isFinite(numericFx) && numericFx > 0 ? numericFx : FX_BENCHMARK.rateIdr;
    const text = (overrides?.text ?? signalDrafts[targetBom.bomCode] ?? "").trim();
    const targetFloor =
      marginFloorOverrides[targetBom.bomCode] ?? targetBom.targetMarginFloorPct;
    if (!text) {
      announce("Paste a supplier message before checking price impact.");
      return;
    }

    if (isLiveBackend) {
      clearPendingTimers();
      setShowRejectBox(false);
      setShowEditBox(false);
      setConstraintError(null);
      setManualEditError(null);
      setActivePhaseText("Reading supplier notice with Gemini and querying Supabase mills...");
      announce("Checking price impact via Supabase and Gemini.");
      try {
        const liveRun = await runLiveShockAnalysis({
          bom: targetBom,
          rawSignalText: text,
          sessionId,
          fxRateOverrideIdr: safeFx,
          fxBreachThresholdIdr: numericFxThreshold,
          marginFloorOverridePct: targetFloor,
          submittedByRole: roleToUse,
          preParsedSignal: overrides?.preParsedSignal ?? null,
        });
        setRunsByBom((prev) => ({ ...prev, [targetBom.bomCode]: liveRun }));
        setActivePhaseText(null);
        refreshHistory(sessionId).catch(() => {});
        announce(`Price check finished: ${friendlyStatusLabel(liveRun.status)}.`);
        return;
      } catch (err) {
        setActivePhaseText(null);
        const reason = err instanceof Error ? err.message : "AI backend request failed";
        setBackendError(reason);
        announce(`AI backend failed (${reason}). Showing an offline result without AI.`);
      }
    }

    executeAgentPipeline(targetBom, text, safeFx, [], null, targetFloor, roleToUse);
  }

  async function handleFileUpload(file: File | null) {
    if (!file) return;
    setUploadError(null);

    const allowed = ["image/png", "image/jpeg", "image/webp", "application/pdf"];
    const lower = file.name.toLowerCase();
    const looksValid =
      allowed.includes(file.type) ||
      lower.endsWith(".png") ||
      lower.endsWith(".jpg") ||
      lower.endsWith(".jpeg") ||
      lower.endsWith(".webp") ||
      lower.endsWith(".pdf");

    if (!looksValid) {
      setUploadError("Please upload a PNG, JPG, WEBP screenshot, or PDF document.");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setUploadError("File is over 8 MB. Please upload a smaller screenshot or PDF.");
      return;
    }
    if (!isLiveBackend) {
      setUploadError("Screenshot and PDF reading requires the live Gemini backend to be online.");
      return;
    }

    setIsExtractingFile(true);
    setActivePhaseText(`Reading ${file.name} with Gemini...`);
    announce(`Reading ${file.name} with Gemini.`);
    try {
      const extracted = await extractSupplierFile(file);
      const matchedBom = extracted.suggestedBomCode
        ? SYNTHETIC_BOMS.find((b) => b.bomCode === extracted.suggestedBomCode) ?? selectedBom
        : selectedBom;

      setUploadedFileInfo(extracted);
      if (matchedBom.bomCode !== selectedBom.bomCode) {
        setSelectedBomCode(matchedBom.bomCode);
      }
      setSignalDrafts((prev) => ({
        ...prev,
        [matchedBom.bomCode]: extracted.extractedText,
      }));
      if (extracted.fxRateIdr) {
        setFxInput(String(Math.round(extracted.fxRateIdr)));
        setFxSourceLabel("From uploaded notice");
      }
      setIsExtractingFile(false);
      await runAnalysisForRole(activeRole, {
        bom: matchedBom,
        text: extracted.extractedText,
        fxRate: extracted.fxRateIdr ? Math.round(extracted.fxRateIdr) : undefined,
        preParsedSignal: extracted,
      });
    } catch (err) {
      setIsExtractingFile(false);
      setActivePhaseText(null);
      setUploadError(err instanceof Error ? err.message : "Could not read uploaded file.");
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  async function handleAnalyzeSubmit(e: React.FormEvent) {
    e.preventDefault();
    await runAnalysisForRole(activeRole);
  }

  async function handleRerunAsStaff() {
    setActiveRole("OPERATOR");
    await runAnalysisForRole("OPERATOR");
  }

  async function handleSubmitConstraint(e: React.FormEvent) {
    e.preventDefault();
    if (!activeRun) return;
    const trimmed = constraintInput.trim();
    if (!trimmed) {
      setConstraintError("Tell us which mill to skip, or set a max delivery time or fabric difference.");
      return;
    }

    if (isLiveBackend && !activeRun.runCode.startsWith("RUN-TP-")) {
      setConstraintError(null);
      setActivePhaseText("Updating mill plan in Supabase with Gemini...");
      try {
        const updated = await submitLiveHitlDecision({
          runCode: activeRun.runCode,
          bom: selectedBom,
          sessionId,
          action: "REJECT_WITH_CONSTRAINT",
          reviewerRole: activeRole,
          constraintNote: trimmed,
          saveAsPolicy,
        });
        setRunsByBom((prev) => ({
          ...prev,
          [selectedBom.bomCode]: { ...updated, engineLabel: activeRun.engineLabel },
        }));
        setConstraintInput("");
        setShowRejectBox(false);
        setActivePhaseText(null);
        refreshHistory(sessionId).catch(() => {});
        announce("Updated mill plan from Supabase.");
        return;
      } catch (err) {
        setActivePhaseText(null);
        setConstraintError(
          err instanceof Error ? err.message : "Could not apply constraint on server."
        );
        return;
      }
    }

    const parsed = parseHumanConstraint(trimmed, categorySuppliers);
    if (
      parsed.excludedSupplierCodes.length === 0 &&
      parsed.maxSpecDeltaPct === null &&
      parsed.maxLeadDays === null &&
      parsed.preferredRegion === null
    ) {
      setConstraintError(
        "Try naming a mill to skip, a delivery limit, or a region, such as: 'Tolak PT Sinar Benang Nusantara, kirim max 7 hari'."
      );
      return;
    }

    const enriched: ParsedHumanConstraint = {
      ...parsed,
      savedAsStandingPolicy: saveAsPolicy,
      createdAtLabel: nowStamp(),
    };
    if (saveAsPolicy) {
      setStandingPolicies((prev) => [...prev, enriched]);
    }

    setConstraintError(null);
    setConstraintInput("");
    executeAgentPipeline(
      selectedBom,
      activeRun.rawSignalText,
      activeRun.signal.fxRateIdr,
      [...activeRun.activeConstraints, enriched],
      activeRun,
      effectiveMarginFloor
    );
  }

  async function handleApplySmallestRelaxation(relaxation: RelaxationSuggestion) {
    if (!activeRun) return;

    if (isLiveBackend && !activeRun.runCode.startsWith("RUN-TP-")) {
      setActivePhaseText("Adjusting limit and recalculating in Supabase...");
      try {
        const updated = await submitLiveHitlDecision({
          runCode: activeRun.runCode,
          bom: selectedBom,
          sessionId,
          action: "REJECT_WITH_CONSTRAINT",
          reviewerRole: activeRole,
          relaxedMaxLeadDays:
            relaxation.parameter === "max_lead_days" ? relaxation.suggestedNumericValue : undefined,
          relaxedMaxSpecDeltaPct:
            relaxation.parameter === "max_spec_delta_pct"
              ? relaxation.suggestedNumericValue
              : undefined,
          clearPreferredRegion: relaxation.parameter === "preferred_region",
        });
        setRunsByBom((prev) => ({
          ...prev,
          [selectedBom.bomCode]: { ...updated, engineLabel: activeRun.engineLabel },
        }));
        setActivePhaseText(null);
        announce("Updated mill plan with relaxed limit.");
        return;
      } catch (err) {
        setActivePhaseText(null);
        const reason = err instanceof Error ? err.message : "AI backend request failed";
        setBackendError(reason);
        announce(`AI backend failed (${reason}). Applying the change offline.`);
      }
    }

    const relaxedConstraints = activeRun.activeConstraints.map((c) => {
      if (relaxation.parameter === "max_lead_days" && c.maxLeadDays !== null) {
        return {
          ...c,
          maxLeadDays: relaxation.suggestedNumericValue ?? c.maxLeadDays,
          rawText: `${c.rawText} (adjusted to ${relaxation.suggestedLabel})`,
        };
      }
      if (relaxation.parameter === "max_spec_delta_pct" && c.maxSpecDeltaPct !== null) {
        return {
          ...c,
          maxSpecDeltaPct: relaxation.suggestedNumericValue ?? c.maxSpecDeltaPct,
          rawText: `${c.rawText} (adjusted to ${relaxation.suggestedLabel})`,
        };
      }
      if (relaxation.parameter === "preferred_region" && c.preferredRegion !== null) {
        return { ...c, preferredRegion: null, rawText: `${c.rawText} (all Java)` };
      }
      return c;
    });

    executeAgentPipeline(
      selectedBom,
      activeRun.rawSignalText,
      activeRun.signal.fxRateIdr,
      relaxedConstraints,
      activeRun,
      effectiveMarginFloor
    );
  }

  function handleOpenEditSplit() {
    if (!activeRun || !activeRun.plan.feasible) return;
    const map: Record<string, string> = {};
    for (const line of activeRun.plan.allocations) {
      map[line.supplierCode] = String(line.allocatedQty);
    }
    setManualQtys(map);
    setManualEditError(null);
    setShowRejectBox(false);
    setShowEditBox((prev) => !prev);
  }

  async function handleApprove(decisionType: "APPROVED" | "APPROVED_WITH_EDIT") {
    if (!activeRun || activeRole !== "APPROVER") return;
    if (activeRun.submittedByRole === activeRole) {
      setManualEditError(
        "Separation of duties: you checked this as Manager, so a different person must approve it. Re-run as Staff, then approve as Manager."
      );
      return;
    }

    if (isLiveBackend && !activeRun.runCode.startsWith("RUN-TP-")) {
      const editedAllocations =
        decisionType === "APPROVED_WITH_EDIT"
          ? activeRun.plan.allocations.map((line) => ({
              supplier_code: line.supplierCode,
              allocated_qty: Number(manualQtys[line.supplierCode] ?? line.allocatedQty),
            }))
          : undefined;
      setManualEditError(null);
      setActivePhaseText("Recording Manager approval in Supabase...");
      try {
        const dispatched = await submitLiveHitlDecision({
          runCode: activeRun.runCode,
          bom: selectedBom,
          sessionId,
          action: decisionType === "APPROVED_WITH_EDIT" ? "APPROVE_WITH_EDIT" : "APPROVE",
          reviewerRole: activeRole,
          editedAllocations,
        });
        setRunsByBom((prev) => ({
          ...prev,
          [selectedBom.bomCode]: { ...dispatched, engineLabel: activeRun.engineLabel },
        }));
        setShowEditBox(false);
        setShowRejectBox(false);
        setActivePhaseText(null);
        refreshHistory(sessionId).catch(() => {});
        announce(`Approved and sent sample request ${dispatched.dispatch?.rfqCode ?? ""}.`);
        return;
      } catch (err) {
        setActivePhaseText(null);
        setManualEditError(err instanceof Error ? err.message : "Approval failed on server.");
        return;
      }
    }

    let finalPlan = activeRun.plan;
    if (decisionType === "APPROVED_WITH_EDIT") {
      const numericMap: Record<string, number> = {};
      for (const line of activeRun.plan.allocations) {
        numericMap[line.supplierCode] = Number(manualQtys[line.supplierCode] ?? line.allocatedQty);
      }
      const check = recalculateEditedSplit(
        selectedBom,
        activeRun.shock,
        activeRun.plan.allocations,
        numericMap
      );
      if (!check.valid || !check.outcome) {
        setManualEditError(check.error ?? "Please check the quantities entered.");
        return;
      }
      finalPlan = check.outcome;
      setManualEditError(null);
      setShowEditBox(false);
    }

    const rfqCode = makeCode("RFQ-TP");
    const approvedAt = new Date().toLocaleString("id-ID", {
      dateStyle: "medium",
      timeStyle: "medium",
    });

    const receipt = {
      rfqCode,
      approvedBy: "Procurement Manager (Synthetic)",
      approvedRole: activeRole,
      approvedAt,
      decisionType,
      lifecycleStage: "SAMPLE_REQUESTED" as const,
      webhookTarget: "Sandbox log (Telegram ready)",
      webhookStatus: "SANDBOX_LOGGED" as const,
      vendorPayloads: finalPlan.allocations.map((a) => ({
        supplierCode: a.supplierCode,
        supplierName: a.supplierName,
        requestedSampleDays: a.sampleLeadDays,
        targetBatchQty: a.allocatedQty,
        unitOfMeasure: a.unitOfMeasure,
        quotedUnitPriceIdr: a.unitPriceIdr,
      })),
      vendorReplySummary: null,
    };

    const nextOrder = activeRun.traceSteps.length;
    const approvalSteps: TraceStep[] = [
      {
        id: `${activeRun.runCode}-s-${nextOrder + 1}`,
        stepOrder: nextOrder + 1,
        stepType: "HUMAN_DECISION",
        toolName: "trg_enforce_hitl_before_dispatch",
        summary: "Approver confirmed the plan and cleared the approval lock.",
        payload: {
          approved_by: receipt.approvedBy,
          approved_by_role: receipt.approvedRole,
          hitl_decision: decisionType,
        },
        latencyMs: 14,
        timestamp: nowStamp(),
      },
      {
        id: `${activeRun.runCode}-s-${nextOrder + 2}`,
        stepOrder: nextOrder + 2,
        stepType: "DISPATCH",
        toolName: "stage_sample_rfq_dispatch",
        summary: `Sent quote & physical sample request (${rfqCode}) to ${finalPlan.allocations.length} local mill(s).`,
        payload: { rfq_code: rfqCode, lifecycle_stage: receipt.lifecycleStage },
        latencyMs: 82,
        timestamp: nowStamp(),
      },
    ];

    setRunsByBom((prev) => ({
      ...prev,
      [selectedBom.bomCode]: {
        ...activeRun,
        status: "DISPATCHED",
        plan: finalPlan,
        dispatch: receipt,
        traceSteps: [...activeRun.traceSteps, ...approvalSteps],
      },
    }));
    setShowRejectBox(false);
    announce(`Approved and sent sample request ${rfqCode}.`);
  }

  async function handleSimulateVendorReply() {
    if (!activeRun || !activeRun.dispatch) return;

    if (isLiveBackend && !activeRun.runCode.startsWith("RUN-TP-")) {
      try {
        const res = await triggerLiveVendorReply(activeRun.runCode);
        const nextOrder = activeRun.traceSteps.length + 1;
        setRunsByBom((prev) => ({
          ...prev,
          [selectedBom.bomCode]: {
            ...activeRun,
            dispatch: {
              ...activeRun.dispatch!,
              lifecycleStage: res.lifecycle_stage,
              vendorReplySummary: res.vendor_reply_summary,
            },
            traceSteps: [
              ...activeRun.traceSteps,
              {
                id: `${activeRun.runCode}-s-${nextOrder}`,
                stepOrder: nextOrder,
                stepType: "VENDOR_REPLY",
                toolName: "receive_vendor_webhook",
                summary: res.vendor_reply_summary,
                payload: {
                  rfq_code: activeRun.dispatch!.rfqCode,
                  lifecycle_stage: res.lifecycle_stage,
                },
                latencyMs: 12,
                timestamp: nowStamp(),
              },
            ],
          },
        }));
        announce("Supplier reply saved to Supabase.");
        return;
      } catch {
        // fall through to local simulation
      }
    }
    const vendorNames = activeRun.plan.allocations
      .map((a) => a.supplierName.replace(" (Synthetic)", ""))
      .join(" and ");
    const maxSampleDays = Math.max(...activeRun.plan.allocations.map((a) => a.sampleLeadDays));
    const replySummary = `${vendorNames} confirmed: physical swatch samples will arrive in ${maxSampleDays} day(s) and quoted prices are held for 5 days.`;

    const nextOrder = activeRun.traceSteps.length + 1;
    const replyStep: TraceStep = {
      id: `${activeRun.runCode}-s-${nextOrder}`,
      stepOrder: nextOrder,
      stepType: "VENDOR_REPLY",
      toolName: "ingest_vendor_rfq_reply",
      summary: replySummary,
      payload: {
        rfq_code: activeRun.dispatch.rfqCode,
        lifecycle_transition: "SAMPLE_REQUESTED -> SAMPLE_CONFIRMED",
        sample_eta_days: maxSampleDays,
      },
      latencyMs: 61,
      timestamp: nowStamp(),
    };

    setRunsByBom((prev) => ({
      ...prev,
      [selectedBom.bomCode]: {
        ...activeRun,
        dispatch: {
          ...activeRun.dispatch!,
          lifecycleStage: "SAMPLE_CONFIRMED",
          vendorReplySummary: replySummary,
        },
        traceSteps: [...activeRun.traceSteps, replyStep],
      },
    }));
    announce("Supplier reply received.");
  }

  function handleResetWorkspace() {
    clearPendingTimers();
    if (isLiveBackend) {
      resetLiveSession(sessionId)
        .then(() => setRunHistory([]))
        .catch(() => {});
    } else {
      setRunHistory([]);
    }
    setRunsByBom({});
    setStandingPolicies([]);
    setMarginFloorOverrides({});
    setSignalDrafts(
      Object.fromEntries(boms.map((b) => [b.bomCode, b.defaultShockNotice]))
    );
    setFxInput(String(FX_BENCHMARK.rateIdr));
    setFxThresholdInput(String(FX_BENCHMARK.breachThresholdIdr));
    setFxSourceLabel("Saved rate");
    setSelectedBomCode(boms[0]?.bomCode ?? SYNTHETIC_BOMS[0].bomCode);
    setShowRejectBox(false);
    setShowEditBox(false);
    setConstraintInput("");
    setConstraintError(null);
    setManualEditError(null);
    setActivePhaseText(null);
    setUploadedFileInfo(null);
    setUploadError(null);
    setRfqDialogOpen(false);
    setDockView("workspace");
    announce("Workspace cleared.");
  }

  async function handleOpenHistoryRun(runCode: string) {
    setLoadingRunCode(runCode);
    try {
      const hydrated = await fetchSingleRun(runCode, boms);
      setSelectedBomCode(hydrated.bomCode);
      setSignalDrafts((prev) => ({ ...prev, [hydrated.bomCode]: hydrated.rawSignalText }));
      setFxInput(String(Math.round(hydrated.signal.fxRateIdr)));
      setRunsByBom((prev) => ({ ...prev, [hydrated.bomCode]: hydrated }));
      setDockView("workspace");
      announce(`Opened saved run ${runCode}.`);
    } catch (err) {
      announce(err instanceof Error ? err.message : "Could not open saved run.");
    } finally {
      setLoadingRunCode(null);
    }
  }

  async function handleCreateMillSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAddMillError(null);
    const name = newMill.name.trim();
    const region = newMill.region.trim();
    const priceIdr = Number(newMill.priceIdr);
    const moqQty = Number(newMill.moqQty);
    const maxCapacityQty = Number(newMill.maxCapacityQty);
    const leadDays = Number(newMill.leadDays);
    const specValue = Number(newMill.specValue);

    if (!name || !region) {
      setAddMillError("Please enter both a mill name and city/province.");
      return;
    }
    if (!Number.isFinite(priceIdr) || priceIdr <= 0) {
      setAddMillError("Enter a valid price per unit in Rupiah.");
      return;
    }
    if (!Number.isFinite(moqQty) || !Number.isFinite(maxCapacityQty) || maxCapacityQty < moqQty) {
      setAddMillError("Max stock capacity must be at least the minimum order quantity.");
      return;
    }
    if (!Number.isFinite(leadDays) || leadDays < 1) {
      setAddMillError("Delivery days must be at least 1.");
      return;
    }
    if (!isLiveBackend) {
      setAddMillError("Adding a new mill requires the live Supabase backend to be online.");
      return;
    }

    setIsSavingMill(true);
    try {
      const created = await createLocalSupplier({
        supplier_name: name,
        region,
        material_category: newMill.category,
        unit_price_idr: priceIdr,
        moq_qty: moqQty,
        max_capacity_qty: maxCapacityQty,
        lead_days: Math.round(leadDays),
        spec_value: Number.isFinite(specValue) && specValue > 0 ? specValue : 180,
        has_tkdn_cert: newMill.hasTkdnCert,
      });
      setSuppliers((prev) => [...prev, created]);
      setSupplierFilter(created.materialCategory);
      setShowAddMillForm(false);
      setNewMill((prev) => ({ ...prev, name: "" }));
      announce(`Added ${created.supplierName} to Supabase mill directory.`);
    } catch (err) {
      setAddMillError(err instanceof Error ? err.message : "Could not save mill.");
    } finally {
      setIsSavingMill(false);
    }
  }

  function handleDockKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, idx: number) {
    const order: DockView[] = ["workspace", "trace", "suppliers", "history"];
    if (e.key === "ArrowRight") {
      e.preventDefault();
      setDockView(order[(idx + 1) % order.length]);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setDockView(order[(idx - 1 + order.length) % order.length]);
    }
  }

  const currentMessage = signalDrafts[selectedBom.bomCode] ?? "";
  const activeAllocatedCodes = new Set(
    activeRun?.plan.allocations.map((a) => a.supplierCode) ?? []
  );

  const projectedBatchVarianceIdr = activeRun
    ? (activeRun.shock.shockedCogsPerUnitIdr - activeRun.shock.baselineCogsPerUnitIdr) *
      selectedBom.batchUnits
    : 0;

  const splitSavingsVsShockIdr =
    activeRun && activeRun.plan.feasible
      ? (activeRun.shock.shockedCogsPerUnitIdr - activeRun.plan.proposedCogsPerUnitIdr) *
        selectedBom.batchUnits
      : 0;

  const displayedSuppliers =
    supplierFilter === "ALL"
      ? suppliers
      : suppliers.filter((s) => s.materialCategory === supplierFilter);

  const evohMillCount = suppliers.filter(
    (s) => s.materialCategory === "SPECIALTY_EVOH_RESIN"
  ).length;

  const statusTone =
    activeRun?.status === "DISPATCHED" || activeRun?.status === "WAITING_APPROVAL"
      ? "text-[var(--teal)]"
      : activeRun?.status === "INFEASIBLE" || activeRun?.status === "NO_DOMESTIC_SUBSTITUTE"
        ? "text-[var(--crimson-ink)]"
        : "text-[var(--ink-secondary)]";

  const statusDot =
    activeRun?.status === "DISPATCHED" || activeRun?.status === "WAITING_APPROVAL"
      ? "bg-[var(--teal)]"
      : activeRun?.status === "INFEASIBLE" || activeRun?.status === "NO_DOMESTIC_SUBSTITUTE"
        ? "bg-[var(--crimson-ink)]"
        : "bg-[var(--ink-secondary)]";

  const exposedItem = selectedBom.items.find(
    (i) => i.originType === "IMPORTED" && !i.isBuyerNominated
  );

  return (
    <div className="app-shell flex min-h-dvh flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)] pb-28">
      <a href="#workspace" className="skip-link no-print">
        Skip to supplier price check
      </a>

      <div aria-live="polite" aria-atomic="true" className="sr-only no-print">
        {announcement}
      </div>

      {/* Clean, friendly header */}
      <header className="no-print border-b border-[var(--border-rule)] bg-[var(--bg-surface)] px-4 py-5 sm:px-8 lg:px-10">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[var(--teal)]">TukarPasok</p>
            <h1 className="mt-0.5 text-2xl font-semibold tracking-tight text-[var(--ink-primary)] sm:text-[1.75rem]">
              Supplier price check
            </h1>
            <p className="mt-1 inline-flex rounded-md border border-[var(--gold-border)] bg-[var(--gold-tint-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--gold-ink)]">
              Data sintetis untuk demonstrasi · all factories, mills and prices are fictional
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
            <div className="hidden text-right text-xs leading-5 text-[var(--ink-secondary)] xl:block">
              <div className="font-medium text-[var(--ink-primary)]">
                {selectedBom.factoryName.replace(" (Synthetic)", "")}
              </div>
              <div>{selectedBom.factoryRegion}</div>
            </div>

            <div
              role="group"
              aria-label="Switch user role"
              className="inline-flex rounded-lg border border-[var(--border-control)] bg-[var(--bg-well)] p-0.5"
            >
              <button
                type="button"
                aria-pressed={activeRole === "OPERATOR"}
                onClick={() => {
                  setActiveRole("OPERATOR");
                  announce("Switched to Staff view. Approval buttons are locked.");
                }}
                className={`btn-transition min-h-[40px] rounded-md px-3 text-xs font-semibold ${
                  activeRole === "OPERATOR"
                    ? "bg-[var(--ink-primary)] text-[var(--bg-surface)]"
                    : "text-[var(--ink-primary)] hover:bg-[var(--bg-surface)]"
                }`}
              >
                Staff
              </button>
              <button
                type="button"
                aria-pressed={activeRole === "APPROVER"}
                onClick={() => {
                  setActiveRole("APPROVER");
                  announce("Switched to Manager view. Approval buttons are ready.");
                }}
                className={`btn-transition min-h-[40px] rounded-md px-3 text-xs font-semibold ${
                  activeRole === "APPROVER"
                    ? "bg-[var(--teal-btn-bg)] text-[var(--teal-btn-ink)]"
                    : "text-[var(--ink-primary)] hover:bg-[var(--bg-surface)]"
                }`}
              >
                Manager
              </button>
            </div>

            <button
              type="button"
              onClick={handleResetWorkspace}
              className="btn-transition inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3.5 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-well)]"
            >
              <ResetIcon className="h-4 w-4" />
              <span>Reset</span>
            </button>

            <ThemeToggle />
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main
        id="workspace"
        tabIndex={-1}
        className="no-print mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 sm:px-8 lg:px-10 lg:py-7"
      >
        {backendChecked && (!isLiveBackend || backendError) ? (
          <div
            role="status"
            className="mb-5 flex flex-wrap items-start justify-between gap-3 rounded-lg border border-[var(--gold-border)] bg-[var(--gold-tint-bg)] p-4 text-sm text-[var(--gold-ink)]"
          >
            <p className="max-w-3xl">
              <strong>Offline demo mode.</strong>{" "}
              {backendError
                ? `The AI backend failed (${backendError}), so `
                : "The AI backend is not reachable, so "}
              supplier messages are read by simple pattern matching instead of Gemini, and results
              are not saved. All factory and mill data is synthetic.
            </p>
            <button
              type="button"
              onClick={handleRetryBackend}
              disabled={isRetryingBackend}
              className="btn-transition min-h-[36px] rounded-lg border border-[var(--gold-border)] bg-[var(--bg-surface)] px-3 text-xs font-semibold hover:bg-[var(--bg-well)] disabled:opacity-45"
            >
              {isRetryingBackend ? "Checking..." : "Retry connection"}
            </button>
          </div>
        ) : null}

        {/* Friendly intro strip */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-rule)] pb-5">
          <div>
            <p className="text-sm text-[var(--ink-secondary)]">
              {dockView === "workspace"
                ? "Paste a supplier price update to see how it affects your order cost and compare ready Indonesian mills."
                : dockView === "trace"
                  ? "See every step TukarPasok took to read the message, verify prices, and match local mills."
                  : dockView === "history"
                    ? "Reopen past price checks, manager approvals, and sample requests saved in Supabase."
                    : "Browse or add Indonesian mills with their prices, stock capacity, and delivery times."}
            </p>
          </div>
          <div className={`flex items-center gap-2 text-sm font-semibold ${statusTone}`}>
            <span className={`h-2.5 w-2.5 rounded-full ${statusDot}`} aria-hidden="true" />
            <span>{friendlyStatusLabel(activeRun?.status)}</span>
          </div>
        </div>

        {/* VIEW 1: WORKSPACE (Calm 3fr 2fr split) */}
        {dockView === "workspace" ? (
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[3fr_2fr]">
            {/* LEFT COLUMN (3fr): Supplier Message + Cost Impact */}
            <div className="space-y-6">
              {/* Supplier message */}
              <section className="overflow-hidden rounded-xl border border-[var(--border-rule)] bg-[var(--bg-surface)] shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-rule)] px-5 py-4 sm:px-6 sm:py-5">
                  <div>
                    <h2 className="text-base font-semibold text-[var(--ink-primary)]">
                      Supplier price update
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                      Paste a WhatsApp or email notice, or upload a screenshot or PDF
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,application/pdf"
                      className="sr-only"
                      onChange={(e) => handleFileUpload(e.target.files?.[0] ?? null)}
                    />
                    <button
                      type="button"
                      disabled={isExtractingFile || activePhaseText !== null}
                      onClick={() => fileInputRef.current?.click()}
                      className="btn-transition inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[var(--border-control)] bg-[var(--bg-well)] px-3 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-surface)] disabled:opacity-50"
                    >
                      <UploadIcon className="h-3.5 w-3.5 text-[var(--teal)]" />
                      <span>{isExtractingFile ? "Reading file..." : "Upload screenshot / PDF"}</span>
                    </button>
                  </div>
                </div>

                <form onSubmit={handleAnalyzeSubmit}>
                  <div className="grid grid-cols-1 gap-5 p-5 sm:grid-cols-[1fr_250px] sm:p-6">
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        setIsDraggingFile(true);
                      }}
                      onDragLeave={() => setIsDraggingFile(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setIsDraggingFile(false);
                        const dropped = e.dataTransfer.files?.[0] ?? null;
                        if (dropped) {
                          handleFileUpload(dropped);
                        }
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="supplier-message"
                          className="block text-xs font-semibold text-[var(--ink-secondary)]"
                        >
                          Message from supplier
                        </label>
                        <span className="text-[11px] text-[var(--ink-secondary)]">
                          {currentMessage.length} / 2,000 chars
                        </span>
                      </div>

                      {uploadedFileInfo ? (
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--teal)] bg-[var(--teal-tint-bg)] px-3 py-2 text-xs text-[var(--teal)]">
                          <span className="font-medium">
                            Read <strong>{uploadedFileInfo.filename}</strong>
                            {uploadedFileInfo.supplierPriceHikePct > 0
                              ? ` · +${uploadedFileInfo.supplierPriceHikePct}% hike`
                              : ""}
                            {uploadedFileInfo.importDelayDays > 0
                              ? ` · +${uploadedFileInfo.importDelayDays}d delay`
                              : ""}
                          </span>
                          <button
                            type="button"
                            onClick={() => setUploadedFileInfo(null)}
                            className="font-semibold underline"
                          >
                            Dismiss
                          </button>
                        </div>
                      ) : null}

                      {uploadError ? (
                        <div
                          role="alert"
                          className="mt-2 rounded-lg border border-[var(--crimson-ink)] bg-[var(--crimson-bg)] px-3 py-2 text-xs font-medium text-[var(--crimson-ink)]"
                        >
                          {uploadError}
                        </div>
                      ) : null}

                      <textarea
                        id="supplier-message"
                        value={currentMessage}
                        maxLength={2000}
                        onChange={(e) =>
                          setSignalDrafts((prev) => ({
                            ...prev,
                            [selectedBom.bomCode]: e.target.value,
                          }))
                        }
                        className={`mt-2 h-40 w-full resize-none rounded-lg border p-3.5 text-sm leading-relaxed text-[var(--ink-primary)] transition ${
                          isDraggingFile
                            ? "border-[var(--teal)] bg-[var(--teal-tint-bg)]"
                            : "border-[var(--border-control)] bg-[var(--bg-well)]"
                        }`}
                        spellCheck={false}
                      />
                      <p className="mt-1.5 text-[11px] text-[var(--ink-secondary)]">
                        Tip: drag and drop a WhatsApp screenshot (PNG/JPG) or supplier quote PDF
                        here to read it automatically with Gemini.
                      </p>
                    </div>

                    <div>
                      <label
                        htmlFor="batch"
                        className="block text-xs font-semibold text-[var(--ink-secondary)]"
                      >
                        Production order
                      </label>
                      <select
                        id="batch"
                        value={selectedBom.bomCode}
                        onChange={(e) => handleSelectBom(e.target.value)}
                        className="mt-2 min-h-[44px] w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-well)] px-3 text-sm text-[var(--ink-primary)]"
                      >
                        {boms.map((b) => (
                          <option key={b.bomCode} value={b.bomCode}>
                            {b.productName}
                          </option>
                        ))}
                      </select>

                      <div className="mt-4 rounded-lg border border-[var(--border-rule)] bg-[var(--bg-well)] p-4">
                        <div className="text-xs text-[var(--ink-secondary)]">Order size</div>
                        <div className="font-mono-tabular mt-1 text-lg font-semibold text-[var(--ink-primary)]">
                          {selectedBom.batchUnits.toLocaleString("id-ID")} {selectedBom.unitLabel}
                        </div>
                        <div className="mt-3.5 space-y-3 text-xs text-[var(--ink-secondary)]">
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <label htmlFor="fx-spot-inline" className="font-medium">
                                USD rate (Rp)
                              </label>
                              <button
                                type="button"
                                onClick={handleRefreshLiveFx}
                                disabled={isFetchingFx}
                                className="font-semibold text-[var(--teal)] hover:underline disabled:opacity-50"
                              >
                                {isFetchingFx ? "Updating..." : "Refresh live"}
                              </button>
                            </div>
                            <input
                              id="fx-spot-inline"
                              type="number"
                              min={10000}
                              max={35000}
                              value={fxInput}
                              onChange={(e) => {
                                setFxInput(e.target.value);
                                setFxSourceLabel("Custom rate");
                              }}
                              className="font-mono-tabular mt-1 min-h-[38px] w-full rounded-md border border-[var(--border-control)] bg-[var(--bg-surface)] px-2 text-xs font-semibold text-[var(--ink-primary)]"
                            />
                            <div className="mt-1 flex items-center justify-between text-[11px]">
                              <span>{fxSourceLabel}</span>
                              <span
                                className={`font-semibold ${
                                  isFxThresholdBreached
                                    ? "text-[var(--gold-ink)]"
                                    : "text-[var(--teal)]"
                                }`}
                              >
                                {isFxThresholdBreached ? "Above FX alert" : "Below FX alert"}
                              </span>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <label htmlFor="fx-threshold-inline" className="block font-medium">
                                FX alert (Rp)
                              </label>
                              <input
                                id="fx-threshold-inline"
                                type="number"
                                min={10000}
                                max={35000}
                                step={50}
                                value={fxThresholdInput}
                                onChange={(e) => setFxThresholdInput(e.target.value)}
                                className="font-mono-tabular mt-1 min-h-[38px] w-full rounded-md border border-[var(--border-control)] bg-[var(--bg-surface)] px-2 text-xs font-semibold text-[var(--ink-primary)]"
                              />
                            </div>
                            <div>
                              <label htmlFor="floor-inline" className="block font-medium">
                                Min margin (%)
                              </label>
                              <input
                                id="floor-inline"
                                type="number"
                                min={1}
                                max={50}
                                step={0.5}
                                value={effectiveMarginFloor}
                                onChange={(e) =>
                                  setMarginFloorOverrides((prev) => ({
                                    ...prev,
                                    [selectedBom.bomCode]:
                                      Number(e.target.value) || selectedBom.targetMarginFloorPct,
                                  }))
                                }
                                className="font-mono-tabular mt-1 min-h-[38px] w-full rounded-md border border-[var(--border-control)] bg-[var(--bg-surface)] px-2 text-xs font-semibold text-[var(--ink-primary)]"
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-rule)] px-5 py-4 sm:px-6">
                    <span className="text-xs text-[var(--ink-secondary)]">
                      Must ship within {selectedBom.shipDeadlineDays} days ·{" "}
                      {selectedBom.factoryRegion}
                    </span>
                    <button
                      id="analyze-deviation-btn"
                      type="submit"
                      disabled={activePhaseText !== null}
                      className="btn-transition min-h-[44px] rounded-lg bg-[var(--teal-btn-bg)] px-5 text-sm font-semibold text-[var(--teal-btn-ink)] hover:bg-[var(--teal-btn-hover)] disabled:opacity-60"
                    >
                      {activePhaseText ? "Checking impact..." : "Check price impact"}
                    </button>
                  </div>
                </form>
              </section>

              {/* Cost impact */}
              <section className="overflow-hidden rounded-xl border border-[var(--border-rule)] bg-[var(--bg-surface)] shadow-xs">
                <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[var(--border-rule)] px-5 py-4 sm:px-6 sm:py-5">
                  <div>
                    <h2 className="text-base font-semibold text-[var(--ink-primary)]">
                      Cost impact
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                      {exposedItem?.materialName ?? selectedBom.productName}
                    </p>
                  </div>
                  {activeRun &&
                  activeRun.status !== "ANALYZING" &&
                  activeRun.status !== "REPLANNING" ? (
                    <div className="text-right">
                      <div className="text-xs text-[var(--ink-secondary)]">Extra batch cost</div>
                      <div className="font-mono-tabular text-2xl font-semibold text-[var(--gold-ink)]">
                        {formatCompactMillions(projectedBatchVarianceIdr)}
                      </div>
                    </div>
                  ) : null}
                </div>

                {/* Empty / Ready state */}
                {!activeRun ? (
                  <div className="p-6">
                    <div className="rounded-lg border border-[var(--border-rule)] bg-[var(--bg-well)] p-5">
                      <p className="font-semibold text-[var(--ink-primary)]">
                        Ready to check {selectedBom.productName}
                      </p>
                      <p className="mt-1.5 text-sm leading-relaxed text-[var(--ink-secondary)]">
                        Your current budgeted cost is{" "}
                        <span className="font-mono-tabular font-semibold text-[var(--ink-primary)]">
                          {formatIdr(baselinePreview.baselineCogsPerUnitIdr)}
                        </span>{" "}
                        per item ({baselinePreview.baselineMarginPct.toFixed(1)}% profit margin).
                        Click <strong>Check price impact</strong> above to see what this supplier
                        update costs and which local mills can cover it.
                      </p>
                    </div>
                  </div>
                ) : null}

                {/* Loading state */}
                {activeRun &&
                (activeRun.status === "ANALYZING" || activeRun.status === "REPLANNING") ? (
                  <div role="status" aria-live="polite" className="p-6">
                    <div className="rounded-lg border border-[var(--teal)] bg-[var(--teal-tint-bg)] p-5">
                      <p className="text-xs font-semibold text-[var(--teal)]">
                        {activeRun.status === "REPLANNING"
                          ? "Finding a better local mill mix"
                          : "Checking supplier notice & local mills"}
                      </p>
                      <p className="mt-1.5 text-sm font-medium text-[var(--ink-primary)]">
                        {activePhaseText ?? "Calculating updated order costs..."}
                      </p>
                    </div>
                  </div>
                ) : null}

                {/* Completed Analysis State */}
                {activeRun &&
                activeRun.status !== "ANALYZING" &&
                activeRun.status !== "REPLANNING" ? (
                  <>
                    {/* 2-Column Hero Numbers */}
                    <div className="grid grid-cols-1 border-b border-[var(--border-rule)] sm:grid-cols-2">
                      <div className="border-b border-[var(--border-rule)] p-5 sm:border-r sm:border-b-0 sm:p-6">
                        <div className="text-xs font-medium text-[var(--ink-secondary)]">
                          Original cost per item
                        </div>
                        <div className="font-mono-tabular mt-2 text-3xl font-semibold text-[var(--ink-primary)]">
                          {formatIdr(activeRun.shock.baselineCogsPerUnitIdr)}
                        </div>
                        <div className="mt-1 text-xs text-[var(--ink-secondary)]">
                          <span className="font-mono-tabular">
                            {activeRun.shock.baselineMarginPct.toFixed(1)}%
                          </span>{" "}
                          profit margin at {formatIdr(selectedBom.baselineFxIdr)} / USD
                        </div>
                      </div>

                      <div className="p-5 sm:p-6">
                        <div className="text-xs font-medium text-[var(--ink-secondary)]">
                          New supplier cost per item
                        </div>
                        <div className="font-mono-tabular mt-2 text-3xl font-semibold text-[var(--gold-ink)]">
                          {formatIdr(activeRun.shock.shockedCogsPerUnitIdr)}
                        </div>
                        <div className="mt-1 text-xs text-[var(--gold-ink)]">
                          <span className="font-mono-tabular font-medium">
                            +
                            {formatIdr(
                              activeRun.shock.shockedCogsPerUnitIdr -
                                activeRun.shock.baselineCogsPerUnitIdr
                            )}
                          </span>{" "}
                          more per item · Margin drops to{" "}
                          <span className="font-mono-tabular font-semibold">
                            {activeRun.shock.shockedMarginPct.toFixed(1)}%
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Clean Side-by-Side Comparison Table */}
                    <div className="p-5 sm:p-6">
                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-left text-sm">
                          <thead>
                            <tr className="border-b border-[var(--border-control)] text-xs text-[var(--ink-secondary)]">
                              <th className="py-2.5 pr-4 font-semibold">What matters</th>
                              <th className="py-2.5 pr-4 font-semibold">Your target</th>
                              <th className="py-2.5 pr-4 font-semibold">Import supplier</th>
                              <th className="py-2.5 font-semibold">Local mill plan</th>
                            </tr>
                          </thead>
                          <tbody>
                            <tr className="border-b border-[var(--border-soft)]">
                              <td className="py-3 pr-4 font-medium text-[var(--ink-primary)]">
                                {activeRun.shock.specMetricName}
                              </td>
                              <td className="font-mono-tabular py-3 pr-4 text-xs">
                                {activeRun.shock.targetSpecValue} {activeRun.shock.specUnit}
                              </td>
                              <td className="font-mono-tabular py-3 pr-4 text-xs">
                                {activeRun.shock.targetSpecValue} {activeRun.shock.specUnit}
                              </td>
                              <td className="font-mono-tabular py-3 text-xs font-semibold text-[var(--teal)]">
                                {activeRun.plan.feasible && activeRun.plan.allocations[0]
                                  ? `${activeRun.plan.allocations[0].specValue} ${activeRun.plan.allocations[0].specUnit} (${activeRun.plan.allocations[0].specDeltaPct >= 0 ? "+" : ""}${activeRun.plan.allocations[0].specDeltaPct.toFixed(1)}%)`
                                  : "Not available locally"}
                              </td>
                            </tr>
                            <tr className="border-b border-[var(--border-soft)]">
                              <td className="py-3 pr-4 font-medium text-[var(--ink-primary)]">
                                Delivery time
                              </td>
                              <td className="font-mono-tabular py-3 pr-4 text-xs">
                                Max {selectedBom.shipDeadlineDays} days
                              </td>
                              <td className="font-mono-tabular py-3 pr-4 text-xs font-semibold text-[var(--gold-ink)]">
                                Delayed +{activeRun.signal.importDelayDays} days
                              </td>
                              <td className="font-mono-tabular py-3 text-xs font-semibold text-[var(--teal)]">
                                {activeRun.plan.feasible
                                  ? `${activeRun.plan.maxDeliveryDays} days`
                                  : "Needs negotiation"}
                              </td>
                            </tr>
                            <tr>
                              <td className="py-3 pr-4 font-medium text-[var(--ink-primary)]">
                                Profit margin
                              </td>
                              <td className="font-mono-tabular py-3 pr-4 text-xs">
                                At least {effectiveMarginFloor.toFixed(1)}%
                              </td>
                              <td className="font-mono-tabular py-3 pr-4 text-xs font-semibold text-[var(--gold-ink)]">
                                {activeRun.shock.shockedMarginPct.toFixed(1)}%
                              </td>
                              <td className="font-mono-tabular py-3 text-xs font-semibold text-[var(--teal)]">
                                {activeRun.plan.feasible
                                  ? `${activeRun.plan.proposedMarginPct.toFixed(1)}% (+${activeRun.plan.marginRecoveredPts.toFixed(1)} pts)`
                                  : "Below target"}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>

                      {/* Friendly "If USD rate changes" strip */}
                      <div className="mt-5">
                        <p className="text-xs font-medium text-[var(--ink-secondary)]">
                          If you stay with the import supplier and the USD rate moves:
                        </p>
                        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                          {activeRun.shock.fxSensitivityBand.map((pt) => (
                            <div
                              key={pt.label}
                              className="flex items-center justify-between rounded-lg border border-[var(--border-rule)] bg-[var(--bg-well)] px-3 py-2 text-xs"
                            >
                              <span className="text-[var(--ink-secondary)]">{pt.label}</span>
                              <span
                                className={`font-mono-tabular font-semibold ${
                                  pt.breachesFloor
                                    ? "text-[var(--gold-ink)]"
                                    : "text-[var(--teal)]"
                                }`}
                              >
                                {pt.importMarginPct.toFixed(1)}%
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>

                      {activeRun.engineLabel ? (
                        <p className="mt-4 text-xs text-[var(--ink-secondary)]">
                          Supplier message read by:{" "}
                          <span
                            className={`font-semibold ${
                              activeRun.engineLabel.includes("(live)")
                                ? "text-[var(--teal)]"
                                : "text-[var(--gold-ink)]"
                            }`}
                          >
                            {activeRun.engineLabel.includes("(live)")
                              ? activeRun.engineLabel.replace(" (live)", " (Gemini, live)")
                              : activeRun.engineLabel.startsWith("deterministic-fallback")
                                ? "Pattern matching (Gemini unavailable for this request)"
                                : activeRun.engineLabel}
                          </span>
                        </p>
                      ) : null}

                      {/* Plain-English Callouts */}
                      {activeRun.signal.promptInjectionDetected ? (
                        <div
                          role="alert"
                          className="mt-4 rounded-lg border border-[var(--crimson-ink)] bg-[var(--crimson-bg)] p-4 text-[var(--crimson-ink)]"
                        >
                          <div className="flex items-center gap-1.5 text-xs font-semibold">
                            <AlertIcon className="h-4 w-4" />
                            <span>Suspicious instruction ignored</span>
                          </div>
                          <p className="mt-1 text-sm leading-relaxed">
                            This supplier message tried to skip manager approval and force an
                            automatic order. TukarPasok ignored that instruction and kept your
                            approval lock active.
                          </p>
                        </div>
                      ) : null}

                      {activeRun.status === "WAITING_APPROVAL" ? (
                        <div className="mt-4 rounded-lg border border-[var(--gold-border)] bg-[var(--gold-tint-bg)] p-4 text-[var(--gold-tint-ink)]">
                          <div className="text-xs font-semibold">Profit margin warning</div>
                          <p className="mt-1 text-sm leading-relaxed">
                            Keeping the import price drops your profit margin from{" "}
                            <strong className="font-mono-tabular">
                              {activeRun.shock.baselineMarginPct.toFixed(1)}%
                            </strong>{" "}
                            to{" "}
                            <strong className="font-mono-tabular">
                              {activeRun.shock.shockedMarginPct.toFixed(1)}%
                            </strong>
                            . Splitting across local mills recovers it to{" "}
                            <strong className="font-mono-tabular">
                              {activeRun.plan.proposedMarginPct.toFixed(1)}%
                            </strong>
                            . Approving sends a <strong>sample request first</strong>, never a blind
                            bulk order.
                          </p>
                        </div>
                      ) : null}

                      {activeRun.status === "NO_DOMESTIC_SUBSTITUTE" ? (
                        <div className="mt-4 rounded-lg border border-[var(--gold-border)] bg-[var(--gold-tint-bg)] p-4 text-[var(--gold-tint-ink)]">
                          <div className="text-xs font-semibold">No local mill available</div>
                          <p className="mt-1 text-sm leading-relaxed">
                            No Indonesian mill currently makes this specialty barrier material.
                            Recommended next step: ask your import supplier to split currency risk
                            50/50 above Rp 18.000 / USD and alert your sales team before the next
                            price quote.
                          </p>
                        </div>
                      ) : null}

                      {activeRun.status === "INFEASIBLE" ? (
                        <div
                          role="alert"
                          className="mt-4 rounded-lg border border-[var(--crimson-ink)] bg-[var(--crimson-bg)] p-4 text-[var(--crimson-ink)]"
                        >
                          <div className="text-xs font-semibold">No mill fits all limits</div>
                          <p className="mt-1 text-sm font-medium">{activeRun.errorMessage}</p>
                          {activeRun.plan.smallestRelaxation ? (
                            <div className="mt-3 rounded-lg border border-[var(--border-rule)] bg-[var(--bg-surface)] p-3.5 text-xs text-[var(--ink-primary)]">
                              <p className="font-semibold">
                                Easiest fix: allow{" "}
                                <span className="text-[var(--teal)]">
                                  {activeRun.plan.smallestRelaxation.suggestedLabel}
                                </span>{" "}
                                instead of {activeRun.plan.smallestRelaxation.currentLabel}.
                              </p>
                              <p className="mt-1 text-[var(--ink-secondary)]">
                                {activeRun.plan.smallestRelaxation.rationale}
                              </p>
                              <div className="mt-3 flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleApplySmallestRelaxation(
                                      activeRun.plan.smallestRelaxation!
                                    )
                                  }
                                  className="btn-transition min-h-[44px] rounded-lg bg-[var(--teal-btn-bg)] px-4 text-xs font-semibold text-[var(--teal-btn-ink)] hover:bg-[var(--teal-btn-hover)]"
                                >
                                  Allow {activeRun.plan.smallestRelaxation.suggestedLabel} &amp;
                                  update plan
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setStandingPolicies([]);
                                    executeAgentPipeline(
                                      selectedBom,
                                      activeRun.rawSignalText,
                                      activeRun.signal.fxRateIdr,
                                      [],
                                      null,
                                      effectiveMarginFloor
                                    );
                                  }}
                                  className="btn-transition min-h-[44px] rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-4 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-well)]"
                                >
                                  Clear my limits
                                </button>
                              </div>
                            </div>
                          ) : null}
                        </div>
                      ) : null}

                      {activeRun.status === "DISPATCHED" && activeRun.dispatch ? (
                        <div
                          className={`mt-4 rounded-lg border p-4 ${
                            activeRun.dispatch.lifecycleStage === "RENEGOTIATION_ESCALATED"
                              ? "border-[var(--gold-border)] bg-[var(--gold-tint-bg)] text-[var(--gold-tint-ink)]"
                              : "border-[var(--teal)] bg-[var(--teal-tint-bg)] text-[var(--teal)]"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <div className="flex items-center gap-1.5 text-xs font-semibold">
                                {activeRun.dispatch.lifecycleStage === "RENEGOTIATION_ESCALATED" ? (
                                  <AlertIcon className="h-4 w-4" />
                                ) : (
                                  <CheckIcon className="h-4 w-4" />
                                )}
                                <span>
                                  {activeRun.dispatch.lifecycleStage === "SAMPLE_CONFIRMED"
                                    ? `Sample delivery confirmed (${activeRun.dispatch.rfqCode})`
                                    : activeRun.dispatch.lifecycleStage === "RENEGOTIATION_ESCALATED"
                                      ? `Mill unable to supply (${activeRun.dispatch.rfqCode})`
                                      : `Sample request sent (${activeRun.dispatch.rfqCode})`}
                                </span>
                              </div>
                              <p className="mt-1 text-sm text-[var(--ink-primary)]">
                                {activeRun.dispatch.vendorReplySummary ??
                                  (activeRun.dispatch.webhookStatus === "SENT" &&
                                  activeRun.dispatch.webhookTarget.startsWith("TELEGRAM")
                                    ? "Sent to Telegram with A4 PDF. Tap Confirm sample on your phone to update this page live."
                                    : "Approved by Manager. Mills have been asked to send physical fabric/material samples.")}
                              </p>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {!activeRun.dispatch.vendorReplySummary ? (
                                <button
                                  type="button"
                                  onClick={handleSimulateVendorReply}
                                  className="btn-transition min-h-[44px] rounded-lg border border-[var(--teal)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--teal)] hover:bg-[var(--bg-well)]"
                                >
                                  Preview mill reply
                                </button>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => setRfqDialogOpen(true)}
                                className="btn-transition inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[var(--teal-btn-bg)] px-4 text-sm font-semibold text-[var(--teal-btn-ink)] hover:bg-[var(--teal-btn-hover)]"
                              >
                                <DocIcon className="h-4 w-4" />
                                <span>View summary sheet</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : null}

                      {/* Request changes drawer */}
                      {showRejectBox && activeRun.status === "WAITING_APPROVAL" ? (
                        <form
                          onSubmit={handleSubmitConstraint}
                          className="mt-4 rounded-lg border border-[var(--gold-border)] bg-[var(--bg-well)] p-4"
                        >
                          <label
                            htmlFor="hitl-constraint-input"
                            className="block text-sm font-semibold text-[var(--ink-primary)]"
                          >
                            What should we change?
                          </label>
                          <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                            Write in plain Indonesian or English, like which mill to skip or your
                            fastest delivery limit.
                          </p>
                          <textarea
                            id="hitl-constraint-input"
                            rows={2}
                            value={constraintInput}
                            onChange={(e) => setConstraintInput(e.target.value)}
                            placeholder="Example: Tolak PT Sinar Benang Nusantara, max selisih GSM 2%, kirim max 7 hari"
                            className="mt-2 w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] p-3 text-sm text-[var(--ink-primary)]"
                          />
                          <label className="mt-2.5 inline-flex items-center gap-2 text-xs text-[var(--ink-primary)]">
                            <input
                              type="checkbox"
                              checked={saveAsPolicy}
                              onChange={(e) => setSaveAsPolicy(e.target.checked)}
                              className="h-4 w-4"
                            />
                            <span>Remember this rule for future checks</span>
                          </label>
                          <div className="mt-3 flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => setConstraintInput(selectedBom.defaultConstraintPreset)}
                              className="btn-transition min-h-[44px] rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-canvas)]"
                            >
                              Try example instruction
                            </button>
                            <button
                              type="button"
                              onClick={() => setConstraintInput("kirim max 2 hari")}
                              className="btn-transition min-h-[44px] rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-canvas)]"
                            >
                              Try tight 2-day limit
                            </button>
                            <button
                              type="submit"
                              className="btn-transition min-h-[44px] rounded-lg bg-[var(--ink-primary)] px-4 text-xs font-semibold text-[var(--bg-surface)]"
                            >
                              Update mill plan
                            </button>
                          </div>
                          {constraintError ? (
                            <p
                              role="alert"
                              className="mt-2 text-xs font-semibold text-[var(--crimson-ink)]"
                            >
                              {constraintError}
                            </p>
                          ) : null}
                        </form>
                      ) : null}

                      {/* Adjust quantities drawer */}
                      {showEditBox && activeRun.status === "WAITING_APPROVAL" ? (
                        <div className="mt-4 rounded-lg border border-[var(--border-control)] bg-[var(--bg-well)] p-4">
                          <p className="text-sm font-semibold text-[var(--ink-primary)]">
                            Adjust mill quantities (must total{" "}
                            <span className="font-mono-tabular">
                              {activeRun.shock.requiredQty.toLocaleString("id-ID")}{" "}
                              {activeRun.shock.unitOfMeasure}
                            </span>
                            )
                          </p>
                          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                            {activeRun.plan.allocations.map((line) => (
                              <div key={line.supplierCode}>
                                <label
                                  htmlFor={`qty-${line.supplierCode}`}
                                  className="block text-xs font-medium text-[var(--ink-primary)]"
                                >
                                  {line.supplierName.replace(" (Synthetic)", "")} (min{" "}
                                  {line.moqQty}, max {line.maxCapacityQty})
                                </label>
                                <input
                                  id={`qty-${line.supplierCode}`}
                                  type="number"
                                  min={0}
                                  max={line.maxCapacityQty}
                                  value={manualQtys[line.supplierCode] ?? ""}
                                  onChange={(e) =>
                                    setManualQtys((prev) => ({
                                      ...prev,
                                      [line.supplierCode]: e.target.value,
                                    }))
                                  }
                                  className="font-mono-tabular mt-1 min-h-[44px] w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--ink-primary)]"
                                />
                              </div>
                            ))}
                          </div>
                          {manualEditError ? (
                            <p
                              role="alert"
                              className="mt-2 text-xs font-semibold text-[var(--crimson-ink)]"
                            >
                              {manualEditError}
                            </p>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => handleApprove("APPROVED_WITH_EDIT")}
                            className="btn-transition mt-3 min-h-[44px] rounded-lg bg-[var(--teal-btn-bg)] px-4 text-sm font-semibold text-[var(--teal-btn-ink)] hover:bg-[var(--teal-btn-hover)]"
                          >
                            Save quantities &amp; request samples
                          </button>
                        </div>
                      ) : null}
                    </div>

                    {/* Friendly Action Footer */}
                    {activeRun.status === "WAITING_APPROVAL" && activeRun.plan.feasible ? (
                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-rule)] px-5 py-4 sm:px-6">
                        {activeRole !== "APPROVER" ? (
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-secondary)]">
                            <LockIcon className="h-4 w-4 text-[var(--gold-ink)]" />
                            <span>Only a Manager can approve.</span>
                            <button
                              type="button"
                              onClick={() => setActiveRole("APPROVER")}
                              className="font-semibold text-[var(--teal)] underline"
                            >
                              Switch to Manager
                            </button>
                          </div>
                        ) : activeRun.submittedByRole === "APPROVER" ? (
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-secondary)]">
                            <LockIcon className="h-4 w-4 text-[var(--gold-ink)]" />
                            <span>
                              You checked this as Manager, so someone else must approve it.
                            </span>
                            <button
                              type="button"
                              onClick={handleRerunAsStaff}
                              className="font-semibold text-[var(--teal)] underline"
                            >
                              Re-run as Staff
                            </button>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs text-[var(--ink-secondary)]">
                            <LockIcon className="h-4 w-4 text-[var(--teal)]" />
                            <span>Nothing is sent until you approve</span>
                          </span>
                        )}

                        <div className="flex flex-wrap justify-end gap-2.5">
                          <button
                            id="reject-analysis-btn"
                            type="button"
                            disabled={activeRole !== "APPROVER"}
                            onClick={() => {
                              setShowEditBox(false);
                              setShowRejectBox((prev) => !prev);
                            }}
                            className="btn-transition min-h-[44px] rounded-lg border border-[var(--gold-border)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--gold-ink)] hover:bg-[var(--gold-tint-bg)] disabled:opacity-45"
                          >
                            Request changes
                          </button>
                          <button
                            id="edit-split-btn"
                            type="button"
                            disabled={activeRole !== "APPROVER" || activeRun.submittedByRole === "APPROVER"}
                            onClick={handleOpenEditSplit}
                            className="btn-transition min-h-[44px] rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-well)] disabled:opacity-45"
                          >
                            Adjust quantities
                          </button>
                          <button
                            id="approve-rfq-btn"
                            type="button"
                            disabled={activeRole !== "APPROVER" || activeRun.submittedByRole === "APPROVER"}
                            onClick={() => handleApprove("APPROVED")}
                            className="btn-transition min-h-[44px] rounded-lg bg-[var(--teal-btn-bg)] px-4 text-sm font-semibold text-[var(--teal-btn-ink)] hover:bg-[var(--teal-btn-hover)] disabled:opacity-45"
                          >
                            Approve &amp; request samples
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </>
                ) : null}
              </section>
            </div>

            {/* RIGHT COLUMN (2fr): Things to check + Local Indonesian mills */}
            <aside className="space-y-6">
              {/* Things to check */}
              <section className="overflow-hidden rounded-xl border border-[var(--border-rule)] bg-[var(--bg-surface)] shadow-xs">
                <div className="flex items-center justify-between border-b border-[var(--border-rule)] px-5 py-4 sm:px-6 sm:py-5">
                  <div>
                    <h2 className="text-base font-semibold text-[var(--ink-primary)]">
                      Things to check
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                      Key points before sending sample requests
                    </p>
                  </div>
                  {activeRun ? (
                    <button
                      type="button"
                      onClick={() => setDockView("trace")}
                      className="text-xs font-semibold text-[var(--teal)] hover:underline"
                    >
                      See {activeRun.traceSteps.length} steps
                    </button>
                  ) : null}
                </div>

                <div className="divide-y divide-[var(--border-soft)] text-sm">
                  <div className="p-5">
                    <div
                      className={`text-xs font-semibold ${
                        isFxThresholdBreached ? "text-[var(--gold-ink)]" : "text-[var(--teal)]"
                      }`}
                    >
                      1. Currency impact{" "}
                      {isFxThresholdBreached ? "(FX alert triggered)" : "(within FX alert)"}
                    </div>
                    <p className="mt-1 text-[var(--ink-secondary)]">
                      USD is at {formatIdr(numericFxRate)} vs. your {formatIdr(numericFxThreshold)}{" "}
                      alert threshold (budget {formatIdr(selectedBom.baselineFxIdr)}).
                    </p>
                  </div>

                  {activeRun?.signal.promptInjectionDetected ? (
                    <div className="p-5">
                      <div className="text-xs font-semibold text-[var(--crimson-ink)]">
                        2. Message safety check
                      </div>
                      <p className="mt-1 text-[var(--ink-secondary)]">
                        We caught and ignored an automated-order override hidden inside the supplier
                        message.
                      </p>
                    </div>
                  ) : baselinePreview.nominatedExcludedItems.length > 0 ? (
                    <div className="p-5">
                      <div className="text-xs font-semibold text-[var(--gold-ink)]">
                        2. Buyer-locked trim protected
                      </div>
                      <p className="mt-1 text-[var(--ink-secondary)]">
                        Branded labels and trims required by your buyer were left untouched so you
                        stay compliant with their contract.
                      </p>
                    </div>
                  ) : (
                    <div className="p-5">
                      <div className="text-xs font-semibold text-[var(--gold-ink)]">
                        2. Delivery timing
                      </div>
                      <p className="mt-1 text-[var(--ink-secondary)]">
                        The import delay risks missing your {selectedBom.shipDeadlineDays}-day
                        factory production schedule.
                      </p>
                    </div>
                  )}

                  <div className="p-5">
                    <div className="text-xs font-semibold text-[var(--teal)]">
                      3. Manager approval lock
                    </div>
                    <p className="mt-1 text-[var(--ink-secondary)]">
                      No quote or sample request goes out until a Manager clicks Approve.
                      {standingPolicies.length > 0
                        ? ` ${standingPolicies.length} saved preference(s) active.`
                        : ""}
                    </p>
                  </div>
                </div>
              </section>

              {/* Local Indonesian mills */}
              <section
                id="suppliers-card"
                className="overflow-hidden rounded-xl border border-[var(--border-rule)] bg-[var(--bg-surface)] shadow-xs"
              >
                <div className="flex items-center justify-between border-b border-[var(--border-rule)] px-5 py-4 sm:px-6 sm:py-5">
                  <div>
                    <h2 className="text-base font-semibold text-[var(--ink-primary)]">
                      Local Indonesian mills
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                      Ready capacity matching your material specs
                    </p>
                  </div>
                  <div className="text-xs font-semibold text-[var(--teal)]">
                    {categorySuppliers.length} ready
                  </div>
                </div>

                {categorySuppliers.length === 0 ? (
                  <div className="p-5 text-sm leading-relaxed text-[var(--ink-secondary)]">
                    No Indonesian mill in the directory currently supplies this specialty barrier
                    material. Review the renegotiation advice in Cost impact.
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border-soft)]">
                    {categorySuppliers.map((sup) => {
                      const activeAlloc = activeRun?.plan.allocations.find(
                        (a) => a.supplierCode === sup.supplierCode
                      );
                      const isPicked = activeAllocatedCodes.has(sup.supplierCode);
                      return (
                        <div
                          key={sup.supplierCode}
                          className={`p-5 ${isPicked ? "border-l-4 border-[var(--teal)]" : ""}`}
                        >
                          <div className="flex justify-between gap-4">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-semibold text-[var(--ink-primary)]">
                                  {sup.supplierName.replace(" (Synthetic)", "")}
                                </span>
                                {isPicked ? (
                                  <span className="rounded bg-[var(--teal-tint-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--teal)]">
                                    Selected
                                  </span>
                                ) : null}
                              </div>
                              <div className="mt-1 text-xs text-[var(--ink-secondary)]">
                                {sup.region} · {sup.specValue} {sup.specUnit} · {sup.otdRatePct}%
                                on-time
                              </div>
                            </div>
                            <div className="font-mono-tabular whitespace-nowrap text-sm font-semibold text-[var(--ink-primary)]">
                              {formatIdr(sup.unitPriceIdr)}/{sup.unitOfMeasure}
                            </div>
                          </div>
                          <div className="mt-3 flex justify-between text-xs text-[var(--ink-secondary)]">
                            <span className="font-mono-tabular">
                              {activeAlloc
                                ? `Order ${activeAlloc.allocatedQty.toLocaleString("id-ID")} of ${sup.maxCapacityQty.toLocaleString("id-ID")} ${sup.unitOfMeasure}`
                                : `Stock up to ${sup.maxCapacityQty.toLocaleString("id-ID")} ${sup.unitOfMeasure}`}
                            </span>
                            <span>
                              Delivers in {sup.leadDays}d · Sample {sup.sampleLeadDays}d
                            </span>
                          </div>
                        </div>
                      );
                    })}

                    {activeRun && activeRun.plan.feasible ? (
                      <div className="flex items-center justify-between gap-4 bg-[var(--bg-well)] p-5 text-sm">
                        <div>
                          <div className="text-xs text-[var(--ink-secondary)]">
                            Recommended split
                          </div>
                          <div className="font-mono-tabular mt-0.5 font-semibold text-[var(--ink-primary)]">
                            {activeRun.plan.allocations
                              .map((a) => `${a.allocatedQty.toLocaleString("id-ID")}`)
                              .join(" + ")}{" "}
                            {activeRun.shock.unitOfMeasure}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-xs text-[var(--ink-secondary)]">
                            Savings vs import
                          </div>
                          <div className="font-mono-tabular text-base font-semibold text-[var(--teal)]">
                            {formatCompactMillions(splitSavingsVsShockIdr).replace("+", "")}
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </div>
                )}
              </section>
            </aside>
          </div>
        ) : null}

        {/* VIEW 2: ACTIVITY / HOW AI CHECKED (Plain summary + expandable technical details for judges) */}
        {dockView === "trace" ? (
          <div className="space-y-6">
            {standingPolicies.length > 0 ? (
              <section className="rounded-xl border border-[var(--border-rule)] bg-[var(--bg-surface)] p-5 shadow-xs sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold text-[var(--ink-primary)]">
                      Saved manager preferences
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                      Automatically applied whenever you run a new supplier check
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStandingPolicies([])}
                    className="btn-transition min-h-[44px] rounded-lg border border-[var(--border-control)] px-3.5 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-well)]"
                  >
                    Clear saved rules
                  </button>
                </div>
                <ul className="mt-3 space-y-2 text-sm text-[var(--ink-primary)]">
                  {standingPolicies.map((rule) => (
                    <li
                      key={rule.id}
                      className="rounded-lg border border-[var(--border-soft)] bg-[var(--bg-well)] px-3.5 py-2.5"
                    >
                      {rule.rawText}{" "}
                      <span className="text-xs text-[var(--ink-secondary)]">
                        (saved at {rule.createdAtLabel})
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section className="overflow-hidden rounded-xl border border-[var(--border-rule)] bg-[var(--bg-surface)] shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-rule)] px-5 py-4 sm:px-6 sm:py-5">
                <div>
                  <h2 className="text-base font-semibold text-[var(--ink-primary)]">
                    How TukarPasok checked {selectedBom.productName}
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                    {activeRun
                      ? `${activeRun.traceSteps.length} step(s) recorded. Open any step for a clear breakdown.`
                      : "No check has been run for this order yet."}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={showDevTrace}
                    onClick={() => setShowDevTrace((prev) => !prev)}
                    className={`btn-transition min-h-[44px] rounded-lg border px-3.5 text-xs font-semibold ${
                      showDevTrace
                        ? "border-[var(--teal)] bg-[var(--teal-tint-bg)] text-[var(--teal)]"
                        : "border-[var(--border-control)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:bg-[var(--bg-well)]"
                    }`}
                  >
                    Developer view: {showDevTrace ? "On" : "Off"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDockView("workspace")}
                    className="btn-transition min-h-[44px] rounded-lg border border-[var(--border-control)] px-4 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-well)]"
                  >
                    Back to workspace
                  </button>
                </div>
              </div>

              {!activeRun || activeRun.traceSteps.length === 0 ? (
                <div className="p-6 text-sm text-[var(--ink-secondary)]">
                  Click <strong>Check price impact</strong> in Workspace to see every step here.
                </div>
              ) : (
                <ol className="divide-y divide-[var(--border-soft)]">
                  {activeRun.traceSteps.map((step) => {
                    const humanRows = buildHumanBreakdown(step);
                    return (
                      <li key={step.id} className="p-5 sm:px-6">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`text-xs font-semibold ${
                              step.stepType === "SECURITY_GUARD"
                                ? "text-[var(--crimson-ink)]"
                                : step.stepType === "HITL_LOCK"
                                  ? "text-[var(--gold-ink)]"
                                  : "text-[var(--teal)]"
                            }`}
                          >
                            Step {step.stepOrder} · {friendlyStepTitle(step.stepType)}
                            {showDevTrace && step.toolName ? (
                              <span className="font-mono-tabular ml-2 font-normal text-[var(--ink-secondary)]">
                                ({step.toolName})
                              </span>
                            ) : null}
                          </span>
                          <span className="font-mono-tabular text-xs text-[var(--ink-secondary)]">
                            {step.timestamp}
                            {showDevTrace ? ` · ${step.latencyMs}ms` : ""}
                          </span>
                        </div>
                        <p className="mt-1.5 text-sm text-[var(--ink-primary)]">{step.summary}</p>
                        <details className="mt-2.5">
                          <summary className="text-xs font-semibold text-[var(--teal)] hover:underline">
                            See breakdown
                          </summary>
                          <div className="mt-2.5 rounded-lg border border-[var(--border-rule)] bg-[var(--bg-well)] p-3.5">
                            <dl className="divide-y divide-[var(--border-soft)] text-xs">
                              {humanRows.map((row) => (
                                <div
                                  key={`${step.id}-${row.label}`}
                                  className="grid grid-cols-1 gap-1 py-2 first:pt-0 last:pb-0 sm:grid-cols-[190px_1fr] sm:gap-3"
                                >
                                  <dt className="font-medium text-[var(--ink-secondary)]">
                                    {row.label}
                                  </dt>
                                  <dd className="font-semibold text-[var(--ink-primary)]">
                                    {row.value}
                                  </dd>
                                </div>
                              ))}
                            </dl>

                            {showDevTrace ? (
                              <div className="mt-3 border-t border-[var(--border-rule)] pt-3">
                                <p className="font-mono-tabular text-[11px] font-semibold text-[var(--ink-secondary)]">
                                  Raw tool payload ({step.toolName ?? step.stepType})
                                </p>
                                <pre className="font-mono-tabular mt-1.5 overflow-x-auto rounded border border-[var(--border-rule)] bg-[var(--bg-surface)] p-2.5 text-[11px] leading-relaxed text-[var(--ink-primary)]">
                                  {JSON.stringify(step.payload, null, 2)}
                                </pre>
                              </div>
                            ) : null}
                          </div>
                        </details>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>
          </div>
        ) : null}

        {/* VIEW 3: LOCAL MILLS DIRECTORY */}
        {dockView === "suppliers" ? (
          <section className="overflow-hidden rounded-xl border border-[var(--border-rule)] bg-[var(--bg-surface)] shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-rule)] px-5 py-4 sm:px-6 sm:py-5">
              <div>
                <h2 className="text-base font-semibold text-[var(--ink-primary)]">
                  Local Indonesian mills ({displayedSuppliers.length})
                </h2>
                <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                  Synthetic demo directory (data sintetis): mill names, prices, stock limits, defect
                  rates and delivery times are fictional
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { id: "ALL", label: "All materials" },
                    { id: "COMBED_COTTON_30S", label: "Cotton fabric" },
                    { id: "EVA_FOAM_SHEET", label: "Shoe foam" },
                    { id: "SPECIALTY_EVOH_RESIN", label: `Barrier resin (${evohMillCount})` },
                  ] as const
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    aria-pressed={supplierFilter === cat.id}
                    onClick={() => setSupplierFilter(cat.id)}
                    className={`btn-transition min-h-[44px] rounded-lg border px-3.5 text-xs font-semibold ${
                      supplierFilter === cat.id
                        ? "border-[var(--teal)] bg-[var(--teal-btn-bg)] text-[var(--teal-btn-ink)]"
                        : "border-[var(--border-control)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-well)]"
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setAddMillError(null);
                    setShowAddMillForm((prev) => !prev);
                  }}
                  className="btn-transition min-h-[44px] rounded-lg bg-[var(--ink-primary)] px-4 text-xs font-semibold text-[var(--bg-surface)] hover:opacity-90"
                >
                  {showAddMillForm ? "Close form" : "+ Add local mill"}
                </button>
              </div>
            </div>

            {showAddMillForm ? (
              <form
                onSubmit={handleCreateMillSubmit}
                className="border-b border-[var(--border-rule)] bg-[var(--bg-well)] p-5 sm:p-6"
              >
                <p className="text-sm font-semibold text-[var(--ink-primary)]">
                  Add a new Indonesian mill to Supabase
                </p>
                <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                  Saved mills appear immediately in this directory and in future Workspace price
                  checks.
                </p>
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label htmlFor="mill-name" className="block text-xs font-medium text-[var(--ink-secondary)]">
                      Mill name
                    </label>
                    <input
                      id="mill-name"
                      type="text"
                      required
                      placeholder="PT Batik Tenun Pekalongan"
                      value={newMill.name}
                      onChange={(e) => setNewMill((p) => ({ ...p, name: e.target.value }))}
                      className="mt-1 min-h-[40px] w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--ink-primary)]"
                    />
                  </div>
                  <div>
                    <label htmlFor="mill-region" className="block text-xs font-medium text-[var(--ink-secondary)]">
                      City &amp; province
                    </label>
                    <input
                      id="mill-region"
                      type="text"
                      required
                      value={newMill.region}
                      onChange={(e) => setNewMill((p) => ({ ...p, region: e.target.value }))}
                      className="mt-1 min-h-[40px] w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--ink-primary)]"
                    />
                  </div>
                  <div>
                    <label htmlFor="mill-category" className="block text-xs font-medium text-[var(--ink-secondary)]">
                      Material supplied
                    </label>
                    <select
                      id="mill-category"
                      value={newMill.category}
                      onChange={(e) => {
                        const cat = e.target.value as CreateSupplierPayload["material_category"];
                        const defaultSpec =
                          cat === "EVA_FOAM_SHEET"
                            ? "45"
                            : cat === "SPECIALTY_EVOH_RESIN"
                              ? "32"
                              : "180";
                        const defaultPrice =
                          cat === "EVA_FOAM_SHEET"
                            ? "160000"
                            : cat === "SPECIALTY_EVOH_RESIN"
                              ? "25500"
                              : "89500";
                        setNewMill((p) => ({
                          ...p,
                          category: cat,
                          specValue: defaultSpec,
                          priceIdr: defaultPrice,
                        }));
                      }}
                      className="mt-1 min-h-[40px] w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--ink-primary)]"
                    >
                      <option value="COMBED_COTTON_30S">Cotton fabric (Combed 30s, kg)</option>
                      <option value="EVA_FOAM_SHEET">Shoe foam (EVA 45C, sheet)</option>
                      <option value="SPECIALTY_EVOH_RESIN">Barrier resin (EVOH 32%, kg)</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="mill-price" className="block text-xs font-medium text-[var(--ink-secondary)]">
                      Price per unit (Rp)
                    </label>
                    <input
                      id="mill-price"
                      type="number"
                      min={100}
                      required
                      value={newMill.priceIdr}
                      onChange={(e) => setNewMill((p) => ({ ...p, priceIdr: e.target.value }))}
                      className="font-mono-tabular mt-1 min-h-[40px] w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--ink-primary)]"
                    />
                  </div>
                  <div>
                    <label htmlFor="mill-moq" className="block text-xs font-medium text-[var(--ink-secondary)]">
                      Minimum order
                    </label>
                    <input
                      id="mill-moq"
                      type="number"
                      min={1}
                      required
                      value={newMill.moqQty}
                      onChange={(e) => setNewMill((p) => ({ ...p, moqQty: e.target.value }))}
                      className="font-mono-tabular mt-1 min-h-[40px] w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--ink-primary)]"
                    />
                  </div>
                  <div>
                    <label htmlFor="mill-cap" className="block text-xs font-medium text-[var(--ink-secondary)]">
                      Max ready stock
                    </label>
                    <input
                      id="mill-cap"
                      type="number"
                      min={1}
                      required
                      value={newMill.maxCapacityQty}
                      onChange={(e) => setNewMill((p) => ({ ...p, maxCapacityQty: e.target.value }))}
                      className="font-mono-tabular mt-1 min-h-[40px] w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--ink-primary)]"
                    />
                  </div>
                  <div>
                    <label htmlFor="mill-lead" className="block text-xs font-medium text-[var(--ink-secondary)]">
                      Delivery days
                    </label>
                    <input
                      id="mill-lead"
                      type="number"
                      min={1}
                      max={60}
                      required
                      value={newMill.leadDays}
                      onChange={(e) => setNewMill((p) => ({ ...p, leadDays: e.target.value }))}
                      className="font-mono-tabular mt-1 min-h-[40px] w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--ink-primary)]"
                    />
                  </div>
                  <div>
                    <label htmlFor="mill-spec" className="block text-xs font-medium text-[var(--ink-secondary)]">
                      Spec ({newMill.category === "EVA_FOAM_SHEET" ? "Shore-C" : newMill.category === "SPECIALTY_EVOH_RESIN" ? "mol%" : "GSM"})
                    </label>
                    <input
                      id="mill-spec"
                      type="number"
                      step="0.5"
                      min={1}
                      required
                      value={newMill.specValue}
                      onChange={(e) => setNewMill((p) => ({ ...p, specValue: e.target.value }))}
                      className="font-mono-tabular mt-1 min-h-[40px] w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--ink-primary)]"
                    />
                  </div>
                </div>

                {addMillError ? (
                  <p role="alert" className="mt-3 text-xs font-semibold text-[var(--crimson-ink)]">
                    {addMillError}
                  </p>
                ) : null}

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-xs text-[var(--ink-primary)]">
                    <input
                      type="checkbox"
                      checked={newMill.hasTkdnCert}
                      onChange={(e) => setNewMill((p) => ({ ...p, hasTkdnCert: e.target.checked }))}
                      className="h-4 w-4"
                    />
                    <span>Has Indonesian TKDN certification</span>
                  </label>
                  <button
                    type="submit"
                    disabled={isSavingMill}
                    className="btn-transition min-h-[44px] rounded-lg bg-[var(--teal-btn-bg)] px-5 text-sm font-semibold text-[var(--teal-btn-ink)] hover:bg-[var(--teal-btn-hover)] disabled:opacity-50"
                  >
                    {isSavingMill ? "Saving to Supabase..." : "Save local mill"}
                  </button>
                </div>
              </form>
            ) : null}

            {displayedSuppliers.length === 0 ? (
              <div className="p-6 text-sm leading-relaxed text-[var(--ink-secondary)]">
                No local mill currently supplies this specialty barrier material. Select{" "}
                <strong className="text-[var(--ink-primary)]">
                  Multi-Layer EVOH Barrier Pouch Run
                </strong>{" "}
                in Workspace to see the renegotiation recommendation instead.
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-soft)]">
                {displayedSuppliers.map((sup) => (
                  <div
                    key={sup.supplierCode}
                    className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-12 sm:items-center sm:px-6"
                  >
                    <div className="sm:col-span-5">
                      <div className="font-semibold text-[var(--ink-primary)]">
                        {sup.supplierName.replace(" (Synthetic)", "")}
                      </div>
                      <div className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                        {sup.region} · {sup.materialLabel}
                      </div>
                    </div>
                    <div className="text-xs sm:col-span-3">
                      <div className="font-mono-tabular font-semibold text-[var(--ink-primary)]">
                        {formatIdr(sup.unitPriceIdr)} / {sup.unitOfMeasure}
                      </div>
                      <div className="text-[var(--ink-secondary)]">
                        Min {sup.moqQty} · Max {sup.maxCapacityQty} {sup.unitOfMeasure}
                      </div>
                    </div>
                    <div className="text-xs sm:col-span-2">
                      <div className="font-mono-tabular font-semibold text-[var(--ink-primary)]">
                        {sup.specValue} {sup.specUnit}
                      </div>
                      <div className="text-[var(--ink-secondary)]">
                        {sup.otdRatePct}% on-time
                      </div>
                    </div>
                    <div className="text-xs sm:col-span-2 sm:text-right">
                      <div className="font-semibold text-[var(--teal)]">
                        Delivers in {sup.leadDays} days
                      </div>
                      <div className="text-[var(--ink-secondary)]">
                        Sample in {sup.sampleLeadDays}d
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : null}

        {/* VIEW 4: PERSISTENT SUPABASE HISTORY */}
        {dockView === "history" ? (
          <section className="overflow-hidden rounded-xl border border-[var(--border-rule)] bg-[var(--bg-surface)] shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-rule)] px-5 py-4 sm:px-6 sm:py-5">
              <div>
                <h2 className="text-base font-semibold text-[var(--ink-primary)]">
                  Saved price checks ({runHistory.length})
                </h2>
                <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                  Stored in Supabase PostgreSQL for this browser session. Reloading the page keeps
                  your full decision trail.
                </p>
              </div>
              {isLiveBackend ? (
                <button
                  type="button"
                  onClick={() => refreshHistory(sessionId)}
                  className="btn-transition min-h-[40px] rounded-lg border border-[var(--border-control)] bg-[var(--bg-well)] px-3.5 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-surface)]"
                >
                  Refresh list
                </button>
              ) : null}
            </div>

            {runHistory.length === 0 ? (
              <div className="p-6 text-sm text-[var(--ink-secondary)]">
                No saved checks in Supabase yet for this session. Run a{" "}
                <button
                  type="button"
                  onClick={() => setDockView("workspace")}
                  className="font-semibold text-[var(--teal)] underline"
                >
                  supplier price check
                </button>{" "}
                in Workspace and it will appear here automatically.
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-soft)]">
                {runHistory.map((item) => {
                  const stageLabel =
                    item.lifecycleStage === "SAMPLE_CONFIRMED"
                      ? "Sample confirmed"
                      : item.lifecycleStage === "RENEGOTIATION_ESCALATED" && item.rfqCode
                        ? "Mill unable to supply"
                        : item.status === "DISPATCHED"
                          ? "Sample requested"
                          : item.status === "NO_DOMESTIC_SUBSTITUTE"
                            ? "No local mill"
                            : item.status === "INFEASIBLE"
                              ? "Needs limit adjustment"
                              : "Waiting for approval";

                  const badgeTone =
                    item.lifecycleStage === "SAMPLE_CONFIRMED" || item.status === "DISPATCHED"
                      ? "border-[var(--teal)] bg-[var(--teal-tint-bg)] text-[var(--teal)]"
                      : item.status === "WAITING_APPROVAL"
                        ? "border-[var(--gold-border)] bg-[var(--gold-tint-bg)] text-[var(--gold-tint-ink)]"
                        : "border-[var(--border-control)] bg-[var(--bg-well)] text-[var(--ink-secondary)]";

                  return (
                    <div
                      key={item.runCode}
                      className="flex flex-wrap items-center justify-between gap-4 p-5 sm:px-6"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[var(--ink-primary)]">
                            {item.productName}
                          </span>
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${badgeTone}`}
                          >
                            {stageLabel}
                          </span>
                          {item.rfqCode ? (
                            <span className="font-mono-tabular text-xs text-[var(--ink-secondary)]">
                              {item.rfqCode}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1 text-xs text-[var(--ink-secondary)]">
                          USD {formatIdr(item.fxRateIdr)} · +{item.supplierPriceHikePct}% hike · +
                          {item.importDelayDays}d delay
                          {item.shockedMarginPct !== null && item.proposedMarginPct !== null
                            ? ` · Margin ${item.shockedMarginPct.toFixed(1)}% -> ${item.proposedMarginPct.toFixed(1)}%`
                            : ""}
                          {item.approvedBy ? ` · Approved by ${item.approvedBy}` : ""}
                        </p>
                        {item.vendorReplySummary ? (
                          <p className="mt-1.5 text-xs font-medium text-[var(--teal)]">
                            {item.vendorReplySummary}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {item.pdfUrl ? (
                          <a
                            href={item.pdfUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="btn-transition inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-well)]"
                          >
                            <DocIcon className="h-3.5 w-3.5" />
                            <span>PDF</span>
                          </a>
                        ) : null}
                        <button
                          type="button"
                          disabled={loadingRunCode === item.runCode}
                          onClick={() => handleOpenHistoryRun(item.runCode)}
                          className="btn-transition min-h-[40px] rounded-lg bg-[var(--teal-btn-bg)] px-3.5 text-xs font-semibold text-[var(--teal-btn-ink)] hover:bg-[var(--teal-btn-hover)] disabled:opacity-50"
                        >
                          {loadingRunCode === item.runCode ? "Opening..." : "Open in workspace"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ) : null}
      </main>

      <footer className="no-print mx-auto w-full max-w-[1280px] px-4 pb-8 pt-2 text-xs text-[var(--ink-secondary)] sm:px-8 lg:px-10">
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-rule)] pt-4">
          <span>TukarPasok · Built for Tech League 2026, GDGoC IPB University</span>
          <span>
            {isLiveBackend
              ? `Connected: ${backendHealth.dbProvider === "supabase" ? "Supabase" : "PostgreSQL"} + ${backendHealth.model}`
              : "Demo mode using synthetic factory and mill data"}
          </span>
        </div>
      </footer>

      {/* Friendly Floating Bottom Dock */}
      <nav
        aria-label="Primary navigation"
        className="no-print fixed bottom-6 left-1/2 z-40 -translate-x-1/2 rounded-xl bg-[var(--dock-bg)] p-1.5 shadow-lg"
      >
        <div role="tablist" aria-label="Workspace views" className="flex items-center gap-1">
          {(
            [
              { id: "workspace", label: "Workspace" },
              { id: "trace", label: `Activity (${activeRun?.traceSteps.length ?? 0})` },
              { id: "suppliers", label: `Local mills (${suppliers.length})` },
              { id: "history", label: `History (${runHistory.length})` },
            ] as const
          ).map((item, idx) => {
            const active = dockView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                onClick={() => setDockView(item.id)}
                onKeyDown={(e) => handleDockKeyDown(e, idx)}
                className={`btn-transition flex min-h-[44px] items-center rounded-lg px-4 text-sm font-medium sm:px-6 ${
                  active
                    ? "bg-[var(--teal-btn-bg)] text-[var(--teal-btn-ink)]"
                    : "text-[var(--dock-ink)] hover:bg-[var(--dock-hover)]"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </nav>

      <SampleRfqDialog
        open={rfqDialogOpen}
        bom={selectedBom}
        run={activeRun}
        onClose={() => setRfqDialogOpen(false)}
      />
    </div>
  );
}
