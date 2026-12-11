"use client";

import {
  ArrowLeftIcon,
  CheckCircleIcon,
  ListChecksIcon,
  LockSimpleIcon,
  SealCheckIcon,
  ShieldWarningIcon,
  TrendDownIcon,
  TrendUpIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import { useC } from "@/components/console-context";
import { ApprovalGate } from "@/components/ApprovalGate";
import { Rolling } from "@/components/Rolling";
import { fmt, formatPct, useLang } from "@/lib/i18n";
import { formatIdr, type RunStatus } from "@/lib/procurementEngine";

type Tone = "base" | "neutral" | "danger" | "accent";

const BAR: Record<Tone, string> = {
  base: "bg-control",
  neutral: "bg-fg",
  danger: "bg-danger",
  accent: "bg-accent",
};

/**
 * Signature read-out: margin before the hike, after it, and with the local
 * plan, against the minimum-margin line.
 */
function MarginRail({ rows, floor }: { rows: Array<{ label: string; value: number; tone: Tone; alert?: boolean }>; floor: number }) {
  const { t, locale } = useLang();
  const max = Math.max(10, floor, ...rows.map((r) => r.value)) * 1.18;
  const at = (v: number) => `${(Math.max(0, v) / max) * 100}%`;

  return (
    <figure className="w-full" aria-label={t.decision.margin}>
      <div className="grid grid-cols-[minmax(76px,auto)_minmax(0,1fr)_auto] items-center gap-x-4">
        {rows.map((r, i) => (
          <div key={r.label} className="contents">
            <span className="h-9 content-center text-[12.5px] text-muted">{r.label}</span>
            <div className="relative h-2 rounded-full bg-surface-2">
              <div className={`rail-fill absolute inset-y-0 left-0 rounded-full ${BAR[r.tone]}`} style={{ width: at(r.value), "--d": `${i * 120}ms` } as React.CSSProperties} />
              <span aria-hidden="true" className="absolute -top-[14px] -bottom-[14px] w-0 border-l border-dashed border-fg/45" style={{ left: at(floor) }} />
            </div>
            <span className={`num flex items-center justify-end gap-1 text-[13.5px] font-semibold ${r.tone === "accent" ? "text-accent-ink" : r.alert ? "text-danger" : ""}`}>
              {r.alert ? <WarningIcon size={13} weight="bold" aria-label={t.decision.belowFloor} /> : null}
              <Rolling text={formatPct(r.value, locale)} delay={150 + i * 120} />
            </span>
          </div>
        ))}
        <span />
        <div className="relative h-6">
          <span className="num absolute top-1.5 -translate-x-1/2 whitespace-nowrap text-[11.5px] text-muted" style={{ left: at(floor) }}>
            {t.ui.floor} {formatPct(floor, locale, 0)}
          </span>
        </div>
        <span />
      </div>
    </figure>
  );
}

function StatusPill({ status, code }: { status: RunStatus; code: string }) {
  const { t } = useLang();
  const bad = status === "INFEASIBLE" || status === "NO_DOMESTIC_SUBSTITUTE";
  const busy = status === "ANALYZING" || status === "REPLANNING";
  const cls = status === "DISPATCHED" ? "pill pill-accent" : bad ? "pill pill-warn" : "pill";
  return (
    <span className={cls} title={code}>
      {status === "DISPATCHED" ? (
        <CheckCircleIcon size={14} weight="fill" />
      ) : status === "WAITING_APPROVAL" ? (
        <LockSimpleIcon size={14} weight="bold" />
      ) : bad ? (
        <WarningIcon size={14} weight="bold" />
      ) : busy ? (
        <progress className="spinner !size-3" aria-hidden="true" />
      ) : null}
      {t.status[status]}
    </span>
  );
}

function Stat({ label, value, sub, i }: { label: string; value: string; sub?: React.ReactNode; i: number }) {
  return (
    <div
      className="enter flex min-w-0 flex-col gap-1 rounded-[10px] border border-border bg-surface p-3 md:rounded-none md:border-0 md:bg-transparent md:py-4 md:pr-4 md:even:border-l md:even:pl-5 md:[&:nth-child(n+3)]:border-t xl:border-t-0! xl:px-5 xl:first:pl-0 xl:[&+&]:border-l"
      style={{ "--i": i } as React.CSSProperties}
    >
      <span className="truncate text-[12px] text-muted md:text-[12.5px]">{label}</span>
      <Rolling text={value} delay={i * 80} className="num truncate text-[15.5px] font-semibold tracking-[-0.01em] md:text-[17px]" />
      {sub ? <span className="num flex items-center gap-1 text-[11.5px] text-muted md:text-[12px]">{sub}</span> : null}
    </div>
  );
}

export function DecisionPanel({ onOpenTrace }: { onOpenTrace: () => void }) {
  const c = useC();
  const { t, locale } = useLang();
  const run = c.activeRun;
  const pct = (v: number) => formatPct(v, locale);
  const pts = (v: number) => Math.abs(v).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const floor = c.effectiveMarginFloor;

  if (!run) {
    if (c.activePhaseText) return renderLoading();
    return renderEmpty();
  }

  const { shock, plan, signal } = run;
  const hasPlan = plan.feasible && plan.allocations.length > 0;
  const working = run.status === "ANALYZING" || run.status === "REPLANNING";
  const headline =
    plan.strategy === "NO_DOMESTIC_SUBSTITUTE"
      ? t.decision.headNoLocal
      : !plan.feasible && !working
        ? t.decision.headInfeasible
        : hasPlan
          ? fmt(plan.allocations.length === 1 ? t.decision.headPlanOne : t.decision.headPlan, { to: pct(plan.proposedMarginPct), n: plan.allocations.length })
          : fmt(t.decision.headShock, { to: pct(shock.shockedMarginPct) });

  const rows: Array<{ label: string; value: number; tone: Tone; alert?: boolean }> = [
    { label: t.ui.before, value: shock.baselineMarginPct, tone: "base" },
    { label: t.ui.shocked, value: shock.shockedMarginPct, tone: "neutral", alert: shock.breachesFloor },
  ];
  if (hasPlan) rows.push({ label: t.ui.withPlan, value: plan.proposedMarginPct, tone: "accent" });

  const unitRise = (shock.shockedCogsPerUnitIdr / shock.baselineCogsPerUnitIdr - 1) * 100;

  return (
    <section aria-labelledby="decision-title" className="flex min-w-0 flex-col">
      <div className="mb-5 flex items-center gap-2">
        <StatusPill status={run.status} code={run.runCode} />
        {c.activePhaseText ? (
          <span className="flex min-w-0 items-center gap-2 text-[12.5px] text-muted" aria-hidden="true">
            <span className="truncate">{c.activePhaseText}</span>
          </span>
        ) : null}
        <button type="button" className="btn btn-ghost btn-sm ml-auto" onClick={onOpenTrace} aria-label={t.trace.expand} data-tip={t.trace.title}>
          <ListChecksIcon size={16} />
          <span className="num">{run.traceSteps.length}</span>
        </button>
      </div>

      <h2 id="decision-title" className="sr-only">
        {headline}
      </h2>

      {signal.promptInjectionDetected ? (
        <p role="alert" className="mb-6 flex items-center gap-2.5 rounded-[8px] bg-danger-soft px-3.5 py-2.5 text-[13px] font-medium text-danger">
          <ShieldWarningIcon size={18} className="shrink-0" />
          {t.decision.injectionShort}
        </p>
      ) : null}

      {/* Hero: one big number, then the rail that explains it. Card container on phones, open canvas on tablet+. */}
      <div className="grid grid-cols-1 items-center gap-x-10 gap-y-5 rounded-[12px] border border-border bg-surface p-4 md:rounded-none md:border-0 md:bg-transparent md:p-0 xl:grid-cols-[auto_minmax(0,1fr)] xl:gap-x-12">
        <div className="enter">
          <p className="text-[12.5px] text-muted md:text-[13px]">{hasPlan ? t.decision.afterPlan : t.decision.margin}</p>
          <Rolling
            text={pct(hasPlan ? plan.proposedMarginPct : shock.shockedMarginPct)}
            className={`num mt-1 text-[48px] font-semibold tracking-[-0.04em] sm:text-[56px] lg:text-[68px] ${hasPlan ? "text-accent-ink" : shock.breachesFloor ? "text-danger" : ""}`}
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {hasPlan ? (
              <span className="pill pill-accent num" title={t.decision.recovered}>
                <TrendUpIcon size={14} weight="bold" />+{pts(plan.marginRecoveredPts)} {t.decision.recovered}
              </span>
            ) : (
              <span className={`pill num ${shock.breachesFloor ? "pill-danger" : ""}`}>
                <TrendDownIcon size={14} weight="bold" />
                {pts(shock.shockedMarginPct - shock.baselineMarginPct)}
              </span>
            )}
            {shock.breachesFloor && !hasPlan ? (
              <span className="text-[12.5px] text-danger">{fmt(t.decision.belowFloorTip, { floor: pct(floor) })}</span>
            ) : hasPlan ? (
              <span className="text-[12.5px] text-muted">{fmt(t.ui.millsShort, { n: plan.allocations.length })}</span>
            ) : null}
          </div>
        </div>
        <MarginRail rows={rows} floor={floor} />
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2.5 md:mt-8 md:gap-0 md:border-y md:border-border xl:grid-cols-4">
        <Stat
          i={1}
          label={t.decision.unitCost}
          value={formatIdr(shock.shockedCogsPerUnitIdr)}
          sub={
            <>
              <TrendUpIcon size={13} />
              {pct(unitRise)}
            </>
          }
        />
        <Stat i={2} label={t.decision.batchExtra} value={`${c.projectedBatchVarianceIdr >= 0 ? "+" : "−"}${formatIdr(Math.abs(c.projectedBatchVarianceIdr))}`} />
        <Stat
          i={3}
          label={t.decision.priceRise}
          value={`+${signal.supplierPriceHikePct}%`}
          sub={signal.importDelayDays > 0 ? fmt(t.decision.late, { n: signal.importDelayDays }) : t.decision.noDelay}
        />
        <Stat i={4} label={t.decision.fxUsed} value={formatIdr(signal.fxRateIdr)} />
      </div>

      {shock.fxSensitivityBand.length > 0 || shock.nominatedExcludedItems.length > 0 ? (
        <div className="mt-5 flex flex-wrap items-center gap-x-8 gap-y-3">
          {shock.fxSensitivityBand.length > 0 ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <span className="text-[12.5px] text-muted" title={t.decision.fxBand}>
                {t.decision.fxShort}
              </span>
              <ul className="flex flex-wrap items-center gap-x-4 gap-y-1">
                {shock.fxSensitivityBand.map((p) => (
                  <li key={p.label} className="flex items-baseline gap-1.5 text-[13px]" title={p.label}>
                    <span className="num text-muted">{Math.round(p.fxRateIdr).toLocaleString(locale)}</span>
                    <span className="num flex items-center gap-1 font-semibold">
                      {pct(p.importMarginPct)}
                      {p.breachesFloor ? (
                        <>
                          <WarningIcon size={13} weight="bold" className="self-center text-danger" />
                          <span className="sr-only">{t.decision.belowFloor}</span>
                        </>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {shock.nominatedExcludedItems.length > 0 ? (
            <p className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted" title={t.decision.keptTip}>
              <LockSimpleIcon size={15} className="shrink-0" />
              <span className="sr-only">{t.decision.keptTip}:</span>
              <span className="truncate">{shock.nominatedExcludedItems.map((i) => i.materialName).join(", ")}</span>
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="mt-10">{renderPlan()}</div>

      {run.status === "WAITING_APPROVAL" || run.status === "DISPATCHED" ? <ApprovalGate /> : null}
    </section>
  );

  function renderPlan() {
    if (!run) return null;
    const { plan } = run;

    if (plan.strategy === "NO_DOMESTIC_SUBSTITUTE" || (!plan.feasible && !working)) {
      const noLocal = plan.strategy === "NO_DOMESTIC_SUBSTITUTE";
      return (
        <div className="card flex flex-col gap-4 p-5 sm:flex-row sm:items-start">
          <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-warn-soft text-warn">
            <WarningIcon size={20} />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <div>
              <p className="text-[15px] font-semibold">{headline}</p>
              <p className="mt-1 text-[13.5px] text-muted">{noLocal ? t.decision.noLocalBody : run.errorMessage ?? t.decision.closest}</p>
            </div>
            {!noLocal && plan.smallestRelaxation ? (
              <div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => c.handleApplySmallestRelaxation(plan.smallestRelaxation!)} title={plan.smallestRelaxation.rationale}>
                  {fmt(t.decision.applyChange, { label: plan.smallestRelaxation.suggestedLabel })}
                </button>
              </div>
            ) : null}
            {!noLocal && plan.conflictNotes.length > 0 ? (
              <details className="text-[13px]">
                <summary className="cursor-pointer text-muted hover:text-fg">{t.decision.whyNot}</summary>
                <ul className="mt-2 list-disc pl-5 text-muted">
                  {plan.conflictNotes.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>
        </div>
      );
    }

    if (!plan.feasible) return null;

    return (
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-[15px]">{t.ui.planTitle}</h3>
          <span className="pill">{plan.allocations.length === 1 ? t.decision.singleMill : fmt(t.decision.split, { n: plan.allocations.length })}</span>
          {run.activeConstraints.length > 0 ? (
            <ul className="ml-auto flex flex-wrap gap-1.5" aria-label={t.decision.activeRules}>
              {run.activeConstraints.map((k) => (
                <li key={k.id} className="pill max-w-[280px]">
                  <span className="truncate">{k.rawText}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        {/* Mobile stacked mill split cards: zero horizontal scroll on narrow screens. */}
        <ul className="flex flex-col gap-2.5 md:hidden">
          {plan.allocations.map((a, i) => (
            <li key={a.supplierCode} className="card enter flex flex-col gap-1.5 p-3.5" style={{ "--i": i + 4 } as React.CSSProperties}>
              <div className="flex items-start justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[14px] font-medium">
                  {a.supplierName.replace(" (Synthetic)", "")}
                  {a.hasTkdnCert ? (
                    <span className="text-muted" aria-label={t.decision.tkdn}>
                      <SealCheckIcon size={15} weight="fill" />
                    </span>
                  ) : null}
                </span>
                <span className="num shrink-0 text-[14px] font-semibold text-accent-ink">
                  {a.allocatedQty.toLocaleString(locale)} {a.unitOfMeasure}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[12.5px] text-muted">
                <span>
                  {a.region.split(",")[0]} · {a.leadDays} {t.decision.days}
                </span>
                <span className="num">
                  {formatIdr(a.unitPriceIdr)} · <strong className="font-semibold text-fg">{formatIdr(a.subtotalIdr)}</strong>
                </span>
              </div>
            </li>
          ))}
          <li className="flex items-center justify-between rounded-[10px] bg-surface-2 px-3.5 py-2.5 text-[12.5px]">
            <span className="font-semibold">
              {t.decision.total} · {plan.totalAllocatedQty.toLocaleString(locale)} {run.shock.unitOfMeasure}
            </span>
            <span className="num font-semibold">
              {formatIdr(plan.totalMaterialCostIdr)} · {plan.maxDeliveryDays} {t.decision.days}
            </span>
          </li>
        </ul>

        <div className="hidden overflow-x-auto md:block">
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
                  <td className="min-w-[180px]" title={`${t.decision.colSpec} ${a.specDeltaPct >= 0 ? "+" : ""}${formatPct(a.specDeltaPct, locale)}`}>
                    <span className="flex items-center gap-1.5 font-medium">
                      {a.supplierName.replace(" (Synthetic)", "")}
                      {a.hasTkdnCert ? (
                        <span className="text-muted" data-tip={t.decision.tkdn} tabIndex={0} aria-label={t.decision.tkdn}>
                          <SealCheckIcon size={15} weight="fill" />
                        </span>
                      ) : null}
                    </span>
                    <span className="block text-[12.5px] text-muted">{a.region.split(",")[0]}</span>
                  </td>
                  <td className="r">
                    {a.allocatedQty.toLocaleString(locale)} <span className="text-muted">{a.unitOfMeasure}</span>
                  </td>
                  <td className="r">{formatIdr(a.unitPriceIdr)}</td>
                  <td className="r">{formatIdr(a.subtotalIdr)}</td>
                  <td className="r">
                    {a.leadDays} <span className="text-muted">{t.decision.days}</span>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>{t.decision.total}</td>
                <td className="r">
                  {plan.totalAllocatedQty.toLocaleString(locale)} <span className="font-normal text-muted">{run.shock.unitOfMeasure}</span>
                </td>
                <td className="r">{formatIdr(plan.blendedUnitPriceIdr)}</td>
                <td className="r">{formatIdr(plan.totalMaterialCostIdr)}</td>
                <td className="r">
                  {plan.maxDeliveryDays} <span className="font-normal text-muted">{t.decision.days}</span>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    );
  }

  function renderEmpty() {
    const base = c.baselinePreview;
    return (
      <section aria-labelledby="decision-title" className="flex min-w-0 flex-col">
        <h2 id="decision-title" className="sr-only">
          {t.decision.title}
        </h2>
        <div className="grid grid-cols-1 items-center gap-x-12 gap-y-6 xl:grid-cols-[auto_minmax(0,1fr)]">
          <div className="enter">
            <p className="text-[13px] text-muted">{t.ui.current}</p>
            <Rolling text={pct(base.baselineMarginPct)} className="num mt-1 text-[56px] font-semibold tracking-[-0.04em] sm:text-[68px]" />
          </div>
          <MarginRail rows={[{ label: t.ui.before, value: base.baselineMarginPct, tone: "base" }]} floor={floor} />
        </div>
        <div className="mt-10 flex items-center gap-3 rounded-[12px] border border-dashed border-control px-5 py-8 text-muted">
          <ArrowLeftIcon size={18} className="hidden shrink-0 lg:block" />
          <p className="text-[14px]">{t.ui.emptyHint}</p>
        </div>
      </section>
    );
  }

  function renderLoading() {
    return (
      <section aria-labelledby="decision-title" aria-busy="true" className="flex min-w-0 flex-col">
        <h2 id="decision-title" className="sr-only">
          {t.decision.title}
        </h2>
        <p className="mb-5 flex items-center gap-2.5 text-[13px] text-muted">
          <progress className="spinner text-accent-ink" aria-hidden="true" />
          <span className="truncate">{c.activePhaseText}</span>
        </p>
        <div className="grid grid-cols-1 items-center gap-x-12 gap-y-6 xl:grid-cols-[auto_minmax(0,1fr)]">
          <div className="flex flex-col gap-3">
            <div className="skeleton h-4 w-28" />
            <div className="skeleton h-16 w-48" />
          </div>
          <div className="flex flex-col gap-4">
            <div className="skeleton h-2 w-full" />
            <div className="skeleton h-2 w-4/5" />
            <div className="skeleton h-2 w-11/12" />
          </div>
        </div>
        <div className="skeleton mt-8 h-20 w-full" />
        <div className="skeleton mt-10 h-40 w-full" />
      </section>
    );
  }
}
