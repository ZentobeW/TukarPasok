"use client";

import { useC } from "@/components/console-context";
import { ApprovalGate } from "@/components/ApprovalGate";
import {
  IconAlert,
  IconBadge,
  IconCheck,
  IconClock,
  IconCoins,
  IconLock,
  IconShield,
  IconSparkles,
  IconTrendDown,
  IconTrendUp,
} from "@/components/icons";
import { Rolling } from "@/components/Rolling";
import { fmt, formatPct, useLang } from "@/lib/i18n";
import { formatIdr, type RunStatus } from "@/lib/procurementEngine";

function StatusBadge({ status, code }: { status: RunStatus; code: string }) {
  const { t } = useLang();
  const bad = status === "INFEASIBLE" || status === "NO_DOMESTIC_SUBSTITUTE";
  const tone = status === "DISPATCHED" ? "text-success" : status === "WAITING_APPROVAL" ? "text-accent-ink" : bad ? "text-error" : "text-muted";
  const icon =
    status === "DISPATCHED" ? <IconCheck size={16} /> : status === "WAITING_APPROVAL" ? <IconLock size={16} /> : bad ? <IconAlert size={16} /> : <progress className="spinner" aria-hidden="true" />;
  return (
    <span className={`status ${tone}`} title={code}>
      {icon}
      {t.status[status]}
    </span>
  );
}

/** Small trend chip: icon plus number, no arrow characters. */
function Delta({ text, up, good, title }: { text: string; up: boolean; good: boolean; title: string }) {
  return (
    <span title={title} className={`num inline-flex items-center gap-1 text-[12px] font-semibold ${good ? "text-success" : "text-error"}`}>
      {up ? <IconTrendUp size={14} /> : <IconTrendDown size={14} />}
      {text}
    </span>
  );
}

function Metric({ label, to, tone = "neutral", extra, index }: { label: string; to: string; tone?: "neutral" | "bad" | "good"; extra?: React.ReactNode; index: number }) {
  const color = tone === "bad" ? "text-error" : tone === "good" ? "text-success" : "text-fg";
  return (
    <div className="enter flex flex-col gap-1 bg-surface px-4 py-3 shadow-[0_0_0_1px_var(--border)]" style={{ "--i": index } as React.CSSProperties}>
      <span className="text-[12.5px] text-muted">{label}</span>
      <span className="flex flex-wrap items-center gap-x-2.5">
        <Rolling text={to} className={`num text-[22px] font-semibold ${color}`} />
        {extra}
      </span>
    </div>
  );
}

function Chip({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <span className="flex items-center gap-1.5 text-[13px]" title={title}>
      <span className="text-muted">{icon}</span>
      {children}
      <span className="sr-only">{title}</span>
    </span>
  );
}

export function DecisionPanel() {
  const c = useC();
  const { t, locale } = useLang();
  const run = c.activeRun;
  const pct = (v: number) => formatPct(v, locale);
  const pts = (v: number) => Math.abs(v).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  const headline = !run
    ? t.decision.title
    : run.plan.strategy === "NO_DOMESTIC_SUBSTITUTE"
      ? t.decision.headNoLocal
      : !run.plan.feasible && run.status !== "ANALYZING" && run.status !== "REPLANNING"
        ? t.decision.headInfeasible
        : run.plan.feasible
          ? fmt(run.plan.allocations.length === 1 ? t.decision.headPlanOne : t.decision.headPlan, {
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
          <div className="ml-auto">
            <StatusBadge status={run.status} code={run.runCode} />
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
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <Chip icon={<IconTrendUp size={16} />} title={t.decision.priceRise}>
              <span className="num font-semibold">+{run.signal.supplierPriceHikePct}%</span>
            </Chip>
            {run.signal.importDelayDays > 0 ? (
              <Chip icon={<IconClock size={16} />} title={t.decision.delayTip}>
                <span className="num font-semibold">{run.signal.importDelayDays}</span> {t.decision.days}
              </Chip>
            ) : null}
            <Chip icon={<IconCoins size={16} />} title={t.decision.fxUsed}>
              <span className="num font-semibold">{formatIdr(run.signal.fxRateIdr)}</span>
            </Chip>
            {run.engineLabel ? (
              <span
                className={`ml-auto flex items-center gap-1 rounded-[6px] px-2 py-0.5 text-[12px] font-semibold ${live ? "bg-success-bg text-success" : "bg-warning-bg text-warning-ink"}`}
                title={`${live ? t.decision.aiRead : t.decision.noAiRead}: ${run.engineLabel}`}
              >
                <IconSparkles size={14} />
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
              extra={
                <>
                  <Delta text={pts(run.shock.shockedMarginPct - run.shock.baselineMarginPct)} up={false} good={false} title={`${pct(run.shock.baselineMarginPct)} ${t.decision.vsBefore}`} />
                  {run.shock.breachesFloor ? (
                    <span className="text-error" title={fmt(t.decision.belowFloorTip, { floor: pct(c.effectiveMarginFloor) })}>
                      <IconAlert size={16} />
                      <span className="sr-only">{fmt(t.decision.belowFloorTip, { floor: pct(c.effectiveMarginFloor) })}</span>
                    </span>
                  ) : null}
                </>
              }
            />
            <Metric
              index={1}
              label={t.decision.unitCost}
              to={formatIdr(run.shock.shockedCogsPerUnitIdr)}
              extra={
                <Delta
                  text={pct((run.shock.shockedCogsPerUnitIdr / run.shock.baselineCogsPerUnitIdr - 1) * 100)}
                  up
                  good={false}
                  title={`${formatIdr(run.shock.baselineCogsPerUnitIdr)} ${t.decision.vsBefore}`}
                />
              }
            />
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
                extra={<Delta text={pts(run.plan.marginRecoveredPts)} up good title={t.decision.recovered} />}
              />
            ) : null}
          </div>

          {run.shock.fxSensitivityBand.length > 0 ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="flex items-center gap-1.5 text-[12.5px] text-muted" title={t.decision.fxBand}>
                <IconCoins size={16} />
                {t.decision.fxShort}
              </span>
              <ul className="flex divide-x divide-border overflow-hidden rounded-[6px] border border-border text-[13px]">
                {run.shock.fxSensitivityBand.map((pt) => (
                  <li key={pt.label} className={`flex items-center gap-2 px-3 py-1.5 ${pt.breachesFloor ? "bg-error-bg" : ""}`} title={pt.label}>
                    <span className="num text-muted">{Math.round(pt.fxRateIdr).toLocaleString(locale)}</span>
                    <span className={`num font-semibold ${pt.breachesFloor ? "text-error" : ""}`}>{pct(pt.importMarginPct)}</span>
                    {pt.breachesFloor ? <span className="sr-only">{t.decision.belowFloor}</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {run.shock.nominatedExcludedItems.length > 0 ? (
            <p className="flex items-center gap-1.5 text-[13px]" title={t.decision.keptTip}>
              <IconLock size={16} className="shrink-0 text-muted" />
              <span className="sr-only">{t.decision.keptTip}:</span>
              {run.shock.nominatedExcludedItems.map((i) => i.materialName).join(", ")}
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
              <p className="text-[13.5px] text-muted">{t.decision.closest}</p>
              <button type="button" className="btn btn-tertiary btn-sm" onClick={() => c.handleApplySmallestRelaxation(plan.smallestRelaxation!)} title={plan.smallestRelaxation.rationale}>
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
                  <td className="min-w-[150px]" title={`${a.region}. ${t.decision.colSpec} ${a.specDeltaPct >= 0 ? "+" : ""}${formatPct(a.specDeltaPct, locale)}`}>
                    <span className="flex items-center gap-1.5 font-semibold">
                      {a.supplierName.replace(" (Synthetic)", "")}
                      {a.hasTkdnCert ? (
                        <span className="text-success" title={t.decision.tkdn}>
                          <IconBadge size={16} />
                          <span className="sr-only">{t.decision.tkdn}</span>
                        </span>
                      ) : null}
                    </span>
                    <span className="block text-[12px] text-muted">{a.region.split(",")[0]}</span>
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
