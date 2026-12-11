"use client";

import { useId, useState } from "react";
import { ArrowsClockwiseIcon, FileTextIcon, LightningIcon, PaperclipIcon, PencilSimpleIcon, SlidersHorizontalIcon, WarningIcon, XIcon } from "@phosphor-icons/react";
import { useC } from "@/components/console-context";
import { useLang } from "@/lib/i18n";

/** The input: compact summary card on phones when a run exists, full sticky composer on tablet/desktop. */
export function NoticePanel() {
  const c = useC();
  const { t, locale, tr } = useLang();
  const ids = { msg: useId(), fx: useId(), alert: useId(), floor: useId() };
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const bom = c.selectedBom;
  const message = c.signalDrafts[bom.bomCode] ?? "";
  const busy = Boolean(c.activePhaseText) || c.isExtractingFile;
  // One green action per view: once a plan waits for approval, approving is the main action.
  const primary = c.activeRun?.status !== "WAITING_APPROVAL";
  const showCompactOnMobile = Boolean(c.activeRun) && !mobileExpanded && !c.isExtractingFile && !c.uploadError;

  return (
    <section aria-label={t.notice.title} className="lg:sticky lg:top-9">
      {showCompactOnMobile ? (
        <div className="card flex flex-col gap-2 p-3.5 md:hidden">
          <div className="flex items-center justify-between gap-2">
            <span className={`flex items-center gap-1.5 text-[12px] font-medium ${c.isFxThresholdBreached ? "text-warn" : "text-muted"}`}>
              {c.isFxThresholdBreached ? <WarningIcon size={14} weight="bold" aria-hidden="true" /> : null}
              <span>
                {t.notice.title}
                {c.isFxThresholdBreached ? ` · ${t.notice.aboveAlert}` : ""}
              </span>
            </span>
            <button
              type="button"
              className="btn btn-tertiary btn-sm min-h-[36px] shrink-0"
              onClick={() => setMobileExpanded(true)}
            >
              <PencilSimpleIcon size={14} aria-hidden="true" />
              <span>{tr("Edit / Upload", "Ubah / Unggah")}</span>
            </button>
          </div>
          <p className="line-clamp-2 text-[13px] leading-[1.5] text-muted">{message}</p>
        </div>
      ) : null}

      <form
        onSubmit={(e) => {
          setMobileExpanded(false);
          c.handleAnalyzeSubmit(e);
        }}
        className={`composer card flex-col ${showCompactOnMobile ? "hidden md:flex" : "flex"}`}
        data-drag={c.isDraggingFile}
        onDragOver={(e) => {
          e.preventDefault();
          if (!c.isDraggingFile) c.setIsDraggingFile(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) c.setIsDraggingFile(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          c.setIsDraggingFile(false);
          void c.handleFileUpload(e.dataTransfer.files?.[0] ?? null);
        }}
      >
        <label htmlFor={ids.msg} className="label px-4 pt-4 !mb-1">
          {c.isDraggingFile ? t.notice.dropHere : t.notice.message}
        </label>
        <textarea
          id={ids.msg}
          className="block min-h-[132px] w-full lg:min-h-[200px] resize-none bg-transparent px-4 pb-4 text-[14.5px] leading-[1.6]"
          value={message}
          maxLength={2000}
          onChange={(e) => c.setSignalDrafts((prev) => ({ ...prev, [bom.bomCode]: e.target.value }))}
        />

        {c.uploadedFileInfo || c.uploadError || c.standingPolicies.length > 0 ? (
          <div className="flex flex-wrap gap-1.5 px-4 pb-3">
            {c.uploadedFileInfo ? (
              <span className="pill max-w-full" title={`${t.notice.readBy} ${c.uploadedFileInfo.engine}`}>
                <FileTextIcon size={14} className="shrink-0" />
                <span className="truncate">{c.uploadedFileInfo.filename}</span>
              </span>
            ) : null}
            {c.uploadError ? (
              <p role="alert" className="pill pill-danger max-w-full">
                <WarningIcon size={14} className="shrink-0" />
                <span className="truncate">{c.uploadError}</span>
              </p>
            ) : null}
            {c.standingPolicies.map((p) => (
              <span key={p.id} className="pill max-w-full" title={t.notice.rules}>
                <span className="truncate">{p.rawText}</span>
              </span>
            ))}
          </div>
        ) : null}

        <div className="flex items-center gap-1 border-t border-border p-2">
          <input
            ref={c.fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,application/pdf"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => void c.handleFileUpload(e.target.files?.[0] ?? null)}
          />
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={() => c.fileInputRef.current?.click()}
            disabled={c.isExtractingFile}
            aria-label={`${t.ui.attach} (${t.notice.uploadShort})`}
            data-tip={t.ui.attach}
          >
            {c.isExtractingFile ? <progress className="spinner" aria-label={t.notice.reading} /> : <PaperclipIcon size={18} />}
          </button>

          <button
            type="button"
            popoverTarget="limits-menu"
            className={`btn btn-ghost btn-icon ${c.isFxThresholdBreached ? "!text-warn" : ""}`}
            aria-label={c.isFxThresholdBreached ? `${t.notice.settings}. ${t.notice.aboveAlert}` : t.notice.settings}
            data-tip={c.isFxThresholdBreached ? t.notice.aboveAlert : t.notice.settings}
          >
            {c.isFxThresholdBreached ? <WarningIcon size={18} /> : <SlidersHorizontalIcon size={18} />}
          </button>

          <div id="limits-menu" popover="auto" className="menu !p-4" data-side="top" aria-label={t.notice.settings}>
            <div className="mb-3 flex items-center justify-between">
              <p className="text-[13px] font-semibold">{t.notice.settings}</p>
              <button type="button" className="btn btn-ghost btn-sm btn-icon" popoverTarget="limits-menu" popoverTargetAction="hide" aria-label={t.sheet.close}>
                <XIcon size={15} />
              </button>
            </div>
            <div className="grid w-[min(300px,calc(100vw-48px))] grid-cols-1 gap-3">
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label htmlFor={ids.fx} className="label !mb-0">
                    {t.notice.fxRate}
                  </label>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm !h-6 !px-1.5 text-[11.5px]"
                    onClick={c.handleRefreshLiveFx}
                    disabled={c.isFetchingFx}
                  >
                    {c.isFetchingFx ? (
                      <progress className="spinner !size-3" aria-label={t.common.loading} />
                    ) : (
                      <ArrowsClockwiseIcon size={12} />
                    )}
                    <span>{t.header.fxSource.live}</span>
                  </button>
                </div>
                <input
                  id={ids.fx}
                  className="field num"
                  inputMode="decimal"
                  value={c.fxInput}
                  onChange={(e) => {
                    c.setFxInput(e.target.value);
                    c.setFxSourceLabel("saved");
                  }}
                />
                <p className="mt-1 text-[11.5px] text-muted">
                  {(() => {
                    const base =
                      c.fxSourceLabel === "live" && c.fxProviderName
                        ? `${t.header.fxSource.live} · ${c.fxProviderName}`
                        : t.header.fxSource[c.fxSourceLabel];
                    if (!c.fxUpdatedAt || c.fxSourceLabel !== "live") return base;
                    const timeStr = new Date(c.fxUpdatedAt).toLocaleTimeString(locale, {
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                    });
                    return `${base} · ${timeStr}`;
                  })()}
                </p>
              </div>
              <div>
                <label htmlFor={ids.alert} className="label">
                  {t.notice.fxAlert}
                </label>
                <input
                  id={ids.alert}
                  className="field num"
                  inputMode="numeric"
                  value={c.fxThresholdInput}
                  onChange={(e) => c.setFxThresholdInput(e.target.value)}
                  aria-describedby={c.isFxThresholdBreached ? `${ids.alert}-hint` : undefined}
                />
                {c.isFxThresholdBreached ? (
                  <p id={`${ids.alert}-hint`} className="mt-1.5 flex items-center gap-1.5 text-[12px] font-medium text-warn">
                    <WarningIcon size={14} />
                    {t.notice.aboveAlert}
                  </p>
                ) : null}
              </div>
              <div>
                <label htmlFor={ids.floor} className="label">
                  {t.notice.minMargin}
                </label>
                <input
                  id={ids.floor}
                  className="field num"
                  inputMode="decimal"
                  value={String(c.effectiveMarginFloor)}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v)) c.setMarginFloorOverrides((prev) => ({ ...prev, [bom.bomCode]: v }));
                  }}
                />
              </div>
            </div>
          </div>

          {message.length > 1800 ? <span className="num ml-2 text-[12px] text-muted">{message.length}/2000</span> : null}

          <button type="submit" className={`btn ml-auto ${primary ? "btn-primary" : "btn-tertiary"}`} disabled={busy || !message.trim()}>
            {busy ? <progress className="spinner" aria-label={t.common.busy} /> : <LightningIcon size={16} weight="fill" />}
            <span>{busy ? (c.activeRun?.status === "ANALYZING" || c.isExtractingFile ? t.notice.checking : t.common.busy) : t.notice.check}</span>
          </button>
        </div>
      </form>
    </section>
  );
}
