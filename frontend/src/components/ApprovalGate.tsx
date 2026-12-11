"use client";

import { useId } from "react";
import { ChatCircleTextIcon, CheckCircleIcon, FilePdfIcon, FileTextIcon, LockSimpleIcon, PaperPlaneTiltIcon, PencilSimpleIcon, UserSwitchIcon } from "@phosphor-icons/react";
import { useC } from "@/components/console-context";
import { fmt, useLang } from "@/lib/i18n";

/** The human-in-the-loop gate: nothing is sent until a manager approves. */
export function ApprovalGate() {
  const c = useC();
  const { t, locale } = useLang();
  const ids = { changes: useId(), remember: useId() };
  const run = c.activeRun!;
  const released = run.status === "DISPATCHED" && Boolean(run.dispatch);
  const personaName = (role: "OPERATOR" | "APPROVER") => (role === "APPROVER" ? t.header.roleManagerName : t.header.roleStaffName);

  return (
    <div className="enter z-20 mt-10 lg:sticky lg:bottom-5" style={{ "--i": 6 } as React.CSSProperties}>
      <div className="card overflow-hidden shadow-[var(--shadow-float)]">{released ? renderReleased() : renderLocked()}</div>
    </div>
  );

  function renderLocked() {
    const isManager = c.activeRole === "APPROVER";
    const selfSubmitted = isManager && run.submittedByRole === "APPROVER";
    const busy = Boolean(c.activePhaseText);

    return (
      <>
        {isManager && !selfSubmitted && c.showEditBox ? (
          <div className="enter grid gap-3 border-b border-border p-4">
            {run.plan.allocations.map((a) => {
              const fieldId = `qty-${a.supplierCode}`;
              return (
                <div key={a.supplierCode} className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[1fr_160px]">
                  <label htmlFor={fieldId} className="text-[13.5px]">
                    {a.supplierName.replace(" (Synthetic)", "")}
                    <span className="num ml-2 text-[12px] text-muted">
                      {a.moqQty.toLocaleString(locale)}–{a.maxCapacityQty.toLocaleString(locale)} {a.unitOfMeasure}
                    </span>
                  </label>
                  <input
                    id={fieldId}
                    className="field num text-right"
                    inputMode="numeric"
                    value={c.manualQtys[a.supplierCode] ?? String(a.allocatedQty)}
                    onChange={(e) => c.setManualQtys((prev) => ({ ...prev, [a.supplierCode]: e.target.value }))}
                  />
                </div>
              );
            })}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => c.setShowEditBox(false)}>
                {t.gate.cancel}
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => c.handleApprove("APPROVED_WITH_EDIT")} disabled={busy}>
                {t.gate.approveEdited}
              </button>
            </div>
          </div>
        ) : null}

        {isManager && !selfSubmitted && c.showRejectBox ? (
          <form onSubmit={c.handleSubmitConstraint} className="enter flex flex-col gap-2.5 border-b border-border p-4">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor={ids.changes} className="label !mb-0">
                {t.gate.changesLabel}
              </label>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => c.setConstraintInput(c.selectedBom.defaultConstraintPreset)}>
                {t.gate.useExample}
              </button>
            </div>
            <textarea
              id={ids.changes}
              className="field min-h-[72px] resize-y"
              value={c.constraintInput}
              placeholder={c.selectedBom.defaultConstraintPreset}
              aria-invalid={c.constraintError ? true : undefined}
              onChange={(e) => c.setConstraintInput(e.target.value)}
            />
            {c.constraintError ? (
              <p role="alert" className="text-[12.5px] font-medium text-danger">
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

        <div className="flex flex-col gap-3 p-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:p-3 sm:pl-4">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-2">
              <LockSimpleIcon size={17} weight="bold" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[14px] font-semibold">{t.gate.waiting}</p>
              <p className="truncate text-[12.5px] text-muted">
                {selfSubmitted ? t.gate.selfShort : fmt(t.gate.byShort, { name: personaName(run.submittedByRole) })}
              </p>
            </div>
          </div>

          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:gap-1.5">
            {!isManager ? (
              <button type="button" className="btn btn-secondary min-h-[44px] w-full sm:min-h-0 sm:w-auto" onClick={() => c.setActiveRole("APPROVER")}>
                <UserSwitchIcon size={16} />
                {t.gate.switchToManager}
              </button>
            ) : selfSubmitted ? (
              <button type="button" className="btn btn-tertiary min-h-[44px] w-full sm:min-h-0 sm:w-auto" onClick={c.handleRerunAsStaff} disabled={busy}>
                {t.gate.rerunStaff}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-primary min-h-[48px] w-full sm:order-3 sm:ml-1 sm:min-h-0 sm:w-auto"
                  onClick={() => c.handleApprove("APPROVED")}
                  disabled={busy}
                >
                  {busy ? <progress className="spinner" aria-label={t.common.busy} /> : <PaperPlaneTiltIcon size={16} weight="fill" />}
                  <span>{t.gate.approve}</span>
                </button>
                <div className="grid grid-cols-2 gap-2.5 sm:order-1 sm:flex sm:gap-1.5">
                  <button
                    type="button"
                    className="btn btn-tertiary min-h-[44px] w-full sm:btn-ghost sm:btn-icon sm:min-h-0 sm:w-9 sm:border-transparent sm:bg-transparent"
                    aria-expanded={c.showEditBox}
                    onClick={c.handleOpenEditSplit}
                    disabled={busy}
                    aria-label={t.gate.adjust}
                    data-tip={t.gate.adjust}
                  >
                    <PencilSimpleIcon size={17} />
                    <span className="sm:sr-only">{t.gate.adjust}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-tertiary min-h-[44px] w-full sm:btn-ghost sm:btn-icon sm:min-h-0 sm:w-9 sm:border-transparent sm:bg-transparent"
                    aria-expanded={c.showRejectBox}
                    onClick={() => {
                      c.setShowEditBox(false);
                      c.setShowRejectBox(!c.showRejectBox);
                    }}
                    disabled={busy}
                    aria-label={t.gate.requestChanges}
                    data-tip={t.gate.requestChanges}
                  >
                    <ChatCircleTextIcon size={17} />
                    <span className="sm:sr-only">{t.gate.requestChanges}</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {c.manualEditError ? (
          <p role="alert" className="border-t border-border px-4 py-2 text-[13px] font-medium text-danger">
            {c.manualEditError}
          </p>
        ) : null}
      </>
    );
  }

  function renderReleased() {
    const d = run.dispatch!;
    const stage =
      d.lifecycleStage === "SAMPLE_CONFIRMED" ? t.gate.sampleConfirmed : d.lifecycleStage === "RENEGOTIATION_ESCALATED" ? t.gate.renegotiation : t.gate.sampleRequested;
    const isLiveRun = c.isLiveBackend && !run.runCode.startsWith("RUN-TP-");
    const awaitingReply = d.lifecycleStage === "SAMPLE_REQUESTED" && !d.vendorReplySummary;
    const approver = d.approvedBy.replace(" (Synthetic)", "");

    return (
      <>
        <div className="flex flex-col gap-3 p-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:p-3 sm:pl-4">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-ink">
              <CheckCircleIcon size={20} weight="fill" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[14px] font-semibold" title={d.rfqCode}>
                {stage}
              </p>
              <p className="truncate text-[12.5px] text-muted">
                {t.gate.approvedBy} {approver}
              </p>
            </div>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:gap-1.5">
            {awaitingReply ? (
              <button type="button" className="btn btn-ghost btn-sm min-h-[40px] sm:min-h-0" onClick={c.handleSimulateVendorReply}>
                {t.gate.simulateReply}
              </button>
            ) : null}
            {d.pdfUrl ? (
              <a
                className="btn btn-tertiary min-h-[44px] flex-1 sm:btn-ghost sm:btn-icon sm:min-h-0 sm:flex-none sm:border-transparent sm:bg-transparent"
                href={d.pdfUrl}
                target="_blank"
                rel="noreferrer"
                aria-label={t.gate.pdf}
                data-tip={t.gate.pdf}
              >
                <FilePdfIcon size={18} />
                <span className="sm:sr-only">{t.gate.pdf}</span>
              </a>
            ) : null}
            <button type="button" className="btn btn-secondary min-h-[44px] flex-1 sm:min-h-0 sm:flex-none" onClick={() => c.setRfqDialogOpen(true)}>
              <FileTextIcon size={16} />
              {t.gate.viewSheet}
            </button>
          </div>
        </div>

        {d.vendorReplySummary ? (
          <p className="border-t border-border px-4 py-3 text-[13px]">
            <span className="mr-2 font-semibold">{t.gate.millReply}</span>
            <span className="text-muted">{d.vendorReplySummary}</span>
          </p>
        ) : isLiveRun && awaitingReply && /telegram/i.test(d.webhookTarget) ? (
          <p className="flex items-center gap-2 border-t border-border px-4 py-2.5 text-[12.5px] text-muted">
            <progress className="spinner !size-3.5" aria-hidden="true" />
            {t.gate.waitingTelegram}
          </p>
        ) : null}
      </>
    );
  }
}
