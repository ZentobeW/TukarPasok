"use client";

import { createContext, useContext } from "react";
import { useConsole, type ConsoleModel } from "@/lib/useConsole";

const ConsoleContext = createContext<ConsoleModel | null>(null);

export function ConsoleProvider({ children }: { children: React.ReactNode }) {
  const model = useConsole();
  return <ConsoleContext.Provider value={model}>{children}</ConsoleContext.Provider>;
}

export function useC(): ConsoleModel {
  const ctx = useContext(ConsoleContext);
  if (!ctx) throw new Error("useC must be used inside <ConsoleProvider>");
  return ctx;
}
