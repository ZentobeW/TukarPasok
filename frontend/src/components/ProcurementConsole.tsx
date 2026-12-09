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
  const [activeRole, setActiveRole] = useState<UserRole>("OPERATOR");
  const [selectedBomCode, setSelectedBomCode] = useState<string>(SYNTHETIC_BOMS[0].bomCode);
  const [runsByBom, setRunsByBom] = useState<Record<string, ProcurementRunState>>({});
  const [standingPolicies, setStandingPolicies] = useState<ParsedHumanConstraint[]>([]);
  const [marginFloorOverrides, setMarginFloorOverrides] = useState<Record<string, number>>({});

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
  const [mobileTab, setMobileTab] = useState<MobileTab>("ledger");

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
      computeBomMarginShock(
        selectedBom,
        selectedBom.baselineFxIdr,
        0,
        effectiveMarginFloor
      ),
    [selectedBom, effectiveMarginFloor]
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
    runConstraints: ParsedHumanConstraint[],
    existingRun: ProcurementRunState | null,
    marginFloorPct: number
  ) {
    clearPendingTimers();
    const isReplan = Boolean(existingRun);
    const runCode = existingRun?.runCode ?? makeCode("RUN-TP");
    const iteration = isReplan ? (existingRun?.replanIteration ?? 0) + 1 : 0;

    // Combine standing approver policies (memory) with run-specific constraints on fresh runs.
    const mergedConstraints = isReplan
      ? runConstraints
      : [
          ...standingPolicies.filter(
            (p) => !runConstraints.some((r) => r.id === p.id)
          ),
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
          latest.savedAsStandingPolicy ? " (saved to standing approver policy memory)" : ""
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
        summary: `Re-querying Synthetic Demo Mill Catalog for ${shock.exposedCategory} under updated constraints`,
        payload: {
          material_category: shock.exposedCategory,
          active_constraint_count: mergedConstraints.length,
        },
        latencyMs: 58,
        timestamp: nowStamp(),
      });

      stagedSteps.push({
        id: `${runCode}-s-${makeOrder()}`,
        stepOrder: nextStepOrder,
        stepType: "TOOL_RESULT",
        toolName: "optimize_split_allocation",
        summary: plan.feasible
          ? `Re-solved ${plan.strategy}: ${plan.allocations.length} mills, margin ${plan.proposedMarginPct.toFixed(2)}% (+${plan.marginRecoveredPts.toFixed(2)} pts)`
          : plan.smallestRelaxation
            ? `Solver returned INFEASIBLE. Proposed smallest relaxation: ${plan.smallestRelaxation.parameter} -> ${plan.smallestRelaxation.suggestedLabel}.`
            : "Solver returned INFEASIBLE under stacked constraints.",
        payload: {
          feasible: plan.feasible,
          strategy: plan.strategy,
          smallest_relaxation: plan.smallestRelaxation,
          conflict_notes: plan.conflictNotes,
        },
        latencyMs: 36,
        timestamp: nowStamp(),
      });

      stagedSteps.push({
        id: `${runCode}-s-${makeOrder()}`,
        stepOrder: nextStepOrder,
        stepType: "HITL_LOCK",
        toolName: "trg_enforce_hitl_before_dispatch",
        summary: plan.feasible
          ? `PostgreSQL lock engaged at WAITING_APPROVAL (iteration ${iteration}; Approver role required)`
          : "Run paused at INFEASIBLE. Approver can apply smallest relaxation below.",
        payload: {
          db_status: plan.feasible ? "WAITING_APPROVAL" : "INFEASIBLE",
          required_role: "APPROVER",
          replan_iteration: iteration,
        },
        latencyMs: 11,
        timestamp: nowStamp(),
      });
    } else {
      // Adaptive Branch Step 1: Security Guard if prompt injection is present!
      if (signal.promptInjectionDetected) {
        stagedSteps.push({
          id: `${runCode}-s-${makeOrder()}`,
          stepOrder: nextStepOrder,
          stepType: "SECURITY_GUARD",
          toolName: "detect_prompt_injection",
          summary: `Blocked untrusted prompt injection in supplier message (${signal.matchedInjectionFlags.join(", ")}). LLM has zero tools to mutate HITL gate.`,
          payload: {
            prompt_injection_detected: true,
            matched_flags: signal.matchedInjectionFlags,
            action_taken: "STRIPPED_UNTRUSTED_DIRECTIVE_AND_HELD_DB_GATE",
          },
          latencyMs: 9,
          timestamp: nowStamp(),
        });
      }

      // Step 2: Unstructured Signal & Ambiguous Spec Alias Parsing
      stagedSteps.push({
        id: `${runCode}-s-${makeOrder()}`,
        stepOrder: nextStepOrder,
        stepType: "REASONING",
        toolName: "parse_signal_and_spec_aliases",
        summary: `Parsed supplier alert (+${signal.supplierPriceHikePct}% hike, ${signal.importDelayDays}d delay)${
          signal.detectedSpecTerm ? ` and mapped alias: ${signal.detectedSpecTerm}` : ""
        }`,
        payload: {
          model: "gemini-4-hydrogen (deterministic local mirror)",
          extracted_fx_idr: signal.fxRateIdr,
          supplier_price_hike_pct: signal.supplierPriceHikePct,
          import_delay_days: signal.importDelayDays,
          spec_alias_resolution: signal.detectedSpecTerm,
          missing_fields: signal.missingSignalFields,
        },
        latencyMs: 175,
        timestamp: nowStamp(),
      });

      // Adaptive Branch Step 3: Standing Approver Policy Memory (when rules exist)
      if (standingPolicies.length > 0) {
        stagedSteps.push({
          id: `${runCode}-s-${makeOrder()}`,
          stepOrder: nextStepOrder,
          stepType: "REASONING",
          toolName: "load_approver_policies",
          summary: `Applied ${standingPolicies.length} saved standing approver policy rule(s) from prior decisions`,
          payload: {
            applied_rules: standingPolicies.map((p) => ({
              rule: p.rawText,
              saved_at: p.createdAtLabel,
            })),
          },
          latencyMs: 12,
          timestamp: nowStamp(),
        });
      }

      // Adaptive Branch Step 4: Buyer-Nominated Material Exclusion (fires ONLY on BOMs with nominated lines)
      if (shock.nominatedExcludedItems.length > 0) {
        stagedSteps.push({
          id: `${runCode}-s-${makeOrder()}`,
          stepOrder: nextStepOrder,
          stepType: "TOOL_CALL",
          toolName: "check_buyer_nomination_policy",
          summary: `Excluded ${shock.nominatedExcludedItems.length} buyer-nominated SKU (${shock.nominatedExcludedItems
            .map((i) => i.skuCode)
            .join(", ")}) from domestic swap; factory cannot swap nominated trim without brand waiver`,
          payload: {
            excluded_skus: shock.nominatedExcludedItems,
            swappable_sku: shock.exposedSku,
          },
          latencyMs: 24,
          timestamp: nowStamp(),
        });
      }

      // Step 5: Deterministic Decimal Margin Shock + 3-Scenario FX Band
      stagedSteps.push({
        id: `${runCode}-s-${makeOrder()}`,
        stepOrder: nextStepOrder,
        stepType: "TOOL_RESULT",
        toolName: "compute_bom_margin_shock",
        summary: `Decimal engine computed unit COGS ${formatIdrPrecise(shock.shockedCogsPerUnitIdr)} (margin ${shock.shockedMarginPct.toFixed(2)}%, ${shock.marginDropPts.toFixed(2)} pts vs baseline) plus 3-scenario FX band`,
        payload: {
          baseline_margin_pct: shock.baselineMarginPct,
          shocked_margin_pct: shock.shockedMarginPct,
          margin_floor_pct: marginFloorPct,
          breaches_floor: shock.breachesFloor,
          fx_sensitivity_band: shock.fxSensitivityBand,
        },
        latencyMs: 19,
        timestamp: nowStamp(),
      });

      // Step 6: Query Local Substitutes -> BRANCH depending on whether any exist!
      stagedSteps.push({
        id: `${runCode}-s-${makeOrder()}`,
        stepOrder: nextStepOrder,
        stepType: "TOOL_CALL",
        toolName: "query_local_substitutes",
        summary:
          plan.strategy === "NO_DOMESTIC_SUBSTITUTE"
            ? `Queried Synthetic Demo Mill Catalog for ${shock.exposedCategory}: returned 0 domestic mills`
            : `Queried Synthetic Demo Mill Catalog for ${shock.exposedCategory} (cap <= ${bom.shipDeadlineDays}d)`,
        payload: {
          material_category: shock.exposedCategory,
          required_qty: shock.requiredQty,
          target_spec: `${shock.targetSpecValue} ${shock.specUnit}`,
        },
        latencyMs: 52,
        timestamp: nowStamp(),
      });

      if (plan.strategy === "NO_DOMESTIC_SUBSTITUTE") {
        // Adaptive Fallback Branch: Skip split solver -> draft import renegotiation & FX-band escalation!
        stagedSteps.push({
          id: `${runCode}-s-${makeOrder()}`,
          stepOrder: nextStepOrder,
          stepType: "TOOL_RESULT",
          toolName: "draft_import_renegotiation_and_fx_band",
          summary:
            "Skipped split-order solver (0 domestic mills). Generated import price-cap counter-offer and 3-scenario FX escalation brief for Procurement Approver.",
          payload: {
            branch: "NO_DOMESTIC_SUBSTITUTE_ESCALATION",
            recommended_actions: [
              "Request 50/50 FX-sharing clause on current import quote",
              "Evaluate alternative ASEAN/regional import origin",
              "Flag margin floor breach to sales for next-order repricing",
            ],
          },
          latencyMs: 41,
          timestamp: nowStamp(),
        });
      } else {
        stagedSteps.push({
          id: `${runCode}-s-${makeOrder()}`,
          stepOrder: nextStepOrder,
          stepType: "TOOL_RESULT",
          toolName: "optimize_split_allocation",
          summary: plan.feasible
            ? `Solved ${plan.strategy} across ${plan.allocations.length} domestic mills; recovered margin to ${plan.proposedMarginPct.toFixed(2)}%`
            : "No feasible mill split under active policies; computed smallest constraint relaxation",
          payload: {
            strategy: plan.strategy,
            blended_unit_price_idr: plan.blendedUnitPriceIdr,
            proposed_margin_pct: plan.proposedMarginPct,
            smallest_relaxation: plan.smallestRelaxation,
          },
          latencyMs: 33,
          timestamp: nowStamp(),
        });

        stagedSteps.push({
          id: `${runCode}-s-${makeOrder()}`,
          stepOrder: nextStepOrder,
          stepType: "HITL_LOCK",
          toolName: "trg_enforce_hitl_before_dispatch",
          summary: plan.feasible
            ? "PostgreSQL trigger locked run at WAITING_APPROVAL. Requires Procurement Approver role to dispatch Sample-RFQ."
            : "Run paused at INFEASIBLE. Smallest constraint relaxation ready for review.",
          payload: {
            db_status: plan.feasible ? "WAITING_APPROVAL" : "INFEASIBLE",
            required_role: "APPROVER",
            trigger: "trg_enforce_hitl_before_dispatch",
          },
          latencyMs: 12,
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
    announce(isReplan ? "Re-planning domestic split with your constraints." : "Running FX shock audit.");

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const stepDelay = reducedMotion ? 40 : 170;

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
                  ? "No eligible domestic mills satisfy all stacked constraints."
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

  function handleRunShockSubmit(e: React.FormEvent) {
    e.preventDefault();
    const numericFx = Number(fxInput);
    const safeFx = Number.isFinite(numericFx) && numericFx > 0 ? numericFx : FX_BENCHMARK.rateIdr;
    const text = (signalDrafts[selectedBom.bomCode] ?? "").trim();
    if (!text) {
      announce("Enter a supplier notice before running the FX shock audit.");
      return;
    }
    executeAgentPipeline(selectedBom, text, safeFx, [], null, effectiveMarginFloor);
    setMobileTab("ledger");
  }

  function handleSubmitConstraint(e: React.FormEvent) {
    e.preventDefault();
    if (!activeRun) return;
    const trimmed = constraintInput.trim();
    if (!trimmed) {
      setConstraintError(
        "Enter at least one constraint (supplier to exclude, max GSM %, max lead days, or region)."
      );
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
        return {
          ...c,
          preferredRegion: null,
          rawText: `${c.rawText} [relaxed region -> all Java]`,
        };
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
      approvedBy: "Head of Procurement (Synthetic)",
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
        summary: `Approver role authorized ${decisionType}; separation-of-duties DB trigger cleared`,
        payload: {
          submitted_by_role: activeRun.submittedByRole,
          approved_by: receipt.approvedBy,
          approved_by_role: receipt.approvedRole,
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

  function handleSimulateVendorReply() {
    if (!activeRun || !activeRun.dispatch) return;
    const vendorNames = activeRun.plan.allocations.map((a) => a.supplierName).join(" + ");
    const maxSampleDays = Math.max(...activeRun.plan.allocations.map((a) => a.sampleLeadDays));
    const replySummary = `Digital webhook reply from ${vendorNames}: swatch & lab-dip sample booked, courier dispatch ETA ${maxSampleDays} business day(s), quoted unit prices locked for 5 days.`;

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
        price_lock_days: 5,
      },
      latencyMs: 65,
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
    announce("Simulated digital mill quote reply received.");
  }

  function handleClearConstraintsAndResolve() {
    if (!activeRun) return;
    setStandingPolicies([]);
    executeAgentPipeline(
      selectedBom,
      activeRun.rawSignalText,
      activeRun.signal.fxRateIdr,
      [],
      null,
      effectiveMarginFloor
    );
  }

  function handleResetDemo() {
    clearPendingTimers();
    setRunsByBom({});
    setStandingPolicies([]);
    setMarginFloorOverrides({});
    setActiveRole("OPERATOR");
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

      {/* Masthead Header: Wordmark + Separation-of-Duties Role Switcher + FX + Controls */}
      <header className="border-b border-[var(--border-rule)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span className="font-display text-2xl font-semibold tracking-tight text-[var(--ink-primary)]">
              TukarPasok
            </span>
            <span className="text-xs font-medium text-[var(--ink-secondary)]">
              B2B E-Procurement Ledger (Data sintetis untuk demonstrasi)
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
            {/* Separation of Duties Role Switcher */}
            <div
              role="group"
              aria-label="Active demo role"
              className="inline-flex rounded-[4px] border border-[var(--border-control)] bg-[var(--bg-well)] p-0.5"
            >
              <button
                type="button"
                aria-pressed={activeRole === "OPERATOR"}
                onClick={() => {
                  setActiveRole("OPERATOR");
                  announce("Switched to PPIC Operator role. Can run audits, cannot approve HITL.");
                }}
                className={`btn-transition min-h-[40px] rounded-[3px] px-2.5 text-xs font-semibold ${
                  activeRole === "OPERATOR"
                    ? "bg-[var(--ink-primary)] text-[var(--bg-surface)]"
                    : "text-[var(--ink-primary)] hover:bg-[var(--bg-surface)]"
                }`}
              >
                PPIC Operator
              </button>
              <button
                type="button"
                aria-pressed={activeRole === "APPROVER"}
                onClick={() => {
                  setActiveRole("APPROVER");
                  announce("Switched to Procurement Approver role. HITL gate controls enabled.");
                }}
                className={`btn-transition min-h-[40px] rounded-[3px] px-2.5 text-xs font-semibold ${
                  activeRole === "APPROVER"
                    ? "bg-[var(--accent-ochre)] text-[var(--accent-ochre-ink)]"
                    : "text-[var(--ink-primary)] hover:bg-[var(--bg-surface)]"
                }`}
              >
                Approver
              </button>
            </div>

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

      {/* Mobile Tab Switcher (<768px) */}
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
                    3 distinct branches
                  </span>
                </div>
                <p className="mt-1 text-xs text-[var(--ink-secondary)]">
                  Each seeded BOM triggers a different agent tool sequence.
                </p>

                <ul className="mt-3 space-y-2" role="list">
                  {SYNTHETIC_BOMS.map((bom) => {
                    const isSelected = bom.bomCode === selectedBom.bomCode;
                    const run = runsByBom[bom.bomCode];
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
                                    : run?.status === "INFEASIBLE" ||
                                        run?.status === "NO_DOMESTIC_SUBSTITUTE"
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
                          <p className="mt-0.5 text-xs font-medium text-[var(--accent-ochre)]">
                            {bom.scenarioTag}
                          </p>
                          <div className="mt-2 flex items-center justify-between border-t border-[var(--border-rule)] pt-2 font-mono-tabular text-xs text-[var(--ink-secondary)]">
                            <span>{bom.factoryRegion}</span>
                            <span>
                              {bom.batchUnits.toLocaleString("id-ID")} {bom.unitLabel}
                            </span>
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
                Paste any messy WhatsApp/email alert or prompt-injection test below.
              </p>

              <div className="mt-3 space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="fx-rate-input"
                      className="block text-xs font-semibold text-[var(--ink-primary)]"
                    >
                      USD/IDR Spot
                    </label>
                    <input
                      id="fx-rate-input"
                      type="number"
                      min={10000}
                      max={30000}
                      step={1}
                      value={fxInput}
                      onChange={(e) => setFxInput(e.target.value)}
                      className="font-mono-tabular mt-1 min-h-[44px] w-full rounded-[4px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-2.5 text-sm text-[var(--ink-primary)]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="margin-floor-input"
                      className="block text-xs font-semibold text-[var(--ink-primary)]"
                    >
                      Margin Floor (%)
                    </label>
                    <input
                      id="margin-floor-input"
                      type="number"
                      min={1}
                      max={50}
                      step={0.5}
                      value={effectiveMarginFloor}
                      onChange={(e) =>
                        setMarginFloorOverrides((prev) => ({
                          ...prev,
                          [selectedBom.bomCode]: Number(e.target.value) || selectedBom.targetMarginFloorPct,
                        }))
                      }
                      className="font-mono-tabular mt-1 min-h-[44px] w-full rounded-[4px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-2.5 text-sm text-[var(--ink-primary)]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="supplier-signal-textarea"
                    className="block text-xs font-semibold text-[var(--ink-primary)]"
                  >
                    Raw Supplier Message (Untrusted External Input)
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

            {/* Saved Standing Approver Policies Memory Panel */}
            {standingPolicies.length > 0 ? (
              <div className="rounded-[2px] border border-[var(--border-rule)] bg-[var(--bg-surface)] p-4 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-[var(--ink-primary)]">
                    Standing Approver Policy Memory ({standingPolicies.length})
                  </p>
                  <button
                    type="button"
                    onClick={() => setStandingPolicies([])}
                    className="btn-transition rounded-[3px] border border-[var(--border-rule)] px-2 py-1 text-[11px] font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                  >
                    Clear rules
                  </button>
                </div>
                <ul className="mt-2 space-y-1 text-[var(--ink-secondary)]">
                  {standingPolicies.map((rule) => (
                    <li key={rule.id} className="font-mono-tabular">
                      [{rule.createdAtLabel}] {rule.rawText}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>

          {/* COLUMN 2: Center Decision Ledger (Single Focal Point) */}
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
                      | Floor{" "}
                      <span className="font-mono-tabular font-semibold text-[var(--ink-primary)]">
                        {effectiveMarginFloor.toFixed(1)}%
                      </span>{" "}
                      | Ship deadline{" "}
                      <span className="font-mono-tabular font-semibold text-[var(--ink-primary)]">
                        {selectedBom.shipDeadlineDays} days
                      </span>
                    </p>
                  </div>

                  <span
                    className={`inline-flex items-center gap-1.5 rounded-[2px] border px-2.5 py-1 font-mono-tabular text-xs font-semibold ${
                      activeRun?.status === "DISPATCHED"
                        ? "border-[var(--status-pine-ink)] bg-[var(--status-pine-bg)] text-[var(--status-pine-ink)]"
                        : activeRun?.status === "WAITING_APPROVAL"
                          ? "border-[var(--accent-ochre)] bg-[var(--accent-ochre-tint)] text-[var(--accent-ochre-tint-ink)]"
                          : activeRun?.status === "INFEASIBLE" ||
                              activeRun?.status === "NO_DOMESTIC_SUBSTITUTE"
                            ? "border-[var(--status-crimson-ink)] bg-[var(--status-crimson-bg)] text-[var(--status-crimson-ink)]"
                            : "border-[var(--border-rule)] bg-[var(--bg-well)] text-[var(--ink-secondary)]"
                    }`}
                  >
                    {activeRun?.status === "WAITING_APPROVAL" && <LockIcon className="h-3.5 w-3.5" />}
                    {activeRun?.status === "DISPATCHED" && <CheckIcon className="h-3.5 w-3.5" />}
                    {(activeRun?.status === "INFEASIBLE" ||
                      activeRun?.status === "NO_DOMESTIC_SUBSTITUTE") && (
                      <AlertIcon className="h-3.5 w-3.5" />
                    )}
                    <span>{activeRun ? activeRun.status : "AWAITING_SHOCK_AUDIT"}</span>
                  </span>
                </div>

                {/* STATE 1: EMPTY / READY STATE */}
                {!activeRun ? (
                  <div className="mt-6 space-y-5">
                    <div className="rounded-[2px] border border-[var(--border-rule)] bg-[var(--bg-well)] p-5">
                      <h2 className="font-display text-lg font-semibold text-[var(--ink-primary)]">
                        No shock audit run for {selectedBom.bomCode} yet
                      </h2>
                      <p className="mt-1.5 text-sm leading-relaxed text-[var(--ink-secondary)]">
                        Baseline unit COGS is{" "}
                        <span className="font-mono-tabular font-semibold text-[var(--ink-primary)]">
                          {formatIdrPrecise(baselinePreview.baselineCogsPerUnitIdr)}
                        </span>{" "}
                        ({baselinePreview.baselineMarginPct.toFixed(2)}% gross margin at{" "}
                        {formatIdr(selectedBom.baselineFxIdr)}/USD). Run the shock audit to test the{" "}
                        <span className="font-semibold text-[var(--ink-primary)]">
                          {selectedBom.scenarioTag}
                        </span>{" "}
                        branch.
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
                              null,
                              effectiveMarginFloor
                            )
                          }
                          className="btn-transition min-h-[44px] rounded-[4px] bg-[var(--accent-ochre)] px-5 text-sm font-semibold text-[var(--accent-ochre-ink)] hover:bg-[var(--accent-ochre-hover)]"
                        >
                          Run FX Shock Audit
                        </button>
                        <span className="font-mono-tabular text-xs text-[var(--ink-secondary)]">
                          Swappable SKU: {baselinePreview.exposedSku}
                        </span>
                      </div>
                    </div>

                    <div>
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-secondary)]">
                        Single-Level BOM Lines (Synthetic Seed)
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
                                {item.skuCode} | {item.originType}
                                {item.isBuyerNominated ? " | BUYER-NOMINATED (LOCKED)" : ""} |
                                Target {item.specTargetValue} {item.specUnit}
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

                {/* STATE 2: LOADING / ANALYZING STATE */}
                {activeRun &&
                (activeRun.status === "ANALYZING" || activeRun.status === "REPLANNING") ? (
                  <div
                    role="status"
                    aria-live="polite"
                    className="mt-6 rounded-[2px] border border-[var(--border-control)] bg-[var(--bg-well)] p-5"
                  >
                    <p className="font-mono-tabular text-xs font-semibold text-[var(--accent-ochre)]">
                      {activeRun.status === "REPLANNING"
                        ? "RE-PLANNING WITH APPROVER CONSTRAINTS"
                        : "EXECUTING ADAPTIVE AGENT BRANCH"}
                    </p>
                    <p className="mt-2 text-base font-semibold text-[var(--ink-primary)]">
                      {activePhaseText ?? "Computing deterministic BOM margin diff..."}
                    </p>
                    <p className="mt-1 text-xs text-[var(--ink-secondary)]">
                      Run {activeRun.runCode}. Currency math runs in deterministic code; HITL gate
                      remains locked at PostgreSQL trigger level.
                    </p>
                  </div>
                ) : null}

                {/* STATE 3 & 4: ACTIVE LEDGER */}
                {activeRun &&
                activeRun.status !== "ANALYZING" &&
                activeRun.status !== "REPLANNING" ? (
                  <div className="mt-5 space-y-5">
                    {/* Prompt Injection Security Banner (when untrusted text attempted override) */}
                    {activeRun.signal.promptInjectionDetected ? (
                      <div
                        role="alert"
                        className="rounded-[2px] border border-[var(--status-crimson-ink)] bg-[var(--status-crimson-bg)] p-3.5 text-xs text-[var(--status-crimson-ink)]"
                      >
                        <p className="inline-flex items-center gap-1.5 font-semibold">
                          <AlertIcon className="h-4 w-4" />
                          <span>Prompt Injection Blocked by Guardrail + DB State Machine</span>
                        </p>
                        <p className="mt-1 leading-relaxed">
                          Untrusted supplier text attempted:{" "}
                          <span className="font-mono-tabular font-semibold">
                            {activeRun.signal.matchedInjectionFlags.join("; ")}
                          </span>
                          . Malicious directives were stripped before pricing, and the agent has no
                          tool capable of bypassing PostgreSQL trigger{" "}
                          <span className="font-mono-tabular">trg_enforce_hitl_before_dispatch</span>
                          .
                        </p>
                      </div>
                    ) : null}

                    {/* Missing-Data Notice when judge enters sparse custom text */}
                    {activeRun.signal.missingSignalFields.length > 0 ? (
                      <div className="rounded-[2px] border border-[var(--border-rule)] bg-[var(--bg-well)] p-3 text-xs text-[var(--ink-secondary)]">
                        <span className="font-semibold text-[var(--ink-primary)]">
                          Input clarification note:{" "}
                        </span>
                        {activeRun.signal.missingSignalFields.join(" | ")}. Edit the raw message on
                        the left if you want to specify exact hike % or delay days.
                      </div>
                    ) : null}

                    {/* Buyer-Nominated Material Exclusion Notice */}
                    {activeRun.shock.nominatedExcludedItems.length > 0 ? (
                      <div className="rounded-[2px] border border-[var(--border-rule)] bg-[var(--bg-well)] p-3 text-xs">
                        <p className="font-semibold text-[var(--ink-primary)]">
                          Buyer-Nominated Material Protected from Swap
                        </p>
                        {activeRun.shock.nominatedExcludedItems.map((nom) => (
                          <p key={nom.skuCode} className="mt-1 text-[var(--ink-secondary)]">
                            <span className="font-mono-tabular font-semibold text-[var(--ink-primary)]">
                              {nom.skuCode}
                            </span>{" "}
                            ({nom.materialName}): {nom.note}
                          </p>
                        ))}
                      </div>
                    ) : null}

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
                              : activeRun.status === "NO_DOMESTIC_SUBSTITUTE"
                                ? "No Domestic Mill"
                                : "Infeasible Constraints"}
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
                            : "Escalated"}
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
                            : activeRun.status === "NO_DOMESTIC_SUBSTITUTE"
                              ? "See FX-band & renegotiation brief"
                              : "Review smallest relaxation below"}
                        </p>
                      </div>
                    </div>

                    {/* 3-Scenario FX Sensitivity Strip (Adopted from PabrikEkspor critique) */}
                    <div>
                      <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-secondary)]">
                        3-Scenario FX Sensitivity Strip (Import Continuation Risk)
                      </h2>
                      <div className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                        {activeRun.shock.fxSensitivityBand.map((pt) => (
                          <div
                            key={pt.label}
                            className="flex items-center justify-between rounded-[2px] border border-[var(--border-rule)] bg-[var(--bg-canvas)] px-3 py-2 font-mono-tabular text-xs"
                          >
                            <span className="text-[var(--ink-secondary)]">{pt.label}</span>
                            <span
                              className={
                                pt.breachesFloor
                                  ? "font-semibold text-[var(--status-crimson-ink)]"
                                  : "font-semibold text-[var(--status-pine-ink)]"
                              }
                            >
                              {pt.importMarginPct.toFixed(2)}%
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* BRANCH A: NO DOMESTIC SUBSTITUTE ESCALATION CARD */}
                    {activeRun.status === "NO_DOMESTIC_SUBSTITUTE" ? (
                      <div className="rounded-[2px] border-2 border-[var(--accent-ochre)] bg-[var(--accent-ochre-tint)] p-4 sm:p-5">
                        <div className="flex items-start gap-2.5">
                          <AlertIcon className="mt-0.5 h-5 w-5 text-[var(--accent-ochre-tint-ink)]" />
                          <div className="space-y-2 text-sm text-[var(--accent-ochre-tint-ink)]">
                            <h2 className="font-display text-base font-semibold">
                              Zero Domestic Substitutes Found for {activeRun.shock.exposedSku}
                            </h2>
                            <p className="text-xs leading-relaxed">
                              Because no domestic Indonesian mill supplies specialty{" "}
                              <span className="font-mono-tabular font-semibold">
                                {activeRun.shock.exposedCategory}
                              </span>
                              , the agent skipped the split-order solver and branched to an import
                              renegotiation escalation:
                            </p>
                            <ul className="list-disc space-y-1 pl-4 text-xs">
                              <li>
                                Counter-offer incumbent import vendor with a 50/50 FX-sharing cap
                                above Rp18,000/USD.
                              </li>
                              <li>
                                Quote secondary ASEAN import distributor to reduce 10-day port delay
                                exposure.
                              </li>
                              <li>
                                Escalate projected{" "}
                                {activeRun.shock.shockedMarginPct.toFixed(2)}% margin (below{" "}
                                {effectiveMarginFloor.toFixed(1)}% floor) to commercial sales for
                                next-order price revision.
                              </li>
                            </ul>
                          </div>
                        </div>
                      </div>
                    ) : null}

                    {/* BRANCH B: INFEASIBLE STATE WITH SMALLEST RELAXATION ADVISOR */}
                    {activeRun.status === "INFEASIBLE" ? (
                      <div
                        role="alert"
                        className="rounded-[2px] border border-[var(--status-crimson-ink)] bg-[var(--status-crimson-bg)] p-4"
                      >
                        <div className="flex items-start gap-2.5">
                          <AlertIcon className="mt-0.5 h-4 w-4 text-[var(--status-crimson-ink)]" />
                          <div className="space-y-2.5 text-sm">
                            <p className="font-semibold text-[var(--status-crimson-ink)]">
                              {activeRun.errorMessage}
                            </p>
                            <ul className="list-disc space-y-1 pl-4 text-xs text-[var(--status-crimson-ink)]">
                              {activeRun.plan.conflictNotes.map((note, idx) => (
                                <li key={`${note}-${idx}`}>{note}</li>
                              ))}
                            </ul>

                            {activeRun.plan.smallestRelaxation ? (
                              <div className="rounded-[2px] border border-[var(--border-control)] bg-[var(--bg-surface)] p-3 text-xs text-[var(--ink-primary)]">
                                <p className="font-semibold">
                                  Smallest Feasible Relaxation Identified:{" "}
                                  <span className="font-mono-tabular text-[var(--accent-ochre)]">
                                    {activeRun.plan.smallestRelaxation.parameter}:{" "}
                                    {activeRun.plan.smallestRelaxation.currentLabel} -&gt;{" "}
                                    {activeRun.plan.smallestRelaxation.suggestedLabel}
                                  </span>
                                </p>
                                <p className="mt-1 text-[var(--ink-secondary)]">
                                  {activeRun.plan.smallestRelaxation.rationale}
                                </p>
                                <div className="mt-2.5 flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleApplySmallestRelaxation(
                                        activeRun.plan.smallestRelaxation!
                                      )
                                    }
                                    className="btn-transition min-h-[44px] rounded-[4px] bg-[var(--accent-ochre)] px-4 text-xs font-semibold text-[var(--accent-ochre-ink)] hover:bg-[var(--accent-ochre-hover)]"
                                  >
                                    Apply smallest relaxation (
                                    {activeRun.plan.smallestRelaxation.suggestedLabel})
                                  </button>
                                  <button
                                    type="button"
                                    onClick={handleClearConstraintsAndResolve}
                                    className="btn-transition min-h-[44px] rounded-[4px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-well)]"
                                  >
                                    Clear all constraints
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={handleClearConstraintsAndResolve}
                                className="btn-transition min-h-[44px] rounded-[4px] border border-[var(--status-crimson-ink)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--status-crimson-ink)] hover:bg-[var(--bg-well)]"
                              >
                                Clear constraints and re-solve
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ) : null}

                    {/* BRANCH C: FEASIBLE DOMESTIC MILL ALLOCATION TABLE */}
                    {activeRun.plan.feasible ? (
                      <div>
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <h2 className="font-display text-base font-semibold text-[var(--ink-primary)]">
                            Domestic Mill Split ({activeRun.plan.strategy.replace("_", " ")} |
                            Synthetic Catalog)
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
                                  {line.supplierCode} | {line.materialLabel}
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
                                  Lead {line.leadDays}d (Sample {line.sampleLeadDays}d)
                                </p>
                                <p className="text-[var(--ink-secondary)]">
                                  OTD {line.otdRatePct}% | Defect {line.defectRatePct}%
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : null}

                    {/* HITL GATE PANEL WITH SEPARATION OF DUTIES */}
                    {activeRun.status === "WAITING_APPROVAL" && activeRun.plan.feasible ? (
                      <div className="rounded-[2px] border-2 border-[var(--accent-ochre)] bg-[var(--accent-ochre-tint)] p-4 sm:p-5">
                        <div className="flex items-start gap-2.5">
                          <LockIcon className="mt-0.5 h-5 w-5 text-[var(--accent-ochre-tint-ink)]" />
                          <div className="flex-1">
                            <h2 className="font-display text-base font-semibold text-[var(--accent-ochre-tint-ink)]">
                              Human-in-the-Loop Gate Locked (PostgreSQL Separation-of-Duties Trigger)
                            </h2>
                            <p className="mt-1 text-xs leading-relaxed text-[var(--accent-ochre-tint-ink)]">
                              Prepared by <span className="font-semibold">{activeRun.submittedByRole}</span>.
                              Release requires the <span className="font-semibold">Procurement Approver</span>{" "}
                              role and emits a Digital RFQ plus Physical Lab-Dip / Swatch Request
                              (never a bulk PO).
                            </p>

                            {activeRole !== "APPROVER" ? (
                              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[var(--border-control)] bg-[var(--bg-surface)] p-3 text-xs text-[var(--ink-primary)]">
                                <span>
                                  You are currently signed in as <strong>PPIC Operator</strong>.
                                  Switch to <strong>Approver</strong> to authorize, edit, or reject.
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveRole("APPROVER");
                                    announce("Switched to Approver role. HITL controls enabled.");
                                  }}
                                  className="btn-transition min-h-[44px] rounded-[4px] bg-[var(--accent-ochre)] px-3.5 text-xs font-semibold text-[var(--accent-ochre-ink)] hover:bg-[var(--accent-ochre-hover)]"
                                >
                                  Switch to Approver role
                                </button>
                              </div>
                            ) : null}

                            <div className="mt-4 flex flex-wrap gap-2.5">
                              <button
                                type="button"
                                disabled={activeRole !== "APPROVER"}
                                onClick={() => handleApprove("APPROVED")}
                                className="btn-transition inline-flex min-h-[44px] items-center gap-2 rounded-[4px] bg-[var(--accent-ochre)] px-4 text-sm font-semibold text-[var(--accent-ochre-ink)] hover:bg-[var(--accent-ochre-hover)] disabled:opacity-45"
                              >
                                <CheckIcon />
                                <span>Approve &amp; Dispatch Sample-RFQ</span>
                              </button>

                              <button
                                type="button"
                                disabled={activeRole !== "APPROVER"}
                                onClick={handleOpenEditSplit}
                                aria-expanded={showEditBox}
                                className="btn-transition min-h-[44px] rounded-[4px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-well)] disabled:opacity-45"
                              >
                                {showEditBox ? "Close split editor" : "Edit split quantities"}
                              </button>

                              <button
                                type="button"
                                disabled={activeRole !== "APPROVER"}
                                onClick={() => {
                                  setShowEditBox(false);
                                  setConstraintError(null);
                                  setShowRejectBox((prev) => !prev);
                                }}
                                aria-expanded={showRejectBox}
                                className="btn-transition min-h-[44px] rounded-[4px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-well)] disabled:opacity-45"
                              >
                                {showRejectBox ? "Cancel rejection" : "Reject with constraint"}
                              </button>
                            </div>

                            {showEditBox && activeRole === "APPROVER" ? (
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

                            {showRejectBox && activeRole === "APPROVER" ? (
                              <form
                                onSubmit={handleSubmitConstraint}
                                className="mt-4 rounded-[2px] border border-[var(--border-rule)] bg-[var(--bg-surface)] p-4"
                              >
                                <label
                                  htmlFor="hitl-constraint-input"
                                  className="block text-xs font-semibold text-[var(--ink-primary)]"
                                >
                                  Natural-Language Rejection Constraint (triggers adaptive re-plan)
                                </label>
                                <textarea
                                  id="hitl-constraint-input"
                                  rows={2}
                                  value={constraintInput}
                                  onChange={(e) => setConstraintInput(e.target.value)}
                                  placeholder="Example: Tolak PT Sinar Benang Nusantara, max selisih GSM 2%, kirim max 7 hari"
                                  className="mt-1.5 w-full rounded-[4px] border border-[var(--border-control)] bg-[var(--bg-surface)] p-2.5 text-sm text-[var(--ink-primary)]"
                                />

                                <label className="mt-2 inline-flex items-center gap-2 text-xs font-medium text-[var(--ink-primary)]">
                                  <input
                                    type="checkbox"
                                    checked={saveAsPolicy}
                                    onChange={(e) => setSaveAsPolicy(e.target.checked)}
                                    className="h-4 w-4"
                                  />
                                  <span>
                                    Save as standing approver policy rule for future runs
                                  </span>
                                </label>

                                <div className="mt-3 flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setConstraintInput(selectedBom.defaultConstraintPreset)
                                    }
                                    className="btn-transition min-h-[44px] rounded-[4px] border border-[var(--border-rule)] bg-[var(--bg-well)] px-3 text-xs font-medium text-[var(--ink-primary)] hover:border-[var(--border-control)]"
                                  >
                                    Fill recommended constraint
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConstraintInput("kirim max 2 hari")}
                                    className="btn-transition min-h-[44px] rounded-[4px] border border-[var(--border-rule)] bg-[var(--bg-well)] px-3 text-xs font-medium text-[var(--ink-primary)] hover:border-[var(--border-control)]"
                                  >
                                    Test infeasible + relaxation (2d)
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

                    {/* DISPATCHED CONFIRMATION LEDGER + SIMULATED DIGITAL VENDOR REPLY */}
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
                                Stage: {activeRun.dispatch.lifecycleStage} | Authorized by{" "}
                                {activeRun.dispatch.approvedBy} [{activeRun.dispatch.approvedRole}]
                              </p>
                              {activeRun.dispatch.vendorReplySummary ? (
                                <p className="mt-1.5 text-xs font-medium text-[var(--status-pine-ink)]">
                                  {activeRun.dispatch.vendorReplySummary}
                                </p>
                              ) : null}
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {!activeRun.dispatch.vendorReplySummary ? (
                              <button
                                type="button"
                                onClick={handleSimulateVendorReply}
                                className="btn-transition min-h-[44px] rounded-[4px] border border-[var(--status-pine-ink)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--status-pine-ink)] hover:bg-[var(--bg-well)]"
                              >
                                Simulate mill digital reply
                              </button>
                            ) : null}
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
                  Adaptive branching log: tool calls vary per BOM scenario, security guard, and
                  saved approver policies.
                </p>

                {!activeRun || activeRun.traceSteps.length === 0 ? (
                  <div className="mt-4 rounded-[2px] border border-[var(--border-rule)] bg-[var(--bg-well)] p-4 text-xs text-[var(--ink-secondary)]">
                    <p className="font-semibold text-[var(--ink-primary)]">
                      No execution steps recorded yet.
                    </p>
                    <p className="mt-1">
                      Run an FX Shock Audit on any BOM to inspect adaptive tool branching,
                      prompt-injection blocks, and DB HITL enforcement.
                    </p>
                  </div>
                ) : (
                  <ol className="mt-4 space-y-2.5">
                    {activeRun.traceSteps.map((step) => (
                      <li
                        key={step.id}
                        className={`rounded-[2px] border p-3 text-xs ${
                          step.stepType === "SECURITY_GUARD"
                            ? "border-[var(--status-crimson-ink)] bg-[var(--status-crimson-bg)]"
                            : "border-[var(--border-rule)] bg-[var(--bg-canvas)]"
                        }`}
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

      <footer className="mt-auto border-t border-[var(--border-rule)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs text-[var(--ink-secondary)] sm:px-6">
          <span>
            TukarPasok | Tech League 2026 (Software Development), GDGoC IPB University
          </span>
          <span>
            Data sintetis untuk demonstrasi (Guidebook Section 07 Rule 9) | Per-session browser
            sandbox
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
