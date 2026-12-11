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
import { buildInitialGarmentRun, makeCode, nowStamp } from "@/lib/consoleHelpers";
import { useLang } from "@/lib/i18n";

export type DockView = "workspace" | "suppliers" | "history";

/**
 * All TukarPasok console state and actions (API calls, offline engine fallback,
 * HITL approval flow). Moved unchanged from the old ProcurementConsole so the UI
 * can be rebuilt without touching behavior.
 */
export function useConsole() {
  const { t, tr } = useLang();
  const friendlyStatusLabel = (status: RunStatus | undefined) => t.status[status ?? "IDLE"];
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
  const [fxSourceLabel, setFxSourceLabel] = useState<"saved" | "live" | "upload">("saved");
  const [fxProviderName, setFxProviderName] = useState<string | null>(null);
  const [fxUpdatedAt, setFxUpdatedAt] = useState<string | null>(null);
  const [fxJustRefreshed, setFxJustRefreshed] = useState<boolean>(false);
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

  function formatFxProviderLabel(source: string): string {
    if (source.includes("WISE")) return "Wise mid-market";
    if (source.includes("OPEN_ER")) return "Open ExchangeRate";
    if (source.includes("FRANKFURTER")) return "ECB Frankfurter";
    return source;
  }

  function syncInitialPreviewWithFx(rateIdr: number) {
    const initialBomCode = SYNTHETIC_BOMS[0].bomCode;
    setRunsByBom((prev) => {
      const current = prev[initialBomCode];
      if (!current || current.runCode !== "RUN-TP-2601") return prev;
      return {
        ...prev,
        [initialBomCode]: buildInitialGarmentRun(rateIdr),
      };
    });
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
        setFxSourceLabel(fx.live ? "live" : "saved");
        setFxProviderName(fx.live ? formatFxProviderLabel(fx.source) : null);
        setFxUpdatedAt(fx.providerUpdatedAt ?? fx.capturedAt ?? null);
        syncInitialPreviewWithFx(fx.rateIdr);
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
      announce(tr("Reconnected to the AI backend.", "Tersambung kembali ke backend AI."));
    } else {
      announce(tr("AI backend is still unreachable.", "Backend AI masih tidak bisa dihubungi."));
    }
    setIsRetryingBackend(false);
  }

  async function handleRefreshLiveFx() {
    setIsFetchingFx(true);
    setFxJustRefreshed(false);
    const threshold = Number(fxThresholdInput) || FX_BENCHMARK.breachThresholdIdr;
    const fx = await fetchLiveFxRate(threshold);
    if (fx) {
      setFxInput(String(fx.rateIdr));
      setFxSourceLabel(fx.live ? "live" : "saved");
      setFxProviderName(fx.live ? formatFxProviderLabel(fx.source) : null);
      setFxUpdatedAt(fx.capturedAt ?? fx.providerUpdatedAt ?? new Date().toISOString());
      syncInitialPreviewWithFx(fx.rateIdr);
      setFxJustRefreshed(true);
      window.setTimeout(() => setFxJustRefreshed(false), 1600);
      announce(tr(`Updated USD rate to Rp ${fx.rateIdr.toLocaleString("id-ID")}.`, `Kurs USD diperbarui ke Rp ${fx.rateIdr.toLocaleString("id-ID")}.`));
    } else {
      announce(tr("Could not reach live FX feed; keeping current rate.", "Kurs langsung tidak bisa diambil; kurs saat ini dipertahankan."));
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
            ? tr("Live update from Telegram: mill confirmed sample delivery.", "Kabar dari Telegram: pabrik mengonfirmasi pengiriman sampel.")
            : tr("Live update from Telegram: mill reported unable to supply.", "Kabar dari Telegram: pabrik tidak sanggup memasok.")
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
    announce(isReplan ? tr("Updating mill plan with your instructions.", "Memperbarui rencana pabrik sesuai arahan Anda.") : tr("Checking price impact.", "Mengecek dampak harga."));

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
                  ? tr("No local mills can meet every limit at the same time.", "Tidak ada pabrik lokal yang memenuhi semua batas sekaligus.")
                  : null,
            },
          };
        });
        if (isLast) {
          announce(tr(`Price check finished: ${friendlyStatusLabel(finalStatus)}.`, `Pengecekan selesai: ${friendlyStatusLabel(finalStatus)}.`));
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
      announce(tr("Paste a supplier message before checking price impact.", "Tempel pesan pemasok sebelum mengecek dampak harga."));
      return;
    }

    if (isLiveBackend) {
      clearPendingTimers();
      setShowRejectBox(false);
      setShowEditBox(false);
      setConstraintError(null);
      setManualEditError(null);
      setActivePhaseText(tr("Reading supplier notice with Gemini and querying Supabase mills...", "Membaca pesan pemasok dengan Gemini dan mencari pabrik di Supabase…"));
      announce(tr("Checking price impact via Supabase and Gemini.", "Mengecek dampak harga lewat Supabase dan Gemini."));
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
        announce(tr(`Price check finished: ${friendlyStatusLabel(liveRun.status)}.`, `Pengecekan selesai: ${friendlyStatusLabel(liveRun.status)}.`));
        return;
      } catch (err) {
        setActivePhaseText(null);
        const reason = err instanceof Error ? err.message : tr("AI backend request failed", "Permintaan ke backend AI gagal");
        setBackendError(reason);
        announce(tr(`AI backend failed (${reason}). Showing an offline result without AI.`, `Backend AI gagal (${reason}). Menampilkan hasil luring tanpa AI.`));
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
      setUploadError(tr("Please upload a PNG, JPG, WEBP screenshot, or PDF document.", "Unggah tangkapan layar PNG, JPG, WEBP, atau dokumen PDF."));
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setUploadError(tr("File is over 8 MB. Please upload a smaller screenshot or PDF.", "Ukuran file lebih dari 8 MB. Unggah file yang lebih kecil."));
      return;
    }
    if (!isLiveBackend) {
      setUploadError(tr("Screenshot and PDF reading requires the live Gemini backend to be online.", "Membaca tangkapan layar dan PDF butuh backend Gemini yang aktif."));
      return;
    }

    setIsExtractingFile(true);
    setActivePhaseText(tr(`Reading ${file.name} with Gemini...`, `Membaca ${file.name} dengan Gemini…`));
    announce(tr(`Reading ${file.name} with Gemini.`, `Membaca ${file.name} dengan Gemini.`));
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
        setFxSourceLabel("upload");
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
      setUploadError(err instanceof Error ? err.message : tr("Could not read uploaded file.", "File yang diunggah tidak bisa dibaca."));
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
      setConstraintError(tr("Tell us which mill to skip, or set a max delivery time or fabric difference.", "Sebutkan pabrik yang dilewati, batas waktu kirim, atau selisih spesifikasi."));
      return;
    }

    if (isLiveBackend && !activeRun.runCode.startsWith("RUN-TP-")) {
      setConstraintError(null);
      setActivePhaseText(tr("Updating mill plan in Supabase with Gemini...", "Memperbarui rencana pabrik di Supabase dengan Gemini…"));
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
        announce(tr("Updated mill plan from Supabase.", "Rencana pabrik diperbarui dari Supabase."));
        return;
      } catch (err) {
        setActivePhaseText(null);
        setConstraintError(
          err instanceof Error ? err.message : tr("Could not apply constraint on server.", "Batasan tidak bisa diterapkan di server.")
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
        tr(
          "Try naming a mill to skip, a delivery limit, or a region, such as: 'Tolak PT Sinar Benang Nusantara, kirim max 7 hari'.",
          "Coba sebutkan pabrik yang dilewati, batas kirim, atau wilayah, misalnya: 'Tolak PT Sinar Benang Nusantara, kirim max 7 hari'."
        )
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
      setActivePhaseText(tr("Adjusting limit and recalculating in Supabase...", "Menyesuaikan batas dan menghitung ulang di Supabase…"));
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
        announce(tr("Updated mill plan with relaxed limit.", "Rencana pabrik diperbarui dengan batas yang dilonggarkan."));
        return;
      } catch (err) {
        setActivePhaseText(null);
        const reason = err instanceof Error ? err.message : tr("AI backend request failed", "Permintaan ke backend AI gagal");
        setBackendError(reason);
        announce(tr(`AI backend failed (${reason}). Applying the change offline.`, `Backend AI gagal (${reason}). Perubahan diterapkan secara luring.`));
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
        tr(
          "Separation of duties: you checked this as Manager, so a different person must approve it. Re-run as Staff, then approve as Manager.",
          "Pemisahan tugas: Anda mengecek ini sebagai Manager, jadi orang lain yang harus menyetujui. Jalankan ulang sebagai Staf, lalu setujui sebagai Manager."
        )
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
      setActivePhaseText(tr("Recording Manager approval in Supabase...", "Mencatat persetujuan Manager di Supabase…"));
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
        announce(tr(`Approved and sent sample request ${dispatched.dispatch?.rfqCode ?? ""}.`, `Disetujui, permintaan sampel ${dispatched.dispatch?.rfqCode ?? ""} terkirim.`));
        return;
      } catch (err) {
        setActivePhaseText(null);
        setManualEditError(err instanceof Error ? err.message : tr("Approval failed on server.", "Persetujuan gagal di server."));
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
        setManualEditError(check.error ?? tr("Please check the quantities entered.", "Periksa kembali jumlah yang dimasukkan."));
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
    announce(tr(`Approved and sent sample request ${rfqCode}.`, `Disetujui, permintaan sampel ${rfqCode} terkirim.`));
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
        announce(tr("Supplier reply saved to Supabase.", "Balasan pabrik tersimpan di Supabase."));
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
    announce(tr("Supplier reply received.", "Balasan pabrik diterima."));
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
    setFxSourceLabel("saved");
    setFxProviderName(null);
    setFxUpdatedAt(null);
    void handleRefreshLiveFx();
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
    announce(tr("Workspace cleared.", "Ruang kerja dikosongkan."));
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
      announce(tr(`Opened saved run ${runCode}.`, `Pengecekan ${runCode} dibuka.`));
    } catch (err) {
      announce(err instanceof Error ? err.message : tr("Could not open saved run.", "Pengecekan tersimpan tidak bisa dibuka."));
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
      setAddMillError(tr("Please enter both a mill name and city/province.", "Isi nama pabrik dan kota/provinsi."));
      return;
    }
    if (!Number.isFinite(priceIdr) || priceIdr <= 0) {
      setAddMillError(tr("Enter a valid price per unit in Rupiah.", "Isi harga per unit dalam Rupiah yang valid."));
      return;
    }
    if (!Number.isFinite(moqQty) || !Number.isFinite(maxCapacityQty) || maxCapacityQty < moqQty) {
      setAddMillError(tr("Max stock capacity must be at least the minimum order quantity.", "Kapasitas maksimal harus sama dengan atau lebih dari pesanan minimum."));
      return;
    }
    if (!Number.isFinite(leadDays) || leadDays < 1) {
      setAddMillError(tr("Delivery days must be at least 1.", "Lama kirim minimal 1 hari."));
      return;
    }
    if (!isLiveBackend) {
      setAddMillError(tr("Adding a new mill requires the live Supabase backend to be online.", "Menambah pabrik butuh backend Supabase yang aktif."));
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
      announce(tr(`Added ${created.supplierName} to Supabase mill directory.`, `${created.supplierName} ditambahkan ke daftar pabrik.`));
    } catch (err) {
      setAddMillError(err instanceof Error ? err.message : tr("Could not save mill.", "Pabrik tidak bisa disimpan."));
    } finally {
      setIsSavingMill(false);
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


  return {
    dockView,
    setDockView,
    activeRole,
    setActiveRole,
    selectedBomCode,
    setSelectedBomCode,
    runsByBom,
    setRunsByBom,
    standingPolicies,
    setStandingPolicies,
    marginFloorOverrides,
    setMarginFloorOverrides,
    supplierFilter,
    setSupplierFilter,
    signalDrafts,
    setSignalDrafts,
    fxInput,
    setFxInput,
    fxThresholdInput,
    setFxThresholdInput,
    fxSourceLabel,
    setFxSourceLabel,
    fxProviderName,
    fxUpdatedAt,
    fxJustRefreshed,
    isFetchingFx,
    setIsFetchingFx,
    activePhaseText,
    setActivePhaseText,
    announcement,
    setAnnouncement,
    showRejectBox,
    setShowRejectBox,
    constraintInput,
    setConstraintInput,
    saveAsPolicy,
    setSaveAsPolicy,
    constraintError,
    setConstraintError,
    showEditBox,
    setShowEditBox,
    manualQtys,
    setManualQtys,
    manualEditError,
    setManualEditError,
    rfqDialogOpen,
    setRfqDialogOpen,
    showDevTrace,
    setShowDevTrace,
    uploadedFileInfo,
    setUploadedFileInfo,
    isExtractingFile,
    setIsExtractingFile,
    uploadError,
    setUploadError,
    isDraggingFile,
    setIsDraggingFile,
    fileInputRef,
    boms,
    setBoms,
    suppliers,
    setSuppliers,
    runHistory,
    setRunHistory,
    loadingRunCode,
    setLoadingRunCode,
    showAddMillForm,
    setShowAddMillForm,
    isSavingMill,
    setIsSavingMill,
    addMillError,
    setAddMillError,
    newMill,
    setNewMill,
    sessionId,
    setSessionId,
    backendHealth,
    setBackendHealth,
    backendError,
    setBackendError,
    backendChecked,
    setBackendChecked,
    isRetryingBackend,
    setIsRetryingBackend,
    timersRef,
    refreshHistory,
    handleRetryBackend,
    handleRefreshLiveFx,
    numericFxRate,
    numericFxThreshold,
    isFxThresholdBreached,
    isLiveBackend,
    selectedBom,
    effectiveMarginFloor,
    activeRun,
    baselinePreview,
    categorySuppliers,
    clearPendingTimers,
    announce,
    handleSelectBom,
    executeAgentPipeline,
    runAnalysisForRole,
    handleFileUpload,
    handleAnalyzeSubmit,
    handleRerunAsStaff,
    handleSubmitConstraint,
    handleApplySmallestRelaxation,
    handleOpenEditSplit,
    handleApprove,
    handleSimulateVendorReply,
    handleResetWorkspace,
    handleOpenHistoryRun,
    handleCreateMillSubmit,
    currentMessage,
    activeAllocatedCodes,
    projectedBatchVarianceIdr,
    splitSavingsVsShockIdr,
    displayedSuppliers,
    evohMillCount,
  };
}

export type ConsoleModel = ReturnType<typeof useConsole>;
