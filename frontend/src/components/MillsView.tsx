"use client";

import { useId } from "react";
import { useC } from "@/components/console-context";
import { IconBadge, IconClose, IconPlus } from "@/components/icons";
import type { CreateSupplierPayload } from "@/lib/apiClient";
import { formatPct, useLang } from "@/lib/i18n";
import { formatIdr } from "@/lib/procurementEngine";

const CATEGORIES: CreateSupplierPayload["material_category"][] = ["COMBED_COTTON_30S", "EVA_FOAM_SHEET", "SPECIALTY_EVOH_RESIN"];

export function MillsView() {
  const c = useC();
  const { t, locale } = useLang();
  const f = t.mills.form;
  const uid = useId();
  const id = (k: string) => `${uid}-${k}`;
  const countFor = (cat: string) => c.suppliers.filter((s) => s.materialCategory === cat).length;

  const setField = <K extends keyof typeof c.newMill>(key: K, value: (typeof c.newMill)[K]) =>
    c.setNewMill((prev) => ({ ...prev, [key]: value }));

  return (
    <section aria-labelledby="mills-title" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 id="mills-title" className="text-[26px]">
            {t.mills.title}
          </h1>
        </div>
        <button type="button" className="btn btn-secondary" aria-expanded={c.showAddMillForm} onClick={() => c.setShowAddMillForm(!c.showAddMillForm)}>
          {c.showAddMillForm ? <IconClose size={18} /> : <IconPlus size={18} />}
          <span>{c.showAddMillForm ? t.gate.cancel : t.mills.add}</span>
        </button>
      </div>

      <p className="-mt-2 text-[13px] text-warning-ink">{t.mills.synthetic}</p>

      {c.showAddMillForm ? (
        <form onSubmit={c.handleCreateMillSubmit} className="panel enter flex flex-col gap-4 p-4" aria-labelledby={id("form-title")}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id={id("form-title")} className="text-[16px]">
              {f.title}
            </h2>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="lg:col-span-2">
              <label htmlFor={id("name")} className="label">
                {f.name}
              </label>
              <input id={id("name")} className="field" value={c.newMill.name} onChange={(e) => setField("name", e.target.value)} />
            </div>
            <div className="lg:col-span-2">
              <label htmlFor={id("region")} className="label">
                {f.region}
              </label>
              <input id={id("region")} className="field" value={c.newMill.region} onChange={(e) => setField("region", e.target.value)} />
            </div>
            <div>
              <label htmlFor={id("cat")} className="label">
                {f.category}
              </label>
              <select
                id={id("cat")}
                className="field"
                value={c.newMill.category}
                onChange={(e) => setField("category", e.target.value as CreateSupplierPayload["material_category"])}
              >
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
            <label htmlFor={id("tkdn")} className="flex items-center gap-2 self-end pb-2.5 text-[13.5px]">
              <input id={id("tkdn")} type="checkbox" className="h-4 w-4" checked={c.newMill.hasTkdnCert} onChange={(e) => setField("hasTkdnCert", e.target.checked)} />
              {f.tkdn}
            </label>
          </div>
          {c.addMillError ? (
            <p role="alert" className="text-[13px] font-semibold text-error">
              {c.addMillError}
            </p>
          ) : null}
          <div>
            <button type="submit" className="btn btn-secondary" disabled={c.isSavingMill}>
              {c.isSavingMill ? <progress className="spinner" aria-label={t.common.busy} /> : null}
              {c.isSavingMill ? f.saving : f.save}
            </button>
          </div>
        </form>
      ) : null}

      <div className="seg self-start" role="group" aria-label={t.mills.filterLabel}>
        <button type="button" aria-pressed={c.supplierFilter === "ALL"} onClick={() => c.setSupplierFilter("ALL")}>
          {t.mills.all} <span className="num ml-1 opacity-80">{c.suppliers.length}</span>
        </button>
        {CATEGORIES.map((cat) => (
          <button key={cat} type="button" aria-pressed={c.supplierFilter === cat} onClick={() => c.setSupplierFilter(cat)}>
            {t.mills.cats[cat]} <span className="num ml-1 opacity-80">{countFor(cat)}</span>
          </button>
        ))}
      </div>

      <div className="panel overflow-x-auto">
        {c.displayedSuppliers.length === 0 ? (
          <p className="px-4 py-8 text-muted">{t.mills.none}</p>
        ) : (
          <table className="data-table">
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
                  <tr key={s.supplierCode} className={inPlan ? "bg-accent-bg" : undefined}>
                    <td className="min-w-[200px]">
                      <span className="flex items-center gap-1.5 font-semibold">
                        {s.supplierName.replace(" (Synthetic)", "")}
                        {s.hasTkdnCert ? (
                          <span className="text-success" title={t.decision.tkdn}>
                            <IconBadge size={16} />
                            <span className="sr-only">{t.decision.tkdn}</span>
                          </span>
                        ) : null}
                      </span>
                      <span className="block text-[12px] text-muted">{s.region}</span>
                      {inPlan ? <span className="mt-1 inline-block text-[12px] font-semibold text-accent-ink">{t.mills.inPlan}</span> : null}
                    </td>
                    <td>
                      {s.materialLabel}
                      <span className="num block text-[12px] text-muted">
                        {s.specValue} {s.specUnit}
                      </span>
                    </td>
                    <td className="r">{formatIdr(s.unitPriceIdr)}</td>
                    <td className="r">
                      {s.moqQty.toLocaleString(locale)}–{s.maxCapacityQty.toLocaleString(locale)} {s.unitOfMeasure}
                    </td>
                    <td className="r">
                      {s.leadDays} {t.decision.days}
                    </td>
                    <td className="r">
                      {s.sampleLeadDays} {t.decision.days}
                    </td>
                    <td className="r">{formatPct(s.otdRatePct, locale)}</td>
                    <td className="r">{formatPct(s.defectRatePct, locale)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
