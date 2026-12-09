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
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-rule)] bg-[var(--bg-surface)] px-6 py-5">
            <div>
              <p className="font-mono-tabular text-[11px] uppercase tracking-[0.14em] text-[var(--teal)]">
                {dispatch.rfqCode} / {bom.bomCode}
              </p>
              <h1
                id="sample-rfq-dialog-title"
                className="mt-1.5 text-xl font-semibold text-[var(--ink-primary)]"
              >
                Sample-RFQ and Costing Sheet
              </h1>
            </div>
            <form method="dialog">
              <button
                type="submit"
                autoFocus
                className="btn-transition min-h-[44px] rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-4 font-mono-tabular text-xs font-semibold uppercase text-[var(--ink-primary)] hover:bg-[var(--bg-well)]"
              >
                Close
              </button>
            </form>
          </div>

          <div className="space-y-5 overflow-y-auto px-6 py-5 text-sm">
            <div className="grid grid-cols-1 gap-3 rounded-lg border border-[var(--border-rule)] bg-[var(--bg-well)] p-4 sm:grid-cols-2">
              <div>
                <p className="font-mono-tabular text-[11px] uppercase text-[var(--ink-secondary)]">
                  Factory (Synthetic)
                </p>
                <p className="mt-1 font-semibold text-[var(--ink-primary)]">{bom.factoryName}</p>
                <p className="text-xs text-[var(--ink-secondary)]">{bom.factoryRegion}</p>
              </div>
              <div>
                <p className="font-mono-tabular text-[11px] uppercase text-[var(--ink-secondary)]">
                  HITL Authorization
                </p>
                <p className="mt-1 font-semibold text-[var(--teal)]">
                  {dispatch.approvedBy} ({dispatch.approvedRole})
                </p>
                <p className="font-mono-tabular text-xs text-[var(--ink-secondary)]">
                  {dispatch.lifecycleStage} | {dispatch.approvedAt}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-[var(--border-rule)] p-3.5">
                <p className="font-mono-tabular text-[11px] uppercase text-[var(--ink-secondary)]">
                  Baseline locked
                </p>
                <p className="font-mono-tabular mt-1.5 text-base font-semibold">
                  {formatIdrPrecise(run.shock.baselineCogsPerUnitIdr)}
                </p>
                <p className="font-mono-tabular text-xs text-[var(--ink-secondary)]">
                  Margin {run.shock.baselineMarginPct.toFixed(2)}%
                </p>
              </div>
              <div className="rounded-lg border border-[var(--gold-border)] bg-[var(--gold-tint-bg)] p-3.5">
                <p className="font-mono-tabular text-[11px] uppercase text-[var(--gold-tint-ink)]">
                  Shocked import
                </p>
                <p className="font-mono-tabular mt-1.5 text-base font-semibold text-[var(--gold-tint-ink)]">
                  {formatIdrPrecise(run.shock.shockedCogsPerUnitIdr)}
                </p>
                <p className="font-mono-tabular text-xs text-[var(--gold-tint-ink)]">
                  Margin {run.shock.shockedMarginPct.toFixed(2)}%
                </p>
              </div>
              <div className="rounded-lg border border-[var(--teal)] bg-[var(--teal-tint-bg)] p-3.5">
                <p className="font-mono-tabular text-[11px] uppercase text-[var(--teal)]">
                  Approved split
                </p>
                <p className="font-mono-tabular mt-1.5 text-base font-semibold text-[var(--teal)]">
                  {formatIdrPrecise(run.plan.proposedCogsPerUnitIdr)}
                </p>
                <p className="font-mono-tabular text-xs text-[var(--teal)]">
                  Margin {run.plan.proposedMarginPct.toFixed(2)}% (+
                  {run.plan.marginRecoveredPts.toFixed(2)} pts)
                </p>
              </div>
            </div>

            <div>
              <h2 className="font-mono-tabular text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-secondary)]">
                Dispatched Domestic Mill Sample-RFQs
              </h2>
              <div className="mt-2 divide-y divide-[var(--border-soft)] rounded-lg border border-[var(--border-rule)]">
                {run.plan.allocations.map((line) => (
                  <div
                    key={line.supplierCode}
                    className="flex flex-wrap items-center justify-between gap-2 p-3.5"
                  >
                    <div>
                      <p className="font-semibold text-[var(--ink-primary)]">{line.supplierName}</p>
                      <p className="font-mono-tabular text-xs text-[var(--ink-secondary)]">
                        {line.supplierCode} / {line.materialLabel} / {line.specValue}{" "}
                        {line.specUnit} ({line.specDeltaPct >= 0 ? "+" : ""}
                        {line.specDeltaPct.toFixed(2)}%)
                      </p>
                    </div>
                    <div className="text-right font-mono-tabular">
                      <p className="text-sm font-semibold text-[var(--ink-primary)]">
                        {line.allocatedQty.toLocaleString("id-ID")} {line.unitOfMeasure} @{" "}
                        {formatIdr(line.unitPriceIdr)}
                      </p>
                      <p className="text-xs text-[var(--ink-secondary)]">
                        Sample {line.sampleLeadDays}d | Bulk ETA {line.leadDays}d
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {dispatch.vendorReplySummary ? (
              <div className="rounded-lg border border-[var(--teal)] bg-[var(--teal-tint-bg)] p-3.5 text-xs text-[var(--teal)]">
                <p className="font-semibold">Digital mill reply logged</p>
                <p className="mt-1">{dispatch.vendorReplySummary}</p>
              </div>
            ) : null}

            <div className="rounded-lg border border-[var(--border-rule)] bg-[var(--bg-well)] p-3.5 text-xs text-[var(--ink-secondary)]">
              <strong className="text-[var(--ink-primary)]">Physical sample gate:</strong> This
              document authorizes a Sample-RFQ and lab-dip/swatch request only. Bulk purchase order
              release remains blocked until QA signs off on returned physical samples matching{" "}
              {run.shock.targetSpecValue} {run.shock.specUnit}.
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-rule)] pt-4">
              <span className="font-mono-tabular text-xs text-[var(--ink-secondary)]">
                {dispatch.webhookTarget} ({dispatch.webhookStatus})
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleCopyPayload}
                  className="btn-transition inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-4 font-mono-tabular text-xs font-semibold uppercase text-[var(--ink-primary)] hover:bg-[var(--bg-well)]"
                >
                  {copied ? <CheckIcon /> : <DocIcon />}
                  <span>{copied ? "Copied JSON" : "Copy JSON"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="btn-transition inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[var(--teal-btn-bg)] px-4 font-mono-tabular text-xs font-semibold uppercase text-[var(--teal-btn-ink)] hover:bg-[var(--teal-btn-hover)]"
                >
                  <DocIcon />
                  <span>Print / Save PDF</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
