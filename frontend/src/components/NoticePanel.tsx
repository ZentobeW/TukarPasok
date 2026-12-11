"use client";

import { useId } from "react";
import { useC } from "@/components/console-context";
import { IconAlert, IconChevron, IconChevronDown, IconFactory, IconFile, IconPackage, IconUpload, IconZap } from "@/components/icons";
import { useLang } from "@/lib/i18n";

export function NoticePanel() {
  const c = useC();
  const { t, locale } = useLang();
  const ids = { bom: useId(), msg: useId(), fx: useId(), alert: useId(), floor: useId(), file: useId() };
  const bom = c.selectedBom;
  const message = c.signalDrafts[bom.bomCode] ?? "";
  const busy = Boolean(c.activePhaseText) || c.isExtractingFile;

  return (
    <section aria-labelledby="notice-title" className="panel flex flex-col">
      <h2 id="notice-title" className="border-b border-border px-4 py-3 text-[17px]">
        {t.notice.title}
      </h2>

      <form onSubmit={c.handleAnalyzeSubmit} className="flex flex-1 flex-col gap-4 p-4">
        <div>
          <label htmlFor={ids.bom} className="label">
            {t.notice.order}
          </label>
          <div className="relative">
            <select id={ids.bom} className="field appearance-none pr-9" value={bom.bomCode} onChange={(e) => c.handleSelectBom(e.target.value)}>
              {c.boms.map((b) => (
                <option key={b.bomCode} value={b.bomCode}>
                  {b.productName}
                </option>
              ))}
            </select>
            <IconChevronDown size={18} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-muted" />
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted">
            <span className="flex items-center gap-1.5">
              <IconFactory size={15} />
              {bom.factoryName.replace(" (Synthetic)", "")}
            </span>
            <span className="flex items-center gap-1.5">
              <IconPackage size={15} />
              <span className="num">{bom.batchUnits.toLocaleString(locale)}</span> {bom.unitLabel}
            </span>
          </div>
        </div>

        <div>
          <label htmlFor={ids.msg} className="label">
            {t.notice.message}
          </label>
          <textarea
            id={ids.msg}
            className="field min-h-[124px] resize-y leading-relaxed"
            value={message}
            maxLength={2000}
            onChange={(e) => c.setSignalDrafts((prev) => ({ ...prev, [bom.bomCode]: e.target.value }))}
          />
          {message.length > 1800 ? <p className="hint num mt-1 text-right">{message.length}/2000</p> : null}
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!c.isDraggingFile) c.setIsDraggingFile(true);
          }}
          onDragLeave={() => c.setIsDraggingFile(false)}
          onDrop={(e) => {
            e.preventDefault();
            c.setIsDraggingFile(false);
            void c.handleFileUpload(e.dataTransfer.files?.[0] ?? null);
          }}
          className={`rounded-[6px] border border-dashed ${c.isDraggingFile ? "border-accent-ink bg-accent-bg" : "border-control"}`}
        >
          <input
            ref={c.fileInputRef}
            id={ids.file}
            type="file"
            accept="image/png,image/jpeg,image/webp,application/pdf"
            className="sr-only"
            onChange={(e) => void c.handleFileUpload(e.target.files?.[0] ?? null)}
          />
          <label htmlFor={ids.file} title={t.notice.uploadShort} className="flex cursor-pointer items-center gap-3 px-3 py-3 text-[13.5px] font-semibold">
            <span aria-hidden="true" className="text-muted">
              {c.isExtractingFile ? <progress className="spinner" /> : <IconUpload />}
            </span>
            {c.isDraggingFile ? t.notice.dropHere : c.isExtractingFile ? t.notice.reading : t.notice.upload}
          </label>
          {c.uploadedFileInfo ? (
            <p className="flex items-center gap-2 border-t border-border px-3 py-2 text-[12.5px]" title={`${t.notice.readBy} ${c.uploadedFileInfo.engine}`}>
              <IconFile size={16} className="shrink-0 text-muted" />
              <span className="truncate font-semibold">{c.uploadedFileInfo.filename}</span>
            </p>
          ) : null}
          {c.uploadError ? (
            <p role="alert" className="border-t border-border px-3 py-2 text-[12.5px] font-semibold text-error">
              {c.uploadError}
            </p>
          ) : null}
        </div>

        <details className="group rounded-[6px] border border-border">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 text-[13.5px] font-semibold [&::-webkit-details-marker]:hidden">
            <span>{t.notice.settings}</span>
            <span className="flex items-center gap-2">
              {c.isFxThresholdBreached ? (
                <span className="text-accent-ink" title={t.notice.aboveAlert}>
                  <IconAlert size={16} />
                  <span className="sr-only">{t.notice.aboveAlert}</span>
                </span>
              ) : null}
              <IconChevron size={16} className="text-muted transition-transform group-open:rotate-90" />
            </span>
          </summary>
          <div className="grid grid-cols-1 gap-3 border-t border-border p-3 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
            <div>
              <label htmlFor={ids.fx} className="label">
                {t.notice.fxRate}
              </label>
              <input id={ids.fx} className="field num" inputMode="numeric" value={c.fxInput} onChange={(e) => c.setFxInput(e.target.value)} />
            </div>
            <div>
              <label htmlFor={ids.alert} className="label">
                {t.notice.fxAlert}
              </label>
              <input id={ids.alert} className="field num" inputMode="numeric" value={c.fxThresholdInput} onChange={(e) => c.setFxThresholdInput(e.target.value)} />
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
        </details>

        {c.standingPolicies.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5" aria-label={t.notice.rules}>
            {c.standingPolicies.map((p) => (
              <li key={p.id} className="rounded-[6px] bg-surface-2 px-2 py-1 text-[12.5px]">
                {p.rawText}
              </li>
            ))}
          </ul>
        ) : null}

        <button type="submit" className="btn btn-secondary mt-auto w-full" disabled={busy}>
          {busy ? <progress className="spinner" aria-label={t.common.busy} /> : <IconZap size={18} />}
          <span>{busy ? (c.activeRun?.status === "ANALYZING" || c.isExtractingFile ? t.notice.checking : t.common.busy) : t.notice.check}</span>
        </button>
      </form>
    </section>
  );
}
