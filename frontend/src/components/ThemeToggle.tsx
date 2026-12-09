"use client";

import { useEffect } from "react";
import { MoonIcon, SunIcon } from "@/components/Icons";

const STORAGE_KEY = "color-scheme";

function getSystemScheme(): "light" | "dark" {
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyMetaScheme(value: "light" | "dark" | null) {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.content = value ?? "light dark";
  }
}

export function ThemeToggle() {
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) return;
      const next =
        event.newValue === "light" || event.newValue === "dark" ? event.newValue : null;
      applyMetaScheme(next);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  function handleToggle() {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(STORAGE_KEY);
    } catch {
      stored = null;
    }

    const system = getSystemScheme();
    const currentRendered: "light" | "dark" =
      stored === "light" || stored === "dark" ? stored : system;
    const target: "light" | "dark" = currentRendered === "dark" ? "light" : "dark";

    try {
      if (target === system) {
        localStorage.removeItem(STORAGE_KEY);
        applyMetaScheme(null);
      } else {
        localStorage.setItem(STORAGE_KEY, target);
        applyMetaScheme(target);
      }
    } catch {
      applyMetaScheme(target);
    }
  }

  return (
    <button
      type="button"
      onClick={handleToggle}
      className="btn-transition inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 font-mono-tabular text-[11px] font-medium uppercase text-[var(--ink-primary)] hover:bg-[var(--bg-well)]"
    >
      <span className="theme-label-dark items-center gap-1.5">
        <MoonIcon className="h-3.5 w-3.5" />
        <span>Dark</span>
      </span>
      <span className="theme-label-light items-center gap-1.5">
        <SunIcon className="h-3.5 w-3.5" />
        <span>Light</span>
      </span>
    </button>
  );
}
