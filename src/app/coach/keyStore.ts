import { create } from "zustand";

/**
 * The player's Gemini key. By default it lives in memory only and is gone when the tab closes; the
 * player can opt in to remembering it in this browser (localStorage, under its own name, not in the
 * preferences and never in an export, a log or a prompt). Docs/AI_COACH_DESIGN.md §13.
 */
const STORAGE_KEY = "coach.key.v1";

function read(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

interface KeyStore {
  apiKey: string;
  /** Whether the key is also kept in this browser. */
  remembered: boolean;
  setKey: (key: string, remember: boolean) => void;
  clearKey: () => void;
}

export const useCoachKey = create<KeyStore>((set) => {
  const saved = read();
  return {
    apiKey: saved,
    remembered: saved !== "",
    setKey: (key, remember) => {
      const trimmed = key.trim();
      try {
        if (remember && trimmed) localStorage.setItem(STORAGE_KEY, trimmed);
        else localStorage.removeItem(STORAGE_KEY);
      } catch {
        // Not remembering is always safe.
      }
      set({ apiKey: trimmed, remembered: remember && trimmed !== "" });
    },
    clearKey: () => {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        // nothing to remove
      }
      set({ apiKey: "", remembered: false });
    },
  };
});

/** The key with all but its last four characters hidden, for showing that one is set. */
export function maskKey(key: string): string {
  return key.length <= 4 ? "••••" : `••••${key.slice(-4)}`;
}
