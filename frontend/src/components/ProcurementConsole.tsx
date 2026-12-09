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
  type RelaxationSuggestion,
  type TraceStep,
  type UserRole,
} from "@/lib/procurementEngine";
import { AlertIcon, CheckIcon, DocIcon, LockIcon, ResetIcon } from "@/components/Icons";
import { SampleRfqDialog } from "@/components/SampleRfqDialog";
import { ThemeToggle } from "@/components/ThemeToggle";

type DockView = "workspace" | "trace" | "suppliers";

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
      summary: `Parsed supplier alert (+${signal.supplierPriceHikePct}% hike, ${signal.importDelayDays}d delay) and mapped CM 30/1 to Combed Cotton 30s (180 GSM).`,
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
        "Excluded buyer-nominated SKU NOM-ZIP-03 from domestic swap; factory cannot replace nominated trim without brand waiver.",
      payload: { excluded_skus: shock.nominatedExcludedItems, swappable_sku: shock.exposedSku },
      latencyMs: 22,
      timestamp: "09:42:04",
    },
    {
      id: `${runCode}-s-3`,
      stepOrder: 3,
      stepType: "TOOL_RESULT",
      toolName: "compute_bom_margin_shock",
      summary: `Decimal engine computed unit COGS jump from ${formatIdrPrecise(shock.baselineCogsPerUnitIdr)} to ${formatIdrPrecise(shock.shockedCogsPerUnitIdr)} (margin ${shock.baselineMarginPct.toFixed(2)}% to ${shock.shockedMarginPct.toFixed(2)}%).`,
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
      summary: `Matched 4 synthetic domestic Java mills for ${shock.exposedCategory} within ${bom.shipDeadlineDays}d deadline.`,
      payload: { material_category: shock.exposedCategory, required_qty: shock.requiredQty },
      latencyMs: 49,
      timestamp: "09:42:05",
    },
    {
      id: `${runCode}-s-5`,
      stepOrder: 5,
      stepType: "TOOL_RESULT",
      toolName: "optimize_split_allocation",
      summary: `Solved ${plan.strategy} across ${plan.allocations.length} domestic mills; recovered margin to ${plan.proposedMarginPct.toFixed(2)}% (+${plan.marginRecoveredPts.toFixed(2)} pts).`,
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
        "PostgreSQL trigger locked run at WAITING_APPROVAL. Outbound Sample-RFQ requires Approver role sign-off.",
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
  const [activeRole, setActiveRole] = useState<UserRole>("APPROVER");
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

  const timersRef = useRef<number[]>([]);

  const selectedBom: FactoryBom = useMemo(
    () => SYNTHETIC_BOMS.find((b) => b.bomCode === selectedBomCode) ?? SYNTHETIC_BOMS[0],
    [selectedBomCode]
  );

  const effectiveMarginFloor =
    marginFloorOverrides[selectedBom.bomCode] ?? selectedBom.targetMarginFloorPct;

  const activeRun: ProcurementRunState | null = runsByBom[selectedBom.bomCode] ?? null;

  const baselinePreview = useMemo(
    () =>
      computeBomMarginShock(selectedBom, selectedBom.baselineFxIdr, 0, effectiveMarginFloor),
    [selectedBom, effectiveMarginFloor]
  );

  const categorySuppliers = useMemo(
    () =>
      SYNTHETIC_SUPPLIERS.filter(
        (s) => s.materialCategory === baselinePreview.exposedCategory
      ),
    [baselinePreview.exposedCategory]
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
    marginFloorPct: number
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
    const plan = solveSplitAllocation(bom, shock, SYNTHETIC_SUPPLIERS, mergedConstraints);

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
        summary: `Approver rejected plan with constraint: "${latest.rawText}"${
          latest.savedAsStandingPolicy ? " (saved to policy memory)" : ""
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
        summary: `Re-queried domestic mills for ${shock.exposedCategory} with updated constraints.`,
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
          ? `Re-solved ${plan.strategy}: ${plan.allocations.length} mills, margin ${plan.proposedMarginPct.toFixed(2)}% (+${plan.marginRecoveredPts.toFixed(2)} pts).`
          : plan.smallestRelaxation
            ? `Infeasible under stacked constraints. Smallest relaxation: ${plan.smallestRelaxation.parameter} to ${plan.smallestRelaxation.suggestedLabel}.`
            : "No feasible mill split under stacked constraints.",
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
          ? `PostgreSQL lock engaged at WAITING_APPROVAL (iteration ${iteration}).`
          : "Run paused at INFEASIBLE pending constraint relaxation.",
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
          summary: `Blocked untrusted override attempt in supplier message (${signal.matchedInjectionFlags.join(", ")}). Database approval gate held.`,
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
        summary: `Parsed supplier alert (+${signal.supplierPriceHikePct}% hike, ${signal.importDelayDays}d delay)${
          signal.detectedSpecTerm ? ` and mapped ${signal.detectedSpecTerm}` : ""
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
          summary: `Applied ${standingPolicies.length} standing approver rule(s) from prior rejections.`,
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
          summary: `Excluded buyer-nominated SKU ${shock.nominatedExcludedItems
            .map((i) => i.skuCode)
            .join(", ")} from domestic substitution.`,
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
        summary: `Decimal engine computed unit COGS ${formatIdrPrecise(shock.shockedCogsPerUnitIdr)} (margin ${shock.shockedMarginPct.toFixed(2)}%, ${shock.marginDropPts.toFixed(2)} pts).`,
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
            ? `Queried domestic catalog for ${shock.exposedCategory}: 0 local mills found.`
            : `Queried domestic catalog for ${shock.exposedCategory} (cap <= ${bom.shipDeadlineDays}d).`,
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
            "Skipped split-order solver (0 domestic mills). Prepared import FX-sharing counter-offer and 3-scenario FX sensitivity brief.",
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
            ? `Solved ${plan.strategy} across ${plan.allocations.length} domestic mills; recovered margin to ${plan.proposedMarginPct.toFixed(2)}%.`
            : "No feasible mill split; computed smallest constraint relaxation.",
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
            ? "PostgreSQL trigger locked run at WAITING_APPROVAL pending Approver authorization."
            : "Run paused at INFEASIBLE pending constraint relaxation.",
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
        submittedByRole: existingRun?.submittedByRole ?? activeRole,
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
    announce(isReplan ? "Re-planning domestic split with your constraints." : "Analyzing deviation.");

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
                  ? "No eligible domestic mills satisfy all active constraints."
                  : null,
            },
          };
        });
        if (isLast) {
          announce(`Run ${runCode} finished with status ${finalStatus}.`);
        }
      }, stepDelay * (idx + 1));

      timersRef.current.push(timerId);
    });
  }

  function handleAnalyzeSubmit(e: React.FormEvent) {
    e.preventDefault();
    const numericFx = Number(fxInput);
    const safeFx = Number.isFinite(numericFx) && numericFx > 0 ? numericFx : FX_BENCHMARK.rateIdr;
    const text = (signalDrafts[selectedBom.bomCode] ?? "").trim();
    if (!text) {
      announce("Enter a supplier message before analyzing deviation.");
      return;
    }
    executeAgentPipeline(selectedBom, text, safeFx, [], null, effectiveMarginFloor);
  }

  function handleSubmitConstraint(e: React.FormEvent) {
    e.preventDefault();
    if (!activeRun) return;
    const trimmed = constraintInput.trim();
    if (!trimmed) {
      setConstraintError("Enter an exclusion, max spec %, max lead days, or region.");
      return;
    }

    const parsed = parseHumanConstraint(trimmed, categorySuppliers);
    if (
      parsed.excludedSupplierCodes.length === 0 &&
      parsed.maxSpecDeltaPct === null &&
      parsed.maxLeadDays === null &&
      parsed.preferredRegion === null
    ) {
      setConstraintError(
        "Could not parse a constraint. Try: 'Tolak PT Sinar Benang Nusantara, max selisih GSM 2%, kirim max 7 hari'."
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

  function handleApplySmallestRelaxation(relaxation: RelaxationSuggestion) {
    if (!activeRun) return;
    const relaxedConstraints = activeRun.activeConstraints.map((c) => {
      if (relaxation.parameter === "max_lead_days" && c.maxLeadDays !== null) {
        return {
          ...c,
          maxLeadDays: relaxation.suggestedNumericValue ?? c.maxLeadDays,
          rawText: `${c.rawText} [relaxed lead -> ${relaxation.suggestedLabel}]`,
        };
      }
      if (relaxation.parameter === "max_spec_delta_pct" && c.maxSpecDeltaPct !== null) {
        return {
          ...c,
          maxSpecDeltaPct: relaxation.suggestedNumericValue ?? c.maxSpecDeltaPct,
          rawText: `${c.rawText} [relaxed spec -> ${relaxation.suggestedLabel}]`,
        };
      }
      if (relaxation.parameter === "preferred_region" && c.preferredRegion !== null) {
        return { ...c, preferredRegion: null, rawText: `${c.rawText} [all Java]` };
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

  function handleApprove(decisionType: "APPROVED" | "APPROVED_WITH_EDIT") {
    if (!activeRun || activeRole !== "APPROVER") return;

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
      approvedBy: "Procurement Lead (Synthetic)",
      approvedRole: activeRole,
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
      vendorReplySummary: null,
    };

    const nextOrder = activeRun.traceSteps.length;
    const approvalSteps: TraceStep[] = [
      {
        id: `${activeRun.runCode}-s-${nextOrder + 1}`,
        stepOrder: nextOrder + 1,
        stepType: "HUMAN_DECISION",
        toolName: "trg_enforce_hitl_before_dispatch",
        summary: `Approver authorized ${decisionType}; separation-of-duties DB trigger cleared.`,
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
        summary: `Dispatched ${rfqCode} Costing Sheet and Sample-RFQ to ${finalPlan.allocations.length} domestic mills.`,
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
    announce(`Approved and dispatched Sample-RFQ ${rfqCode}.`);
  }

  function handleSimulateVendorReply() {
    if (!activeRun || !activeRun.dispatch) return;
    const vendorNames = activeRun.plan.allocations.map((a) => a.supplierName).join(" + ");
    const maxSampleDays = Math.max(...activeRun.plan.allocations.map((a) => a.sampleLeadDays));
    const replySummary = `Mill webhook reply (${vendorNames}): lab-dip swatch booked, courier ETA ${maxSampleDays} day(s), quoted unit prices locked for 5 days.`;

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
    announce("Digital mill reply received.");
  }

  function handleResetWorkspace() {
    clearPendingTimers();
    setRunsByBom({});
    setStandingPolicies([]);
    setMarginFloorOverrides({});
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
    setDockView("workspace");
    announce("Workspace cleared to empty ready state.");
  }

  function handleDockKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, idx: number) {
    const order: DockView[] = ["workspace", "trace", "suppliers"];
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
      ? SYNTHETIC_SUPPLIERS
      : SYNTHETIC_SUPPLIERS.filter((s) => s.materialCategory === supplierFilter);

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

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)] pb-28">
      <a href="#workspace" className="skip-link">
        Skip to shock response workspace
      </a>

      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </div>

      {/* Header matching Deep Teal & Gold reference */}
      <header className="border-b border-[var(--border-rule)] bg-[var(--bg-surface)] px-4 py-5 sm:px-8 lg:px-10">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-end justify-between gap-4">
          <div>
            <div className="font-mono-tabular text-[11px] font-medium uppercase tracking-[0.18em] text-[var(--teal)]">
              TUKARPASOK / PROCUREMENT CONTROL
            </div>
            <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-[var(--ink-primary)] sm:text-3xl">
              Shock response workspace
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
            <div className="hidden text-right font-mono-tabular text-[11px] uppercase leading-5 text-[var(--ink-secondary)] xl:block">
              <div>
                {selectedBom.bomCode} / {activeRun ? activeRun.runCode : "READY"}
              </div>
              <div>{selectedBom.factoryRegion}</div>
            </div>

            <div
              role="group"
              aria-label="Active workspace role"
              className="inline-flex rounded-lg border border-[var(--border-control)] bg-[var(--bg-well)] p-0.5"
            >
              <button
                type="button"
                aria-pressed={activeRole === "OPERATOR"}
                onClick={() => {
                  setActiveRole("OPERATOR");
                  announce("Switched to Operator role. Approval controls locked.");
                }}
                className={`btn-transition min-h-[40px] rounded-md px-3 font-mono-tabular text-[11px] font-semibold uppercase ${
                  activeRole === "OPERATOR"
                    ? "bg-[var(--ink-primary)] text-[var(--bg-surface)]"
                    : "text-[var(--ink-primary)] hover:bg-[var(--bg-surface)]"
                }`}
              >
                Operator
              </button>
              <button
                type="button"
                aria-pressed={activeRole === "APPROVER"}
                onClick={() => {
                  setActiveRole("APPROVER");
                  announce("Switched to Approver role. Approval controls enabled.");
                }}
                className={`btn-transition min-h-[40px] rounded-md px-3 font-mono-tabular text-[11px] font-semibold uppercase ${
                  activeRole === "APPROVER"
                    ? "bg-[var(--teal-btn-bg)] text-[var(--teal-btn-ink)]"
                    : "text-[var(--ink-primary)] hover:bg-[var(--bg-surface)]"
                }`}
              >
                Approver
              </button>
            </div>

            <button
              type="button"
              onClick={handleResetWorkspace}
              className="btn-transition inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 font-mono-tabular text-[11px] font-medium uppercase text-[var(--ink-primary)] hover:bg-[var(--bg-well)]"
            >
              <ResetIcon className="h-3.5 w-3.5" />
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
        className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 sm:px-8 lg:px-10 lg:py-7"
      >
        {/* 01 / Active analysis status bar */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-rule)] pb-5">
          <div>
            <div className="font-mono-tabular text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--ink-secondary)]">
              01 /{" "}
              {dockView === "workspace"
                ? "Active analysis"
                : dockView === "trace"
                  ? "Agent execution log"
                  : "Domestic mill catalog"}
            </div>
            <p className="mt-1.5 text-sm text-[var(--ink-secondary)]">
              {dockView === "workspace"
                ? "Review the supplier change, calculate deterministic impact, and route an approved Sample-RFQ."
                : dockView === "trace"
                  ? "Inspect every reasoning step, prompt-injection guard, tool call, and PostgreSQL state transition."
                  : "Synthetic Java mill catalog seeded with pricing, MOQ, capacity, spec aliases, and on-time delivery metrics."}
            </p>
          </div>
          <div className={`flex items-center gap-2 font-mono-tabular text-xs font-semibold uppercase ${statusTone}`}>
            <span className={`h-2 w-2 rounded-full ${statusDot}`} aria-hidden="true" />
            <span>{activeRun ? activeRun.status : "READY"}</span>
          </div>
        </div>

        {/* VIEW 1: WORKSPACE (Asymmetric 3fr 2fr matching reference) */}
        {dockView === "workspace" ? (
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[3fr_2fr]">
            {/* LEFT COLUMN (3fr): Supplier Message + Cost Comparison */}
            <div className="space-y-6">
              {/* 02 / Supplier message */}
              <section className="overflow-hidden rounded-xl border border-[var(--border-rule)] bg-[var(--bg-surface)] shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-rule)] px-5 py-4 sm:px-6 sm:py-5">
                  <div>
                    <div className="font-mono-tabular text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--teal)]">
                      02 / Supplier message
                    </div>
                    <h2 className="mt-1.5 text-base font-semibold text-[var(--ink-primary)]">
                      Incoming price and delivery notice
                    </h2>
                  </div>
                  <div className="font-mono-tabular text-[11px] uppercase text-[var(--ink-secondary)]">
                    {currentMessage.length} / 2,000 chars
                  </div>
                </div>

                <form onSubmit={handleAnalyzeSubmit}>
                  <div className="grid grid-cols-1 gap-5 p-5 sm:grid-cols-[1fr_240px] sm:p-6">
                    <div>
                      <label
                        htmlFor="supplier-message"
                        className="font-mono-tabular text-[11px] font-medium uppercase tracking-wider text-[var(--ink-secondary)]"
                      >
                        Message body
                      </label>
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
                        className="font-mono-tabular mt-2 h-40 w-full resize-none rounded-lg border border-[var(--border-control)] bg-[var(--bg-well)] p-4 text-xs leading-relaxed text-[var(--ink-primary)]"
                        spellCheck={false}
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="batch"
                        className="font-mono-tabular text-[11px] font-medium uppercase tracking-wider text-[var(--ink-secondary)]"
                      >
                        Active batch
                      </label>
                      <select
                        id="batch"
                        value={selectedBom.bomCode}
                        onChange={(e) => handleSelectBom(e.target.value)}
                        className="font-mono-tabular mt-2 min-h-[44px] w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-well)] px-3 text-xs text-[var(--ink-primary)]"
                      >
                        {SYNTHETIC_BOMS.map((b) => (
                          <option key={b.bomCode} value={b.bomCode}>
                            {b.bomCode} ({b.vertical})
                          </option>
                        ))}
                      </select>

                      <div className="mt-4 rounded-lg border border-[var(--border-rule)] bg-[var(--bg-well)] p-4">
                        <div className="font-mono-tabular text-[11px] uppercase text-[var(--ink-secondary)]">
                          Batch quantity
                        </div>
                        <div className="font-mono-tabular mt-1.5 text-lg font-semibold text-[var(--ink-primary)]">
                          {selectedBom.batchUnits.toLocaleString("id-ID")}{" "}
                          {selectedBom.unitLabel.toUpperCase()}
                        </div>
                        <div className="mt-3.5 grid grid-cols-2 gap-3 font-mono-tabular text-[11px] uppercase text-[var(--ink-secondary)]">
                          <div>
                            <label htmlFor="fx-spot-inline" className="block">
                              USD/IDR
                            </label>
                            <input
                              id="fx-spot-inline"
                              type="number"
                              min={10000}
                              max={30000}
                              value={fxInput}
                              onChange={(e) => setFxInput(e.target.value)}
                              className="mt-1 min-h-[36px] w-full rounded border border-[var(--border-control)] bg-[var(--bg-surface)] px-2 text-xs font-semibold text-[var(--ink-primary)]"
                            />
                          </div>
                          <div>
                            <label htmlFor="floor-inline" className="block">
                              Floor %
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
                              className="mt-1 min-h-[36px] w-full rounded border border-[var(--border-control)] bg-[var(--bg-surface)] px-2 text-xs font-semibold text-[var(--ink-primary)]"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-rule)] px-5 py-4 sm:px-6">
                    <span className="font-mono-tabular text-[11px] text-[var(--ink-secondary)]">
                      Deadline {selectedBom.shipDeadlineDays}d · {selectedBom.factoryName}
                    </span>
                    <button
                      id="analyze-deviation-btn"
                      type="submit"
                      disabled={activePhaseText !== null}
                      className="btn-transition min-h-[44px] rounded-lg bg-[var(--teal-btn-bg)] px-5 font-mono-tabular text-xs font-semibold uppercase text-[var(--teal-btn-ink)] hover:bg-[var(--teal-btn-hover)] disabled:opacity-60"
                    >
                      {activePhaseText ? "Analyzing..." : "Analyze deviation"}
                    </button>
                  </div>
                </form>
              </section>

              {/* 03 / Cost comparison */}
              <section className="overflow-hidden rounded-xl border border-[var(--border-rule)] bg-[var(--bg-surface)] shadow-xs">
                <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[var(--border-rule)] px-5 py-4 sm:px-6 sm:py-5">
                  <div>
                    <div className="font-mono-tabular text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--teal)]">
                      03 / Cost comparison
                    </div>
                    <h2 className="mt-1.5 text-base font-semibold text-[var(--ink-primary)]">
                      {selectedBom.productName} / {baselinePreview.exposedSku}
                    </h2>
                  </div>
                  {activeRun &&
                  activeRun.status !== "ANALYZING" &&
                  activeRun.status !== "REPLANNING" ? (
                    <div className="text-right">
                      <div className="font-mono-tabular text-[11px] uppercase text-[var(--ink-secondary)]">
                        Projected batch variance
                      </div>
                      <div className="font-mono-tabular text-2xl font-semibold text-[var(--gold-ink)]">
                        {formatCompactMillions(projectedBatchVarianceIdr)}
                      </div>
                    </div>
                  ) : null}
                </div>

                {/* Empty / Ready state (R-27) */}
                {!activeRun ? (
                  <div className="p-6">
                    <div className="rounded-lg border border-[var(--border-rule)] bg-[var(--bg-well)] p-5">
                      <p className="font-semibold text-[var(--ink-primary)]">
                        No deviation run yet for {selectedBom.bomCode}.
                      </p>
                      <p className="mt-1.5 text-sm text-[var(--ink-secondary)]">
                        Baseline locked cost is{" "}
                        <span className="font-mono-tabular font-semibold text-[var(--ink-primary)]">
                          {formatIdrPrecise(baselinePreview.baselineCogsPerUnitIdr)}
                        </span>{" "}
                        / {selectedBom.unitLabel.replace(/s$/, "")} (
                        {baselinePreview.baselineMarginPct.toFixed(2)}% margin). Click{" "}
                        <strong>Analyze deviation</strong> above to run the deterministic shock and
                        domestic mill lookup.
                      </p>
                    </div>
                  </div>
                ) : null}

                {/* Loading state (R-27) */}
                {activeRun &&
                (activeRun.status === "ANALYZING" || activeRun.status === "REPLANNING") ? (
                  <div role="status" aria-live="polite" className="p-6">
                    <div className="rounded-lg border border-[var(--teal)] bg-[var(--teal-tint-bg)] p-5">
                      <p className="font-mono-tabular text-xs font-semibold uppercase text-[var(--teal)]">
                        {activeRun.status === "REPLANNING"
                          ? "Re-planning with approver constraints"
                          : "Executing agent tools"}
                      </p>
                      <p className="mt-2 text-sm font-medium text-[var(--ink-primary)]">
                        {activePhaseText ?? "Computing deterministic BOM margin shock..."}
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
                        <div className="font-mono-tabular text-[11px] uppercase text-[var(--ink-secondary)]">
                          Current locked cost
                        </div>
                        <div className="font-mono-tabular mt-2.5 text-3xl font-semibold text-[var(--ink-primary)]">
                          {formatIdr(activeRun.shock.baselineCogsPerUnitIdr)}
                        </div>
                        <div className="font-mono-tabular mt-1 text-xs text-[var(--ink-secondary)]">
                          / unit · FX {formatIdr(selectedBom.baselineFxIdr)} · Margin{" "}
                          {activeRun.shock.baselineMarginPct.toFixed(2)}%
                        </div>
                      </div>

                      <div className="p-5 sm:p-6">
                        <div className="font-mono-tabular text-[11px] uppercase text-[var(--ink-secondary)]">
                          Supplier shocked cost
                        </div>
                        <div className="font-mono-tabular mt-2.5 text-3xl font-semibold text-[var(--gold-ink)]">
                          {formatIdr(activeRun.shock.shockedCogsPerUnitIdr)}
                        </div>
                        <div className="font-mono-tabular mt-1 text-xs text-[var(--gold-ink)]">
                          +{formatIdr(activeRun.shock.shockedCogsPerUnitIdr - activeRun.shock.baselineCogsPerUnitIdr)}{" "}
                          / unit · Margin {activeRun.shock.shockedMarginPct.toFixed(2)}% (
                          {activeRun.shock.marginDropPts.toFixed(2)} pts)
                        </div>
                      </div>
                    </div>

                    {/* Specification & FX Sensitivity Table */}
                    <div className="p-5 sm:p-6">
                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-left font-mono-tabular text-xs">
                          <thead>
                            <tr className="border-b border-[var(--border-control)] uppercase text-[var(--ink-secondary)]">
                              <th className="py-2.5 pr-4">Specification</th>
                              <th className="py-2.5 pr-4">Required</th>
                              <th className="py-2.5 pr-4">Import shock</th>
                              <th className="py-2.5">Proposed split</th>
                            </tr>
                          </thead>
                          <tbody>
                            <tr className="border-b border-[var(--border-soft)]">
                              <td className="py-3 pr-4 font-sans font-semibold text-[var(--ink-primary)]">
                                {activeRun.shock.specMetricName}
                              </td>
                              <td className="py-3 pr-4">
                                {activeRun.shock.targetSpecValue} {activeRun.shock.specUnit}
                              </td>
                              <td className="py-3 pr-4">
                                {activeRun.shock.targetSpecValue} {activeRun.shock.specUnit}
                              </td>
                              <td className="py-3 text-[var(--teal)] font-semibold">
                                {activeRun.plan.feasible && activeRun.plan.allocations[0]
                                  ? `${activeRun.plan.allocations[0].specValue} ${activeRun.plan.allocations[0].specUnit} (${activeRun.plan.allocations[0].specDeltaPct >= 0 ? "+" : ""}${activeRun.plan.allocations[0].specDeltaPct.toFixed(1)}%)`
                                  : "Escalated"}
                              </td>
                            </tr>
                            <tr className="border-b border-[var(--border-soft)]">
                              <td className="py-3 pr-4 font-sans font-semibold text-[var(--ink-primary)]">
                                Lead time
                              </td>
                              <td className="py-3 pr-4">&lt;= {selectedBom.shipDeadlineDays} days</td>
                              <td className="py-3 pr-4 font-semibold text-[var(--gold-ink)]">
                                +{activeRun.signal.importDelayDays}d delayed
                              </td>
                              <td className="py-3 font-semibold text-[var(--teal)]">
                                {activeRun.plan.feasible
                                  ? `${activeRun.plan.maxDeliveryDays} days`
                                  : "N/A"}
                              </td>
                            </tr>
                            <tr>
                              <td className="py-3 pr-4 font-sans font-semibold text-[var(--ink-primary)]">
                                Unit margin
                              </td>
                              <td className="py-3 pr-4">&gt;= {effectiveMarginFloor.toFixed(1)}%</td>
                              <td className="py-3 pr-4 font-semibold text-[var(--gold-ink)]">
                                {activeRun.shock.shockedMarginPct.toFixed(2)}%
                              </td>
                              <td className="py-3 font-semibold text-[var(--teal)]">
                                {activeRun.plan.feasible
                                  ? `${activeRun.plan.proposedMarginPct.toFixed(2)}% (+${activeRun.plan.marginRecoveredPts.toFixed(2)} pts)`
                                  : "Renegotiate"}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>

                      {/* 3-Scenario FX Sensitivity Strip */}
                      <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                        {activeRun.shock.fxSensitivityBand.map((pt) => (
                          <div
                            key={pt.label}
                            className="flex items-center justify-between rounded-lg border border-[var(--border-rule)] bg-[var(--bg-well)] px-3 py-2 font-mono-tabular text-[11px]"
                          >
                            <span className="text-[var(--ink-secondary)]">{pt.label}</span>
                            <span
                              className={
                                pt.breachesFloor
                                  ? "font-semibold text-[var(--gold-ink)]"
                                  : "font-semibold text-[var(--teal)]"
                              }
                            >
                              {pt.importMarginPct.toFixed(2)}%
                            </span>
                          </div>
                        ))}
                      </div>

                      {/* Alert Callouts */}
                      {activeRun.signal.promptInjectionDetected ? (
                        <div
                          role="alert"
                          className="mt-4 rounded-lg border border-[var(--crimson-ink)] bg-[var(--crimson-bg)] p-4 text-[var(--crimson-ink)]"
                        >
                          <div className="flex items-center gap-1.5 font-mono-tabular text-[11px] font-semibold uppercase">
                            <AlertIcon className="h-3.5 w-3.5" />
                            <span>Security / Prompt injection blocked</span>
                          </div>
                          <p className="mt-1.5 text-sm">
                            Untrusted message attempted{" "}
                            <span className="font-mono-tabular font-semibold">
                              {activeRun.signal.matchedInjectionFlags.join(", ")}
                            </span>
                            . Directive stripped; PostgreSQL approval lock remained enforced.
                          </p>
                        </div>
                      ) : null}

                      {activeRun.status === "WAITING_APPROVAL" ? (
                        <div className="mt-4 rounded-lg border border-[var(--gold-border)] bg-[var(--gold-tint-bg)] p-4 text-[var(--gold-tint-ink)]">
                          <div className="font-mono-tabular text-[11px] font-semibold uppercase">
                            Critical / Margin breach
                          </div>
                          <div className="mt-1.5 text-sm font-semibold">
                            Projected batch margin moves from{" "}
                            <span className="font-mono-tabular">
                              {activeRun.shock.baselineMarginPct.toFixed(1)}%
                            </span>{" "}
                            to{" "}
                            <span className="font-mono-tabular">
                              {activeRun.shock.shockedMarginPct.toFixed(1)}%
                            </span>
                            . Domestic split recovers margin to{" "}
                            <span className="font-mono-tabular">
                              {activeRun.plan.proposedMarginPct.toFixed(1)}%
                            </span>{" "}
                            (Sample-RFQ only; no bulk PO).
                          </div>
                        </div>
                      ) : null}

                      {activeRun.status === "NO_DOMESTIC_SUBSTITUTE" ? (
                        <div className="mt-4 rounded-lg border border-[var(--gold-border)] bg-[var(--gold-tint-bg)] p-4 text-[var(--gold-tint-ink)]">
                          <div className="font-mono-tabular text-[11px] font-semibold uppercase">
                            Escalation / Zero domestic mills
                          </div>
                          <p className="mt-1.5 text-sm font-medium">
                            No domestic supplier exists for {activeRun.shock.exposedSku}. Agent
                            skipped split allocation and prepared a 50/50 FX-sharing renegotiation
                            brief above Rp18,000/USD.
                          </p>
                        </div>
                      ) : null}

                      {activeRun.status === "INFEASIBLE" ? (
                        <div
                          role="alert"
                          className="mt-4 rounded-lg border border-[var(--crimson-ink)] bg-[var(--crimson-bg)] p-4 text-[var(--crimson-ink)]"
                        >
                          <div className="font-mono-tabular text-[11px] font-semibold uppercase">
                            Infeasible constraints
                          </div>
                          <p className="mt-1.5 text-sm font-semibold">{activeRun.errorMessage}</p>
                          {activeRun.plan.smallestRelaxation ? (
                            <div className="mt-3 rounded-lg border border-[var(--border-rule)] bg-[var(--bg-surface)] p-3 text-xs text-[var(--ink-primary)]">
                              <p className="font-semibold">
                                Smallest relaxation:{" "}
                                <span className="font-mono-tabular text-[var(--teal)]">
                                  {activeRun.plan.smallestRelaxation.parameter} (
                                  {activeRun.plan.smallestRelaxation.currentLabel} to{" "}
                                  {activeRun.plan.smallestRelaxation.suggestedLabel})
                                </span>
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
                                  className="btn-transition min-h-[44px] rounded-lg bg-[var(--teal-btn-bg)] px-4 font-mono-tabular text-xs font-semibold uppercase text-[var(--teal-btn-ink)] hover:bg-[var(--teal-btn-hover)]"
                                >
                                  Apply {activeRun.plan.smallestRelaxation.suggestedLabel}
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
                                  className="btn-transition min-h-[44px] rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-4 font-mono-tabular text-xs font-semibold uppercase text-[var(--ink-primary)] hover:bg-[var(--bg-well)]"
                                >
                                  Clear constraints
                                </button>
                              </div>
                            </div>
                          ) : null}
                        </div>
                      ) : null}

                      {activeRun.status === "DISPATCHED" && activeRun.dispatch ? (
                        <div className="mt-4 rounded-lg border border-[var(--teal)] bg-[var(--teal-tint-bg)] p-4 text-[var(--teal)]">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <div className="flex items-center gap-1.5 font-mono-tabular text-[11px] font-semibold uppercase">
                                <CheckIcon className="h-3.5 w-3.5" />
                                <span>
                                  Dispatched / {activeRun.dispatch.rfqCode} (
                                  {activeRun.dispatch.lifecycleStage})
                                </span>
                              </div>
                              <p className="mt-1 text-sm font-medium text-[var(--ink-primary)]">
                                {activeRun.dispatch.vendorReplySummary ??
                                  `Sample-RFQ authorized by ${activeRun.dispatch.approvedBy} and queued to domestic mills.`}
                              </p>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {!activeRun.dispatch.vendorReplySummary ? (
                                <button
                                  type="button"
                                  onClick={handleSimulateVendorReply}
                                  className="btn-transition min-h-[44px] rounded-lg border border-[var(--teal)] bg-[var(--bg-surface)] px-3.5 font-mono-tabular text-[11px] font-semibold uppercase text-[var(--teal)] hover:bg-[var(--bg-well)]"
                                >
                                  Simulate mill reply
                                </button>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => setRfqDialogOpen(true)}
                                className="btn-transition inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[var(--teal-btn-bg)] px-4 font-mono-tabular text-[11px] font-semibold uppercase text-[var(--teal-btn-ink)] hover:bg-[var(--teal-btn-hover)]"
                              >
                                <DocIcon className="h-3.5 w-3.5" />
                                <span>Inspect sheet</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : null}

                      {/* Inline Reject with Constraint Drawer */}
                      {showRejectBox && activeRun.status === "WAITING_APPROVAL" ? (
                        <form
                          onSubmit={handleSubmitConstraint}
                          className="mt-4 rounded-lg border border-[var(--gold-border)] bg-[var(--bg-well)] p-4"
                        >
                          <label
                            htmlFor="hitl-constraint-input"
                            className="font-mono-tabular block text-[11px] font-semibold uppercase text-[var(--ink-primary)]"
                          >
                            Rejection constraint (re-plans domestic split live)
                          </label>
                          <textarea
                            id="hitl-constraint-input"
                            rows={2}
                            value={constraintInput}
                            onChange={(e) => setConstraintInput(e.target.value)}
                            placeholder="Tolak PT Sinar Benang Nusantara, max selisih GSM 2%, kirim max 7 hari"
                            className="font-mono-tabular mt-2 w-full rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] p-3 text-xs text-[var(--ink-primary)]"
                          />
                          <label className="mt-2 inline-flex items-center gap-2 text-xs text-[var(--ink-primary)]">
                            <input
                              type="checkbox"
                              checked={saveAsPolicy}
                              onChange={(e) => setSaveAsPolicy(e.target.checked)}
                              className="h-4 w-4"
                            />
                            <span>Save as standing approver policy rule</span>
                          </label>
                          <div className="mt-3 flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => setConstraintInput(selectedBom.defaultConstraintPreset)}
                              className="btn-transition min-h-[44px] rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 font-mono-tabular text-[11px] text-[var(--ink-primary)] hover:bg-[var(--bg-canvas)]"
                            >
                              Use sample constraint
                            </button>
                            <button
                              type="button"
                              onClick={() => setConstraintInput("kirim max 2 hari")}
                              className="btn-transition min-h-[44px] rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 font-mono-tabular text-[11px] text-[var(--ink-primary)] hover:bg-[var(--bg-canvas)]"
                            >
                              Test 2d infeasible
                            </button>
                            <button
                              type="submit"
                              className="btn-transition min-h-[44px] rounded-lg bg-[var(--ink-primary)] px-4 font-mono-tabular text-[11px] font-semibold uppercase text-[var(--bg-surface)]"
                            >
                              Reject &amp; re-plan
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

                      {/* Inline Edit Split Drawer */}
                      {showEditBox && activeRun.status === "WAITING_APPROVAL" ? (
                        <div className="mt-4 rounded-lg border border-[var(--border-control)] bg-[var(--bg-well)] p-4">
                          <p className="font-mono-tabular text-[11px] font-semibold uppercase text-[var(--ink-primary)]">
                            Edit mill split (Target total:{" "}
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
                                  {line.supplierName} (MOQ {line.moqQty} / Max {line.maxCapacityQty})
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
                            className="btn-transition mt-3 min-h-[44px] rounded-lg bg-[var(--teal-btn-bg)] px-4 font-mono-tabular text-xs font-semibold uppercase text-[var(--teal-btn-ink)] hover:bg-[var(--teal-btn-hover)]"
                          >
                            Save split &amp; approve RFQ
                          </button>
                        </div>
                      ) : null}
                    </div>

                    {/* Action Footer matching reference */}
                    {activeRun.status === "WAITING_APPROVAL" && activeRun.plan.feasible ? (
                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-rule)] px-5 py-4 sm:px-6">
                        {activeRole !== "APPROVER" ? (
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-secondary)]">
                            <LockIcon className="h-3.5 w-3.5 text-[var(--gold-ink)]" />
                            <span>Operator cannot approve.</span>
                            <button
                              type="button"
                              onClick={() => setActiveRole("APPROVER")}
                              className="font-mono-tabular font-semibold uppercase text-[var(--teal)] underline"
                            >
                              Switch to Approver
                            </button>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 font-mono-tabular text-[11px] text-[var(--ink-secondary)]">
                            <LockIcon className="h-3.5 w-3.5 text-[var(--teal)]" />
                            <span>HITL gate active (Approver)</span>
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
                            className="btn-transition min-h-[44px] rounded-lg border border-[var(--gold-border)] bg-[var(--bg-surface)] px-4 font-mono-tabular text-xs font-semibold uppercase text-[var(--gold-ink)] hover:bg-[var(--gold-tint-bg)] disabled:opacity-45"
                          >
                            Reject
                          </button>
                          <button
                            id="edit-split-btn"
                            type="button"
                            disabled={activeRole !== "APPROVER"}
                            onClick={handleOpenEditSplit}
                            className="btn-transition min-h-[44px] rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-4 font-mono-tabular text-xs font-semibold uppercase text-[var(--ink-primary)] hover:bg-[var(--bg-well)] disabled:opacity-45"
                          >
                            Edit split
                          </button>
                          <button
                            id="approve-rfq-btn"
                            type="button"
                            disabled={activeRole !== "APPROVER"}
                            onClick={() => handleApprove("APPROVED")}
                            className="btn-transition min-h-[44px] rounded-lg bg-[var(--teal-btn-bg)] px-4 font-mono-tabular text-xs font-semibold uppercase text-[var(--teal-btn-ink)] hover:bg-[var(--teal-btn-hover)] disabled:opacity-45"
                          >
                            Approve RFQ + sample
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </>
                ) : null}
              </section>
            </div>

            {/* RIGHT COLUMN (2fr): Risk Flags + Domestic Alternatives */}
            <aside className="space-y-6">
              {/* 04 / Risk flags */}
              <section className="overflow-hidden rounded-xl border border-[var(--border-rule)] bg-[var(--bg-surface)] shadow-xs">
                <div className="flex items-end justify-between border-b border-[var(--border-rule)] px-5 py-4 sm:px-6 sm:py-5">
                  <div>
                    <div className="font-mono-tabular text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--teal)]">
                      04 / Risk flags
                    </div>
                    <h2 className="mt-1.5 text-base font-semibold text-[var(--ink-primary)]">
                      Exceptions requiring review
                    </h2>
                  </div>
                  {activeRun ? (
                    <button
                      type="button"
                      onClick={() => setDockView("trace")}
                      className="font-mono-tabular text-[11px] font-semibold uppercase text-[var(--teal)] hover:underline"
                    >
                      {activeRun.traceSteps.length} steps
                    </button>
                  ) : null}
                </div>

                <div className="divide-y divide-[var(--border-soft)] text-sm">
                  <div className="p-5">
                    <div className="font-mono-tabular text-[11px] font-semibold uppercase text-[var(--gold-ink)]">
                      01 / FX exposure
                    </div>
                    <p className="mt-1.5 text-[var(--ink-secondary)]">
                      Spot {formatIdr(Number(fxInput) || FX_BENCHMARK.rateIdr)} vs locked{" "}
                      {formatIdr(selectedBom.baselineFxIdr)} pushes{" "}
                      {baselinePreview.exposedSku} above margin floor.
                    </p>
                  </div>

                  {activeRun?.signal.promptInjectionDetected ? (
                    <div className="p-5">
                      <div className="font-mono-tabular text-[11px] font-semibold uppercase text-[var(--crimson-ink)]">
                        02 / Untrusted text guard
                      </div>
                      <p className="mt-1.5 text-[var(--ink-secondary)]">
                        Prompt injection detected and stripped before pricing. LLM has no tool to
                        mutate approval state.
                      </p>
                    </div>
                  ) : baselinePreview.nominatedExcludedItems.length > 0 ? (
                    <div className="p-5">
                      <div className="font-mono-tabular text-[11px] font-semibold uppercase text-[var(--gold-ink)]">
                        02 / Buyer-nominated lock
                      </div>
                      <p className="mt-1.5 text-[var(--ink-secondary)]">
                        {baselinePreview.nominatedExcludedItems[0].skuCode} is buyer-nominated and
                        excluded from domestic substitution.
                      </p>
                    </div>
                  ) : (
                    <div className="p-5">
                      <div className="font-mono-tabular text-[11px] font-semibold uppercase text-[var(--gold-ink)]">
                        02 / Shipment delay
                      </div>
                      <p className="mt-1.5 text-[var(--ink-secondary)]">
                        Import delay risks missing the {selectedBom.shipDeadlineDays}-day factory
                        cut-in window.
                      </p>
                    </div>
                  )}

                  <div className="p-5">
                    <div className="font-mono-tabular text-[11px] font-semibold uppercase text-[var(--teal)]">
                      03 / Database HITL gate
                    </div>
                    <p className="mt-1.5 text-[var(--ink-secondary)]">
                      PostgreSQL trigger blocks external Sample-RFQ dispatch until an Approver
                      authorizes release.
                      {standingPolicies.length > 0
                        ? ` ${standingPolicies.length} standing policy rule(s) active.`
                        : ""}
                    </p>
                  </div>
                </div>
              </section>

              {/* 05 / Domestic alternatives */}
              <section
                id="suppliers-card"
                className="overflow-hidden rounded-xl border border-[var(--border-rule)] bg-[var(--bg-surface)] shadow-xs"
              >
                <div className="flex items-end justify-between border-b border-[var(--border-rule)] px-5 py-4 sm:px-6 sm:py-5">
                  <div>
                    <div className="font-mono-tabular text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--teal)]">
                      05 / Domestic alternatives
                    </div>
                    <h2 className="mt-1.5 text-base font-semibold text-[var(--ink-primary)]">
                      Matched mill capacity
                    </h2>
                  </div>
                  <div className="font-mono-tabular text-xs font-semibold text-[var(--teal)]">
                    {categorySuppliers.length} MATCHES
                  </div>
                </div>

                {categorySuppliers.length === 0 ? (
                  <div className="p-5 text-sm text-[var(--ink-secondary)]">
                    No domestic mill in the synthetic catalog produces{" "}
                    <span className="font-mono-tabular font-semibold text-[var(--ink-primary)]">
                      {baselinePreview.exposedCategory}
                    </span>
                    . Use the import renegotiation brief in Cost comparison.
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
                          className={`p-5 ${
                            isPicked ? "border-l-4 border-[var(--teal)]" : ""
                          }`}
                        >
                          <div className="flex justify-between gap-4">
                            <div>
                              <div className="font-semibold text-[var(--ink-primary)]">
                                {sup.supplierName.replace(" (Synthetic)", "")}
                              </div>
                              <div className="font-mono-tabular mt-1 text-[11px] text-[var(--ink-secondary)]">
                                {sup.materialLabel} / {sup.specValue} {sup.specUnit} / OTD{" "}
                                {sup.otdRatePct}%
                              </div>
                            </div>
                            <div className="font-mono-tabular whitespace-nowrap text-sm font-semibold text-[var(--ink-primary)]">
                              {formatIdr(sup.unitPriceIdr)}/{sup.unitOfMeasure}
                            </div>
                          </div>
                          <div className="font-mono-tabular mt-3 flex justify-between text-[11px] uppercase text-[var(--ink-secondary)]">
                            <span>
                              {activeAlloc
                                ? `Split ${activeAlloc.allocatedQty.toLocaleString("id-ID")} / ${sup.maxCapacityQty.toLocaleString("id-ID")} ${sup.unitOfMeasure}`
                                : `Cap ${sup.maxCapacityQty.toLocaleString("id-ID")} ${sup.unitOfMeasure}`}
                            </span>
                            <span>
                              ETA {sup.leadDays}d · Sample {sup.sampleLeadDays}d
                            </span>
                          </div>
                        </div>
                      );
                    })}

                    {activeRun && activeRun.plan.feasible ? (
                      <div className="flex items-center justify-between gap-4 bg-[var(--bg-well)] p-5 font-mono-tabular text-xs">
                        <span>
                          Recommended split
                          <strong className="mt-0.5 block text-[var(--ink-primary)]">
                            {activeRun.plan.allocations
                              .map((a) => `${a.allocatedQty.toLocaleString("id-ID")}`)
                              .join(" + ")}{" "}
                            {activeRun.shock.unitOfMeasure}
                          </strong>
                        </span>
                        <strong className="text-sm text-[var(--teal)]">
                          SAVE {formatCompactMillions(splitSavingsVsShockIdr).replace("+", "")}
                        </strong>
                      </div>
                    ) : null}
                  </div>
                )}
              </section>
            </aside>
          </div>
        ) : null}

        {/* VIEW 2: LIVE AGENT TRACE & POLICY MEMORY */}
        {dockView === "trace" ? (
          <div className="space-y-6">
            {standingPolicies.length > 0 ? (
              <section className="rounded-xl border border-[var(--border-rule)] bg-[var(--bg-surface)] p-5 shadow-xs sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-mono-tabular text-[11px] uppercase tracking-[0.14em] text-[var(--teal)]">
                      Standing policy memory
                    </div>
                    <h2 className="mt-1 text-base font-semibold text-[var(--ink-primary)]">
                      Saved approver rules applied to future runs
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStandingPolicies([])}
                    className="btn-transition min-h-[44px] rounded-lg border border-[var(--border-control)] px-3.5 font-mono-tabular text-xs font-semibold uppercase text-[var(--ink-primary)] hover:bg-[var(--bg-well)]"
                  >
                    Clear rules
                  </button>
                </div>
                <ul className="mt-3 space-y-2 font-mono-tabular text-xs text-[var(--ink-secondary)]">
                  {standingPolicies.map((rule) => (
                    <li
                      key={rule.id}
                      className="rounded-lg border border-[var(--border-soft)] bg-[var(--bg-well)] px-3.5 py-2.5 text-[var(--ink-primary)]"
                    >
                      [{rule.createdAtLabel}] {rule.rawText}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section className="overflow-hidden rounded-xl border border-[var(--border-rule)] bg-[var(--bg-surface)] shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-rule)] px-5 py-4 sm:px-6 sm:py-5">
                <div>
                  <div className="font-mono-tabular text-[11px] uppercase tracking-[0.14em] text-[var(--teal)]">
                    Tool execution trace
                  </div>
                  <h2 className="mt-1 text-base font-semibold text-[var(--ink-primary)]">
                    {activeRun
                      ? `${activeRun.runCode} / ${selectedBom.bomCode} (${activeRun.traceSteps.length} steps)`
                      : `No steps recorded yet for ${selectedBom.bomCode}`}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setDockView("workspace")}
                  className="btn-transition min-h-[44px] rounded-lg border border-[var(--border-control)] px-3.5 font-mono-tabular text-xs font-semibold uppercase text-[var(--ink-primary)] hover:bg-[var(--bg-well)]"
                >
                  Back to workspace
                </button>
              </div>

              {!activeRun || activeRun.traceSteps.length === 0 ? (
                <div className="p-6 text-sm text-[var(--ink-secondary)]">
                  Run <strong>Analyze deviation</strong> in Workspace to inspect live reasoning
                  steps, tool JSON payloads, prompt-injection checks, and database HITL locks.
                </div>
              ) : (
                <ol className="divide-y divide-[var(--border-soft)]">
                  {activeRun.traceSteps.map((step) => (
                    <li key={step.id} className="p-5 sm:px-6">
                      <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-xs">
                        <span
                          className={`font-semibold ${
                            step.stepType === "SECURITY_GUARD"
                              ? "text-[var(--crimson-ink)]"
                              : step.stepType === "HITL_LOCK"
                                ? "text-[var(--gold-ink)]"
                                : "text-[var(--teal)]"
                          }`}
                        >
                          #{step.stepOrder} {step.stepType}
                          {step.toolName ? ` / ${step.toolName}()` : ""}
                        </span>
                        <span className="text-[var(--ink-secondary)]">
                          {step.latencyMs}ms · {step.timestamp}
                        </span>
                      </div>
                      <p className="mt-2 text-sm text-[var(--ink-primary)]">{step.summary}</p>
                      <details className="mt-2.5">
                        <summary className="font-mono-tabular text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]">
                          Inspect tool JSON payload
                        </summary>
                        <pre className="font-mono-tabular mt-2 overflow-x-auto rounded-lg border border-[var(--border-rule)] bg-[var(--bg-well)] p-3 text-xs leading-relaxed text-[var(--ink-primary)]">
                          {JSON.stringify(step.payload, null, 2)}
                        </pre>
                      </details>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        ) : null}

        {/* VIEW 3: SYNTHETIC DOMESTIC SUPPLIERS CATALOG */}
        {dockView === "suppliers" ? (
          <section className="overflow-hidden rounded-xl border border-[var(--border-rule)] bg-[var(--bg-surface)] shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-rule)] px-5 py-4 sm:px-6 sm:py-5">
              <div>
                <div className="font-mono-tabular text-[11px] uppercase tracking-[0.14em] text-[var(--teal)]">
                  Synthetic demo catalog
                </div>
                <h2 className="mt-1 text-base font-semibold text-[var(--ink-primary)]">
                  Domestic Indonesian mills ({displayedSuppliers.length})
                </h2>
              </div>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { id: "ALL", label: "All" },
                    { id: "COMBED_COTTON_30S", label: "Combed 30s" },
                    { id: "EVA_FOAM_SHEET", label: "EVA Foam" },
                    { id: "SPECIALTY_EVOH_RESIN", label: "EVOH Resin (0)" },
                  ] as const
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    aria-pressed={supplierFilter === cat.id}
                    onClick={() => setSupplierFilter(cat.id)}
                    className={`btn-transition min-h-[44px] rounded-lg border px-3 font-mono-tabular text-xs font-semibold uppercase ${
                      supplierFilter === cat.id
                        ? "border-[var(--teal)] bg-[var(--teal-btn-bg)] text-[var(--teal-btn-ink)]"
                        : "border-[var(--border-control)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-well)]"
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            {displayedSuppliers.length === 0 ? (
              <div className="p-6 text-sm text-[var(--ink-secondary)]">
                Zero domestic mills exist in this category by design. Select{" "}
                <strong className="text-[var(--ink-primary)]">BOM-BEVERAGE-03</strong> in Workspace
                to see the agent branch into import FX renegotiation instead of split allocation.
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
                        {sup.supplierName}
                      </div>
                      <div className="font-mono-tabular mt-1 text-xs text-[var(--ink-secondary)]">
                        {sup.supplierCode} · {sup.region} · Aliases: {sup.specAliases.join(", ")}
                      </div>
                    </div>
                    <div className="font-mono-tabular text-xs sm:col-span-3">
                      <div className="font-semibold text-[var(--ink-primary)]">
                        {formatIdr(sup.unitPriceIdr)} / {sup.unitOfMeasure}
                      </div>
                      <div className="text-[var(--ink-secondary)]">
                        MOQ {sup.moqQty} / Cap {sup.maxCapacityQty} {sup.unitOfMeasure}
                      </div>
                    </div>
                    <div className="font-mono-tabular text-xs sm:col-span-2">
                      <div className="font-semibold text-[var(--ink-primary)]">
                        {sup.specValue} {sup.specUnit}
                      </div>
                      <div className="text-[var(--ink-secondary)]">
                        OTD {sup.otdRatePct}% · Defect {sup.defectRatePct}%
                      </div>
                    </div>
                    <div className="font-mono-tabular text-xs sm:col-span-2 sm:text-right">
                      <div className="font-semibold text-[var(--teal)]">Lead {sup.leadDays}d</div>
                      <div className="text-[var(--ink-secondary)]">
                        Sample {sup.sampleLeadDays}d
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : null}
      </main>

      <footer className="mx-auto w-full max-w-[1280px] px-4 pb-8 pt-2 text-xs text-[var(--ink-secondary)] sm:px-8 lg:px-10">
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-rule)] pt-4">
          <span>TukarPasok · Tech League 2026 (Software Development), GDGoC IPB University</span>
          <span>Synthetic demonstration dataset (Guidebook Section 07 Rule 9)</span>
        </div>
      </footer>

      {/* Floating Bottom Navigation Dock (zero dead links, ARIA tablist, >= 44px touch targets) */}
      <nav
        aria-label="Primary navigation"
        className="fixed bottom-6 left-1/2 z-40 -translate-x-1/2 rounded-xl bg-[var(--dock-bg)] p-1.5 shadow-lg"
      >
        <div role="tablist" aria-label="Workspace views" className="flex items-center gap-1">
          {(
            [
              { id: "workspace", label: "Workspace" },
              {
                id: "trace",
                label: `Trace (${activeRun?.traceSteps.length ?? 0})`,
              },
              { id: "suppliers", label: "Suppliers" },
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
                className={`btn-transition flex min-h-[44px] items-center rounded-lg px-4 font-mono-tabular text-xs font-medium uppercase sm:px-6 ${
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
