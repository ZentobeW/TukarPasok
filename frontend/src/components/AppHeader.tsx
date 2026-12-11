"use client";

import { useEffect, useState } from "react";
import { useC } from "@/components/console-context";
import {
  FlagGb,
  FlagId,
  IconFactory,
  IconHistory,
  IconMonitor,
  IconMoon,
  IconRefresh,
  IconReset,
  IconSun,
  IconWorkspace,
} from "@/components/icons";
import { useLang } from "@/lib/i18n";
import type { DockView } from "@/lib/useConsole";

type ThemeChoice = "system" | "light" | "dark";

function useThemeChoice(): [ThemeChoice, (t: ThemeChoice) => void] {
  const [theme, setTheme] = useState<ThemeChoice>("system");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("tukarpasok_theme");
      if (saved === "light" || saved === "dark") setTheme(saved);
    } catch {
      /* ignore */
    }
  }, []);

  const apply = (next: ThemeChoice) => {
    setTheme(next);
    const root = document.documentElement;
    try {
      if (next === "system") {
        root.removeAttribute("data-theme");
        window.localStorage.removeItem("tukarpasok_theme");
      } else {
        root.setAttribute("data-theme", next);
        window.localStorage.setItem("tukarpasok_theme", next);
      }
    } catch {
      /* ignore */
    }
  };

  return [theme, apply];
}

export function AppHeader() {
  const c = useC();
  const { t, lang, setLang, locale } = useLang();
  const [theme, setTheme] = useThemeChoice();

  const nav: Array<{ id: DockView; label: string; icon: React.ReactNode; count?: number }> = [
    { id: "workspace", label: t.nav.workspace, icon: <IconWorkspace size={18} /> },
    { id: "suppliers", label: t.nav.mills, icon: <IconFactory size={18} />, count: c.suppliers.length },
    { id: "history", label: t.nav.history, icon: <IconHistory size={18} />, count: c.runHistory.length },
  ];

  const connection = !c.backendChecked
    ? { tone: "text-muted", dot: "bg-control", label: t.header.checking }
    : c.isLiveBackend
      ? { tone: "text-success", dot: "bg-success", label: t.header.connected }
      : { tone: "text-error", dot: "bg-error", label: t.header.offline };

  return (
    <header className="border-b border-border bg-surface">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3 sm:px-6">
        <div className="flex items-baseline gap-3">
          <span className="text-[19px] font-bold tracking-tight" style={{ fontStretch: "118%" }}>
            {t.brand.name}
          </span>
          <span className="hidden text-[13px] text-muted sm:inline">{t.brand.tagline}</span>
        </div>

        <nav aria-label={t.nav.label} className="order-last w-full md:order-none md:w-auto">
          <ul className="flex gap-1">
            {nav.map((item) => {
              const active = c.dockView === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => c.setDockView(item.id)}
                    aria-current={active ? "page" : undefined}
                    className={`btn btn-sm btn-ghost relative gap-2 ${active ? "text-fg" : "text-muted"}`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                    {typeof item.count === "number" ? (
                      <span className="num text-[12px] text-muted">{item.count}</span>
                    ) : null}
                    {active ? (
                      <span aria-hidden="true" className="absolute inset-x-2 -bottom-[13px] h-[3px] bg-accent" />
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="ml-auto flex flex-wrap items-center gap-2.5">
          <span className={`status ${connection.tone}`} title={c.isLiveBackend ? `Supabase · ${c.backendHealth.model}` : undefined}>
            <span aria-hidden="true" className={`h-2 w-2 rounded-full ${connection.dot}`} />
            <span>{connection.label}</span>
          </span>

          <div className="flex items-center gap-1.5 rounded-[6px] border border-border bg-surface-2 py-0.5 pl-2.5 pr-0.5" title={t.header.fxSource[c.fxSourceLabel]}>
            <span className="text-[12px] text-muted">{t.header.fxPair}</span>
            <span className="num text-[13.5px] font-semibold">
              {Number(c.fxInput || 0).toLocaleString(locale, { maximumFractionDigits: 0 })}
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm !min-h-7 !rounded-[6px] !px-1.5"
              onClick={c.handleRefreshLiveFx}
              disabled={c.isFetchingFx}
              aria-label={t.header.refreshFx}
              title={t.header.refreshFx}
            >
              {c.isFetchingFx ? <progress className="spinner" aria-label={t.common.loading} /> : <IconRefresh size={16} />}
            </button>
          </div>

          <div className="seg" role="group" aria-label={t.header.langGroup}>
            <button type="button" aria-pressed={lang === "id"} onClick={() => setLang("id")} aria-label={t.header.langId} title={t.header.langId}>
              <FlagId />
            </button>
            <button type="button" aria-pressed={lang === "en"} onClick={() => setLang("en")} aria-label={t.header.langEn} title={t.header.langEn}>
              <FlagGb />
            </button>
          </div>

          <div className="seg" role="group" aria-label={t.header.themeGroup}>
            {(
              [
                ["light", <IconSun key="l" size={16} />, t.header.themeLight],
                ["system", <IconMonitor key="s" size={16} />, t.header.themeSystem],
                ["dark", <IconMoon key="d" size={16} />, t.header.themeDark],
              ] as const
            ).map(([value, icon, label]) => (
              <button key={value} type="button" aria-pressed={theme === value} onClick={() => setTheme(value)} aria-label={label} title={label}>
                {icon}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="seg" role="group" aria-label={t.header.roleGroup}>
              <button
                type="button"
                aria-pressed={c.activeRole === "OPERATOR"}
                onClick={() => c.setActiveRole("OPERATOR")}
                title={t.header.roleStaffName}
              >
                {t.header.roleStaff}
              </button>
              <button
                type="button"
                aria-pressed={c.activeRole === "APPROVER"}
                onClick={() => c.setActiveRole("APPROVER")}
                title={t.header.roleManagerName}
              >
                {t.header.roleManager}
              </button>
            </div>
          </div>

          <button type="button" className="btn btn-ghost btn-sm" onClick={c.handleResetWorkspace} title={t.header.resetLabel}>
            <IconReset size={16} />
            <span>{t.header.reset}</span>
          </button>
        </div>
      </div>
    </header>
  );
}

export function OfflineBanner() {
  const c = useC();
  const { t } = useLang();
  if (!c.backendChecked || (c.isLiveBackend && !c.backendError)) return null;

  return (
    <div role="status" className="border-b border-warning-ink bg-warning-bg text-warning-ink">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-[13.5px] sm:px-6">
        <p>
          <strong>{t.offline.title}</strong>{" "}
          {c.backendError ? `${t.offline.failed} (${c.backendError}),` : t.offline.unreachable} {t.offline.rest}
        </p>
        <button type="button" className="btn btn-tertiary btn-sm" onClick={c.handleRetryBackend} disabled={c.isRetryingBackend}>
          {c.isRetryingBackend ? t.offline.retrying : t.offline.retry}
        </button>
      </div>
    </div>
  );
}
