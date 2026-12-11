import {
  SYNTHETIC_BOMS,
  type DomesticSupplier,
  type FactoryBom,
} from "@/data/syntheticDataset";
import type {
  AllocationLineItem,
  DispatchReceipt,
  ParsedHumanConstraint,
  ProcurementRunState,
  RelaxationSuggestion,
  RunStatus,
  TraceStep,
  UserRole,
} from "@/lib/procurementEngine";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://localhost:8000";

export interface BackendHealth {
  status: "ok" | "degraded" | "offline";
  geminiConfigured: boolean;
  dbConnected: boolean;
  dbProvider: string;
  schemaReady: boolean;
  model: string;
}

interface ApiRunResponse {
  run_code: string;
  session_id: string;
  bom_code: string;
  submitted_by?: string;
  submitted_by_role?: UserRole;
  status: string;
  lifecycle_stage: string;
  replan_iteration: number;
  raw_signal_text: string;
  prompt_injection_detected: boolean;
  fx_rate_idr: number | string;
  supplier_price_hike_pct: number | string;
  import_delay_days: number;
  material_category: string;
  material_name: string;
  unit_of_measure: string;
  required_qty: number | string;
  spec_metric_name: string;
  target_spec_value: number | string;
  spec_unit: string;
  baseline_cogs_per_unit_idr: number | string | null;
  shocked_cogs_per_unit_idr: number | string | null;
  proposed_cogs_per_unit_idr: number | string | null;
  baseline_margin_pct: number | string | null;
  shocked_margin_pct: number | string | null;
  proposed_margin_pct: number | string | null;
  margin_drop_pts: number | string;
  margin_recovered_pts: number | string;
  breaches_margin_floor: boolean;
  buyer_nominated_excluded_skus: string[];
  fx_sensitivity_band: Array<{
    fx_rate_idr: number | string;
    label: string;
    import_cogs_per_unit_idr: number | string;
    import_margin_pct: number | string;
    breaches_floor: boolean;
  }>;
  strategy: "SINGLE_MILL" | "SPLIT_ORDER" | "NO_DOMESTIC_SUBSTITUTE" | "INFEASIBLE";
  feasible: boolean;
  max_delivery_days: number;
  blended_unit_price_idr: number | string;
  total_material_cost_idr: number | string;
  conflict_notes: string[];
  smallest_relaxation: {
    parameter: "max_lead_days" | "max_spec_delta_pct" | "preferred_region";
    current_value: string;
    suggested_value: string;
    rationale: string;
  } | null;
  active_constraints: {
    excluded_supplier_codes?: string[];
    max_spec_delta_pct?: number | null;
    max_lead_days?: number | null;
    preferred_region?: string | null;
  };
  allocations: Array<{
    supplier_code: string;
    supplier_name: string;
    region: string;
    allocated_qty: number | string;
    unit_of_measure: string;
    unit_price_idr: number | string;
    subtotal_idr: number | string;
    moq_qty: number | string;
    max_capacity_qty: number | string;
    spec_value: number | string;
    spec_unit: string;
    spec_delta_pct: number | string;
    lead_days: number;
    sample_lead_days: number;
    otd_rate_pct: number | string;
    defect_rate_pct: number | string;
    has_tkdn_cert: boolean;
  }>;
  trace_steps: Array<{
    step_order: number;
    step_type: TraceStep["stepType"];
    tool_name: string | null;
    summary: string;
    payload_json: Record<string, unknown>;
    latency_ms: number;
    created_at?: string | null;
  }>;
  agent_summary: string | null;
  dispatch: {
    rfq_code: string;
    pdf_url: string;
    webhook_target: string;
    webhook_status: "SENT" | "SANDBOX_LOGGED" | "FAILED";
    approved_by: string;
    approved_at?: string | null;
    lifecycle_stage: "SAMPLE_REQUESTED" | "SAMPLE_CONFIRMED" | "RENEGOTIATION_ESCALATED";
    vendor_payload_json: Record<string, unknown>;
    vendor_reply_summary?: string | null;
  } | null;
  gemini_engine?: string | null;
}

function n(v: number | string | null | undefined): number {
  if (v === null || v === undefined) return 0;
  const parsed = Number(v);
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function fetchBackendHealth(): Promise<BackendHealth> {
  try {
    const controller = new AbortController();
    // Hosted backends can take several seconds to wake from idle.
    const timer = window.setTimeout(() => controller.abort(), 8000);
    const res = await fetch(`${API_BASE_URL}/api/health`, {
      signal: controller.signal,
      cache: "no-store",
    });
    window.clearTimeout(timer);
    if (!res.ok) {
      return {
        status: "offline",
        geminiConfigured: false,
        dbConnected: false,
        dbProvider: "offline",
        schemaReady: false,
        model: "gemini-4-hydrogen",
      };
    }
    const data = await res.json();
    return {
      status: data.status === "ok" ? "ok" : "degraded",
      geminiConfigured: Boolean(data.gemini_configured),
      dbConnected: Boolean(data.database?.connected),
      dbProvider: String(data.database?.provider || "postgresql"),
      schemaReady: Boolean(data.database?.schema_ready),
      model: String(data.orchestrator?.model || "gemini-4-hydrogen"),
    };
  } catch {
    return {
      status: "offline",
      geminiConfigured: false,
      dbConnected: false,
      dbProvider: "offline",
      schemaReady: false,
      model: "gemini-4-hydrogen",
    };
  }
}

function mapApiRunToState(api: ApiRunResponse, bom: FactoryBom): ProcurementRunState {
  const swappableItem = bom.items.find(
    (i) => i.originType === "IMPORTED" && !i.isBuyerNominated
  );
  const nominatedItems = bom.items
    .filter((i) => i.isBuyerNominated)
    .map((i) => ({
      skuCode: i.skuCode,
      materialName: i.materialName,
      note: i.nominationNote ?? "Buyer-nominated material locked.",
    }));

  const allocations: AllocationLineItem[] = api.allocations.map((a) => ({
    supplierCode: a.supplier_code,
    supplierName: a.supplier_name,
    region: a.region,
    materialLabel: api.material_name,
    allocatedQty: n(a.allocated_qty),
    moqQty: n(a.moq_qty),
    maxCapacityQty: n(a.max_capacity_qty),
    unitOfMeasure: a.unit_of_measure,
    unitPriceIdr: n(a.unit_price_idr),
    subtotalIdr: n(a.subtotal_idr),
    specValue: n(a.spec_value),
    specUnit: a.spec_unit,
    specDeltaPct: n(a.spec_delta_pct),
    leadDays: a.lead_days,
    otdRatePct: n(a.otd_rate_pct),
    defectRatePct: n(a.defect_rate_pct),
    hasTkdnCert: a.has_tkdn_cert,
    sampleLeadDays: a.sample_lead_days,
  }));

  let smallestRelaxation: RelaxationSuggestion | null = null;
  if (api.smallest_relaxation) {
    const numMatch = api.smallest_relaxation.suggested_value.match(/(\d+(?:\.\d+)?)/);
    smallestRelaxation = {
      parameter: api.smallest_relaxation.parameter,
      currentLabel: api.smallest_relaxation.current_value,
      suggestedLabel: api.smallest_relaxation.suggested_value,
      suggestedNumericValue: numMatch ? Number(numMatch[1]) : undefined,
      rationale: api.smallest_relaxation.rationale,
    };
  }

  const dispatch: DispatchReceipt | null = api.dispatch
    ? {
        rfqCode: api.dispatch.rfq_code,
        approvedBy: api.dispatch.approved_by,
        approvedRole: "APPROVER",
        approvedAt: api.dispatch.approved_at
          ? new Date(api.dispatch.approved_at).toLocaleString("en-GB", {
              hour: "2-digit",
              minute: "2-digit",
              day: "2-digit",
              month: "short",
            })
          : "Just now",
        decisionType: "APPROVED",
        lifecycleStage: api.dispatch.lifecycle_stage,
        webhookTarget: api.dispatch.webhook_target,
        webhookStatus: api.dispatch.webhook_status,
        pdfUrl: `${API_BASE_URL}${api.dispatch.pdf_url}`,
        vendorPayloads: allocations.map((a) => ({
          supplierCode: a.supplierCode,
          supplierName: a.supplierName,
          requestedSampleDays: a.sampleLeadDays,
          targetBatchQty: a.allocatedQty,
          unitOfMeasure: a.unitOfMeasure,
          quotedUnitPriceIdr: a.unitPriceIdr,
        })),
        vendorReplySummary: api.dispatch.vendor_reply_summary ?? null,
      }
    : null;

  const activeConstraints: ParsedHumanConstraint[] = [];
  if (
    (api.active_constraints?.excluded_supplier_codes?.length ?? 0) > 0 ||
    api.active_constraints?.max_spec_delta_pct !== null ||
    api.active_constraints?.preferred_region
  ) {
    activeConstraints.push({
      id: `api-constraint-${api.replan_iteration}`,
      excludedSupplierCodes: api.active_constraints.excluded_supplier_codes ?? [],
      maxSpecDeltaPct: api.active_constraints.max_spec_delta_pct ?? null,
      maxLeadDays: api.active_constraints.max_lead_days ?? null,
      preferredRegion: api.active_constraints.preferred_region ?? null,
      rawText: "Active session limits from Supabase",
    });
  }

  const statusMap: Record<string, RunStatus> = {
    WAITING_APPROVAL: "WAITING_APPROVAL",
    NO_DOMESTIC_SUBSTITUTE: "NO_DOMESTIC_SUBSTITUTE",
    INFEASIBLE: "INFEASIBLE",
    DISPATCHED: "DISPATCHED",
    REPLANNING: "REPLANNING",
    ANALYZING: "ANALYZING",
  };

  return {
    runCode: api.run_code,
    bomCode: api.bom_code,
    submittedByRole: api.submitted_by_role ?? "OPERATOR",
    engineLabel: api.gemini_engine ?? null,
    status: statusMap[api.status] ?? "WAITING_APPROVAL",
    replanIteration: api.replan_iteration,
    rawSignalText: api.raw_signal_text,
    signal: {
      fxRateIdr: n(api.fx_rate_idr),
      supplierPriceHikePct: n(api.supplier_price_hike_pct),
      importDelayDays: api.import_delay_days,
      promptInjectionDetected: api.prompt_injection_detected,
      matchedInjectionFlags: api.prompt_injection_detected
        ? ["Prompt injection neutralized by TukarPasok guard"]
        : [],
      missingSignalFields: [],
      detectedSpecTerm: api.material_name || null,
    },
    shock: {
      baselineCogsPerUnitIdr: n(api.baseline_cogs_per_unit_idr),
      shockedCogsPerUnitIdr: n(api.shocked_cogs_per_unit_idr),
      baselineMarginPct: n(api.baseline_margin_pct),
      shockedMarginPct: n(api.shocked_margin_pct),
      marginDropPts: n(api.margin_drop_pts),
      breachesFloor: api.breaches_margin_floor,
      exposedSku: swappableItem?.skuCode ?? "",
      exposedCategory: api.material_category,
      requiredQty: n(api.required_qty),
      unitOfMeasure: api.unit_of_measure,
      targetSpecValue: n(api.target_spec_value),
      specMetricName: api.spec_metric_name,
      specUnit: api.spec_unit,
      otherBatchCostIdr: 0,
      nominatedExcludedItems: nominatedItems,
      fxSensitivityBand: api.fx_sensitivity_band.map((pt) => ({
        fxRateIdr: n(pt.fx_rate_idr),
        label: pt.label,
        importCogsPerUnitIdr: n(pt.import_cogs_per_unit_idr),
        importMarginPct: n(pt.import_margin_pct),
        breachesFloor: pt.breaches_floor,
      })),
    },
    plan: {
      feasible: api.feasible,
      strategy: api.strategy,
      allocations,
      totalAllocatedQty: allocations.reduce((s, a) => s + a.allocatedQty, 0),
      totalMaterialCostIdr: n(api.total_material_cost_idr),
      blendedUnitPriceIdr: n(api.blended_unit_price_idr),
      maxDeliveryDays: api.max_delivery_days,
      proposedCogsPerUnitIdr: n(api.proposed_cogs_per_unit_idr),
      proposedMarginPct: n(api.proposed_margin_pct),
      marginRecoveredPts: n(api.margin_recovered_pts),
      conflictNotes: api.conflict_notes,
      smallestRelaxation,
    },
    activeConstraints,
    traceSteps: api.trace_steps.map((s) => ({
      id: `${api.run_code}-step-${s.step_order}`,
      stepOrder: s.step_order,
      stepType: s.step_type,
      toolName: s.tool_name,
      summary: s.summary,
      payload: s.payload_json,
      latencyMs: s.latency_ms,
      timestamp: s.created_at
        ? new Date(s.created_at).toLocaleTimeString("en-GB", {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          })
        : "live",
    })),
    dispatch,
    errorMessage: api.feasible ? null : api.agent_summary,
  };
}

export interface LiveFxResponse {
  rateIdr: number;
  breachThresholdIdr: number;
  breached: boolean;
  source: string;
  live: boolean;
  capturedAt?: string | null;
  providerUpdatedAt?: string | null;
}

export async function fetchLiveFxRate(
  breachThresholdOverride?: number
): Promise<LiveFxResponse | null> {
  try {
    const query =
      breachThresholdOverride && breachThresholdOverride > 0
        ? `?breach_threshold_idr=${encodeURIComponent(String(breachThresholdOverride))}`
        : "";
    const controller = new AbortController();
    // Hosted serverless backends can need a few seconds on cold start.
    const timer = window.setTimeout(() => controller.abort(), 10000);
    const res = await fetch(`${API_BASE_URL}/api/fx/live${query}`, {
      signal: controller.signal,
      cache: "no-store",
    });
    window.clearTimeout(timer);
    if (res.ok) {
      const d = await res.json();
      const rate = Math.round(n(d.rate_idr) * 100) / 100;
      if (rate >= 10000 && rate <= 35000) {
        return {
          rateIdr: rate,
          breachThresholdIdr: Math.round(n(d.breach_threshold_idr)),
          breached: Boolean(d.breached),
          source: String(d.source || "LIVE_USD_IDR_FEED"),
          live: Boolean(d.live),
          capturedAt: d.captured_at ? String(d.captured_at) : null,
          providerUpdatedAt: d.provider_updated_at ? String(d.provider_updated_at) : null,
        };
      }
    }
  } catch {
    // Fall through to direct public FX endpoints if FastAPI is offline
  }

  const directProviders: Array<{
    url: string;
    source: string;
    extract: (d: Record<string, unknown>) => { rate: number; updatedAt: string | null };
  }> = [
    {
      url: "https://open.er-api.com/v6/latest/USD",
      source: "OPEN_ER_API_LIVE",
      extract: (d) => {
        const rates = d.rates as Record<string, unknown> | undefined;
        const unix = Number(d.time_last_update_unix);
        return {
          rate: Math.round(Number(rates?.IDR) * 100) / 100,
          updatedAt: Number.isFinite(unix) && unix > 0 ? new Date(unix * 1000).toISOString() : null,
        };
      },
    },
    {
      url: "https://api.frankfurter.app/latest?from=USD&to=IDR",
      source: "FRANKFURTER_ECB_LIVE",
      extract: (d) => {
        const rates = d.rates as Record<string, unknown> | undefined;
        const dateStr = typeof d.date === "string" ? d.date : null;
        return {
          rate: Math.round(Number(rates?.IDR) * 100) / 100,
          updatedAt: dateStr ? `${dateStr}T00:00:00Z` : null,
        };
      },
    },
  ];

  for (const provider of directProviders) {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 6000);
      const res = await fetch(provider.url, {
        signal: controller.signal,
        cache: "no-store",
      });
      window.clearTimeout(timer);
      if (res.ok) {
        const d = (await res.json()) as Record<string, unknown>;
        const { rate, updatedAt } = provider.extract(d);
        if (Number.isFinite(rate) && rate >= 10000 && rate <= 35000) {
          const threshold = breachThresholdOverride || 18350;
          return {
            rateIdr: rate,
            breachThresholdIdr: threshold,
            breached: rate >= threshold,
            source: provider.source,
            live: true,
            capturedAt: new Date().toISOString(),
            providerUpdatedAt: updatedAt,
          };
        }
      }
    } catch {
      // Try next public provider
    }
  }
  return null;
}

export async function runLiveShockAnalysis(params: {
  bom: FactoryBom;
  rawSignalText: string;
  sessionId: string;
  fxRateOverrideIdr: number;
  fxBreachThresholdIdr: number;
  marginFloorOverridePct: number;
  submittedByRole: UserRole;
  preParsedSignal?: ExtractedFileSignal | null;
}): Promise<ProcurementRunState> {
  const res = await fetch(`${API_BASE_URL}/api/shocks/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      bom_code: params.bom.bomCode,
      raw_signal_text: params.rawSignalText,
      session_id: params.sessionId,
      fx_rate_override_idr: params.fxRateOverrideIdr,
      fx_breach_threshold_idr: params.fxBreachThresholdIdr,
      margin_floor_override_pct: params.marginFloorOverridePct,
      submitted_by_role: params.submittedByRole,
      pre_parsed_signal: params.preParsedSignal
        ? {
            fx_rate_idr: params.preParsedSignal.fxRateIdr,
            supplier_price_hike_pct: params.preParsedSignal.supplierPriceHikePct,
            import_delay_days: params.preParsedSignal.importDelayDays,
            material_mentioned: params.preParsedSignal.materialMentioned,
            prompt_injection_detected: params.preParsedSignal.promptInjectionDetected,
            short_summary: params.preParsedSignal.shortSummary,
            engine: params.preParsedSignal.engine,
            latency_ms: params.preParsedSignal.latencyMs,
          }
        : null,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Backend returned HTTP ${res.status}`);
  }
  const data: ApiRunResponse = await res.json();
  return mapApiRunToState(data, params.bom);
}

export async function submitLiveHitlDecision(params: {
  runCode: string;
  bom: FactoryBom;
  sessionId: string;
  action: "APPROVE" | "APPROVE_WITH_EDIT" | "REJECT_WITH_CONSTRAINT";
  reviewerRole: UserRole;
  constraintNote?: string;
  saveAsPolicy?: boolean;
  editedAllocations?: Array<{ supplier_code: string; allocated_qty: number }>;
  relaxedMaxLeadDays?: number;
  relaxedMaxSpecDeltaPct?: number;
  clearPreferredRegion?: boolean;
}): Promise<ProcurementRunState> {
  const res = await fetch(`${API_BASE_URL}/api/runs/${encodeURIComponent(params.runCode)}/hitl`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: params.action,
      session_id: params.sessionId,
      reviewer_role: params.reviewerRole,
      constraint_note: params.constraintNote ?? null,
      save_as_policy: Boolean(params.saveAsPolicy),
      edited_allocations: params.editedAllocations ?? null,
      relaxed_max_lead_days: params.relaxedMaxLeadDays ?? null,
      relaxed_max_spec_delta_pct: params.relaxedMaxSpecDeltaPct ?? null,
      clear_preferred_region: Boolean(params.clearPreferredRegion),
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Approval request failed (HTTP ${res.status})`);
  }
  const data: ApiRunResponse = await res.json();
  return mapApiRunToState(data, params.bom);
}

export interface LiveRunStatus {
  runCode: string;
  status: string;
  lifecycleStage: "SAMPLE_REQUESTED" | "SAMPLE_CONFIRMED" | "RENEGOTIATION_ESCALATED";
  vendorReplySummary: string | null;
  vendorReplyChannel: string | null;
  vendorReplyResponder: string | null;
  traceSteps: TraceStep[];
}

export async function fetchRunLiveStatus(runCode: string): Promise<LiveRunStatus | null> {
  try {
    const res = await fetch(
      `${API_BASE_URL}/api/runs/${encodeURIComponent(runCode)}/status`,
      { cache: "no-store" }
    );
    if (!res.ok) return null;
    const d = await res.json();
    const stage: LiveRunStatus["lifecycleStage"] =
      d.lifecycle_stage === "SAMPLE_CONFIRMED" || d.lifecycle_stage === "RENEGOTIATION_ESCALATED"
        ? d.lifecycle_stage
        : "SAMPLE_REQUESTED";
    const steps: TraceStep[] = Array.isArray(d.trace_steps)
      ? d.trace_steps.map(
          (s: {
            step_order: number;
            step_type: TraceStep["stepType"];
            tool_name: string | null;
            summary: string;
            payload_json: Record<string, unknown>;
            latency_ms: number;
            created_at?: string | null;
          }) => ({
            id: `${runCode}-step-${s.step_order}`,
            stepOrder: s.step_order,
            stepType: s.step_type,
            toolName: s.tool_name,
            summary: s.summary,
            payload: s.payload_json || {},
            latencyMs: s.latency_ms || 0,
            timestamp: s.created_at
              ? new Date(s.created_at).toLocaleTimeString("en-GB", {
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                })
              : "live",
          })
        )
      : [];
    return {
      runCode: String(d.run_code || runCode),
      status: String(d.status || "DISPATCHED"),
      lifecycleStage: stage,
      vendorReplySummary: d.vendor_reply_summary ? String(d.vendor_reply_summary) : null,
      vendorReplyChannel: d.vendor_reply_channel ? String(d.vendor_reply_channel) : null,
      vendorReplyResponder: d.vendor_reply_responder ? String(d.vendor_reply_responder) : null,
      traceSteps: steps,
    };
  } catch {
    return null;
  }
}

export async function triggerLiveVendorReply(runCode: string): Promise<{
  lifecycle_stage: "SAMPLE_CONFIRMED";
  vendor_reply_summary: string;
}> {
  const res = await fetch(
    `${API_BASE_URL}/api/runs/${encodeURIComponent(runCode)}/vendor-reply`,
    { method: "POST" }
  );
  if (!res.ok) {
    throw new Error(`Vendor reply simulation failed (HTTP ${res.status})`);
  }
  return res.json();
}

export interface ExtractedFileSignal {
  filename: string;
  mimeType: string;
  extractedText: string;
  fxRateIdr: number | null;
  supplierPriceHikePct: number;
  importDelayDays: number;
  materialMentioned: string;
  suggestedBomCode: string | null;
  promptInjectionDetected: boolean;
  shortSummary: string;
  engine: string;
  latencyMs: number;
}

export async function extractSupplierFile(file: File): Promise<ExtractedFileSignal> {
  const form = new FormData();
  form.append("file", file);

  const res = await fetch(`${API_BASE_URL}/api/signals/extract-file`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Could not read file (HTTP ${res.status})`);
  }
  const d = await res.json();
  return {
    filename: String(d.filename || file.name),
    mimeType: String(d.mime_type || file.type),
    extractedText: String(d.extracted_text || ""),
    fxRateIdr: d.fx_rate_idr !== null && d.fx_rate_idr !== undefined ? n(d.fx_rate_idr) : null,
    supplierPriceHikePct: n(d.supplier_price_hike_pct),
    importDelayDays: Math.max(0, Math.round(n(d.import_delay_days))),
    materialMentioned: String(d.material_mentioned || ""),
    suggestedBomCode: d.suggested_bom_code ? String(d.suggested_bom_code) : null,
    promptInjectionDetected: Boolean(d.prompt_injection_detected),
    shortSummary: String(d.short_summary || ""),
    engine: String(d.engine || "gemini-4-hydrogen"),
    latencyMs: Math.round(n(d.latency_ms)),
  };
}

export interface RunHistoryItem {
  runCode: string;
  bomCode: string;
  productName: string;
  factoryName: string;
  status: string;
  lifecycleStage: string;
  fxRateIdr: number;
  supplierPriceHikePct: number;
  importDelayDays: number;
  baselineMarginPct: number | null;
  shockedMarginPct: number | null;
  proposedMarginPct: number | null;
  submittedBy: string;
  approvedBy: string | null;
  agentSummary: string | null;
  rfqCode: string | null;
  pdfUrl: string | null;
  vendorReplySummary: string | null;
  createdAt: string | null;
}

export interface CreateSupplierPayload {
  supplier_name: string;
  region: string;
  material_category: "COMBED_COTTON_30S" | "EVA_FOAM_SHEET" | "SPECIALTY_EVOH_RESIN";
  material_label?: string;
  unit_price_idr: number;
  moq_qty: number;
  max_capacity_qty: number;
  lead_days: number;
  spec_value: number;
  sample_lead_days?: number;
  has_tkdn_cert: boolean;
}

function mapApiSupplier(s: Record<string, unknown>): DomesticSupplier {
  return {
    supplierCode: String(s.supplier_code || ""),
    supplierName: String(s.supplier_name || ""),
    region: String(s.region || ""),
    materialCategory: String(s.material_category || ""),
    materialLabel: String(s.material_label || ""),
    specAliases: Array.isArray(s.spec_aliases) ? s.spec_aliases.map(String) : [],
    unitOfMeasure: String(s.unit_of_measure || "kg"),
    unitPriceIdr: n(s.unit_price_idr as number | string),
    moqQty: n(s.moq_qty as number | string),
    maxCapacityQty: n(s.max_capacity_qty as number | string),
    leadDays: Math.round(n(s.lead_days as number | string)),
    specMetricName: String(s.spec_metric_name || "Spec"),
    specValue: n(s.spec_value as number | string),
    specUnit: String(s.spec_unit || ""),
    otdRatePct: n(s.otd_rate_pct as number | string),
    defectRatePct: n(s.defect_rate_pct as number | string),
    hasTkdnCert: Boolean(s.has_tkdn_cert),
    sampleLeadDays: Math.round(n(s.sample_lead_days as number | string)) || 2,
  };
}

export async function fetchSupabaseCatalog(sessionId: string): Promise<{
  boms: FactoryBom[];
  suppliers: DomesticSupplier[];
} | null> {
  try {
    const res = await fetch(
      `${API_BASE_URL}/api/boms?session_id=${encodeURIComponent(sessionId)}`,
      { cache: "no-store" }
    );
    if (!res.ok) return null;
    const d = await res.json();
    const rawBoms: Array<Record<string, unknown>> = Array.isArray(d.boms) ? d.boms : [];
    const rawSuppliers: Array<Record<string, unknown>> = Array.isArray(d.domestic_suppliers)
      ? d.domestic_suppliers
      : [];

    const boms: FactoryBom[] = rawBoms.map((b) => {
      const code = String(b.bom_code || "");
      const template = SYNTHETIC_BOMS.find((sb) => sb.bomCode === code) ?? SYNTHETIC_BOMS[0];
      const rawItems = Array.isArray(b.items) ? (b.items as Array<Record<string, unknown>>) : [];
      return {
        bomCode: code,
        scenarioTag: template.scenarioTag,
        factoryName: String(b.factory_name || template.factoryName),
        factoryRegion: String(b.factory_region || template.factoryRegion),
        productName: String(b.product_name || template.productName),
        vertical: (String(b.vertical || template.vertical) as FactoryBom["vertical"]),
        batchUnits: Math.round(n(b.batch_units as number | string)),
        unitLabel: template.unitLabel,
        sellingPricePerUnitIdr: n(b.selling_price_per_unit_idr as number | string),
        baselineFxIdr: n(b.baseline_fx_idr as number | string),
        targetMarginFloorPct: n(b.target_margin_floor_pct as number | string),
        shipDeadlineDays: Math.round(n(b.ship_deadline_days as number | string)),
        defaultShockNotice: template.defaultShockNotice,
        defaultConstraintPreset: template.defaultConstraintPreset,
        items: rawItems.map((it) => ({
          skuCode: String(it.sku_code || ""),
          materialName: String(it.material_name || ""),
          materialCategory: String(it.material_category || ""),
          originType: it.origin_type === "LOCAL" ? "LOCAL" : "IMPORTED",
          isBuyerNominated: Boolean(it.is_buyer_nominated),
          nominationNote: it.nomination_note ? String(it.nomination_note) : null,
          unitOfMeasure: String(it.unit_of_measure || "kg"),
          qtyPerBatch: n(it.qty_per_batch as number | string),
          unitCostUsd:
            it.unit_cost_usd !== null && it.unit_cost_usd !== undefined
              ? n(it.unit_cost_usd as number | string)
              : null,
          unitCostIdr:
            it.unit_cost_idr !== null && it.unit_cost_idr !== undefined
              ? n(it.unit_cost_idr as number | string)
              : null,
          specMetricName: String(it.spec_metric_name || ""),
          specTargetValue: n(it.spec_target_value as number | string),
          specUnit: String(it.spec_unit || ""),
          importLeadDays: Math.round(n(it.import_lead_days as number | string)) || 14,
        })),
      };
    });

    return {
      boms: boms.length > 0 ? boms : SYNTHETIC_BOMS,
      suppliers: rawSuppliers.map(mapApiSupplier),
    };
  } catch {
    return null;
  }
}

export async function fetchRunHistory(sessionId: string): Promise<RunHistoryItem[]> {
  try {
    const res = await fetch(
      `${API_BASE_URL}/api/runs?session_id=${encodeURIComponent(sessionId)}`,
      { cache: "no-store" }
    );
    if (!res.ok) return [];
    const d = await res.json();
    const rows: Array<Record<string, unknown>> = Array.isArray(d.runs) ? d.runs : [];
    return rows.map((r) => ({
      runCode: String(r.run_code || ""),
      bomCode: String(r.bom_code || ""),
      productName: String(r.product_name || ""),
      factoryName: String(r.factory_name || ""),
      status: String(r.status || ""),
      lifecycleStage: String(r.lifecycle_stage || ""),
      fxRateIdr: n(r.fx_rate_idr as number | string),
      supplierPriceHikePct: n(r.supplier_price_hike_pct as number | string),
      importDelayDays: Math.round(n(r.import_delay_days as number | string)),
      baselineMarginPct:
        r.baseline_margin_pct !== null && r.baseline_margin_pct !== undefined
          ? n(r.baseline_margin_pct as number | string)
          : null,
      shockedMarginPct:
        r.shocked_margin_pct !== null && r.shocked_margin_pct !== undefined
          ? n(r.shocked_margin_pct as number | string)
          : null,
      proposedMarginPct:
        r.proposed_margin_pct !== null && r.proposed_margin_pct !== undefined
          ? n(r.proposed_margin_pct as number | string)
          : null,
      submittedBy: String(r.submitted_by || "Staff"),
      approvedBy: r.approved_by ? String(r.approved_by) : null,
      agentSummary: r.agent_summary ? String(r.agent_summary) : null,
      rfqCode: r.rfq_code ? String(r.rfq_code) : null,
      pdfUrl: r.pdf_url ? `${API_BASE_URL}${String(r.pdf_url)}` : null,
      vendorReplySummary: r.vendor_reply_summary ? String(r.vendor_reply_summary) : null,
      createdAt: r.created_at ? String(r.created_at) : null,
    }));
  } catch {
    return [];
  }
}

export async function fetchSingleRun(
  runCode: string,
  boms: FactoryBom[]
): Promise<ProcurementRunState> {
  const res = await fetch(`${API_BASE_URL}/api/runs/${encodeURIComponent(runCode)}`, {
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Could not load run ${runCode} (HTTP ${res.status})`);
  }
  const data: ApiRunResponse = await res.json();
  const matchedBom =
    boms.find((b) => b.bomCode === data.bom_code) ??
    SYNTHETIC_BOMS.find((b) => b.bomCode === data.bom_code) ??
    SYNTHETIC_BOMS[0];
  return mapApiRunToState(data, matchedBom);
}

export async function createLocalSupplier(
  payload: CreateSupplierPayload
): Promise<DomesticSupplier> {
  const res = await fetch(`${API_BASE_URL}/api/suppliers`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Could not save mill (HTTP ${res.status})`);
  }
  const d = await res.json();
  return mapApiSupplier(d.supplier || {});
}

export async function resetLiveSession(sessionId: string): Promise<void> {
  await fetch(
    `${API_BASE_URL}/api/demo/reset?session_id=${encodeURIComponent(sessionId)}`,
    { method: "POST" }
  );
}
