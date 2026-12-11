"use client";

import { useId } from "react";
import { useC } from "@/components/console-context";
import { IconCheck, IconFile, IconLock, IconSend, IconUnlock } from "@/components/icons";
import { fmt, useLang } from "@/lib/i18n";

/**
 * The human-in-the-loop gate, drawn as an industrial lockout tag (DESIGN.md
 * signature move). Orange and locked while waiting; swings and turns graphite
 * once a manager releases it.
 */
export function ApprovalGate() {
  const c = useC();
  const { t, locale } = useLang();
  const ids = { changes: useId(), remember: useId() };
  const run = c.activeRun!;
  const released = run.status === "DISPATCHED";
  const personaName = (role: "OPERATOR" | "APPROVER") => (role === "APPROVER" ? t.header.roleManagerName : t.header.roleStaffName);

  return (
    <div className="gate enter" data-released={released}>
      <div className="lockout" data-released={released}>
        {released ? <IconUnlock size={18} /> : <IconLock size={18} />}
        <span className="lockout-label">{released ? t.gate.releasedTag : t.gate.lockedTag}</span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3 p-4">{released && run.dispatch ? renderReleased() : renderLocked()}</div>
    </div>
  );

  function renderLocked() {
    const isManager = c.activeRole === "APPROVER";
    const selfSubmitted = isManager && run.submittedByRole === "APPROVER";
    const busy = Boolean(c.activePhaseText);

    return (
      <>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p className="text-[16px] font-bold" style={{ fontStretch: "112%" }}>
            {t.gate.lockedShort}
          </p>
          <p className="text-[12.5px] text-muted">{fmt(t.gate.byShort, { name: personaName(run.submittedByRole) })}</p>
        </div>

        {!isManager ? (
          <div>
            <button type="button" className="btn btn-tertiary" onClick={() => c.setActiveRole("APPROVER")}>
              {t.gate.switchToManager}
            </button>
          </div>
        ) : selfSubmitted ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-[13.5px]">{t.gate.selfShort}</p>
            <button type="button" className="btn btn-tertiary btn-sm" onClick={c.handleRerunAsStaff} disabled={busy}>
              {t.gate.rerunStaff}
            </button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn btn-primary" onClick={() => c.handleApprove("APPROVED")} disabled={busy}>
                <IconSend size={18} />
                <span>{t.gate.approve}</span>
              </button>
              <button type="button" className="btn btn-tertiary" aria-expanded={c.showEditBox} onClick={c.handleOpenEditSplit} disabled={busy}>
                {t.gate.adjust}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                aria-expanded={c.showRejectBox}
                onClick={() => {
                  c.setShowEditBox(false);
                  c.setShowRejectBox(!c.showRejectBox);
                }}
                disabled={busy}
              >
                {t.gate.requestChanges}
              </button>
            </div>

            {c.showEditBox ? (
              <div className="enter flex flex-col gap-3 rounded-[6px] bg-surface-2 p-3">
                {run.plan.allocations.map((a) => {
                  const fieldId = `qty-${a.supplierCode}`;
                  return (
                    <div key={a.supplierCode} className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[1fr_150px]">
                      <label htmlFor={fieldId} className="text-[13.5px]">
                        {a.supplierName.replace(" (Synthetic)", "")}
                        <span className="num ml-2 text-[12px] text-muted">
                          {a.moqQty.toLocaleString(locale)}–{a.maxCapacityQty.toLocaleString(locale)}
                        </span>
                      </label>
                      <input
                        id={fieldId}
                        className="field num"
                        inputMode="numeric"
                        value={c.manualQtys[a.supplierCode] ?? String(a.allocatedQty)}
                        onChange={(e) => c.setManualQtys((prev) => ({ ...prev, [a.supplierCode]: e.target.value }))}
                      />
                    </div>
                  );
                })}
                <div className="flex gap-2">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => c.handleApprove("APPROVED_WITH_EDIT")} disabled={busy}>
                    {t.gate.approveEdited}
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => c.setShowEditBox(false)}>
                    {t.gate.cancel}
                  </button>
                </div>
              </div>
            ) : null}

            {c.showRejectBox ? (
              <form onSubmit={c.handleSubmitConstraint} className="enter flex flex-col gap-2.5 rounded-[6px] bg-surface-2 p-3">
                <div className="flex items-end justify-between gap-2">
                  <label htmlFor={ids.changes} className="label !mb-0">
                    {t.gate.changesLabel}
                  </label>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => c.setConstraintInput(c.selectedBom.defaultConstraintPreset)}>
                    {t.gate.useExample}
                  </button>
                </div>
                <textarea
                  id={ids.changes}
                  className="field min-h-[72px]"
                  value={c.constraintInput}
                  placeholder={c.selectedBom.defaultConstraintPreset}
                  aria-invalid={c.constraintError ? true : undefined}
                  onChange={(e) => c.setConstraintInput(e.target.value)}
                />
                {c.constraintError ? (
                  <p role="alert" className="text-[12.5px] font-semibold text-error">
                    {c.constraintError}
                  </p>
                ) : null}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label htmlFor={ids.remember} className="flex items-center gap-2 text-[13px]">
                    <input id={ids.remember} type="checkbox" className="h-4 w-4" checked={c.saveAsPolicy} onChange={(e) => c.setSaveAsPolicy(e.target.checked)} />
                    {t.gate.remember}
                  </label>
                  <div className="flex gap-2">
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => c.setShowRejectBox(false)}>
                      {t.gate.cancel}
                    </button>
                    <button type="submit" className="btn btn-secondary btn-sm" disabled={busy}>
                      {t.gate.replan}
                    </button>
                  </div>
                </div>
              </form>
            ) : null}
          </>
        )}

        {c.manualEditError ? (
          <p role="alert" className="text-[13px] font-semibold text-error">
            {c.manualEditError}
          </p>
        ) : null}
      </>
    );
  }

  function renderReleased() {
    const d = run.dispatch!;
    const stage =
      d.lifecycleStage === "SAMPLE_CONFIRMED"
        ? { text: t.gate.sampleConfirmed, tone: "text-success" }
        : d.lifecycleStage === "RENEGOTIATION_ESCALATED"
          ? { text: t.gate.renegotiation, tone: "text-warning-ink" }
          : { text: t.gate.sampleRequested, tone: "text-accent-ink" };
    const isLiveRun = c.isLiveBackend && !run.runCode.startsWith("RUN-TP-");
    const awaitingReply = d.lifecycleStage === "SAMPLE_REQUESTED" && !d.vendorReplySummary;

    return (
      <>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p className={`status text-[15px] ${stage.tone}`}>
            <IconCheck size={18} />
            {stage.text}
            <span className="num font-normal text-muted">{d.rfqCode}</span>
          </p>
          <p className="text-[12.5px] text-muted">
            {d.approvedBy.replace(" (Synthetic)", "")} · <span className="num">{d.approvedAt}</span>
          </p>
        </div>

        {d.vendorReplySummary ? (
          <p className="callout callout-success text-fg">{d.vendorReplySummary}</p>
        ) : isLiveRun && awaitingReply && /telegram/i.test(d.webhookTarget) ? (
          <p className="flex items-center gap-2 text-[13px] text-muted">
            <progress className="spinner" aria-hidden="true" />
            {t.gate.waitingTelegram}
          </p>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => c.setRfqDialogOpen(true)}>
            <IconFile size={16} />
            {t.gate.viewSheet}
          </button>
          {d.pdfUrl ? (
            <a className="btn btn-tertiary btn-sm" href={d.pdfUrl} target="_blank" rel="noreferrer">
              {t.gate.pdf}
            </a>
          ) : null}
          {awaitingReply ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={c.handleSimulateVendorReply}>
              {t.gate.simulateReply}
            </button>
          ) : null}
        </div>
      </>
    );
  }
}
