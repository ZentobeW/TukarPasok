"use client";

import { useC } from "@/components/console-context";
import { IconTrendUp } from "@/components/icons";
import { formatPct, useLang } from "@/lib/i18n";
import type { RunStatus } from "@/lib/procurementEngine";

export function HistoryView() {
  const c = useC();
  const { t, locale } = useLang();
  const pct = (v: number | null) => (v === null ? "–" : formatPct(v, locale));
  const statusText = (s: string) => (s in t.status ? t.status[s as RunStatus] : s);

  return (
    <section aria-labelledby="history-title" className="flex flex-col gap-4">
      <div>
        <h1 id="history-title" className="text-[26px]">
          {t.history.title}
        </h1>
      </div>

      <div className="panel overflow-x-auto">
        {c.runHistory.length === 0 ? (
          <p className="max-w-[60ch] px-4 py-8 text-muted">{t.history.empty}</p>
        ) : (
          <table className="data-table">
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
                <tr key={r.runCode}>
                  <td className="whitespace-nowrap">
                    <span className="num text-[12.5px]">
                      {r.createdAt ? new Date(r.createdAt).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }) : "–"}
                    </span>
                    <span className="num block text-[12px] text-muted">{r.runCode}</span>
                  </td>
                  <td>
                    <span className="font-semibold">{r.productName}</span>
                    {r.rfqCode ? <span className="num block text-[12px] text-muted">{r.rfqCode}</span> : null}
                  </td>
                  <td className="text-[13px]">{statusText(r.status)}</td>
                  <td className="r">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="text-error">{pct(r.shockedMarginPct)}</span>
                      {r.proposedMarginPct !== null ? (
                        <>
                          <IconTrendUp size={14} className="text-success" />
                          <span className="text-success">{pct(r.proposedMarginPct)}</span>
                        </>
                      ) : null}
                    </span>
                  </td>
                  <td className="text-[13px]">
                    {r.submittedBy}
                    <span className="block text-muted">{r.approvedBy ?? "–"}</span>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-tertiary btn-sm"
                      onClick={() => c.handleOpenHistoryRun(r.runCode)}
                      disabled={c.loadingRunCode === r.runCode}
                    >
                      {c.loadingRunCode === r.runCode ? t.history.opening : t.history.open}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
