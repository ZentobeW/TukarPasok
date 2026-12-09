"use client";

import { useMemo, useRef, useState } from "react";
import {
  FX_BENCHMARK,
  SYNTHETIC_BOMS,
  SYNTHETIC_SUPPLIERS,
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
  type TraceStep,
} from "@/lib/procurementEngine";
import { AlertIcon, CheckIcon, DocIcon, LockIcon, ResetIcon } from "@/components/Icons";
import { SampleRfqDialog } from "@/components/SampleRfqDialog";
import { ThemeToggle } from "@/components/ThemeToggle";

type MobileTab = "queue" | "ledger" | "trace";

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

export function ProcurementConsole() {
  const [selectedBomCode, setSelectedBomCode] = useState<string>(SYNTHETIC_BOMS[0].bomCode);
  const [runsByBom, setRunsByBom] = useState<Record<string, ProcurementRunState>>({});
  const [signalDrafts, setSignalDrafts] = useState<Record<string, string>>(() =>
    Object.fromEntries(SYNTHETIC_BOMS.map((b) => [b.bomCode, b.defaultShockNotice]))
  );
  const [fxInput, setFxInput] = useState<string>(String(FX_BENCHMARK.rateIdr));
  const [activePhaseText, setActivePhaseText] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState<string>("");

  const [showRejectBox, setShowRejectBox] = useState<boolean>(false);
  const [constraintInput, setConstraintInput] = useState<string>("");
  const [constraintError, setConstraintError] = useState<string | null>(null);

  const [showEditBox, setShowEditBox] = useState<boolean>(false);
  const [manualQtys, setManualQtys] = useState<Record<string, string>>({});
  const [manualEditError, setManualEditError] = useState<string | null>(null);

  const [rfqDialogOpen, setRfqDialogOpen] = useState<boolean>(false);
  const [mobileTab, setMobileTab] = useState<MobileTab>("ledger");

  const timersRef = useRef<number[]>([]);

  const selectedBom: FactoryBom = useMemo(
    () => SYNTHETIC_BOMS.find((b) => b.bomCode === selectedBomCode) ?? SYNTHETIC_BOMS[0],
    [selectedBomCode]
  );

  const activeRun: ProcurementRunState | null = runsByBom[selectedBom.bomCode] ?? null;

  const baselinePreview = useMemo(
    () => computeBomMarginShock(selectedBom, selectedBom.baselineFxIdr, 0),
    [selectedBom]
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
    setMobileTab("ledger");
  }

  function executeAgentPipeline(
    bom: FactoryBom,
    rawSignalText: string,
    fxValue: number,
    constraints: ParsedHumanConstraint[],
    existingRun: ProcurementRunState | null
  ) {
    clearPendingTimers();
    const isReplan = Boolean(existingRun);
    const runCode = existingRun?.runCode ?? makeCode("RUN-TP");
    const iteration = isReplan ? (existingRun?.replanIteration ?? 0) + 1 : 0;

    const signal = parseUnstructuredSignal(rawSignalText, fxValue);
    const shock = computeBomMarginShock(bom, signal.fxRateIdr, signal.supplierPriceHikePct);
    const plan = solveSplitAllocation(bom, shock, SYNTHETIC_SUPPLIERS, constraints);

    const baseStepOrder = existingRun ? existingRun.traceSteps.length : 0;
    const latestConstraint = constraints[constraints.length - 1];

    const stagedSteps: TraceStep[] = isReplan
      ? [
          {
            id: `${runCode}-s-${baseStepOrder + 1}`,
            stepOrder: baseStepOrder + 1,
            stepType: "HUMAN_DECISION",
            toolName: null,
            summary: `Reviewer rejected plan with constraint: "${latestConstraint.rawText}"`,
            payload: {
              action: "REJECT_WITH_CONSTRAINT",
              extracted_exclusions: latestConstraint.excludedSupplierCodes,
              max_spec_delta_pct: latestConstraint.maxSpecDeltaPct,
              max_lead_days: latestConstraint.maxLeadDays,
              preferred_region: latestConstraint.preferredRegion,
            },
            latencyMs: 14,
            timestamp: nowStamp(),
          },
          {
            id: `${runCode}-s-${baseStepOrder + 2}`,
            stepOrder: baseStepOrder + 2,
            stepType: "TOOL_CALL",
            toolName: "query_local_substitutes",
            summary: `Re-querying PostgreSQL domestic mills for ${shock.exposedCategory} with updated constraints`,
            payload: {
              material_category: shock.exposedCategory,
              excluded_supplier_codes: constraints.flatMap((c) => c.excludedSupplierCodes),
              max_spec_delta_pct: latestConstraint.maxSpecDeltaPct,
              max_lead_days: latestConstraint.maxLeadDays ?? bom.shipDeadlineDays,
              preferred_region: latestConstraint.preferredRegion,
            },
            latencyMs: 62,
            timestamp: nowStamp(),
          },
          {
            id: `${runCode}-s-${baseStepOrder + 3}`,
            stepOrder: baseStepOrder + 3,
            stepType: "TOOL_RESULT",
            toolName: "optimize_split_allocation",
            summary: plan.feasible
              ? `Re-solved ${plan.strategy}: ${plan.allocations.length} mills, margin ${plan.proposedMarginPct.toFixed(2)}% (+${plan.marginRecoveredPts.toFixed(2)} pts)`
              : "Solver returned INFEASIBLE under stacked constraints",
            payload: {
              feasible: plan.feasible,
              strategy: plan.strategy,
              allocations: plan.allocations.map((a) => ({
                supplier: a.supplierCode,
                qty: a.allocatedQty,
                unit_price_idr: a.unitPriceIdr,
                lead_days: a.leadDays,
                spec_delta_pct: a.specDeltaPct,
              })),
              conflict_notes: plan.conflictNotes,
            },
            latencyMs: 38,
            timestamp: nowStamp(),
          },
          {
            id: `${runCode}-s-${baseStepOrder + 4}`,
            stepOrder: baseStepOrder + 4,
            stepType: "HITL_LOCK",
            toolName: "trg_enforce_hitl_before_dispatch",
            summary: plan.feasible
              ? `PostgreSQL lock engaged at WAITING_APPROVAL (iteration ${iteration})`
              : "Run paused at INFEASIBLE; human constraint relaxation required",
            payload: {
              db_status: plan.feasible ? "WAITING_APPROVAL" : "INFEASIBLE",
              replan_iteration: iteration,
              trigger_enforced: true,
            },
            latencyMs: 11,
            timestamp: nowStamp(),
          },
        ]
      : [
          {
            id: `${runCode}-s-1`,
            stepOrder: 1,
            stepType: "REASONING",
            toolName: "parse_supplier_signal",
            summary: `Parsed unstructured supplier notice (+${signal.supplierPriceHikePct}% price hike, ${signal.importDelayDays}d delay)`,
            payload: {
              model: "gemini-4-hydrogen (deterministic local mirror)",
              extracted_fx_idr: signal.fxRateIdr,
              supplier_price_hike_pct: signal.supplierPriceHikePct,
              import_delay_days: signal.importDelayDays,
            },
            latencyMs: 190,
            timestamp: nowStamp(),
          },
          {
            id: `${runCode}-s-2`,
            stepOrder: 2,
            stepType: "TOOL_CALL",
            toolName: "fetch_fx_rate",
            summary: `Fetched USD/IDR snapshot: ${formatIdr(signal.fxRateIdr)} (threshold ${formatIdr(FX_BENCHMARK.breachThresholdIdr)})`,
            payload: {
              pair: "USD_IDR",
              rate_idr: signal.fxRateIdr,
              is_breached: signal.fxRateIdr > FX_BENCHMARK.breachThresholdIdr,
            },
            latencyMs: 45,
            timestamp: nowStamp(),
          },
          {
            id: `${runCode}-s-3`,
            stepOrder: 3,
            stepType: "TOOL_RESULT",
            toolName: "compute_bom_margin_shock",
            summary: `Decimal engine computed unit COGS jump to ${formatIdrPrecise(shock.shockedCogsPerUnitIdr)} (margin ${shock.shockedMarginPct.toFixed(2)}%, ${shock.marginDropPts.toFixed(2)} pts)`,
            payload: {
              baseline_cogs_idr: shock.baselineCogsPerUnitIdr,
              shocked_cogs_idr: shock.shockedCogsPerUnitIdr,
              baseline_margin_pct: shock.baselineMarginPct,
              shocked_margin_pct: shock.shockedMarginPct,
              breaches_floor: shock.breachesFloor,
              exposed_sku: shock.exposedSku,
            },
            latencyMs: 18,
            timestamp: nowStamp(),
          },
          {
            id: `${runCode}-s-4`,
            stepOrder: 4,
            stepType: "TOOL_CALL",
            toolName: "query_local_substitutes",
            summary: `Queried verified Indonesian mills for ${shock.exposedCategory} (deadline <= ${bom.shipDeadlineDays}d)`,
            payload: {
              material_category: shock.exposedCategory,
              required_qty: shock.requiredQty,
              target_spec: `${shock.targetSpecValue} ${shock.specUnit}`,
              max_lead_days: bom.shipDeadlineDays,
            },
            latencyMs: 54,
            timestamp: nowStamp(),
          },
          {
            id: `${runCode}-s-5`,
            stepOrder: 5,
            stepType: "TOOL_RESULT",
            toolName: "optimize_split_allocation",
            summary: plan.feasible
              ? `Solved ${plan.strategy} across ${plan.allocations.length} domestic mills; recovered margin to ${plan.proposedMarginPct.toFixed(2)}%`
              : "No feasible domestic split found",
            payload: {
              strategy: plan.strategy,
              blended_unit_price_idr: plan.blendedUnitPriceIdr,
              proposed_margin_pct: plan.proposedMarginPct,
              conflict_notes: plan.conflictNotes,
            },
            latencyMs: 32,
            timestamp: nowStamp(),
          },
          {
            id: `${runCode}-s-6`,
            stepOrder: 6,
            stepType: "HITL_LOCK",
            toolName: "trg_enforce_hitl_before_dispatch",
            summary:
              "PostgreSQL state locked at WAITING_APPROVAL. Outbound Sample-RFQ blocked until human sign-off.",
            payload: {
              db_status: plan.feasible ? "WAITING_APPROVAL" : "INFEASIBLE",
              trigger: "trg_enforce_hitl_before_dispatch",
              lifecycle_stage: "AWAITING_HITL",
            },
            latencyMs: 12,
            timestamp: nowStamp(),
          },
        ];

    const priorSteps = existingRun ? existingRun.traceSteps : [];

    // Initial loading state
    setRunsByBom((prev) => ({
      ...prev,
      [bom.bomCode]: {
        runCode,
        bomCode: bom.bomCode,
        status: isReplan ? "REPLANNING" : "ANALYZING",
        replanIteration: iteration,
        rawSignalText,
        signal,
        shock,
        plan,
        activeConstraints: constraints,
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
    announce(isReplan ? "Re-planning domestic split with your constraints." : "Running FX shock audit.");

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const stepDelay = reducedMotion ? 40 : 180;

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
              status: isLast
                ? plan.feasible
                  ? "WAITING_APPROVAL"
                  : "INFEASIBLE"
                : current.status,
              traceSteps: [...priorSteps, ...stagedSteps.slice(0, idx + 1)],
              errorMessage:
                isLast && !plan.feasible
                  ? "No eligible domestic mills satisfy all stacked constraints. Relax a lead-time, spec, or exclusion rule below."
                  : null,
            },
          };
        });
        if (isLast) {
          announce(
            plan.feasible
              ? `Audit complete. Run ${runCode} locked at WAITING_APPROVAL.`
              : `No feasible mill split found for ${bom.bomCode}.`
          );
        }
      }, stepDelay * (idx + 1));

      timersRef.current.push(timerId);
    });
  }

  function handleRunShockSubmit(e: React.FormEvent) {
    e.preventDefault();
    const numericFx = Number(fxInput);
    const safeFx = Number.isFinite(numericFx) && numericFx > 0 ? numericFx : FX_BENCHMARK.rateIdr;
    const text = (signalDrafts[selectedBom.bomCode] ?? "").trim();
    if (!text) {
      announce("Enter a supplier notice before running the FX shock audit.");
      return;
    }
    executeAgentPipeline(selectedBom, text, safeFx, [], null);
    setMobileTab("ledger");
  }

  function handleSubmitConstraint(e: React.FormEvent) {
    e.preventDefault();
    if (!activeRun) return;
    const trimmed = constraintInput.trim();
    if (!trimmed) {
      setConstraintError("Enter at least one constraint (e.g., supplier to exclude, max GSM %, or max lead days).");
      return;
    }

    const categorySuppliers = SYNTHETIC_SUPPLIERS.filter(
      (s) => s.materialCategory === activeRun.shock.exposedCategory
    );
    const parsed = parseHumanConstraint(trimmed, categorySuppliers);

    if (
      parsed.excludedSupplierCodes.length === 0 &&
      parsed.maxSpecDeltaPct === null &&
      parsed.maxLeadDays === null &&
      parsed.preferredRegion === null
    ) {
      setConstraintError(
        "Could not detect an exclusion, spec %, lead-day cap, or region. Try: 'Tolak PT Sinar Benang, max selisih GSM 2%, kirim max 7 hari'."
      );
      return;
    }

    setConstraintError(null);
    setConstraintInput("");
    executeAgentPipeline(
      selectedBom,
      activeRun.rawSignalText,
      activeRun.signal.fxRateIdr,
      [...activeRun.activeConstraints, parsed],
      activeRun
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

  function handleApprove(decisionType: "APPROVED" | "APPROVED_WITH_EDIT") {
    if (!activeRun) return;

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
        setManualEditError(check.error ?? "Invalid split quantities.");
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
      approvedBy: "Demo Procurement Lead",
      approvedAt,
      decisionType,
      lifecycleStage: "SAMPLE_REQUESTED" as const,
      webhookTarget: "LOCAL_SANDBOX_LOG (Telegram Ready)",
      webhookStatus: "SANDBOX_LOGGED" as const,
      vendorPayloads: finalPlan.allocations.map((a) => ({
        supplierCode: a.supplierCode,
        supplierName: a.supplierName,
        requestedSampleDays: a.sampleLeadDays,
        targetBatchQty: a.allocatedQty,
        unitOfMeasure: a.unitOfMeasure,
        quotedUnitPriceIdr: a.unitPriceIdr,
      })),
    };

    const nextOrder = activeRun.traceSteps.length;
    const approvalSteps: TraceStep[] = [
      {
        id: `${activeRun.runCode}-s-${nextOrder + 1}`,
        stepOrder: nextOrder + 1,
        stepType: "HUMAN_DECISION",
        toolName: "trg_enforce_hitl_before_dispatch",
        summary: `Human reviewer authorized ${decisionType}; PostgreSQL HITL trigger cleared`,
        payload: {
          approved_by: receipt.approvedBy,
          hitl_decision: decisionType,
          db_transition: "WAITING_APPROVAL -> APPROVED_BY_HUMAN -> DISPATCHED",
        },
        latencyMs: 15,
        timestamp: nowStamp(),
      },
      {
        id: `${activeRun.runCode}-s-${nextOrder + 2}`,
        stepOrder: nextOrder + 2,
        stepType: "DISPATCH",
        toolName: "stage_sample_rfq_dispatch",
        summary: `Emitted ${rfqCode} Costing Sheet and Sample-RFQ webhook to ${finalPlan.allocations.length} domestic mills`,
        payload: {
          rfq_code: rfqCode,
          lifecycle_stage: receipt.lifecycleStage,
          webhook_status: receipt.webhookStatus,
          vendors: receipt.vendorPayloads,
        },
        latencyMs: 84,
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
    announce(`Approved and dispatched Sample-RFQ ${rfqCode}.`);
  }

  function handleClearConstraintsAndResolve() {
    if (!activeRun) return;
    executeAgentPipeline(
      selectedBom,
      activeRun.rawSignalText,
      activeRun.signal.fxRateIdr,
      [],
      null
    );
  }

  function handleResetDemo() {
    clearPendingTimers();
    setRunsByBom({});
    setSignalDrafts(
      Object.fromEntries(SYNTHETIC_BOMS.map((b) => [b.bomCode, b.defaultShockNotice]))
    );
    setFxInput(String(FX_BENCHMARK.rateIdr));
    setSelectedBomCode(SYNTHETIC_BOMS[0].bomCode);
    setShowRejectBox(false);
    setShowEditBox(false);
    setConstraintInput("");
    setConstraintError(null);
    setManualEditError(null);
    setActivePhaseText(null);
    setRfqDialogOpen(false);
    announce("Demo workspace reset to clean synthetic seed state.");
  }

  function handleMobileTabKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, idx: number) {
    const order: MobileTab[] = ["queue", "ledger", "trace"];
    if (e.key === "ArrowRight") {
      e.preventDefault();
      setMobileTab(order[(idx + 1) % order.length]);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setMobileTab(order[(idx - 1 + order.length) % order.length]);
    }
  }

  const parsedFxNumber = Number(fxInput) || FX_BENCHMARK.rateIdr;
  const fxBreached = parsedFxNumber > FX_BENCHMARK.breachThresholdIdr;

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      <a href="#main-content" className="skip-link">
        Skip to procurement ledger
      </a>

      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </div>

      {/* Masthead Header: Wordmark + Live FX Benchmark + Controls (zero dead nav links) */}
      <header className="border-b border-[var(--border-rule)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span className="font-display text-2xl font-semibold tracking-tight text-[var(--ink-primary)]">
              TukarPasok
            </span>
            <span className="text-xs font-medium text-[var(--ink-secondary)]">
              B2B Digital E-Procurement Ledger (Synthetic Demo)
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <div className="flex items-center gap-2 rounded-[2px] border border-[var(--border-rule)] bg-[var(--bg-well)] px-3 py-1.5 text-xs">
              <span className="text-[var(--ink-secondary)]">USD/IDR</span>
              <span className="font-mono-tabular font-semibold text-[var(--ink-primary)]">
                {formatIdr(parsedFxNumber)}
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-[2px] px-1.5 py-0.5 font-mono-tabular text-[11px] font-semibold ${
                  fxBreached
                    ? "bg-[var(--status-crimson-bg)] text-[var(--status-crimson-ink)]"
                    : "bg-[var(--status-pine-bg)] text-[var(--status-pine-ink)]"
                }`}
              >
                {fxBreached ? <AlertIcon className="h-3 w-3" /> : <CheckIcon className="h-3 w-3" />}
                <span>{fxBreached ? "Breach" : "Normal"}</span>
              </span>
            </div>

            <button
              type="button"
              onClick={handleResetDemo}
              className="btn-transition inline-flex min-h-[44px] items-center gap-2 rounded-[4px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-well)]"
            >
              <ResetIcon />
              <span>Reset demo</span>
            </button>

            <ThemeToggle />
          </div>
        </div>
      </header>

      {/* Mobile Tab Switcher (<720px only) so phone layout reflows cleanly instead of stacking 3 long rails */}
      <nav
        aria-label="Workspace sections"
        className="border-b border-[var(--border-rule)] bg-[var(--bg-surface)] px-4 py-2 md:hidden"
      >
        <div role="tablist" aria-label="Console views" className="grid grid-cols-3 gap-2">
          {(
            [
              { id: "queue", label: "BOM Queue" },
              { id: "ledger", label: "Decision" },
              { id: "trace", label: `Trace (${activeRun?.traceSteps.length ?? 0})` },
            ] as const
          ).map((tab, idx) => {
            const active = mobileTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`mobile-tab-${tab.id}`}
                aria-selected={active}
                aria-controls={`panel-${tab.id}`}
                tabIndex={active ? 0 : -1}
                onClick={() => setMobileTab(tab.id)}
                onKeyDown={(e) => handleMobileTabKeyDown(e, idx)}
                className={`btn-transition min-h-[44px] rounded-[4px] border px-2 text-xs font-semibold ${
                  active
                    ? "border-[var(--ink-primary)] bg-[var(--ink-primary)] text-[var(--bg-surface)]"
                    : "border-[var(--border-rule)] bg-[var(--bg-well)] text-[var(--ink-primary)]"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Main Three-State Responsive Workbench */}
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-[1480px] flex-1 px-4 py-5 sm:px-6"
      >
        <div className="workbench-grid">
          {/* COLUMN 1: Exposed BOM Queue & Unstructured Supplier Signal */}
          <section
            id="panel-queue"
            aria-labelledby="bom-queue-heading"
            className={`${mobileTab === "queue" ? "block" : "hidden"} space-y-4 md:block`}
          >
            <div className="ledger-double-rule rounded-[2px] border border-[var(--border-rule)] bg-[var(--bg-surface)] p-4">
              <div className="ledger-double-rule-inner pt-3">
                <div className="flex items-baseline justify-between gap-2">
                  <h2
                    id="bom-queue-heading"
                    className="font-display text-lg font-semibold text-[var(--ink-primary)]"
                  >
                    Active Factory BOMs
                  </h2>
                  <span className="font-mono-tabular text-xs text-[var(--ink-secondary)]">
                    3 seeded
                  </span>
                </div>
                <p className="mt-1 text-xs text-[var(--ink-secondary)]">
                  Select a Java manufacturing batch to audit imported input exposure.
                </p>

                <ul className="mt-3 space-y-2" role="list">
                  {SYNTHETIC_BOMS.map((bom) => {
                    const isSelected = bom.bomCode === selectedBom.bomCode;
                    const run = runsByBom[bom.bomCode];
                    const exposed = bom.items.find((i) => i.originType === "IMPORTED");
                    return (
                      <li key={bom.bomCode}>
                        <button
                          type="button"
                          onClick={() => handleSelectBom(bom.bomCode)}
                          aria-pressed={isSelected}
                          className={`btn-transition w-full rounded-[2px] border p-3 text-left ${
                            isSelected
                              ? "border-[var(--ink-primary)] bg-[var(--bg-well)]"
                              : "border-[var(--border-rule)] bg-[var(--bg-surface)] hover:bg-[var(--bg-well)]"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono-tabular text-xs font-semibold text-[var(--ink-primary)]">
                              {bom.bomCode}
                            </span>
                            <span
                              className={`rounded-[2px] px-1.5 py-0.5 font-mono-tabular text-[11px] font-semibold ${
                                run?.status === "DISPATCHED"
                                  ? "bg-[var(--status-pine-bg)] text-[var(--status-pine-ink)]"
                                  : run?.status === "WAITING_APPROVAL"
                                    ? "bg-[var(--accent-ochre-tint)] text-[var(--accent-ochre-tint-ink)]"
                                    : run?.status === "INFEASIBLE"
                                      ? "bg-[var(--status-crimson-bg)] text-[var(--status-crimson-ink)]"
                                      : "bg-[var(--bg-canvas)] text-[var(--ink-secondary)]"
                              }`}
                            >
                              {run ? run.status : "READY"}
                            </span>
                          </div>
                          <p className="mt-1 text-sm font-semibold text-[var(--ink-primary)]">
                            {bom.productName}
                          </p>
                          <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                            {bom.factoryRegion}
                          </p>
                          <div className="mt-2 flex items-center justify-between border-t border-[var(--border-rule)] pt-2 font-mono-tabular text-xs text-[var(--ink-secondary)]">
                            <span>
                              {bom.batchUnits.toLocaleString("id-ID")} {bom.unitLabel}
                            </span>
                            <span>{exposed?.skuCode}</span>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>

            {/* Unstructured Signal Input Form */}
            <form
              onSubmit={handleRunShockSubmit}
              className="rounded-[2px] border border-[var(--border-rule)] bg-[var(--bg-surface)] p-4"
            >
              <h2 className="font-display text-base font-semibold text-[var(--ink-primary)]">
                Incoming Supplier Notice &amp; FX Trigger
              </h2>
              <p className="mt-1 text-xs text-[var(--ink-secondary)]">
                Edit the raw WhatsApp/email alert or USD/IDR rate to test live parsing.
              </p>

              <div className="mt-3 space-y-3">
                <div>
                  <label
                    htmlFor="fx-rate-input"
                    className="block text-xs font-semibold text-[var(--ink-primary)]"
                  >
                    USD / IDR Spot Rate (Rupiah)
                  </label>
                  <input
                    id="fx-rate-input"
                    type="number"
                    min={10000}
                    max={30000}
                    step={1}
                    value={fxInput}
                    onChange={(e) => setFxInput(e.target.value)}
                    className="font-mono-tabular mt-1 min-h-[44px] w-full rounded-[4px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--ink-primary)]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="supplier-signal-textarea"
                    className="block text-xs font-semibold text-[var(--ink-primary)]"
                  >
                    Raw Supplier Message (Bahasa Indonesia / English)
                  </label>
                  <textarea
                    id="supplier-signal-textarea"
                    rows={4}
                    value={signalDrafts[selectedBom.bomCode] ?? ""}
                    onChange={(e) =>
                      setSignalDrafts((prev) => ({
                        ...prev,
                        [selectedBom.bomCode]: e.target.value,
                      }))
                    }
                    className="mt-1 w-full rounded-[4px] border border-[var(--border-control)] bg-[var(--bg-surface)] p-2.5 text-sm leading-relaxed text-[var(--ink-primary)]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={activePhaseText !== null}
                  className="btn-transition min-h-[44px] w-full rounded-[4px] bg-[var(--accent-ochre)] px-4 text-sm font-semibold text-[var(--accent-ochre-ink)] hover:bg-[var(--accent-ochre-hover)] disabled:opacity-60"
                >
                  {activePhaseText ? "Analyzing BOM exposure..." : "Run FX Shock Audit"}
                </button>
              </div>
            </form>
          </section>

          {/* COLUMN 2: Center Decision Ledger (THE Single Focal Point) */}
          <section
            id="panel-ledger"
            aria-labelledby="ledger-main-heading"
            className={`${mobileTab === "ledger" ? "block" : "hidden"} md:block`}
          >
            <div className="ledger-double-rule rounded-[2px] border border-[var(--border-rule)] bg-[var(--bg-surface)] p-5 sm:p-6">
              <div className="ledger-double-rule-inner pt-3">
                {/* Sheet Header */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-mono-tabular text-xs font-medium text-[var(--ink-secondary)]">
                      {selectedBom.bomCode} / {selectedBom.factoryName}
                    </p>
                    <h1
                      id="ledger-main-heading"
                      className="font-display mt-1 text-2xl font-semibold leading-tight text-[var(--ink-primary)] sm:text-[1.75rem]"
                    >
                      {selectedBom.productName}
                    </h1>
                    <p className="mt-1 text-sm text-[var(--ink-secondary)]">
                      Batch {selectedBom.batchUnits.toLocaleString("id-ID")} {selectedBom.unitLabel}{" "}
                      | Target margin floor{" "}
                      <span className="font-mono-tabular font-semibold text-[var(--ink-primary)]">
                        {selectedBom.targetMarginFloorPct.toFixed(1)}%
                      </span>{" "}
                      | Ship deadline{" "}
                      <span className="font-mono-tabular font-semibold text-[var(--ink-primary)]">
                        {selectedBom.shipDeadlineDays} days
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-[2px] border px-2.5 py-1 font-mono-tabular text-xs font-semibold ${
                        activeRun?.status === "DISPATCHED"
                          ? "border-[var(--status-pine-ink)] bg-[var(--status-pine-bg)] text-[var(--status-pine-ink)]"
                          : activeRun?.status === "WAITING_APPROVAL"
                            ? "border-[var(--accent-ochre)] bg-[var(--accent-ochre-tint)] text-[var(--accent-ochre-tint-ink)]"
                            : activeRun?.status === "INFEASIBLE"
                              ? "border-[var(--status-crimson-ink)] bg-[var(--status-crimson-bg)] text-[var(--status-crimson-ink)]"
                              : "border-[var(--border-rule)] bg-[var(--bg-well)] text-[var(--ink-secondary)]"
                      }`}
                    >
                      {activeRun?.status === "WAITING_APPROVAL" && <LockIcon className="h-3.5 w-3.5" />}
                      {activeRun?.status === "DISPATCHED" && <CheckIcon className="h-3.5 w-3.5" />}
                      {activeRun?.status === "INFEASIBLE" && <AlertIcon className="h-3.5 w-3.5" />}
                      <span>{activeRun ? activeRun.status : "AWAITING_SHOCK_AUDIT"}</span>
                    </span>
                  </div>
                </div>

                {/* STATE 1: EMPTY / READY STATE (R-27) */}
                {!activeRun ? (
                  <div className="mt-6 space-y-5">
                    <div className="rounded-[2px] border border-[var(--border-rule)] bg-[var(--bg-well)] p-5">
                      <h2 className="font-display text-lg font-semibold text-[var(--ink-primary)]">
                        No shock audit run for {selectedBom.bomCode} yet
                      </h2>
                      <p className="mt-1.5 text-sm leading-relaxed text-[var(--ink-secondary)]">
                        Baseline unit COGS sits at{" "}
                        <span className="font-mono-tabular font-semibold text-[var(--ink-primary)]">
                          {formatIdrPrecise(baselinePreview.baselineCogsPerUnitIdr)}
                        </span>{" "}
                        ({baselinePreview.baselineMarginPct.toFixed(2)}% gross margin at{" "}
                        {formatIdr(selectedBom.baselineFxIdr)}/USD). Run the shock audit to parse
                        the incoming supplier notice, quantify FX exposure, and compute a verified
                        domestic mill split behind the HITL approval gate.
                      </p>

                      <div className="mt-4 flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={() =>
                            executeAgentPipeline(
                              selectedBom,
                              signalDrafts[selectedBom.bomCode] ?? selectedBom.defaultShockNotice,
                              parsedFxNumber,
                              [],
                              null
                            )
                          }
                          className="btn-transition min-h-[44px] rounded-[4px] bg-[var(--accent-ochre)] px-5 text-sm font-semibold text-[var(--accent-ochre-ink)] hover:bg-[var(--accent-ochre-hover)]"
                        >
                          Run FX Shock Audit
                        </button>
                        <span className="font-mono-tabular text-xs text-[var(--ink-secondary)]">
                          Exposed SKU: {baselinePreview.exposedSku} (
                          {baselinePreview.requiredQty.toLocaleString("id-ID")}{" "}
                          {baselinePreview.unitOfMeasure})
                        </span>
                      </div>
                    </div>

                    {/* Exposed BOM Line Preview */}
                    <div>
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-secondary)]">
                        Current Bill of Materials Lines
                      </h3>
                      <div className="mt-2 divide-y divide-[var(--border-rule)] border border-[var(--border-rule)]">
                        {selectedBom.items.map((item) => (
                          <div
                            key={item.skuCode}
                            className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
                          >
                            <div>
                              <p className="font-semibold text-[var(--ink-primary)]">
                                {item.materialName}
                              </p>
                              <p className="font-mono-tabular text-xs text-[var(--ink-secondary)]">
                                {item.skuCode} | {item.originType} | Target {item.specTargetValue}{" "}
                                {item.specUnit}
                              </p>
                            </div>
                            <div className="text-right font-mono-tabular text-xs">
                              <p className="font-semibold text-[var(--ink-primary)]">
                                {item.qtyPerBatch.toLocaleString("id-ID")} {item.unitOfMeasure}
                              </p>
                              <p className="text-[var(--ink-secondary)]">
                                {item.originType === "IMPORTED" && item.unitCostUsd !== null
                                  ? `USD ${item.unitCostUsd.toFixed(2)} / ${item.unitOfMeasure}`
                                  : item.unitCostIdr !== null
                                    ? `${formatIdr(item.unitCostIdr)} / ${item.unitOfMeasure}`
                                    : ""}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : null}

                {/* STATE 2: LOADING / ANALYZING STATE (R-27) */}
                {activeRun &&
                (activeRun.status === "ANALYZING" || activeRun.status === "REPLANNING") ? (
                  <div
                    role="status"
                    aria-live="polite"
                    className="mt-6 rounded-[2px] border border-[var(--border-control)] bg-[var(--bg-well)] p-5"
                  >
                    <p className="font-mono-tabular text-xs font-semibold text-[var(--accent-ochre)]">
                      {activeRun.status === "REPLANNING"
                        ? "RE-PLANNING WITH HUMAN CONSTRAINTS"
                        : "EXECUTING AGENT TOOL PIPELINE"}
                    </p>
                    <p className="mt-2 text-base font-semibold text-[var(--ink-primary)]">
                      {activePhaseText ?? "Computing deterministic BOM margin diff and mill split..."}
                    </p>
                    <p className="mt-1 text-xs text-[var(--ink-secondary)]">
                      Run {activeRun.runCode}. All currency math executes in deterministic decimal
                      code; outbound Sample-RFQs remain locked until you approve.
                    </p>
                  </div>
                ) : null}

                {/* STATE 3 & 4: ACTIVE LEDGER (INFEASIBLE ERROR, WAITING_APPROVAL, OR DISPATCHED) */}
                {activeRun &&
                activeRun.status !== "ANALYZING" &&
                activeRun.status !== "REPLANNING" ? (
                  <div className="mt-5 space-y-5">
                    {/* 3-Column Financial Comparison Strip */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="rounded-[2px] border border-[var(--border-rule)] bg-[var(--bg-canvas)] p-3.5">
                        <p className="text-xs font-medium text-[var(--ink-secondary)]">
                          Baseline Budget ({formatIdr(selectedBom.baselineFxIdr)})
                        </p>
                        <p className="font-mono-tabular mt-1.5 text-lg font-semibold text-[var(--ink-primary)]">
                          {formatIdrPrecise(activeRun.shock.baselineCogsPerUnitIdr)}
                        </p>
                        <p className="font-mono-tabular mt-1 text-xs text-[var(--ink-secondary)]">
                          Gross margin {activeRun.shock.baselineMarginPct.toFixed(2)}%
                        </p>
                      </div>

                      <div className="rounded-[2px] border border-[var(--status-crimson-ink)] bg-[var(--status-crimson-bg)] p-3.5">
                        <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--status-crimson-ink)]">
                          <AlertIcon className="h-3.5 w-3.5" />
                          <span>Shocked Import (+{activeRun.signal.supplierPriceHikePct}%)</span>
                        </p>
                        <p className="font-mono-tabular mt-1.5 text-lg font-semibold text-[var(--status-crimson-ink)]">
                          {formatIdrPrecise(activeRun.shock.shockedCogsPerUnitIdr)}
                        </p>
                        <p className="font-mono-tabular mt-1 text-xs font-medium text-[var(--status-crimson-ink)]">
                          Margin {activeRun.shock.shockedMarginPct.toFixed(2)}% (
                          {activeRun.shock.marginDropPts.toFixed(2)} pts)
                        </p>
                      </div>

                      <div
                        className={`rounded-[2px] border p-3.5 ${
                          activeRun.plan.feasible
                            ? "border-[var(--status-pine-ink)] bg-[var(--status-pine-bg)]"
                            : "border-[var(--border-rule)] bg-[var(--bg-well)]"
                        }`}
                      >
                        <p
                          className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                            activeRun.plan.feasible
                              ? "text-[var(--status-pine-ink)]"
                              : "text-[var(--ink-secondary)]"
                          }`}
                        >
                          {activeRun.plan.feasible ? (
                            <CheckIcon className="h-3.5 w-3.5" />
                          ) : (
                            <AlertIcon className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {activeRun.plan.feasible
                              ? "Proposed Local Split"
                              : "No Feasible Split"}
                          </span>
                        </p>
                        <p
                          className={`font-mono-tabular mt-1.5 text-lg font-semibold ${
                            activeRun.plan.feasible
                              ? "text-[var(--status-pine-ink)]"
                              : "text-[var(--ink-primary)]"
                          }`}
                        >
                          {activeRun.plan.feasible
                            ? formatIdrPrecise(activeRun.plan.proposedCogsPerUnitIdr)
                            : "Blocked"}
                        </p>
                        <p
                          className={`font-mono-tabular mt-1 text-xs font-medium ${
                            activeRun.plan.feasible
                              ? "text-[var(--status-pine-ink)]"
                              : "text-[var(--ink-secondary)]"
                          }`}
                        >
                          {activeRun.plan.feasible
                            ? `Margin ${activeRun.plan.proposedMarginPct.toFixed(2)}% (+${activeRun.plan.marginRecoveredPts.toFixed(2)} pts)`
                            : "Relax constraints to re-solve"}
                        </p>
                      </div>
                    </div>

                    {/* Active Human Constraints Strip (when re-planned) */}
                    {activeRun.activeConstraints.length > 0 ? (
                      <div className="rounded-[2px] border border-[var(--border-rule)] bg-[var(--bg-well)] p-3 text-xs">
                        <p className="font-semibold text-[var(--ink-primary)]">
                          Active Reviewer Constraints (Iteration {activeRun.replanIteration})
                        </p>
                        <ul className="mt-1.5 space-y-1 text-[var(--ink-secondary)]">
                          {activeRun.activeConstraints.map((c, idx) => (
                            <li key={`${c.rawText}-${idx}`} className="font-mono-tabular">
                              #{idx + 1}: {c.rawText}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {/* STATE 3: INFEASIBLE / ERROR STATE (R-27) */}
                    {activeRun.status === "INFEASIBLE" ? (
                      <div
                        role="alert"
                        className="rounded-[2px] border border-[var(--status-crimson-ink)] bg-[var(--status-crimson-bg)] p-4"
                      >
                        <div className="flex items-start gap-2.5">
                          <AlertIcon className="mt-0.5 h-4 w-4 text-[var(--status-crimson-ink)]" />
                          <div className="space-y-2 text-sm">
                            <p className="font-semibold text-[var(--status-crimson-ink)]">
                              {activeRun.errorMessage}
                            </p>
                            <ul className="list-disc space-y-1 pl-4 text-xs text-[var(--status-crimson-ink)]">
                              {activeRun.plan.conflictNotes.map((note, idx) => (
                                <li key={`${note}-${idx}`}>{note}</li>
                              ))}
                            </ul>
                            <button
                              type="button"
                              onClick={handleClearConstraintsAndResolve}
                              className="btn-transition mt-2 min-h-[44px] rounded-[4px] border border-[var(--status-crimson-ink)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--status-crimson-ink)] hover:bg-[var(--bg-well)]"
                            >
                              Clear constraints and re-solve
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : null}

                    {/* Proposed Domestic Mill Allocation Table (Deciding Columns Only) */}
                    {activeRun.plan.feasible ? (
                      <div>
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <h2 className="font-display text-base font-semibold text-[var(--ink-primary)]">
                            Domestic Mill Allocation ({activeRun.plan.strategy.replace("_", " ")})
                          </h2>
                          <span className="font-mono-tabular text-xs text-[var(--ink-secondary)]">
                            Blended {formatIdr(activeRun.plan.blendedUnitPriceIdr)}/
                            {activeRun.shock.unitOfMeasure} | Max lead{" "}
                            {activeRun.plan.maxDeliveryDays}d
                          </span>
                        </div>

                        <div className="mt-2 divide-y divide-[var(--border-rule)] border border-[var(--border-rule)]">
                          {activeRun.plan.allocations.map((line) => (
                            <div
                              key={line.supplierCode}
                              className="grid grid-cols-1 gap-2 p-3.5 text-sm sm:grid-cols-12 sm:items-center"
                            >
                              <div className="sm:col-span-5">
                                <p className="font-semibold text-[var(--ink-primary)]">
                                  {line.supplierName}
                                </p>
                                <p className="font-mono-tabular text-xs text-[var(--ink-secondary)]">
                                  {line.supplierCode} | {line.region}
                                </p>
                              </div>
                              <div className="font-mono-tabular text-xs sm:col-span-3">
                                <p className="font-semibold text-[var(--ink-primary)]">
                                  {line.allocatedQty.toLocaleString("id-ID")} /{" "}
                                  {line.maxCapacityQty.toLocaleString("id-ID")} {line.unitOfMeasure}
                                </p>
                                <p className="text-[var(--ink-secondary)]">
                                  {formatIdr(line.unitPriceIdr)} per {line.unitOfMeasure}
                                </p>
                              </div>
                              <div className="font-mono-tabular text-xs sm:col-span-2">
                                <p className="font-semibold text-[var(--ink-primary)]">
                                  {line.specValue} {line.specUnit}
                                </p>
                                <p className="text-[var(--ink-secondary)]">
                                  Delta {line.specDeltaPct >= 0 ? "+" : ""}
                                  {line.specDeltaPct.toFixed(2)}%
                                </p>
                              </div>
                              <div className="font-mono-tabular text-xs sm:col-span-2 sm:text-right">
                                <p className="font-semibold text-[var(--ink-primary)]">
                                  Lead {line.leadDays}d
                                </p>
                                <p className="text-[var(--ink-secondary)]">
                                  TKDN {line.tkdnPct}% | Defect {line.defectRatePct}%
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>

                        {activeRun.plan.conflictNotes.length > 0 ? (
                          <div className="mt-2 rounded-[2px] border border-[var(--border-rule)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--ink-secondary)]">
                            <span className="font-semibold text-[var(--ink-primary)]">
                              Solver notes:{" "}
                            </span>
                            {activeRun.plan.conflictNotes.join(" ")}
                          </div>
                        ) : null}
                      </div>
                    ) : null}

                    {/* HITL GATE PANEL: Deliberate Burnt-Ochre Accent Focal Block */}
                    {activeRun.status === "WAITING_APPROVAL" && activeRun.plan.feasible ? (
                      <div className="rounded-[2px] border-2 border-[var(--accent-ochre)] bg-[var(--accent-ochre-tint)] p-4 sm:p-5">
                        <div className="flex items-start gap-2.5">
                          <LockIcon className="mt-0.5 h-5 w-5 text-[var(--accent-ochre-tint-ink)]" />
                          <div className="flex-1">
                            <h2 className="font-display text-base font-semibold text-[var(--accent-ochre-tint-ink)]">
                              Human-in-the-Loop Gate Locked (PostgreSQL Trigger Active)
                            </h2>
                            <p className="mt-1 text-xs leading-relaxed text-[var(--accent-ochre-tint-ink)]">
                              Outbound Sample-RFQs cannot be dispatched until you review the spec
                              tolerance and authorize release. Approval emits a Digital RFQ and
                              Physical Lab-Dip / Swatch Request (never an automated bulk PO).
                            </p>

                            <div className="mt-4 flex flex-wrap gap-2.5">
                              <button
                                type="button"
                                onClick={() => handleApprove("APPROVED")}
                                className="btn-transition inline-flex min-h-[44px] items-center gap-2 rounded-[4px] bg-[var(--accent-ochre)] px-4 text-sm font-semibold text-[var(--accent-ochre-ink)] hover:bg-[var(--accent-ochre-hover)]"
                              >
                                <CheckIcon />
                                <span>Approve &amp; Dispatch Sample-RFQ</span>
                              </button>

                              <button
                                type="button"
                                onClick={handleOpenEditSplit}
                                aria-expanded={showEditBox}
                                className="btn-transition min-h-[44px] rounded-[4px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-well)]"
                              >
                                {showEditBox ? "Close split editor" : "Edit split quantities"}
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setShowEditBox(false);
                                  setConstraintError(null);
                                  setShowRejectBox((prev) => !prev);
                                }}
                                aria-expanded={showRejectBox}
                                className="btn-transition min-h-[44px] rounded-[4px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-well)]"
                              >
                                {showRejectBox ? "Cancel rejection" : "Reject with constraint"}
                              </button>
                            </div>

                            {/* Inline Edit Split Quantities Drawer */}
                            {showEditBox ? (
                              <div className="mt-4 rounded-[2px] border border-[var(--border-rule)] bg-[var(--bg-surface)] p-4">
                                <p className="text-xs font-semibold text-[var(--ink-primary)]">
                                  Adjust Split Quantities (Total must equal{" "}
                                  {activeRun.shock.requiredQty.toLocaleString("id-ID")}{" "}
                                  {activeRun.shock.unitOfMeasure})
                                </p>
                                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                                  {activeRun.plan.allocations.map((line) => (
                                    <div key={line.supplierCode}>
                                      <label
                                        htmlFor={`qty-${line.supplierCode}`}
                                        className="block text-xs font-medium text-[var(--ink-primary)]"
                                      >
                                        {line.supplierName} (MOQ {line.moqQty} / Max{" "}
                                        {line.maxCapacityQty})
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
                                        className="font-mono-tabular mt-1 min-h-[44px] w-full rounded-[4px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--ink-primary)]"
                                      />
                                    </div>
                                  ))}
                                </div>
                                {manualEditError ? (
                                  <p
                                    role="alert"
                                    className="mt-2 text-xs font-semibold text-[var(--status-crimson-ink)]"
                                  >
                                    {manualEditError}
                                  </p>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() => handleApprove("APPROVED_WITH_EDIT")}
                                  className="btn-transition mt-3 min-h-[44px] rounded-[4px] bg-[var(--ink-primary)] px-4 text-sm font-semibold text-[var(--bg-surface)] hover:opacity-90"
                                >
                                  Save edited split &amp; dispatch Sample-RFQ
                                </button>
                              </div>
                            ) : null}

                            {/* Inline Reject with Natural-Language Constraint Drawer */}
                            {showRejectBox ? (
                              <form
                                onSubmit={handleSubmitConstraint}
                                className="mt-4 rounded-[2px] border border-[var(--border-rule)] bg-[var(--bg-surface)] p-4"
                              >
                                <label
                                  htmlFor="hitl-constraint-input"
                                  className="block text-xs font-semibold text-[var(--ink-primary)]"
                                >
                                  Natural-Language Rejection Constraint (triggers live agent
                                  re-planning)
                                </label>
                                <textarea
                                  id="hitl-constraint-input"
                                  rows={2}
                                  value={constraintInput}
                                  onChange={(e) => setConstraintInput(e.target.value)}
                                  placeholder="Example: Tolak PT Sinar Benang Nusantara, max selisih GSM 2%, kirim max 7 hari"
                                  className="mt-1.5 w-full rounded-[4px] border border-[var(--border-control)] bg-[var(--bg-surface)] p-2.5 text-sm text-[var(--ink-primary)]"
                                />
                                <div className="mt-2 flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setConstraintInput(selectedBom.defaultConstraintPreset)
                                    }
                                    className="btn-transition min-h-[44px] rounded-[4px] border border-[var(--border-rule)] bg-[var(--bg-well)] px-3 text-xs font-medium text-[var(--ink-primary)] hover:border-[var(--border-control)]"
                                  >
                                    Fill recommended constraint test
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConstraintInput("kirim max 2 hari")}
                                    className="btn-transition min-h-[44px] rounded-[4px] border border-[var(--border-rule)] bg-[var(--bg-well)] px-3 text-xs font-medium text-[var(--ink-primary)] hover:border-[var(--border-control)]"
                                  >
                                    Test infeasible error (2d cap)
                                  </button>
                                  <button
                                    type="submit"
                                    className="btn-transition min-h-[44px] rounded-[4px] bg-[var(--ink-primary)] px-4 text-xs font-semibold text-[var(--bg-surface)] hover:opacity-90"
                                  >
                                    Reject &amp; Re-Plan
                                  </button>
                                </div>
                                {constraintError ? (
                                  <p
                                    role="alert"
                                    className="mt-2 text-xs font-semibold text-[var(--status-crimson-ink)]"
                                  >
                                    {constraintError}
                                  </p>
                                ) : null}
                              </form>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    ) : null}

                    {/* DISPATCHED CONFIRMATION LEDGER */}
                    {activeRun.status === "DISPATCHED" && activeRun.dispatch ? (
                      <div className="rounded-[2px] border border-[var(--status-pine-ink)] bg-[var(--status-pine-bg)] p-4 sm:p-5">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="flex items-start gap-2.5">
                            <CheckIcon className="mt-0.5 h-5 w-5 text-[var(--status-pine-ink)]" />
                            <div>
                              <h2 className="font-display text-base font-semibold text-[var(--status-pine-ink)]">
                                Sample-RFQ Dispatched ({activeRun.dispatch.rfqCode})
                              </h2>
                              <p className="mt-1 text-xs text-[var(--status-pine-ink)]">
                                Lifecycle: {activeRun.dispatch.lifecycleStage} | Approved by{" "}
                                {activeRun.dispatch.approvedBy} | Webhook:{" "}
                                {activeRun.dispatch.webhookStatus}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setRfqDialogOpen(true)}
                            className="btn-transition inline-flex min-h-[44px] items-center gap-2 rounded-[4px] bg-[var(--status-pine-ink)] px-4 text-sm font-semibold text-[var(--bg-surface)] hover:opacity-90"
                          >
                            <DocIcon />
                            <span>Inspect Sample-RFQ Sheet</span>
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
          </section>

          {/* COLUMN 3: Live Agent Tool Trace & State Machine Stream */}
          <section
            id="panel-trace"
            aria-labelledby="trace-rail-heading"
            className={`workbench-trace-col ${mobileTab === "trace" ? "block" : "hidden"} md:block`}
          >
            <div className="ledger-double-rule rounded-[2px] border border-[var(--border-rule)] bg-[var(--bg-surface)] p-4">
              <div className="ledger-double-rule-inner pt-3">
                <div className="flex items-baseline justify-between gap-2">
                  <h2
                    id="trace-rail-heading"
                    className="font-display text-lg font-semibold text-[var(--ink-primary)]"
                  >
                    Live Agent Tool Trace
                  </h2>
                  <span className="font-mono-tabular text-xs text-[var(--ink-secondary)]">
                    {activeRun ? activeRun.runCode : "Idle"}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[var(--ink-secondary)]">
                  Every tool call, deterministic calculation, and PostgreSQL state lock is audited
                  below.
                </p>

                {!activeRun || activeRun.traceSteps.length === 0 ? (
                  <div className="mt-4 rounded-[2px] border border-[var(--border-rule)] bg-[var(--bg-well)] p-4 text-xs text-[var(--ink-secondary)]">
                    <p className="font-semibold text-[var(--ink-primary)]">
                      No execution steps recorded yet.
                    </p>
                    <p className="mt-1">
                      Run an FX Shock Audit on any BOM to inspect live reasoning steps, tool JSON
                      inputs, and database HITL enforcement.
                    </p>
                  </div>
                ) : (
                  <ol className="mt-4 space-y-2.5">
                    {activeRun.traceSteps.map((step) => (
                      <li
                        key={step.id}
                        className="rounded-[2px] border border-[var(--border-rule)] bg-[var(--bg-canvas)] p-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="font-mono-tabular font-semibold text-[var(--ink-primary)]">
                            #{step.stepOrder} {step.stepType}
                          </span>
                          <span className="font-mono-tabular text-[11px] text-[var(--ink-secondary)]">
                            {step.latencyMs}ms | {step.timestamp}
                          </span>
                        </div>
                        {step.toolName ? (
                          <p className="font-mono-tabular mt-1 text-[11px] font-medium text-[var(--accent-ochre)]">
                            {step.toolName}()
                          </p>
                        ) : null}
                        <p className="mt-1 leading-relaxed text-[var(--ink-primary)]">
                          {step.summary}
                        </p>
                        <details className="mt-2">
                          <summary className="text-[11px] font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]">
                            Inspect JSON payload
                          </summary>
                          <pre className="font-mono-tabular mt-1.5 overflow-x-auto rounded-[2px] border border-[var(--border-rule)] bg-[var(--bg-well)] p-2 text-[11px] leading-snug text-[var(--ink-primary)]">
                            {JSON.stringify(step.payload, null, 2)}
                          </pre>
                        </details>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </div>
          </section>
        </div>
      </main>

      {/* Grounded Footer: Real competition facts only, no 4-column template filler */}
      <footer className="mt-auto border-t border-[var(--border-rule)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs text-[var(--ink-secondary)] sm:px-6">
          <span>
            TukarPasok | Tech League 2026 (Software Development), GDGoC IPB University
          </span>
          <span>
            100% Synthetic Java Factory &amp; Mill Dataset (Guidebook Section 07 Rule 9)
          </span>
        </div>
      </footer>

      <SampleRfqDialog
        open={rfqDialogOpen}
        bom={selectedBom}
        run={activeRun}
        onClose={() => setRfqDialogOpen(false)}
      />
    </div>
  );
}
