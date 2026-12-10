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
      document.documentElement.removeAttribute("data-printing-sheet");
      onClose();
    };
    dialog.addEventListener("close", handleClose);

    const handleAfterPrint = () => {
      document.documentElement.removeAttribute("data-printing-sheet");
    };
    window.addEventListener("afterprint", handleAfterPrint);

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
      window.removeEventListener("afterprint", handleAfterPrint);
      dialog.removeEventListener("pointerdown", onPointerDown);
      dialog.removeEventListener("pointerup", onPointerUp);
    };
  }, [onClose]);

  const dispatch = run?.dispatch;

  function handlePrintPdf() {
    document.documentElement.setAttribute("data-printing-sheet", "true");
    window.requestAnimationFrame(() => {
      window.print();
    });
  }

  async function handleCopyPayload() {
    if (!dispatch || !run) return;
    const body = JSON.stringify(
      {
        request_id: dispatch.rfqCode,
        order_code: bom.bomCode,
        factory: bom.factoryName,
        status: dispatch.lifecycleStage,
        approved_by: dispatch.approvedBy,
        approved_at: dispatch.approvedAt,
        fx_rate_idr: run.signal.fxRateIdr,
        projected_margin_pct: run.plan.proposedMarginPct,
        mills: dispatch.vendorPayloads,
        mill_reply: dispatch.vendorReplySummary,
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

  const printableBody =
    run && dispatch ? (
      <div className="space-y-5 text-sm">
        <p className="text-xs font-semibold text-[var(--gold-ink)]">
          Data sintetis untuk demonstrasi. Factory, mills and prices on this sheet are fictional.
        </p>
        <div className="print-avoid-break grid grid-cols-1 gap-3 rounded-lg border border-[var(--border-rule)] bg-[var(--bg-well)] p-4 sm:grid-cols-2">
          <div>
            <p className="text-xs text-[var(--ink-secondary)]">Factory (demo data)</p>
            <p className="mt-1 font-semibold text-[var(--ink-primary)]">
              {bom.factoryName.replace(" (Synthetic)", "")}
            </p>
            <p className="text-xs text-[var(--ink-secondary)]">{bom.factoryRegion}</p>
          </div>
          <div>
            <p className="text-xs text-[var(--ink-secondary)]">Approved by</p>
            <p className="mt-1 font-semibold text-[var(--teal)]">
              {dispatch.approvedBy.replace(" (Synthetic)", "")}
            </p>
            <p className="text-xs text-[var(--ink-secondary)]">
              {dispatch.lifecycleStage === "SAMPLE_CONFIRMED"
                ? "Sample delivery confirmed"
                : dispatch.lifecycleStage === "RENEGOTIATION_ESCALATED"
                  ? "Mill reported unable to supply"
                  : "Waiting for physical sample"}{" "}
              · {dispatch.approvedAt}
            </p>
          </div>
        </div>

        <div className="print-avoid-break grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-[var(--border-rule)] p-3.5">
            <p className="text-xs text-[var(--ink-secondary)]">Original cost per item</p>
            <p className="font-mono-tabular mt-1 text-base font-semibold">
              {formatIdrPrecise(run.shock.baselineCogsPerUnitIdr)}
            </p>
            <p className="text-xs text-[var(--ink-secondary)]">
              {run.shock.baselineMarginPct.toFixed(1)}% profit margin
            </p>
          </div>
          <div className="rounded-lg border border-[var(--gold-border)] bg-[var(--gold-tint-bg)] p-3.5">
            <p className="text-xs text-[var(--gold-tint-ink)]">New import price</p>
            <p className="font-mono-tabular mt-1 text-base font-semibold text-[var(--gold-tint-ink)]">
              {formatIdrPrecise(run.shock.shockedCogsPerUnitIdr)}
            </p>
            <p className="text-xs text-[var(--gold-tint-ink)]">
              {run.shock.shockedMarginPct.toFixed(1)}% profit margin
            </p>
          </div>
          <div className="rounded-lg border border-[var(--teal)] bg-[var(--teal-tint-bg)] p-3.5">
            <p className="text-xs text-[var(--teal)]">Local mill split</p>
            <p className="font-mono-tabular mt-1 text-base font-semibold text-[var(--teal)]">
              {formatIdrPrecise(run.plan.proposedCogsPerUnitIdr)}
            </p>
            <p className="text-xs text-[var(--teal)]">
              {run.plan.proposedMarginPct.toFixed(1)}% margin (+
              {run.plan.marginRecoveredPts.toFixed(1)} pts)
            </p>
          </div>
        </div>

        <div className="print-avoid-break">
          <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
            Selected Indonesian mills
          </h2>
          <div className="mt-2 divide-y divide-[var(--border-soft)] rounded-lg border border-[var(--border-rule)]">
            {run.plan.allocations.map((line) => (
              <div
                key={line.supplierCode}
                className="flex flex-wrap items-center justify-between gap-2 p-3.5"
              >
                <div>
                  <p className="font-semibold text-[var(--ink-primary)]">
                    {line.supplierName.replace(" (Synthetic)", "")}
                  </p>
                  <p className="text-xs text-[var(--ink-secondary)]">
                    {line.region} · {line.specValue} {line.specUnit} ({line.otdRatePct}% on
                    time)
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-mono-tabular text-sm font-semibold text-[var(--ink-primary)]">
                    {line.allocatedQty.toLocaleString("id-ID")} {line.unitOfMeasure} at{" "}
                    {formatIdr(line.unitPriceIdr)}
                  </p>
                  <p className="text-xs text-[var(--ink-secondary)]">
                    Sample in {line.sampleLeadDays}d · Full order in {line.leadDays}d
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {dispatch.vendorReplySummary ? (
          <div className="print-avoid-break rounded-lg border border-[var(--teal)] bg-[var(--teal-tint-bg)] p-3.5 text-xs text-[var(--teal)]">
            <p className="font-semibold">Supplier reply received</p>
            <p className="mt-1 text-[var(--ink-primary)]">{dispatch.vendorReplySummary}</p>
          </div>
        ) : null}

        <div className="print-avoid-break rounded-lg border border-[var(--border-rule)] bg-[var(--bg-well)] p-3.5 text-xs leading-relaxed text-[var(--ink-secondary)]">
          <strong className="text-[var(--ink-primary)]">Quality check first:</strong> This only
          requests a formal quote and physical swatch sample. No bulk purchase order is placed
          until your quality team checks the returned sample ({run.shock.targetSpecValue}{" "}
          {run.shock.specUnit}).
        </div>
      </div>
    ) : null;

  return (
    <>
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
                <p className="text-xs font-semibold text-[var(--teal)]">
                  TukarPasok · Sample Request {dispatch.rfqCode}
                </p>
                <h1
                  id="sample-rfq-dialog-title"
                  className="mt-1 text-xl font-semibold text-[var(--ink-primary)]"
                >
                  Sample Request &amp; Cost Summary
                </h1>
                <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                  {bom.productName} ({bom.batchUnits.toLocaleString("id-ID")} {bom.unitLabel})
                </p>
              </div>
              <form method="dialog" className="print-hide-always">
                <button
                  type="submit"
                  autoFocus
                  className="btn-transition min-h-[44px] rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-well)]"
                >
                  Close
                </button>
              </form>
            </div>

            <div className="space-y-5 overflow-y-auto px-6 py-5">
              {printableBody}

              <div className="print-hide-always flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-rule)] pt-4">
                <span className="text-xs text-[var(--ink-secondary)]">
                  Opens print preview so you can save as PDF
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleCopyPayload}
                    className="btn-transition inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-well)]"
                  >
                    {copied ? <CheckIcon /> : <DocIcon />}
                    <span>{copied ? "Copied summary" : "Copy details"}</span>
                  </button>
                  {dispatch.pdfUrl ? (
                    <a
                      href={dispatch.pdfUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-transition inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[var(--teal)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--teal)] hover:bg-[var(--bg-well)]"
                    >
                      <DocIcon />
                      <span>Download A4 PDF</span>
                    </a>
                  ) : null}
                  <button
                    type="button"
                    onClick={handlePrintPdf}
                    className="btn-transition inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[var(--teal-btn-bg)] px-4 text-sm font-semibold text-[var(--teal-btn-ink)] hover:bg-[var(--teal-btn-hover)]"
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

      {/* Normal-flow A4 print document outside Chrome's Top Layer so Print / Save as PDF never renders blank */}
      {open && run && dispatch ? (
        <article className="print-only-sheet" aria-hidden="true">
          <div className="border-b border-[var(--border-rule)] pb-4">
            <p className="text-xs font-semibold text-[var(--teal)]">
              TukarPasok · Sample Request {dispatch.rfqCode}
            </p>
            <h1 className="mt-1 text-2xl font-semibold text-[var(--ink-primary)]">
              Sample Request &amp; Cost Summary
            </h1>
            <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
              {bom.productName} ({bom.batchUnits.toLocaleString("id-ID")} {bom.unitLabel}) · Order{" "}
              {bom.bomCode}
            </p>
          </div>
          <div className="pt-5">{printableBody}</div>
        </article>
      ) : null}
    </>
  );
}
