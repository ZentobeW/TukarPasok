"use client";

import { useEffect, useId, useRef } from "react";
import { FactoryIcon, PlusIcon, SealCheckIcon, XIcon } from "@phosphor-icons/react";
import { PageHeader } from "@/components/AppHeader";
import { useC } from "@/components/console-context";
import type { CreateSupplierPayload } from "@/lib/apiClient";
import { fmt, formatPct, useLang } from "@/lib/i18n";
import { formatIdr } from "@/lib/procurementEngine";

const CATEGORIES: CreateSupplierPayload["material_category"][] = ["COMBED_COTTON_30S", "EVA_FOAM_SHEET", "SPECIALTY_EVOH_RESIN"];

function AddMillDialog() {
  const c = useC();
  const { t } = useLang();
  const f = t.mills.form;
  const uid = useId();
  const id = (k: string) => `${uid}-${k}`;
  const ref = useRef<HTMLDialogElement>(null);
  const setField = <K extends keyof typeof c.newMill>(key: K, value: (typeof c.newMill)[K]) => c.setNewMill((prev) => ({ ...prev, [key]: value }));

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (c.showAddMillForm && !dialog.open) dialog.showModal();
    if (!c.showAddMillForm && dialog.open) dialog.close();
  }, [c.showAddMillForm]);

  return (
    <dialog
      ref={ref}
      className="modal !w-[min(560px,calc(100vw-32px))]"
      aria-labelledby={id("title")}
      onClose={() => c.setShowAddMillForm(false)}
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      <form onSubmit={c.handleCreateMillSubmit} className="flex flex-col">
        <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-5">
          <h2 id={id("title")} className="text-[17px]">
            {f.title}
          </h2>
          <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={() => c.setShowAddMillForm(false)} aria-label={t.sheet.close}>
            <XIcon size={16} />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor={id("name")} className="label">
              {f.name}
            </label>
            <input id={id("name")} className="field" value={c.newMill.name} onChange={(e) => setField("name", e.target.value)} autoComplete="off" />
          </div>
          <div>
            <label htmlFor={id("region")} className="label">
              {f.region}
            </label>
            <input id={id("region")} className="field" value={c.newMill.region} onChange={(e) => setField("region", e.target.value)} autoComplete="off" />
          </div>
          <div>
            <label htmlFor={id("cat")} className="label">
              {f.category}
            </label>
            <select id={id("cat")} className="field" value={c.newMill.category} onChange={(e) => setField("category", e.target.value as CreateSupplierPayload["material_category"])}>
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {t.mills.cats[cat]}
                </option>
              ))}
            </select>
          </div>
          {(
            [
              ["priceIdr", f.price],
              ["moqQty", f.moq],
              ["maxCapacityQty", f.capacity],
              ["leadDays", f.lead],
              ["specValue", f.spec],
            ] as const
          ).map(([key, label]) => (
            <div key={key}>
              <label htmlFor={id(key)} className="label">
                {label}
              </label>
              <input id={id(key)} className="field num" inputMode="numeric" value={c.newMill[key]} onChange={(e) => setField(key, e.target.value)} />
            </div>
          ))}
          <label htmlFor={id("tkdn")} className="flex items-center gap-2 self-end pb-2 text-[13.5px]">
            <input id={id("tkdn")} type="checkbox" className="h-4 w-4" checked={c.newMill.hasTkdnCert} onChange={(e) => setField("hasTkdnCert", e.target.checked)} />
            {f.tkdn}
          </label>
        </div>

        {c.addMillError ? (
          <p role="alert" className="mx-5 mb-2 text-[13px] font-medium text-danger">
            {c.addMillError}
          </p>
        ) : null}

        <div className="flex justify-end gap-2 border-t border-border px-5 py-3">
          <button type="button" className="btn btn-ghost" onClick={() => c.setShowAddMillForm(false)}>
            {t.gate.cancel}
          </button>
          <button type="submit" className="btn btn-secondary" disabled={c.isSavingMill}>
            {c.isSavingMill ? <progress className="spinner" aria-label={t.common.busy} /> : null}
            {c.isSavingMill ? f.saving : f.save}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function MillsView() {
  const c = useC();
  const { t, locale } = useLang();
  const countFor = (cat: string) => c.suppliers.filter((s) => s.materialCategory === cat).length;

  return (
    <section aria-labelledby="mills-title">
      <PageHeader meta={<span className="num">{fmt(t.ui.millsShort, { n: c.suppliers.length })}</span>}>
        <h1 id="mills-title" className="text-[20px] sm:text-[24px] lg:text-[28px]">
          {t.mills.title}
        </h1>
      </PageHeader>

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="seg max-w-full overflow-x-auto" role="group" aria-label={t.mills.filterLabel}>
          <button type="button" aria-pressed={c.supplierFilter === "ALL"} onClick={() => c.setSupplierFilter("ALL")}>
            {t.mills.all} <span className="num text-muted">{c.suppliers.length}</span>
          </button>
          {CATEGORIES.map((cat) => (
            <button key={cat} type="button" aria-pressed={c.supplierFilter === cat} onClick={() => c.setSupplierFilter(cat)}>
              {t.mills.cats[cat]} <span className="num text-muted">{countFor(cat)}</span>
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-secondary min-h-[44px] w-full sm:min-h-0 sm:w-auto" onClick={() => c.setShowAddMillForm(true)}>
          <PlusIcon size={16} weight="bold" />
          {t.mills.add}
        </button>
      </div>

      {c.displayedSuppliers.length === 0 ? (
        <div className="card flex flex-col items-center gap-3 px-6 py-16 text-center text-muted">
          <FactoryIcon size={28} />
          <p>{t.mills.none}</p>
        </div>
      ) : (
        <>
          {/* Mobile ledger cards (<768px): zero horizontal table overflow. */}
          <ul className="flex flex-col gap-2.5 md:hidden">
            {c.displayedSuppliers.map((s) => {
              const inPlan = c.activeAllocatedCodes.has(s.supplierCode);
              return (
                <li key={s.supplierCode} className="card flex flex-col gap-2.5 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="flex flex-wrap items-center gap-1.5 text-[14px] font-semibold">
                        <span>{s.supplierName.replace(" (Synthetic)", "")}</span>
                        {s.hasTkdnCert ? (
                          <span className="text-muted" aria-label={t.decision.tkdn}>
                            <SealCheckIcon size={15} weight="fill" />
                          </span>
                        ) : null}
                      </span>
                      <span className="mt-0.5 block text-[12px] text-muted">
                        {s.region} · {s.materialLabel} ({s.specValue} {s.specUnit})
                      </span>
                    </div>
                    {inPlan ? <span className="pill pill-accent !h-5 shrink-0 !px-2 !text-[11px]">{t.mills.inPlan}</span> : null}
                  </div>
                  <div className="grid grid-cols-3 gap-2 border-t border-border pt-2.5">
                    <div>
                      <span className="block text-[11px] text-muted">{t.mills.colPrice}</span>
                      <span className="num text-[13px] font-semibold">{formatIdr(s.unitPriceIdr)}</span>
                    </div>
                    <div>
                      <span className="block text-[11px] text-muted">{t.mills.colOrder}</span>
                      <span className="num text-[13px] font-semibold">
                        {s.moqQty.toLocaleString(locale)}–{s.maxCapacityQty.toLocaleString(locale)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[11px] text-muted">
                        {t.mills.colLead} · {t.mills.colOtd}
                      </span>
                      <span className="num text-[13px] font-semibold">
                        {s.leadDays}d · {formatPct(s.otdRatePct, locale)}
                      </span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="card hidden overflow-x-auto md:block">
            <table className="data-table in-card">
              <thead>
                <tr>
                  <th scope="col">{t.mills.colMill}</th>
                  <th scope="col">{t.mills.colMaterial}</th>
                  <th scope="col" className="r">
                    {t.mills.colPrice}
                  </th>
                  <th scope="col" className="r">
                    {t.mills.colOrder}
                  </th>
                  <th scope="col" className="r">
                    {t.mills.colLead}
                  </th>
                  <th scope="col" className="r">
                    {t.mills.colSample}
                  </th>
                  <th scope="col" className="r">
                    {t.mills.colOtd}
                  </th>
                  <th scope="col" className="r">
                    {t.mills.colDefect}
                  </th>
                </tr>
              </thead>
              <tbody>
                {c.displayedSuppliers.map((s) => {
                  const inPlan = c.activeAllocatedCodes.has(s.supplierCode);
                  return (
                    <tr key={s.supplierCode} className="row-hover">
                      <td className="min-w-[220px]">
                        <span className="flex flex-wrap items-center gap-1.5 font-medium">
                          {s.supplierName.replace(" (Synthetic)", "")}
                          {s.hasTkdnCert ? (
                            <span className="text-muted" data-tip={t.decision.tkdn} tabIndex={0} aria-label={t.decision.tkdn}>
                              <SealCheckIcon size={15} weight="fill" />
                            </span>
                          ) : null}
                          {inPlan ? <span className="pill pill-accent !h-5 !px-2 !text-[11.5px]">{t.mills.inPlan}</span> : null}
                        </span>
                        <span className="block text-[12.5px] text-muted">{s.region}</span>
                      </td>
                      <td className="min-w-[160px]">
                        {s.materialLabel}
                        <span className="num block text-[12.5px] text-muted">
                          {s.specValue} {s.specUnit}
                        </span>
                      </td>
                      <td className="r">{formatIdr(s.unitPriceIdr)}</td>
                      <td className="r">
                        {s.moqQty.toLocaleString(locale)}–{s.maxCapacityQty.toLocaleString(locale)} <span className="text-muted">{s.unitOfMeasure}</span>
                      </td>
                      <td className="r">
                        {s.leadDays} <span className="text-muted">{t.decision.days}</span>
                      </td>
                      <td className="r">
                        {s.sampleLeadDays} <span className="text-muted">{t.decision.days}</span>
                      </td>
                      <td className="r">{formatPct(s.otdRatePct, locale)}</td>
                      <td className="r">{formatPct(s.defectRatePct, locale)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      <AddMillDialog />
    </section>
  );
}
