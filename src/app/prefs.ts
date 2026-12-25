import { create } from "zustand";
import type { PresetName } from "@/core/engine/types";

export type ThemePreference = "system" | "light" | "dark";
export type OrientationPreference = "auto" | "white" | "black";
/** "auto" = the spec D7 default for this machine; a number is a fixed engine count (1-4). */
export type WorkerCountPreference = "auto" | 1 | 2 | 3 | 4;

export interface Preferences {
  theme: ThemePreference;
  /** "auto" puts the configured user's colour at the bottom. */
  boardOrientation: OrientationPreference;
  chesscomUsername: string;
  /** Analysis preset (docs/DATA_MODELS.md §10). */
  analysisPreset: PresetName;
  /** Number of engines analysing in parallel (docs/TECHNICAL_ARCHITECTURE.md D7, user-configurable). */
  workerCount: WorkerCountPreference;
  /**
   * Show the experimental labels Great and Brilliant (Phase 3 Stage 2 decision). Display only: when
   * off they are shown as Best; the stored review and accuracy are the same either way.
   */
  showExperimentalLabels: boolean;
  /** Show Chess.com's reported accuracy next to ours when the game has it (F4.7, decision U6). */
  showChesscomAccuracy: boolean;
  /** Batch analysis (Phase 4): how many of the latest games to bring up to date (1 to 200). */
  batchSize: number;
  /** Batch analysis preset (decision Q2: Quick by default). */
  batchPreset: "quick" | "standard";
  /** The coach's wording level (Phase 5): the facts are the same at every level. */
  coachLevel: "beginner" | "intermediate" | "advanced";
  /** The Gemini model id (editable: model names change). */
  geminiModel: string;
  /** The player has seen what the coach sends and agreed to send it to Google (asked once, before the first call). */
  coachConsent: boolean;
  /** Prices per million tokens (your own figures, from Google's price list) for the usage estimate; 0 = not set. */
  priceInPerMillion: number;
  priceOutPerMillion: number;
}

interface PreferencesStore extends Preferences {
  update: (patch: Partial<Preferences>) => void;
}

const STORAGE_KEY = "prefs.v1";
/** A price per million tokens: a non-negative finite number, otherwise 0 (not set). */
const price = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0);

const DEFAULTS: Preferences = {
  theme: "system",
  boardOrientation: "auto",
  chesscomUsername: "",
  analysisPreset: "standard",
  workerCount: "auto",
  showExperimentalLabels: false,
  showChesscomAccuracy: false,
  batchSize: 50,
  batchPreset: "quick",
  coachLevel: "intermediate",
  geminiModel: "gemini-helium",
  coachConsent: false,
  priceInPerMillion: 0,
  priceOutPerMillion: 0,
};

/** Reads saved preferences; storage may be unavailable (private mode, blocked site data). */
function load(): Preferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULTS;
    const saved = JSON.parse(raw) as Partial<Preferences>;
    return {
      theme: ["system", "light", "dark"].includes(saved.theme ?? "") ? saved.theme! : DEFAULTS.theme,
      boardOrientation: ["auto", "white", "black"].includes(saved.boardOrientation ?? "")
        ? saved.boardOrientation!
        : DEFAULTS.boardOrientation,
      chesscomUsername: typeof saved.chesscomUsername === "string" ? saved.chesscomUsername : "",
      analysisPreset: ["quick", "standard", "deep"].includes(saved.analysisPreset ?? "")
        ? saved.analysisPreset!
        : DEFAULTS.analysisPreset,
      workerCount: (["auto", 1, 2, 3, 4] as unknown[]).includes(saved.workerCount) ? saved.workerCount! : DEFAULTS.workerCount,
      showExperimentalLabels: typeof saved.showExperimentalLabels === "boolean" ? saved.showExperimentalLabels : DEFAULTS.showExperimentalLabels,
      showChesscomAccuracy: typeof saved.showChesscomAccuracy === "boolean" ? saved.showChesscomAccuracy : DEFAULTS.showChesscomAccuracy,
      batchSize: typeof saved.batchSize === "number" && Number.isFinite(saved.batchSize) ? Math.min(200, Math.max(1, Math.round(saved.batchSize))) : DEFAULTS.batchSize,
      batchPreset: saved.batchPreset === "standard" ? "standard" : "quick",
      coachLevel: ["beginner", "intermediate", "advanced"].includes(saved.coachLevel ?? "") ? saved.coachLevel! : DEFAULTS.coachLevel,
      geminiModel: typeof saved.geminiModel === "string" && saved.geminiModel.trim() !== "" ? saved.geminiModel.trim() : DEFAULTS.geminiModel,
      coachConsent: saved.coachConsent === true,
      priceInPerMillion: price(saved.priceInPerMillion),
      priceOutPerMillion: price(saved.priceOutPerMillion),
    };
  } catch {
    return DEFAULTS;
  }
}

function save(prefs: Preferences): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Preferences are a convenience; the app works without persisting them.
  }
}

export const usePreferences = create<PreferencesStore>((set, get) => ({
  ...load(),
  update: (patch) => {
    set(patch);
    const { theme, boardOrientation, chesscomUsername, analysisPreset, workerCount, showExperimentalLabels, showChesscomAccuracy, batchSize, batchPreset, coachLevel, geminiModel, coachConsent, priceInPerMillion, priceOutPerMillion } = get();
    save({ theme, boardOrientation, chesscomUsername, analysisPreset, workerCount, showExperimentalLabels, showChesscomAccuracy, batchSize, batchPreset, coachLevel, geminiModel, coachConsent, priceInPerMillion, priceOutPerMillion });
  },
}));
