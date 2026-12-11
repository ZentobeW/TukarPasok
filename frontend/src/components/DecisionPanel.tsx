"use client";

import { useC } from "@/components/console-context";
import { ApprovalGate } from "@/components/ApprovalGate";
import { IconAlert, IconCheck, IconLock, IconShield } from "@/components/icons";
import { Rolling } from "@/components/Rolling";
import { fmt, formatPct, useLang } from "@/lib/i18n";
import { formatIdr, type RunStatus } from "@/lib/procurementEngine";

function StatusBadge({ status }: { status: RunStatus }) {
  const { t } = useLang();
  const bad = status === "INFEASIBLE" || status === "NO_DOMESTIC_SUBSTITUTE";
  const tone = status === "DISPATCHED" ? "text-success" : status === "WAITING_APPROVAL" ? "text-accent-ink" : bad ? "text-error" : "text-muted";
  const icon =
    status === "DISPATCHED" ? <IconCheck size={16} /> : status === "WAITING_APPROVAL" ? <IconLock size={16} /> : bad ? <IconAlert size={16} /> : <progress className="spinner" aria-hidden="true" />;
  return (
    <span className={`status ${tone}`}>
      {icon}
      {t.status[status]}
    </span>
  );
}

function Metric({ label, to, tone = "neutral", note, index }: { label: string; to: string; tone?: "neutral" | "bad" | "good"; note?: string; index: number }) {
  const color = tone === "bad" ? "text-error" : tone === "good" ? "text-success" : "text-fg";
  return (
    <div className="enter flex flex-col gap-0.5 bg-surface px-4 py-3 shadow-[0_0_0_1px_var(--border)]" style={{ "--i": index } as React.CSSProperties}>
      <span className="text-[12.5px] text-muted">{label}</span>
      <Rolling text={to} className={`num text-[22px] font-semibold ${color}`} />
      {note ? <span className="num text-[12px] text-muted">{note}</span> : null}
    </div>
  );
}

export function DecisionPanel() {
  const c = useC();
  const { t, locale } = useLang();
  const run = c.activeRun;
  const pct = (v: number) => formatPct(v, locale);

  const headline = !run
    ? t.decision.title
    : run.plan.strategy === "NO_DOMESTIC_SUBSTITUTE"
      ? t.decision.headNoLocal
      : !run.plan.feasible && run.status !== "ANALYZING" && run.status !== "REPLANNING"
        ? t.decision.headInfeasible
        : run.plan.feasible
          ? fmt(run.plan.allocations.length === 1 ? t.decision.headPlanOne : t.decision.headPlan, {
              from: pct(run.shock.shockedMarginPct),
              to: pct(run.plan.proposedMarginPct),
              n: run.plan.allocations.length,
            })
          : fmt(t.decision.headShock, { to: pct(run.shock.shockedMarginPct) });

  const live = run?.engineLabel?.includes("(live)");

  return (
    <section aria-labelledby="decision-title" className="panel min-w-0">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-4 py-3">
        <h2 id="decision-title" className="text-[17px]">
          {headline}
        </h2>
        {run ? (
          <div className="ml-auto flex items-center gap-3">
            <StatusBadge status={run.status} />
            <span className="num text-[12px] text-muted">{run.runCode}</span>
          </div>
        ) : null}
      </div>

      {c.activePhaseText ? (
        <div className="flex items-center gap-2.5 border-b border-border bg-surface-2 px-4 py-2 text-[13px]" aria-hidden="true">
          <progress className="spinner text-accent-ink" />
          <span className="truncate">{c.activePhaseText}</span>
        </div>
      ) : null}

      {!run ? (
        <p className="px-4 py-12 text-muted">{t.decision.emptyBody}</p>
      ) : (
        <div className="flex flex-col gap-5 p-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
            <span className="num font-semibold">
              +{run.signal.supplierPriceHikePct}% <span className="font-sans font-normal text-muted">{t.decision.priceUp}</span>
            </span>
            {run.signal.importDelayDays > 0 ? (
              <span className="text-muted">· {fmt(t.decision.late, { n: run.signal.importDelayDays })}</span>
            ) : null}
            <span className="num text-muted">· {formatIdr(run.signal.fxRateIdr)}/USD</span>
            {run.engineLabel ? (
              <span
                className={`ml-auto rounded-[6px] px-2 py-0.5 text-[12px] font-semibold ${live ? "bg-success-bg text-success" : "bg-warning-bg text-warning-ink"}`}
                title={`${t.decision.readBy}: ${run.engineLabel}`}
              >
                {live ? t.decision.engineAi : t.decision.engineNoAi}
              </span>
            ) : null}
          </div>

          {run.signal.promptInjectionDetected ? (
            <p role="alert" className="callout callout-error items-center">
              <IconShield className="shrink-0" />
              {t.decision.injectionShort}
            </p>
          ) : null}

          <div className="grid overflow-hidden rounded-[6px] border border-border [grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr))]">
            <Metric
              index={0}
              label={t.decision.margin}
              to={pct(run.shock.shockedMarginPct)}
              tone={run.shock.breachesFloor ? "bad" : "neutral"}
              note={`${pct(run.shock.baselineMarginPct)} → · ${t.decision.floor} ${pct(c.effectiveMarginFloor)}`}
            />
            <Metric index={1} label={t.decision.unitCost} to={formatIdr(run.shock.shockedCogsPerUnitIdr)} note={`${formatIdr(run.shock.baselineCogsPerUnitIdr)} →`} />
            <Metric
              index={2}
              label={t.decision.batchExtra}
              to={`${c.projectedBatchVarianceIdr >= 0 ? "+" : "−"}${formatIdr(Math.abs(c.projectedBatchVarianceIdr))}`}
              tone={c.projectedBatchVarianceIdr > 0 ? "bad" : "neutral"}
            />
            {run.plan.feasible ? (
              <Metric
                index={3}
                label={t.decision.afterPlan}
                to={pct(run.plan.proposedMarginPct)}
                tone="good"
                note={`+${run.plan.marginRecoveredPts.toLocaleString(locale, { maximumFractionDigits: 1, minimumFractionDigits: 1 })} ${t.decision.recovered}`}
              />
            ) : null}
          </div>

          {run.shock.fxSensitivityBand.length > 0 ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="text-[12.5px] text-muted">{t.decision.fxBand}</span>
              <ul className="flex divide-x divide-border overflow-hidden rounded-[6px] border border-border text-[13px]">
                {run.shock.fxSensitivityBand.map((pt) => (
                  <li key={pt.label} className={`px-3 py-1.5 ${pt.breachesFloor ? "bg-error-bg" : ""}`} title={pt.label}>
                    <span className="num text-muted">{Math.round(pt.fxRateIdr).toLocaleString(locale)}</span>{" "}
                    <span className={`num font-semibold ${pt.breachesFloor ? "text-error" : ""}`}>{pct(pt.importMarginPct)}</span>
                    {pt.breachesFloor ? (
                      <>
                        <IconAlert size={14} className="ml-1 inline align-[-2px] text-error" />
                        <span className="sr-only">{t.decision.belowFloor}</span>
                      </>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {run.shock.nominatedExcludedItems.length > 0 ? (
            <p className="text-[13px]">
              <span className="text-muted">{t.decision.keptShort}</span> {run.shock.nominatedExcludedItems.map((i) => i.materialName).join(", ")}
            </p>
          ) : null}

          {renderPlan()}

          {run.status === "WAITING_APPROVAL" || run.status === "DISPATCHED" ? <ApprovalGate /> : null}
        </div>
      )}
    </section>
  );

  function renderPlan() {
    if (!run) return null;
    const { plan } = run;

    if (plan.strategy === "NO_DOMESTIC_SUBSTITUTE") {
      return <p className="callout callout-warning text-fg">{t.decision.noLocalBody}</p>;
    }

    if (!plan.feasible) {
      return (
        <div className="flex flex-col gap-3">
          {run.errorMessage ? <p className="text-[13.5px] text-error">{run.errorMessage}</p> : null}
          {plan.smallestRelaxation ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] bg-surface-2 px-3 py-3">
              <p className="text-[13.5px]">
                <span className="text-muted">{t.decision.closest}:</span> <span className="num">{plan.smallestRelaxation.currentLabel}</span>{" "}
                <span aria-hidden="true">→</span> <span className="num font-semibold">{plan.smallestRelaxation.suggestedLabel}</span>
              </p>
              <button type="button" className="btn btn-tertiary btn-sm" onClick={() => c.handleApplySmallestRelaxation(plan.smallestRelaxation!)}>
                {fmt(t.decision.applyChange, { label: plan.smallestRelaxation.suggestedLabel })}
              </button>
            </div>
          ) : null}
          {plan.conflictNotes.length > 0 ? (
            <details className="text-[13px]">
              <summary className="cursor-pointer font-semibold">{t.decision.whyNot}</summary>
              <ul className="mt-2 list-disc pl-5 text-muted">
                {plan.conflictNotes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      );
    }

    return (
      <div className="flex flex-col gap-2">
        <div className="overflow-x-auto rounded-[6px] border border-border">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">{t.decision.colMill}</th>
                <th scope="col" className="r">
                  {t.decision.colQty}
                </th>
                <th scope="col" className="r">
                  {t.decision.colPrice}
                </th>
                <th scope="col" className="r">
                  {t.decision.colSubtotal}
                </th>
                <th scope="col" className="r">
                  {t.decision.colLead}
                </th>
              </tr>
            </thead>
            <tbody>
              {plan.allocations.map((a, i) => (
                <tr key={a.supplierCode} className="enter" style={{ "--i": i + 4 } as React.CSSProperties}>
                  <td className="min-w-[150px]">
                    <span className="font-semibold">{a.supplierName.replace(" (Synthetic)", "")}</span>
                    <span className="block text-[12px] text-muted">
                      {a.region}
                      {a.hasTkdnCert ? " · TKDN" : ""} · {t.decision.colSpec} {a.specDeltaPct >= 0 ? "+" : ""}
                      {formatPct(a.specDeltaPct, locale)}
                    </span>
                  </td>
                  <td className="r">
                    {a.allocatedQty.toLocaleString(locale)} {a.unitOfMeasure}
                  </td>
                  <td className="r">{formatIdr(a.unitPriceIdr)}</td>
                  <td className="r">{formatIdr(a.subtotalIdr)}</td>
                  <td className="r">
                    {a.leadDays} {t.decision.days}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>{t.decision.total}</td>
                <td className="r">
                  {plan.totalAllocatedQty.toLocaleString(locale)} {run.shock.unitOfMeasure}
                </td>
                <td className="r">{formatIdr(plan.blendedUnitPriceIdr)}</td>
                <td className="r">{formatIdr(plan.totalMaterialCostIdr)}</td>
                <td className="r">
                  {plan.maxDeliveryDays} {t.decision.days}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {run.activeConstraints.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5" aria-label={t.decision.activeRules}>
            {run.activeConstraints.map((k) => (
              <li key={k.id} className="rounded-[6px] bg-surface-2 px-2 py-1 text-[12.5px]">
                {k.rawText}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    );
  }
}
