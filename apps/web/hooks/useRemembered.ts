"use client";
import { useCallback, useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
const KEY = "agent-fleet.last";

export interface Remembered {
  account_id?: string;
  model?: string;
  folder?: string;
  mode?: "read" | "edit" | "auto";
}

let cache: { text: string; value: Remembered } = { text: "{}", value: {} };
const EMPTY: Remembered = {};

function read(): Remembered {
  let text = "{}";
  try {
    text = window.localStorage.getItem(KEY) ?? "{}";
  } catch {
    // Storage can be blocked.
  }
  if (text !== cache.text) {
    try {
      cache = { text, value: JSON.parse(text) as Remembered };
    } catch {
      cache = { text, value: {} };
    }
  }
  return cache.value;
}

/** The last account, model, folder and mode of this browser. */
export function useRemembered(): [Remembered, (change: Remembered) => void] {
  const value = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    read,
    () => EMPTY,
  );
  const set = useCallback((change: Remembered) => {
    try {
      window.localStorage.setItem(KEY, JSON.stringify({ ...read(), ...change }));
    } catch {
      // The choice is then not remembered.
    }
    listeners.forEach((l) => l());
  }, []);
  return [value, set];
}
