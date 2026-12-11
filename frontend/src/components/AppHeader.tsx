"use client";

import { useEffect, useState } from "react";
import { useC } from "@/components/console-context";
import {
  FlagGb,
  FlagId,
  IconCloudCheck,
  IconCloudOff,
  IconFactory,
  IconHistory,
  IconMonitor,
  IconMoon,
  IconRefresh,
  IconReset,
  IconSettings,
  IconSun,
  IconSwap,
  IconWorkspace,
} from "@/components/icons";
import { fmt, useLang } from "@/lib/i18n";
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

  const nav: Array<{ id: DockView; label: string; icon: React.ReactNode }> = [
    { id: "workspace", label: t.nav.workspace, icon: <IconWorkspace size={18} /> },
    { id: "suppliers", label: t.nav.mills, icon: <IconFactory size={18} /> },
    { id: "history", label: t.nav.history, icon: <IconHistory size={18} /> },
  ];

  const isManager = c.activeRole === "APPROVER";
  const otherRole = isManager ? t.header.roleStaff : t.header.roleManager;
  const persona = isManager ? t.header.roleManagerName : t.header.roleStaffName;

  return (
    <header className="border-b border-border bg-surface">
      <div className="mx-auto flex max-w-[1600px] items-center gap-4 px-4 py-2.5 sm:px-6">
        <span className="text-[19px] font-bold tracking-tight" style={{ fontStretch: "118%" }}>
          {t.brand.name}
        </span>

        <nav aria-label={t.nav.label}>
          <ul className="flex gap-1">
            {nav.map((item) => {
              const active = c.dockView === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => c.setDockView(item.id)}
                    aria-current={active ? "page" : undefined}
                    title={item.label}
                    className={`btn btn-sm gap-2 ${active ? "bg-surface-2 text-fg" : "btn-ghost text-muted"}`}
                  >
                    {item.icon}
                    <span className="sr-only md:not-sr-only">{item.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="ml-auto flex items-center gap-2">
          {c.backendChecked ? (
            <span
              className={`flex h-8 w-8 items-center justify-center ${c.isLiveBackend ? "text-success" : "text-error"}`}
              title={c.isLiveBackend ? `${t.header.connectedTip} (${c.backendHealth.model})` : t.header.offlineTip}
            >
              {c.isLiveBackend ? <IconCloudCheck size={20} /> : <IconCloudOff size={20} />}
              <span className="sr-only">{c.isLiveBackend ? t.header.connected : t.header.offline}</span>
            </span>
          ) : null}

          <div className="hidden items-center gap-1.5 rounded-[6px] border border-border bg-surface-2 py-0.5 pl-2.5 pr-0.5 sm:flex" title={t.header.fxSource[c.fxSourceLabel]}>
            <span className="text-[12px] text-muted">USD/IDR</span>
            <span className="num text-[13.5px] font-semibold">{Number(c.fxInput || 0).toLocaleString(locale, { maximumFractionDigits: 0 })}</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm !min-h-7 !rounded-[4px] !px-1.5"
              onClick={c.handleRefreshLiveFx}
              disabled={c.isFetchingFx}
              aria-label={t.header.refreshFx}
              title={t.header.refreshFx}
            >
              {c.isFetchingFx ? <progress className="spinner" aria-label={t.common.loading} /> : <IconRefresh size={16} />}
            </button>
          </div>

          <button
            type="button"
            className="btn btn-tertiary btn-sm gap-2 !pl-1.5"
            onClick={() => c.setActiveRole(isManager ? "OPERATOR" : "APPROVER")}
            title={`${persona}. ${fmt(t.header.switchTo, { role: otherRole })}`}
            aria-label={`${persona}. ${fmt(t.header.switchTo, { role: otherRole })}`}
          >
            <span
              aria-hidden="true"
              className={`flex h-6 w-6 items-center justify-center rounded-full text-[11.5px] font-bold ${
                isManager ? "bg-brand text-on-brand" : "bg-surface-2 text-fg shadow-[inset_0_0_0_1px_var(--control)]"
              }`}
            >
              {isManager ? "B" : "R"}
            </span>
            <span>{isManager ? t.header.roleManager : t.header.roleStaff}</span>
            <IconSwap size={15} className="text-muted" />
          </button>

          <button
            type="button"
            popoverTarget="settings-menu"
            className="btn btn-ghost btn-sm !px-1.5"
            aria-label={t.header.settings}
            title={t.header.settings}
          >
            <IconSettings size={20} />
          </button>

          <div id="settings-menu" popover="auto" className="menu" aria-label={t.header.settings}>
            <div className="flex items-center justify-between gap-6">
              <span className="text-[13px] text-muted">{t.header.language}</span>
              <div className="seg" role="group" aria-label={t.header.langGroup}>
                <button type="button" aria-pressed={lang === "id"} onClick={() => setLang("id")} aria-label={t.header.langId} title={t.header.langId}>
                  <FlagId />
                </button>
                <button type="button" aria-pressed={lang === "en"} onClick={() => setLang("en")} aria-label={t.header.langEn} title={t.header.langEn}>
                  <FlagGb />
                </button>
              </div>
            </div>
            <div className="flex items-center justify-between gap-6">
              <span className="text-[13px] text-muted">{t.header.theme}</span>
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
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm w-full !justify-start text-error"
              popoverTarget="settings-menu"
              popoverTargetAction="hide"
              onClick={c.handleResetWorkspace}
            >
              <IconReset size={16} />
              {t.header.resetLabel}
            </button>
          </div>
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
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-2 text-[13.5px] sm:px-6">
        <p className="flex items-center gap-2">
          <IconCloudOff size={18} className="shrink-0" />
          {c.backendError ? `${t.offline.failed}: ${c.backendError}` : t.header.offlineTip}
        </p>
        <button type="button" className="btn btn-tertiary btn-sm" onClick={c.handleRetryBackend} disabled={c.isRetryingBackend}>
          <IconRefresh size={16} />
          {c.isRetryingBackend ? t.offline.retrying : t.offline.retry}
        </button>
      </div>
    </div>
  );
}
