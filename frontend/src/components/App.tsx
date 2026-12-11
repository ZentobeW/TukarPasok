"use client";

import { AppHeader, OfflineBanner } from "@/components/AppHeader";
import { ConsoleProvider, useC } from "@/components/console-context";
import { HistoryView } from "@/components/HistoryView";
import { MillsView } from "@/components/MillsView";
import { RfqSheet } from "@/components/RfqSheet";
import { Workspace } from "@/components/Workspace";
import { useLang } from "@/lib/i18n";

function Shell() {
  const c = useC();
  const { t } = useLang();

  return (
    <>
      <div className="app-root flex min-h-dvh flex-col">
        <AppHeader />
        <OfflineBanner />
        <main id="main" className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-5 sm:px-6">
          {c.dockView === "suppliers" ? <MillsView /> : c.dockView === "history" ? <HistoryView /> : <Workspace />}
        </main>
        <footer className="mx-auto w-full max-w-[1600px] px-4 pb-6 pt-2 text-[12px] text-muted sm:px-6">
          TukarPasok · Tech League 2026, GDGoC IPB University · {t.header.synthetic}
        </footer>
      </div>
      <RfqSheet />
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
