"use client";

import { useEffect, useRef } from "react";
import { useC } from "@/components/console-context";
import { IconClose, IconFile } from "@/components/icons";
import { formatPct, useLang } from "@/lib/i18n";
import { formatIdr } from "@/lib/procurementEngine";

function SheetBody() {
  const c = useC();
  const { t, locale } = useLang();
  const run = c.activeRun;
  const d = run?.dispatch;
  if (!run || !d) return null;
  const bom = c.selectedBom;
  const stage =
    d.lifecycleStage === "SAMPLE_CONFIRMED" ? t.gate.sampleConfirmed : d.lifecycleStage === "RENEGOTIATION_ESCALATED" ? t.gate.renegotiation : t.gate.sampleRequested;

  return (
    <div className="flex flex-col gap-5 text-[13.5px]">
      <div className="print-avoid-break grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <p className="eyebrow">{t.sheet.factory}</p>
          <p className="mt-1 font-semibold">{bom.factoryName.replace(" (Synthetic)", "")}</p>
          <p className="text-muted">{bom.productName}</p>
          <p className="text-muted">{bom.factoryRegion}</p>
        </div>
        <div>
          <p className="eyebrow">{t.sheet.approved}</p>
          <p className="mt-1 font-semibold">{d.approvedBy.replace(" (Synthetic)", "")}</p>
          <p className="num text-muted">{d.approvedAt}</p>
        </div>
        <div>
          <p className="eyebrow">{t.sheet.stage}</p>
          <p className="mt-1 font-semibold">{stage}</p>
          <p className="num text-muted">{run.runCode}</p>
          <p className="text-[12px] text-muted">
            {t.gate.sentVia} {d.webhookTarget} ({d.webhookStatus})
          </p>
        </div>
      </div>

      <div className="print-avoid-break">
        <p className="mb-2 font-semibold">{t.sheet.mills}</p>
        <div className="overflow-x-auto rounded-[6px] border border-border">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">{t.sheet.colMill}</th>
                <th scope="col" className="r">
                  {t.sheet.colQty}
                </th>
                <th scope="col" className="r">
                  {t.sheet.colPrice}
                </th>
                <th scope="col" className="r">
                  {t.sheet.colSample}
                </th>
              </tr>
            </thead>
            <tbody>
              {d.vendorPayloads.map((v) => (
                <tr key={v.supplierCode}>
                  <td className="font-semibold">{v.supplierName.replace(" (Synthetic)", "")}</td>
                  <td className="r">
                    {v.targetBatchQty.toLocaleString(locale)} {v.unitOfMeasure}
                  </td>
                  <td className="r">{formatIdr(v.quotedUnitPriceIdr)}</td>
                  <td className="r">
                    {v.requestedSampleDays} {t.decision.days}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="print-avoid-break">
        <p className="mb-2 font-semibold">{t.sheet.costs}</p>
        <dl className="grid grid-cols-3 gap-2">
          {(
            [
              [t.sheet.before, run.shock.baselineCogsPerUnitIdr, run.shock.baselineMarginPct],
              [t.sheet.shocked, run.shock.shockedCogsPerUnitIdr, run.shock.shockedMarginPct],
              [t.sheet.proposed, run.plan.proposedCogsPerUnitIdr, run.plan.proposedMarginPct],
            ] as const
          ).map(([label, cost, margin]) => (
            <div key={label} className="rounded-[6px] border border-border px-3 py-2">
              <dt className="text-[12px] text-muted">{label}</dt>
              <dd className="num font-semibold">{formatIdr(cost)}</dd>
              <dd className="num text-[12px] text-muted">{formatPct(margin, locale)}</dd>
            </div>
          ))}
        </dl>
      </div>

      <p className="print-avoid-break rounded-[6px] border border-border bg-surface-2 px-3 py-2.5">{t.sheet.quality}</p>
      <p className="text-[12px] font-semibold text-warning-ink">{t.sheet.synthetic}</p>
    </div>
  );
}

export function RfqSheet() {
  const c = useC();
  const { t } = useLang();
  const ref = useRef<HTMLDialogElement>(null);
  const d = c.activeRun?.dispatch;
  const open = c.rfqDialogOpen && Boolean(d);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    const clear = () => document.documentElement.removeAttribute("data-printing-sheet");
    window.addEventListener("afterprint", clear);
    return () => window.removeEventListener("afterprint", clear);
  }, []);

  const print = () => {
    document.documentElement.setAttribute("data-printing-sheet", "true");
    window.print();
  };

  return (
    <>
      <dialog
        ref={ref}
        className="sheet-dialog"
        aria-labelledby="sheet-title"
        onClose={() => c.setRfqDialogOpen(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        {open && d ? (
          <div className="flex max-h-[calc(100dvh-34px)] flex-col">
            <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
              <div>
                <h2 id="sheet-title" className="text-[18px]">
                  {t.sheet.title}
                </h2>
                <p className="num text-[12.5px] text-muted">{d.rfqCode}</p>
              </div>
              <form method="dialog">
                <button type="submit" className="btn btn-ghost btn-sm !px-1.5" aria-label={t.sheet.close}>
                  <IconClose size={18} />
                </button>
              </form>
            </div>
            <div className="overflow-y-auto px-5 py-5">
              <SheetBody />
            </div>
            <div className="flex flex-wrap justify-end gap-2 border-t border-border px-5 py-3">
              {d.pdfUrl ? (
                <a className="btn btn-tertiary btn-sm" href={d.pdfUrl} target="_blank" rel="noreferrer">
                  {t.gate.pdf}
                </a>
              ) : null}
              <button type="button" className="btn btn-secondary btn-sm" onClick={print}>
                <IconFile size={16} />
                {t.sheet.print}
              </button>
            </div>
          </div>
        ) : null}
      </dialog>

      {d ? (
        <div className="print-sheet" aria-hidden="true">
          <h1 className="mb-1 text-[22px]">
            {t.sheet.title} {d.rfqCode}
          </h1>
          <div className="mt-4">
            <SheetBody />
          </div>
        </div>
      ) : null}
    </>
  );
}
