"use client";
// Light or dark theme. The choice is stored in localStorage; dark is the default.
import { useCallback, useSyncExternalStore } from "react";

export type Theme = "dark" | "light";
export const THEME_KEY = "agent-fleet.theme";

/** Runs in <head> before the first paint, so the page never flashes the wrong theme. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem("${THEME_KEY}");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t;}catch(e){}`;

const listeners = new Set<() => void>();

function read(): Theme {
  if (typeof document === "undefined") return "dark";
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useTheme(): [Theme, (theme: Theme) => void] {
  const theme = useSyncExternalStore(subscribe, read, () => "dark" as Theme);
  const setTheme = useCallback((next: Theme) => {
    document.documentElement.dataset.theme = next;
    try {
      window.localStorage.setItem(THEME_KEY, next);
    } catch {
      // Storage can be blocked; the theme still changes for this page.
    }
    listeners.forEach((l) => l());
  }, []);
  return [theme, setTheme];
}
