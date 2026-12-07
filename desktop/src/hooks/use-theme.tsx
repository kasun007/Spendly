import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import type { ThemePreference } from "@/lib/types";

/**
 * Light / dark / system theme. The preference is persisted through the settings API
 * (app_settings.theme) and mirrored to localStorage so index.html can apply it before first paint.
 */

interface ThemeCtx {
  preference: ThemePreference;
  resolved: "light" | "dark";
  setPreference: (p: ThemePreference) => void;
  toggle: () => void;
}

const Ctx = createContext<ThemeCtx | null>(null);
const CACHE_KEY = "spendly.theme";
const media = () => window.matchMedia("(prefers-color-scheme: dark)");

function resolve(p: ThemePreference): "light" | "dark" {
  if (p === "system") return media().matches ? "dark" : "light";
  return p;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPref] = useState<ThemePreference>(
    () => (localStorage.getItem(CACHE_KEY) as ThemePreference | null) ?? "system",
  );
  const [resolved, setResolved] = useState(() => resolve(preference));

  useEffect(() => {
    api.getSettings().then((s) => setPref(s.theme));
  }, []);

  useEffect(() => {
    const apply = () => {
      const r = resolve(preference);
      setResolved(r);
      document.documentElement.classList.toggle("dark", r === "dark");
      document.documentElement.style.colorScheme = r;
    };
    apply();
    localStorage.setItem(CACHE_KEY, preference);
    if (preference !== "system") return;
    const m = media();
    m.addEventListener("change", apply);
    return () => m.removeEventListener("change", apply);
  }, [preference]);

  const setPreference = useCallback((p: ThemePreference) => {
    setPref(p);
    void api.setSettings({ theme: p });
  }, []);

  const toggle = useCallback(() => setPreference(resolve(preference) === "dark" ? "light" : "dark"), [preference, setPreference]);

  return <Ctx.Provider value={{ preference, resolved, setPreference, toggle }}>{children}</Ctx.Provider>;
}

export function useTheme() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useTheme must be used inside ThemeProvider");
  return ctx;
}
