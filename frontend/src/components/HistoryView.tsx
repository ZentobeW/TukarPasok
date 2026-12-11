"use client";

import { ArrowRightIcon, ClockCounterClockwiseIcon, TrendUpIcon } from "@phosphor-icons/react";
import { PageHeader } from "@/components/AppHeader";
import { useC } from "@/components/console-context";
import { formatPct, useLang } from "@/lib/i18n";
import type { RunStatus } from "@/lib/procurementEngine";

export function HistoryView() {
  const c = useC();
  const { t, locale } = useLang();
  const pct = (v: number | null) => (v === null ? "–" : formatPct(v, locale));
  const statusText = (s: string) => (s in t.status ? t.status[s as RunStatus] : s);

  return (
    <section aria-labelledby="history-title">
      <PageHeader>
        <h1 id="history-title" className="text-[20px] sm:text-[24px] lg:text-[28px]">
          {t.history.title}
        </h1>
      </PageHeader>

      {c.runHistory.length === 0 ? (
        <div className="card flex flex-col items-center gap-4 px-6 py-20 text-center">
          <span aria-hidden="true" className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-2 text-muted">
            <ClockCounterClockwiseIcon size={24} />
          </span>
          <p className="text-[15px] font-medium">{t.ui.noHistory}</p>
          <button type="button" className="btn btn-tertiary min-h-[44px]" onClick={() => c.setDockView("workspace")}>
            {t.ui.openWorkspace}
            <ArrowRightIcon size={15} />
          </button>
        </div>
      ) : (
        <>
          {/* Mobile stacked run cards (<768px): tappable without horizontal scroll. */}
          <ul className="flex flex-col gap-2.5 md:hidden">
            {c.runHistory.map((r) => {
              const pillCls =
                r.status === "DISPATCHED"
                  ? "pill pill-accent"
                  : r.status === "NO_DOMESTIC_SUBSTITUTE" || r.status === "INFEASIBLE"
                    ? "pill pill-warn"
                    : "pill";
              return (
                <li key={r.runCode} className="card flex flex-col gap-2.5 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className={pillCls}>{statusText(r.status)}</span>
                    <span className="num text-[11.5px] text-muted">
                      {r.createdAt ? new Date(r.createdAt).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }) : "–"}
                    </span>
                  </div>
                  <div>
                    <p className="text-[14px] font-semibold">{r.productName}</p>
                    <p className="code mt-0.5 text-muted">
                      {r.runCode}
                      {r.rfqCode ? ` · ${r.rfqCode}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-3 border-t border-border pt-2.5">
                    <div className="flex flex-col gap-0.5">
                      <span className="num inline-flex items-center gap-1.5 text-[13.5px]">
                        <span className="text-muted">{pct(r.shockedMarginPct)}</span>
                        {r.proposedMarginPct !== null ? (
                          <>
                            <TrendUpIcon size={14} className="text-accent-ink" />
                            <span className="font-semibold text-accent-ink">{pct(r.proposedMarginPct)}</span>
                          </>
                        ) : null}
                      </span>
                      <span className="text-[12px] text-muted">
                        {r.submittedBy}
                        {r.approvedBy ? ` -> ${r.approvedBy}` : ""}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-tertiary btn-sm min-h-[40px] shrink-0 px-3.5"
                      onClick={() => c.handleOpenHistoryRun(r.runCode)}
                      disabled={c.loadingRunCode === r.runCode}
                    >
                      {c.loadingRunCode === r.runCode ? t.history.opening : t.history.open}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="card hidden overflow-x-auto md:block">
            <table className="data-table in-card">
              <thead>
                <tr>
                  <th scope="col">{t.history.colWhen}</th>
                  <th scope="col">{t.history.colOrder}</th>
                  <th scope="col">{t.history.colStatus}</th>
                  <th scope="col" className="r">
                    {t.history.colMargin}
                  </th>
                  <th scope="col">{t.history.colPeople}</th>
                  <th scope="col">
                    <span className="sr-only">{t.history.open}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {c.runHistory.map((r) => (
                  <tr key={r.runCode} className="row-hover">
                    <td className="whitespace-nowrap">
                      <span className="num">{r.createdAt ? new Date(r.createdAt).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }) : "–"}</span>
                      <span className="code block text-muted">{r.runCode}</span>
                    </td>
                    <td>
                      <span className="font-medium">{r.productName}</span>
                      {r.rfqCode ? <span className="code block text-muted">{r.rfqCode}</span> : null}
                    </td>
                    <td>
                      <span className="pill">{statusText(r.status)}</span>
                    </td>
                    <td className="r">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="text-muted">{pct(r.shockedMarginPct)}</span>
                        {r.proposedMarginPct !== null ? (
                          <>
                            <TrendUpIcon size={14} className="text-accent-ink" />
                            <span className="font-semibold text-accent-ink">{pct(r.proposedMarginPct)}</span>
                          </>
                        ) : null}
                      </span>
                    </td>
                    <td className="text-[13px]">
                      {r.submittedBy}
                      <span className="block text-muted">{r.approvedBy ?? "–"}</span>
                    </td>
                    <td className="r">
                      <button type="button" className="btn btn-tertiary btn-sm" onClick={() => c.handleOpenHistoryRun(r.runCode)} disabled={c.loadingRunCode === r.runCode}>
                        {c.loadingRunCode === r.runCode ? t.history.opening : t.history.open}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
