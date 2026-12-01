"use client";
import { useCallback, useEffect, useState } from "react";

/** "simple": only the question and the answer. "detailed": agent network, timeline and tasks too. */
export type ViewMode = "simple" | "detailed";

export const VIEW_MODE_KEY = "agent-fleet.view";

function read(): ViewMode | null {
  try {
    const value = window.localStorage.getItem(VIEW_MODE_KEY);
    return value === "simple" || value === "detailed" ? value : null;
  } catch {
    return null; // storage blocked (private mode): use the default
  }
}

/** The dashboard view, remembered in this browser. Simple is the default for new users. */
export function useViewMode(): [ViewMode, (mode: ViewMode) => void] {
  const [mode, setMode] = useState<ViewMode>("simple");
  useEffect(() => {
    // Read after mount, so the server render and the first client render match.
    const stored = read();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one sync from browser storage after mount
    if (stored) setMode(stored);
  }, []);
  const change = useCallback((next: ViewMode) => {
    setMode(next);
    try {
      window.localStorage.setItem(VIEW_MODE_KEY, next);
    } catch {
      // not saved; the choice still applies to this page
    }
  }, []);
  return [mode, change];
}
