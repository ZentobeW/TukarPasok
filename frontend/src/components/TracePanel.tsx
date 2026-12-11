"use client";

import { useC } from "@/components/console-context";
import { IconPanel } from "@/components/icons";
import { buildHumanBreakdown } from "@/lib/consoleHelpers";
import { useLang } from "@/lib/i18n";
import type { TraceStep } from "@/lib/procurementEngine";

const STEP_TONE: Record<TraceStep["stepType"], string> = {
  SECURITY_GUARD: "bg-error",
  REASONING: "bg-brand",
  TOOL_CALL: "bg-control",
  TOOL_RESULT: "bg-control",
  HITL_LOCK: "bg-accent",
  HUMAN_DECISION: "bg-success",
  DISPATCH: "bg-success",
  VENDOR_REPLY: "bg-success",
};

/** The agent trace, kept beside the decision it explains (not a separate tab). */
export function TracePanel({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const c = useC();
  const { t } = useLang();
  const steps = c.activeRun?.traceSteps ?? [];

  if (!open) {
    return (
      <aside aria-label={t.trace.title} className="panel flex items-center justify-between gap-3 px-4 py-3 xl:h-fit xl:flex-col xl:px-2">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onToggle} aria-expanded={false} aria-label={t.trace.expand} title={t.trace.expand}>
          <IconPanel size={18} />
          <span className="xl:hidden">{t.trace.title}</span>
        </button>
        <span className="num text-[12px] text-muted">{steps.length}</span>
      </aside>
    );
  }

  return (
    <aside aria-labelledby="trace-title" className="panel flex min-w-0 flex-col xl:sticky xl:top-4 xl:max-h-[calc(100dvh-120px)]">
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        <h2 id="trace-title" className="text-[16px]">
          {t.trace.title}
        </h2>
        <span className="num text-[12px] text-muted">{steps.length}</span>
        <button type="button" className="btn btn-ghost btn-sm ml-auto !px-1.5" onClick={onToggle} aria-expanded={true} aria-label={t.trace.collapse} title={t.trace.collapse}>
          <IconPanel size={18} />
        </button>
      </div>

      {steps.length === 0 ? (
        <p className="px-4 py-6 text-[13px] text-muted">{t.trace.empty}</p>
      ) : (
        <ol className="flex-1 overflow-y-auto px-4 py-3" aria-live="polite" aria-relevant="additions">
          {steps.map((step, i) => (
            <li key={step.id} className="enter relative flex gap-3 pb-4" style={{ "--i": Math.min(i, 8) } as React.CSSProperties}>
              {i < steps.length - 1 ? <span aria-hidden="true" className="absolute left-[6px] top-5 bottom-0 w-px bg-border" /> : null}
              <span aria-hidden="true" className={`mt-[5px] h-[13px] w-[13px] shrink-0 rounded-[3px] ${STEP_TONE[step.stepType]}`} />
              <details className="group min-w-0 flex-1">
                <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="text-[13.5px] font-semibold group-open:text-accent-ink">{t.trace.stepTitle[step.stepType]}</span>
                    {step.timestamp && step.timestamp !== "live" ? <span className="num shrink-0 text-[11.5px] text-muted">{step.timestamp}</span> : null}
                  </span>
                </summary>
                <p className="mt-1 text-[13px] leading-snug text-muted">{step.summary}</p>
                <dl className="mt-2 grid gap-1 border-l-2 border-border pl-2.5 text-[12px]">
                  {step.toolName ? (
                    <div>
                      <dt className="sr-only">Tool</dt>
                      <dd className="num flex flex-wrap gap-x-3 text-muted">
                        <span>{step.toolName}</span>
                        <span>
                          {step.latencyMs} {t.trace.ms}
                        </span>
                      </dd>
                    </div>
                  ) : null}
                  {buildHumanBreakdown(step).map((row) => (
                    <div key={row.label}>
                      <dt className="text-muted">{row.label}</dt>
                      <dd className="break-words">{row.value}</dd>
                    </div>
                  ))}
                </dl>
                <details className="mt-1.5 text-[12px]">
                  <summary className="cursor-pointer text-muted">{t.trace.raw}</summary>
                  <pre className="num mt-1 max-h-48 overflow-auto rounded-[6px] bg-surface-2 p-2 text-[11px] leading-snug">{JSON.stringify(step.payload, null, 2)}</pre>
                </details>
              </details>
            </li>
          ))}
        </ol>
      )}
    </aside>
  );
}
