"use client";

import { useId, useState } from "react";
import { BuildingsIcon, CaretDownIcon, PackageIcon } from "@phosphor-icons/react";
import { PageHeader } from "@/components/AppHeader";
import { useC } from "@/components/console-context";
import { DecisionPanel } from "@/components/DecisionPanel";
import { NoticePanel } from "@/components/NoticePanel";
import { TraceDrawer } from "@/components/TracePanel";
import { useLang } from "@/lib/i18n";

export function Workspace() {
  const c = useC();
  const { t, locale } = useLang();
  const bomId = useId();
  const [traceOpen, setTraceOpen] = useState(false);
  const bom = c.selectedBom;

  return (
    <>
      <PageHeader
        meta={
          <>
            <span className="flex items-center gap-1.5">
              <BuildingsIcon size={15} />
              {bom.factoryName.replace(" (Synthetic)", "")}
            </span>
            <span className="flex items-center gap-1.5">
              <PackageIcon size={15} />
              <span className="num">{bom.batchUnits.toLocaleString(locale)}</span> {bom.unitLabel}
            </span>
          </>
        }
      >
        <div className="relative -ml-2 inline-flex max-w-full items-center gap-1.5 rounded-[8px] px-2 py-0.5 has-[select:focus-visible]:outline-2 has-[select:focus-visible]:outline-[var(--focus)] has-[select:hover]:bg-surface-2 has-[select:focus-visible]:outline sm:gap-2">
          <h1 className="truncate text-[19px] sm:text-[24px] lg:text-[28px]">
            {bom.productName}
          </h1>
          <CaretDownIcon size={17} weight="bold" className="shrink-0 text-muted" />
          <label htmlFor={bomId} className="sr-only">
            {t.notice.order}
          </label>
          <select
            id={bomId}
            className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0"
            value={bom.bomCode}
            onChange={(e) => c.handleSelectBom(e.target.value)}
          >
            {c.boms.map((b) => (
              <option key={b.bomCode} value={b.bomCode}>
                {b.productName}
              </option>
            ))}
          </select>
        </div>
      </PageHeader>

      <div className="grid grid-cols-1 items-start gap-6 md:gap-8 lg:grid-cols-[minmax(320px,380px)_minmax(0,1fr)] xl:gap-12">
        <div className="order-2 lg:order-1">
          <NoticePanel />
        </div>
        <div className="order-1 min-w-0 lg:order-2">
          <DecisionPanel onOpenTrace={() => setTraceOpen(true)} />
        </div>
      </div>

      <TraceDrawer open={traceOpen} onClose={() => setTraceOpen(false)} />
    </>
  );
}
