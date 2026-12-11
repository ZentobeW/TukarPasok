"use client";

import { useState } from "react";
import { DecisionPanel } from "@/components/DecisionPanel";
import { NoticePanel } from "@/components/NoticePanel";
import { TracePanel } from "@/components/TracePanel";

export function Workspace() {
  const [traceOpen, setTraceOpen] = useState(true);

  return (
    <div
      className={`grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(300px,360px)_minmax(0,1fr)] ${
        traceOpen ? "xl:grid-cols-[minmax(300px,360px)_minmax(0,1fr)_minmax(280px,340px)]" : "xl:grid-cols-[minmax(300px,360px)_minmax(0,1fr)_56px]"
      }`}
    >
      <NoticePanel />
      <DecisionPanel />
      <div className="lg:col-span-2 xl:col-span-1">
        <TracePanel open={traceOpen} onToggle={() => setTraceOpen((v) => !v)} />
      </div>
    </div>
  );
}
