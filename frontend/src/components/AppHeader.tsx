"use client";

import { useEffect, useState } from "react";
import {
  ArrowCounterClockwiseIcon,
  ArrowsClockwiseIcon,
  CheckIcon,
  ClockCounterClockwiseIcon,
  CloudCheckIcon,
  CloudSlashIcon,
  DesktopIcon,
  FactoryIcon,
  GearSixIcon,
  MoonIcon,
  SquaresFourIcon,
  SunIcon,
  UserSwitchIcon,
} from "@phosphor-icons/react";
import { useC } from "@/components/console-context";
import { FlagGb, FlagId, LogoMark, Wordmark } from "@/components/icons";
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

/** Icon rail on tablet and up, slim 54px utility bar on phones (nav moves to MobileTabBar). */
export function Rail() {
  const c = useC();
  const { t, lang, setLang, locale } = useLang();
  const [theme, setTheme] = useThemeChoice();
  const isManager = c.activeRole === "APPROVER";
  const otherRole = isManager ? t.header.roleStaff : t.header.roleManager;
  const persona = isManager ? t.header.roleManagerName : t.header.roleStaffName;

  const nav: Array<{ id: DockView; label: string; Icon: typeof FactoryIcon }> = [
    { id: "workspace", label: t.nav.workspace, Icon: SquaresFourIcon },
    { id: "suppliers", label: t.nav.mills, Icon: FactoryIcon },
    { id: "history", label: t.nav.history, Icon: ClockCounterClockwiseIcon },
  ];

  return (
    <aside className="sticky top-0 z-30 flex h-[54px] items-center gap-2 border-b border-border bg-bg/95 px-4 backdrop-blur-sm md:h-dvh md:flex-col md:gap-0 md:border-b-0 md:border-r md:px-0 md:py-4">
      <span className="flex items-center gap-2 md:mb-6" title="TukarPasok">
        <LogoMark size={28} />
        <Wordmark className="md:sr-only" />
      </span>

      <nav aria-label={t.nav.label} className="hidden md:block">
        <ul className="flex flex-col gap-2">
          {nav.map(({ id, label, Icon }) => {
            const active = c.dockView === id;
            return (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => c.setDockView(id)}
                  aria-current={active ? "page" : undefined}
                  aria-label={label}
                  data-tip={label}
                  data-tip-side="right"
                  className={`btn btn-icon h-10 w-10 rounded-[10px] ${active ? "bg-surface-2 text-fg shadow-[inset_0_0_0_1px_var(--border)]" : "btn-ghost"}`}
                >
                  <Icon size={20} weight={active ? "fill" : "regular"} />
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Mobile compact right utility cluster: live FX + persona + settings (44px hit areas via CSS). */}
      <div className="ml-auto flex items-center gap-1.5 md:ml-0 md:mt-auto md:flex-col md:gap-2">
        <button
          type="button"
          onClick={c.handleRefreshLiveFx}
          disabled={c.isFetchingFx}
          className="flex h-8 items-center gap-1.5 rounded-[8px] border border-border bg-surface px-2.5 text-[12.5px] font-semibold md:hidden"
          aria-label={t.header.refreshFx}
        >
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${c.fxSourceLabel === "live" ? "bg-accent" : "bg-muted/45"}`}
          />
          <span className="num">{Number(c.fxInput || 0).toLocaleString(locale, { maximumFractionDigits: 2 })}</span>
          {c.isFetchingFx ? (
            <progress className="spinner !size-3" aria-label={t.common.loading} />
          ) : c.fxJustRefreshed ? (
            <CheckIcon size={13} weight="bold" className="text-accent-ink" />
          ) : (
            <ArrowsClockwiseIcon size={13} className="text-muted" />
          )}
        </button>

        <button
          type="button"
          className="flex h-8 w-8 items-center justify-center rounded-full md:hidden"
          onClick={() => c.setActiveRole(isManager ? "OPERATOR" : "APPROVER")}
          aria-label={`${persona}. ${fmt(t.header.switchTo, { role: otherRole })}`}
        >
          <span aria-hidden="true" className="avatar !h-8 !w-8" data-role={c.activeRole}>
            {isManager ? "B" : "R"}
          </span>
        </button>

        {c.backendChecked ? (
          <span
            className={`hidden h-10 w-10 items-center justify-center md:flex ${c.isLiveBackend ? "text-muted" : "text-warn"}`}
            data-tip={c.isLiveBackend ? `${t.header.connectedTip} (${c.backendHealth.model})` : t.header.offlineTip}
            data-tip-side="right"
            tabIndex={0}
            aria-label={c.isLiveBackend ? t.header.connected : t.header.offline}
          >
            {c.isLiveBackend ? <CloudCheckIcon size={20} /> : <CloudSlashIcon size={20} />}
          </span>
        ) : null}

        <button
          type="button"
          popoverTarget="settings-menu"
          className="btn btn-ghost btn-icon h-9 w-9 rounded-[10px] md:h-10 md:w-10"
          aria-label={t.header.settings}
          data-tip={t.header.settings}
          data-tip-side="right"
        >
          <GearSixIcon size={19} />
        </button>

        <div id="settings-menu" popover="auto" className="menu" data-side="right" aria-label={t.header.settings}>
          <div className="menu-row">
            <span className="text-muted">{t.header.language}</span>
            <div className="seg" role="group" aria-label={t.header.langGroup}>
              <button type="button" aria-pressed={lang === "id"} onClick={() => setLang("id")} aria-label={t.header.langId}>
                <FlagId size={16} />
                ID
              </button>
              <button type="button" aria-pressed={lang === "en"} onClick={() => setLang("en")} aria-label={t.header.langEn}>
                <FlagGb size={16} />
                EN
              </button>
            </div>
          </div>
          <div className="menu-row">
            <span className="text-muted">{t.header.theme}</span>
            <div className="seg" role="group" aria-label={t.header.themeGroup}>
              {(
                [
                  ["light", SunIcon, t.header.themeLight],
                  ["system", DesktopIcon, t.header.themeSystem],
                  ["dark", MoonIcon, t.header.themeDark],
                ] as const
              ).map(([value, Icon, label]) => (
                <button key={value} type="button" aria-pressed={theme === value} onClick={() => setTheme(value)} aria-label={label}>
                  <Icon size={16} />
                </button>
              ))}
            </div>
          </div>
          <div className="my-1 h-px bg-border" />
          <button
            type="button"
            className="menu-row w-full !justify-start text-danger hover:bg-danger-soft"
            popoverTarget="settings-menu"
            popoverTargetAction="hide"
            onClick={c.handleResetWorkspace}
          >
            <ArrowCounterClockwiseIcon size={16} />
            {t.header.resetLabel}
          </button>
        </div>
      </div>
    </aside>
  );
}

/** Thumb-zone labeled bottom navigation bar for phones (<768px). */
export function MobileTabBar() {
  const c = useC();
  const { t } = useLang();

  const nav: Array<{ id: DockView; label: string; Icon: typeof FactoryIcon }> = [
    { id: "workspace", label: t.nav.workspace, Icon: SquaresFourIcon },
    { id: "suppliers", label: t.nav.mills, Icon: FactoryIcon },
    { id: "history", label: t.nav.history, Icon: ClockCounterClockwiseIcon },
  ];

  return (
    <nav
      aria-label={t.nav.label}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 px-2 pb-[calc(8px+env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-sm md:hidden"
    >
      <ul className="grid grid-cols-3 gap-1.5">
        {nav.map(({ id, label, Icon }) => {
          const active = c.dockView === id;
          return (
            <li key={id}>
              <button
                type="button"
                onClick={() => c.setDockView(id)}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-[48px] w-full flex-col items-center justify-center gap-0.5 rounded-[10px] px-2 text-[11px] font-medium transition ${
                  active ? "bg-surface-2 text-fg" : "text-muted active:bg-surface-2/60"
                }`}
              >
                <Icon size={19} weight={active ? "fill" : "regular"} aria-hidden="true" />
                <span className="truncate">{label}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Page title on the left; rate and persona on the right (tablet/desktop only; mobile uses slim top bar). */
export function PageHeader({ children, meta }: { children: React.ReactNode; meta?: React.ReactNode }) {
  const c = useC();
  const { t, locale } = useLang();
  const isManager = c.activeRole === "APPROVER";
  const otherRole = isManager ? t.header.roleStaff : t.header.roleManager;
  const persona = isManager ? t.header.roleManagerName : t.header.roleStaffName;

  return (
    <header className="mb-5 flex flex-wrap items-start gap-x-6 gap-y-3 md:mb-8">
      <div className="min-w-[min(100%,240px)] flex-1">
        {children}
        {meta ? <div className="mt-1 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[12.5px] text-muted md:mt-1.5 md:text-[13px]">{meta}</div> : null}
      </div>

      <div className="hidden items-center gap-2 md:flex">
        <div
          className="flex h-9 items-center gap-1.5 rounded-[8px] border border-border bg-surface pl-3 pr-1"
          data-tip={(() => {
            const base =
              c.fxSourceLabel === "live" && c.fxProviderName
                ? `${t.header.fxSource.live} (${c.fxProviderName})`
                : t.header.fxSource[c.fxSourceLabel];
            if (!c.fxUpdatedAt) return base;
            const timeStr = new Date(c.fxUpdatedAt).toLocaleTimeString(locale, {
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            });
            return `${base} · ${timeStr}`;
          })()}
        >
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 rounded-full ${c.fxSourceLabel === "live" ? "bg-accent" : "bg-muted/45"}`}
          />
          <span className="text-[12px] text-muted">USD/IDR</span>
          <span className="num text-[13.5px] font-semibold">
            {Number(c.fxInput || 0).toLocaleString(locale, { maximumFractionDigits: 2 })}
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-icon !h-7 !w-7 !rounded-[6px]"
            onClick={c.handleRefreshLiveFx}
            disabled={c.isFetchingFx}
            aria-label={t.header.refreshFx}
          >
            {c.isFetchingFx ? (
              <progress className="spinner !size-3.5" aria-label={t.common.loading} />
            ) : c.fxJustRefreshed ? (
              <CheckIcon size={15} weight="bold" className="text-accent-ink" />
            ) : (
              <ArrowsClockwiseIcon size={15} />
            )}
          </button>
        </div>

        <button
          type="button"
          className="btn btn-tertiary !h-9 gap-2 !pl-1.5 !pr-2.5"
          onClick={() => c.setActiveRole(isManager ? "OPERATOR" : "APPROVER")}
          data-tip={fmt(t.header.switchTo, { role: otherRole })}
          aria-label={`${persona}. ${fmt(t.header.switchTo, { role: otherRole })}`}
        >
          <span aria-hidden="true" className="avatar" data-role={c.activeRole}>
            {isManager ? "B" : "R"}
          </span>
          <span>{isManager ? t.header.roleManager : t.header.roleStaff}</span>
          <UserSwitchIcon size={16} className="text-muted" />
        </button>
      </div>
    </header>
  );
}

export function OfflineBanner() {
  const c = useC();
  const { t } = useLang();
  if (!c.backendChecked || (c.isLiveBackend && !c.backendError)) return null;

  return (
    <div role="status" className="border-b border-border bg-warn-soft text-warn">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-5 py-2 text-[13px] md:px-10">
        <p className="flex items-center gap-2">
          <CloudSlashIcon size={16} className="shrink-0" />
          {c.backendError ? `${t.offline.failed}: ${c.backendError}` : t.header.offlineTip}
        </p>
        <button type="button" className="btn btn-ghost btn-sm !text-warn" onClick={c.handleRetryBackend} disabled={c.isRetryingBackend}>
          <ArrowsClockwiseIcon size={15} />
          {c.isRetryingBackend ? t.offline.retrying : t.offline.retry}
        </button>
      </div>
    </div>
  );
}
