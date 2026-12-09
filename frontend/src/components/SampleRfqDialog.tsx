"use client";

import { useEffect, useRef, useState } from "react";
import type { FactoryBom } from "@/data/syntheticDataset";
import {
  formatIdr,
  formatIdrPrecise,
  type ProcurementRunState,
} from "@/lib/procurementEngine";
import { CheckIcon, DocIcon } from "@/components/Icons";

interface SampleRfqDialogProps {
  open: boolean;
  bom: FactoryBom;
  run: ProcurementRunState | null;
  onClose: () => void;
}

export function SampleRfqDialog({ open, bom, run, onClose }: SampleRfqDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = "";
      setCopied(false);
      onClose();
    };
    dialog.addEventListener("close", handleClose);

    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    const onPointerDown = (e: PointerEvent) => {
      if (!("closedBy" in HTMLDialogElement.prototype)) {
        pressedOutside = isOutside(e);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!("closedBy" in HTMLDialogElement.prototype) && pressedOutside && isOutside(e)) {
        dialog.close();
      }
    };

    dialog.addEventListener("pointerdown", onPointerDown);
    dialog.addEventListener("pointerup", onPointerUp);

    return () => {
      dialog.removeEventListener("close", handleClose);
      dialog.removeEventListener("pointerdown", onPointerDown);
      dialog.removeEventListener("pointerup", onPointerUp);
    };
  }, [onClose]);

  const dispatch = run?.dispatch;

  async function handleCopyPayload() {
    if (!dispatch || !run) return;
    const body = JSON.stringify(
      {
        rfq_code: dispatch.rfqCode,
        bom_code: bom.bomCode,
        factory: bom.factoryName,
        lifecycle_stage: dispatch.lifecycleStage,
        approved_by: dispatch.approvedBy,
        approved_role: dispatch.approvedRole,
        approved_at: dispatch.approvedAt,
        fx_rate_idr: run.signal.fxRateIdr,
        proposed_margin_pct: run.plan.proposedMarginPct,
        vendors: dispatch.vendorPayloads,
        vendor_reply: dispatch.vendorReplySummary,
      },
      null,
      2
    );
    try {
      await navigator.clipboard.writeText(body);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="sample-rfq-dialog-title"
      className="ledger-dialog"
      {...({ closedby: "any" } as Record<string, string>)}
    >
      {run && dispatch ? (
        <div className="flex flex-col">
          <div className="ledger-double-rule bg-[var(--bg-surface)] px-5 pt-4 pb-4">
            <div className="ledger-double-rule-inner flex flex-wrap items-start justify-between gap-3 pt-3">
              <div>
                <p className="font-mono-tabular text-xs font-medium text-[var(--ink-secondary)]">
                  {dispatch.rfqCode} / {bom.bomCode}
                </p>
                <h1
                  id="sample-rfq-dialog-title"
                  className="font-display mt-1 text-xl font-semibold text-[var(--ink-primary)]"
                >
                  Costing Sheet and Physical Sample-RFQ Manifest
                </h1>
              </div>
              <form method="dialog">
                <button
                  type="submit"
                  autoFocus
                  className="btn-transition min-h-[44px] rounded-[4px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-well)]"
                >
                  Close sheet
                </button>
              </form>
            </div>
          </div>

          <div className="space-y-5 overflow-y-auto px-5 py-5 text-sm">
            <div className="grid grid-cols-1 gap-3 border border-[var(--border-rule)] bg-[var(--bg-well)] p-4 sm:grid-cols-2">
              <div>
                <p className="text-xs text-[var(--ink-secondary)]">Factory (Synthetic Data)</p>
                <p className="mt-0.5 font-semibold text-[var(--ink-primary)]">{bom.factoryName}</p>
                <p className="text-xs text-[var(--ink-secondary)]">{bom.factoryRegion}</p>
              </div>
              <div>
                <p className="text-xs text-[var(--ink-secondary)]">
                  Separation-of-Duties HITL Authorization
                </p>
                <p className="mt-0.5 font-semibold text-[var(--status-pine-ink)]">
                  {dispatch.approvedBy} [{dispatch.approvedRole}] ({dispatch.decisionType})
                </p>
                <p className="font-mono-tabular text-xs text-[var(--ink-secondary)]">
                  Stage: {dispatch.lifecycleStage} | {dispatch.approvedAt}
                </p>
              </div>
            </div>

            <div>
              <h2 className="font-display text-base font-semibold text-[var(--ink-primary)]">
                Unit Cost and Margin Comparison
              </h2>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div className="border border-[var(--border-rule)] p-3">
                  <p className="text-xs text-[var(--ink-secondary)]">Baseline Budget</p>
                  <p className="font-mono-tabular mt-1 text-base font-semibold">
                    {formatIdrPrecise(run.shock.baselineCogsPerUnitIdr)}
                  </p>
                  <p className="font-mono-tabular text-xs text-[var(--ink-secondary)]">
                    Margin {run.shock.baselineMarginPct.toFixed(2)}%
                  </p>
                </div>
                <div className="border border-[var(--border-rule)] bg-[var(--status-crimson-bg)] p-3">
                  <p className="text-xs text-[var(--status-crimson-ink)]">Shocked Import</p>
                  <p className="font-mono-tabular mt-1 text-base font-semibold text-[var(--status-crimson-ink)]">
                    {formatIdrPrecise(run.shock.shockedCogsPerUnitIdr)}
                  </p>
                  <p className="font-mono-tabular text-xs text-[var(--status-crimson-ink)]">
                    Margin {run.shock.shockedMarginPct.toFixed(2)}%
                  </p>
                </div>
                <div className="border border-[var(--border-rule)] bg-[var(--status-pine-bg)] p-3">
                  <p className="text-xs text-[var(--status-pine-ink)]">Approved Local Split</p>
                  <p className="font-mono-tabular mt-1 text-base font-semibold text-[var(--status-pine-ink)]">
                    {formatIdrPrecise(run.plan.proposedCogsPerUnitIdr)}
                  </p>
                  <p className="font-mono-tabular text-xs text-[var(--status-pine-ink)]">
                    Margin {run.plan.proposedMarginPct.toFixed(2)}% (+
                    {run.plan.marginRecoveredPts.toFixed(2)} pts)
                  </p>
                </div>
              </div>
            </div>

            <div>
              <h2 className="font-display text-base font-semibold text-[var(--ink-primary)]">
                Dispatched Domestic Mill Sample-RFQs (Synthetic Catalog)
              </h2>
              <div className="mt-2 space-y-2">
                {run.plan.allocations.map((line) => (
                  <div
                    key={line.supplierCode}
                    className="flex flex-wrap items-center justify-between gap-2 border border-[var(--border-rule)] p-3"
                  >
                    <div>
                      <p className="font-semibold text-[var(--ink-primary)]">{line.supplierName}</p>
                      <p className="font-mono-tabular text-xs text-[var(--ink-secondary)]">
                        {line.supplierCode} | {line.materialLabel} | Spec {line.specValue}{" "}
                        {line.specUnit} ({line.specDeltaPct >= 0 ? "+" : ""}
                        {line.specDeltaPct.toFixed(2)}%) | OTD {line.otdRatePct}%
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono-tabular font-semibold text-[var(--ink-primary)]">
                        {line.allocatedQty.toLocaleString("id-ID")} {line.unitOfMeasure} @{" "}
                        {formatIdr(line.unitPriceIdr)}
                      </p>
                      <p className="font-mono-tabular text-xs text-[var(--ink-secondary)]">
                        Sample dispatch: {line.sampleLeadDays}d | Bulk lead: {line.leadDays}d
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {dispatch.vendorReplySummary ? (
              <div className="border border-[var(--status-pine-ink)] bg-[var(--status-pine-bg)] p-3.5 text-xs text-[var(--status-pine-ink)]">
                <p className="font-semibold">Digital Mill Reply Received</p>
                <p className="mt-1">{dispatch.vendorReplySummary}</p>
              </div>
            ) : null}

            <div className="border border-[var(--border-rule)] bg-[var(--bg-well)] p-3.5">
              <p className="font-semibold text-[var(--ink-primary)]">
                Mandatory Lab-Dip and Swatch Hold Clause
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[var(--ink-secondary)]">
                This dispatch authorizes Sample-RFQ and physical swatch verification only. Bulk
                purchase order release remains locked until QA confirms {run.shock.specMetricName}{" "}
                tolerance ({run.shock.targetSpecValue} {run.shock.specUnit}) on returned physical
                samples.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-rule)] pt-4">
              <p className="font-mono-tabular text-xs text-[var(--ink-secondary)]">
                Webhook: {dispatch.webhookTarget} ({dispatch.webhookStatus})
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleCopyPayload}
                  className="btn-transition inline-flex min-h-[44px] items-center gap-2 rounded-[4px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-well)]"
                >
                  {copied ? <CheckIcon /> : <DocIcon />}
                  <span>{copied ? "Copied webhook JSON" : "Copy webhook JSON"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="btn-transition inline-flex min-h-[44px] items-center gap-2 rounded-[4px] bg-[var(--accent-ochre)] px-4 text-sm font-semibold text-[var(--accent-ochre-ink)] hover:bg-[var(--accent-ochre-hover)]"
                >
                  <DocIcon />
                  <span>Print or save PDF</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
