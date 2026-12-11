"use client";

import { MobileTabBar, OfflineBanner, Rail } from "@/components/AppHeader";
import { ConsoleProvider, useC } from "@/components/console-context";
import { HistoryView } from "@/components/HistoryView";
import { MillsView } from "@/components/MillsView";
import { RfqSheet } from "@/components/RfqSheet";
import { TooltipLayer } from "@/components/Tooltip";
import { Workspace } from "@/components/Workspace";

function Shell() {
  const c = useC();

  return (
    <>
      <div className="app-root min-h-dvh md:grid md:grid-cols-[64px_minmax(0,1fr)] lg:grid-cols-[72px_minmax(0,1fr)]">
        <Rail />
        <div className="flex min-w-0 flex-col">
          <OfflineBanner />
          <main
            id="main"
            className="mx-auto w-full max-w-[1440px] flex-1 px-4 pb-[calc(88px+env(safe-area-inset-bottom))] pt-4 md:px-7 md:pb-16 md:pt-7 lg:px-10 lg:pt-9"
          >
            {c.dockView === "suppliers" ? <MillsView /> : c.dockView === "history" ? <HistoryView /> : <Workspace />}
          </main>
        </div>
        <MobileTabBar />
      </div>
      <RfqSheet />
      <TooltipLayer />
      <p role="status" aria-live="polite" className="sr-only">
        {c.announcement}
      </p>
    </>
  );
}

export function App() {
  return (
    <ConsoleProvider>
      <Shell />
    </ConsoleProvider>
  );
}
