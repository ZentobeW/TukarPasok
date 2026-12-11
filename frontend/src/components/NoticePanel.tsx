"use client";

import { useId } from "react";
import { useC } from "@/components/console-context";
import { IconChevron, IconFile, IconUpload } from "@/components/icons";
import { useLang } from "@/lib/i18n";

export function NoticePanel() {
  const c = useC();
  const { t, locale } = useLang();
  const ids = { bom: useId(), msg: useId(), fx: useId(), alert: useId(), floor: useId(), file: useId(), msgHint: useId() };
  const bom = c.selectedBom;
  const message = c.signalDrafts[bom.bomCode] ?? "";
  const busy = Boolean(c.activePhaseText) || c.isExtractingFile;

  return (
    <section aria-labelledby="notice-title" className="panel flex flex-col">
      <div className="flex items-center gap-3 border-b border-border px-4 py-3">
        <h2 id="notice-title" className="text-[17px]">
          {t.notice.title}
        </h2>
      </div>

      <form onSubmit={c.handleAnalyzeSubmit} className="flex flex-1 flex-col gap-4 p-4">
        <div>
          <label htmlFor={ids.bom} className="label">
            {t.notice.order}
          </label>
          <select id={ids.bom} className="field" value={bom.bomCode} onChange={(e) => c.handleSelectBom(e.target.value)}>
            {c.boms.map((b) => (
              <option key={b.bomCode} value={b.bomCode}>
                {b.productName}
              </option>
            ))}
          </select>
          <p className="hint mt-1.5">
            {bom.factoryName.replace(" (Synthetic)", "")} · <span className="num">{bom.batchUnits.toLocaleString(locale)}</span> {bom.unitLabel}
          </p>
        </div>

        <div>
          <label htmlFor={ids.msg} className="label">
            {t.notice.message}
          </label>
          <textarea
            id={ids.msg}
            className="field min-h-[132px] resize-y leading-relaxed"
            value={message}
            maxLength={2000}
            aria-describedby={ids.msgHint}
            onChange={(e) => c.setSignalDrafts((prev) => ({ ...prev, [bom.bomCode]: e.target.value }))}
          />
          <p id={ids.msgHint} className="hint num mt-1 text-right">
            {message.length}/2000
          </p>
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
          className={`rounded-[6px] border border-dashed px-3 py-3 ${
            c.isDraggingFile ? "border-accent-ink bg-accent-bg" : "border-control bg-surface-2"
          }`}
        >
          <input
            ref={c.fileInputRef}
            id={ids.file}
            type="file"
            accept="image/png,image/jpeg,image/webp,application/pdf"
            className="sr-only"
            onChange={(e) => void c.handleFileUpload(e.target.files?.[0] ?? null)}
          />
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="text-muted">
              {c.isExtractingFile ? <progress className="spinner" /> : <IconUpload />}
            </span>
            <div className="min-w-0 flex-1">
              <label htmlFor={ids.file} className="cursor-pointer text-[13.5px] font-semibold underline decoration-control underline-offset-4 hover:decoration-fg">
                {c.isDraggingFile ? t.notice.dropHere : c.isExtractingFile ? t.notice.reading : t.notice.upload}
              </label>
              <p className="hint mt-0.5">{t.notice.uploadShort}</p>
            </div>
          </div>
          {c.uploadedFileInfo ? (
            <p className="mt-2.5 flex items-start gap-2 border-t border-border pt-2.5 text-[12.5px]">
              <IconFile size={16} className="mt-0.5 shrink-0 text-muted" />
              <span className="min-w-0">
                <span className="font-semibold break-all">{c.uploadedFileInfo.filename}</span>
                <span className="text-muted">
                  {" "}
                  · {t.notice.readBy} {c.uploadedFileInfo.engine}
                </span>
              </span>
            </p>
          ) : null}
          {c.uploadError ? (
            <p role="alert" className="mt-2 text-[12.5px] font-semibold text-error">
              {c.uploadError}
            </p>
          ) : null}
        </div>

        <details className="group rounded-[6px] border border-border">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 text-[13.5px] font-semibold [&::-webkit-details-marker]:hidden">
            <span>{t.notice.settings}</span>
            <span className="flex items-center gap-2 font-normal">
              <span className={`text-[12px] ${c.isFxThresholdBreached ? "text-accent-ink" : "text-muted"}`}>
                {c.isFxThresholdBreached ? t.notice.aboveAlert : t.notice.belowAlert}
              </span>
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
          <div>
            <p className="eyebrow mb-1.5">{t.notice.rules}</p>
            <ul className="flex flex-col gap-1.5">
              {c.standingPolicies.map((p) => (
                <li key={p.id} className="rounded-[6px] bg-surface-2 px-2.5 py-1.5 text-[12.5px]">
                  {p.rawText}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <button type="submit" className="btn btn-secondary mt-auto w-full" disabled={busy}>
          {busy ? <progress className="spinner" aria-label={t.common.busy} /> : null}
          <span>{busy ? (c.activeRun?.status === "ANALYZING" || c.isExtractingFile ? t.notice.checking : t.common.busy) : t.notice.check}</span>
        </button>
      </form>
    </section>
  );
}
