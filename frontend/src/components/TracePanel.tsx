"use client";

import { useEffect, useRef } from "react";
import {
  BrainIcon,
  CalculatorIcon,
  CheckCircleIcon,
  ChatCircleTextIcon,
  DatabaseIcon,
  HandPalmIcon,
  PaperPlaneTiltIcon,
  ShieldWarningIcon,
  SparkleIcon,
  XIcon,
} from "@phosphor-icons/react";
import { useC } from "@/components/console-context";
import { buildHumanBreakdown } from "@/lib/consoleHelpers";
import { useLang } from "@/lib/i18n";
import type { TraceStep } from "@/lib/procurementEngine";

const STEP_ICON: Record<TraceStep["stepType"], typeof BrainIcon> = {
  SECURITY_GUARD: ShieldWarningIcon,
  REASONING: BrainIcon,
  TOOL_CALL: DatabaseIcon,
  TOOL_RESULT: CalculatorIcon,
  HITL_LOCK: HandPalmIcon,
  HUMAN_DECISION: CheckCircleIcon,
  DISPATCH: PaperPlaneTiltIcon,
  VENDOR_REPLY: ChatCircleTextIcon,
};

/** The agent trace, one click away from the decision it explains. */
export function TraceDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const c = useC();
  const { t } = useLang();
  const ref = useRef<HTMLDialogElement>(null);
  const run = c.activeRun;
  const steps = run?.traceSteps ?? [];
  const live = run?.engineLabel?.includes("(live)");

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="drawer"
      aria-labelledby="trace-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-2.5 border-b border-border px-5 py-4">
          <h2 id="trace-title" className="text-[16px]">
            {t.trace.title}
          </h2>
          <span className="num text-[13px] text-muted">{steps.length}</span>
          {run?.engineLabel ? (
            <span className={`pill ${live ? "pill-accent" : ""}`} title={run.engineLabel}>
              <SparkleIcon size={13} weight="fill" />
              {live ? t.decision.engineAi : t.decision.engineNoAi}
            </span>
          ) : null}
          <form method="dialog" className="ml-auto">
            <button type="submit" className="btn btn-ghost btn-sm btn-icon" aria-label={t.trace.collapse}>
              <XIcon size={16} />
            </button>
          </form>
        </div>

        {steps.length === 0 ? (
          <p className="px-5 py-8 text-[13px] text-muted">{t.trace.empty}</p>
        ) : (
          <ol className="flex-1 overflow-y-auto px-5 py-5" aria-live="polite" aria-relevant="additions">
            {steps.map((step, i) => {
              const Icon = STEP_ICON[step.stepType];
              const tone =
                step.stepType === "SECURITY_GUARD"
                  ? "bg-danger-soft text-danger"
                  : step.stepType === "DISPATCH" || step.stepType === "HUMAN_DECISION" || step.stepType === "VENDOR_REPLY"
                    ? "bg-accent-soft text-accent-ink"
                    : "bg-surface-2 text-fg";
              return (
                <li key={step.id} className="enter relative flex gap-3 pb-5" style={{ "--i": Math.min(i, 8) } as React.CSSProperties}>
                  {i < steps.length - 1 ? <span aria-hidden="true" className="absolute bottom-0 left-[13.5px] top-8 w-px bg-border" /> : null}
                  <span aria-hidden="true" className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${tone}`}>
                    <Icon size={15} />
                  </span>
                  <details className="group min-w-0 flex-1 pt-0.5">
                    <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="text-[13.5px] font-medium group-open:text-accent-ink">{t.trace.stepTitle[step.stepType]}</span>
                        {step.timestamp && step.timestamp !== "live" ? <span className="num shrink-0 text-[12px] text-muted">{step.timestamp}</span> : null}
                      </span>
                      <span className="mt-0.5 line-clamp-2 block text-[12.5px] leading-snug text-muted group-open:line-clamp-none">{step.summary}</span>
                    </summary>
                    <dl className="mt-3 grid gap-2 rounded-[8px] bg-surface-2 p-3 text-[12.5px]">
                      {step.toolName ? (
                        <div className="flex flex-wrap justify-between gap-x-3">
                          <dt className="code text-muted">{step.toolName}</dt>
                          <dd className="num text-muted">
                            {step.latencyMs} {t.trace.ms}
                          </dd>
                        </div>
                      ) : null}
                      {buildHumanBreakdown(step).map((row) => (
                        <div key={row.label}>
                          <dt className="text-muted">{row.label}</dt>
                          <dd className="break-words">{row.value}</dd>
                        </div>
                      ))}
                      <details className="text-[12px]">
                        <summary className="cursor-pointer text-muted hover:text-fg">{t.trace.raw}</summary>
                        <pre className="code mt-1.5 max-h-56 overflow-auto rounded-[6px] bg-surface p-2 text-[11px] leading-snug">{JSON.stringify(step.payload, null, 2)}</pre>
                      </details>
                    </dl>
                  </details>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </dialog>
  );
}
