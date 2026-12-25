import { create } from "zustand";
import { buildMoveFacts, buildSummaryFacts } from "@/core/coach/facts";
import { movePrompt, summaryPrompt, systemPrompt, type PatternFacts, type PlanFacts } from "@/core/coach/prompts";
import type { GameSummary, MoveExplanation, PatternNarrative, TrainingPlan } from "@/core/coach/schemas";
import type { CoachLevel } from "@/core/coach/types";
import type { GameRecord } from "@/core/game/types";
import type { GameReview } from "@/core/review";
import { GEMINI_ORIGIN, GeminiProvider } from "@/infra/llm/gemini";
import { getRepositories, reportStorageError } from "../storage";
import { usePreferences } from "../prefs";
import { CoachService, type CoachResult } from "./coachService";
import { useCoachKey } from "./keyStore";

/**
 * The coach's state for the pages: one entry per request, so a text is asked for once and shown again
 * without a call (the service also caches it in storage). Nothing is sent until the player asks.
 */

export interface CoachEntry<T> {
  status: "loading" | "done";
  result?: CoachResult<T>;
}

type Entries = Record<string, CoachEntry<unknown>>;

interface CoachStore {
  entries: Entries;
  explainMove: (game: GameRecord, review: GameReview, ply: number, username: string) => Promise<void>;
  summarize: (game: GameRecord, review: GameReview, username: string) => Promise<void>;
  describePatterns: (key: string, facts: PatternFacts) => Promise<void>;
  planTraining: (key: string, facts: PlanFacts) => Promise<void>;
  /** Forgets what is shown (the cached texts stay in storage). */
  reset: () => void;
}

const service = new CoachService({
  provider: () => {
    const { apiKey } = useCoachKey.getState();
    return apiKey ? new GeminiProvider({ apiKey }) : undefined;
  },
  model: () => usePreferences.getState().geminiModel,
  repositories: getRepositories,
  onStorageError: reportStorageError,
});

let aborter = new AbortController();

export const moveKey = (gameId: string, ply: number, level: CoachLevel) => `move:${gameId}:${ply}:${level}`;
export const summaryKey = (gameId: string, level: CoachLevel) => `summary:${gameId}:${level}`;

export const useCoach = create<CoachStore>((set, get) => {
  const run = async <T>(key: string, work: (signal: AbortSignal) => Promise<CoachResult<T>>) => {
    if (get().entries[key]?.status === "loading") return;
    const signal = aborter.signal;
    set((s) => ({ entries: { ...s.entries, [key]: { status: "loading" } } }));
    const result = await work(signal);
    set((s) => ({ entries: { ...s.entries, [key]: { status: "done", result } } }));
  };
  return {
    entries: {},
    explainMove: (game, review, ply, username) => {
      const level = usePreferences.getState().coachLevel;
      const built = buildMoveFacts(game, review, ply, level, { username });
      if (!built) return Promise.resolve();
      return run<MoveExplanation>(moveKey(game.id, ply, level), (signal) => service.explainMove(built.facts, game.id, signal));
    },
    summarize: (game, review, username) => {
      const level = usePreferences.getState().coachLevel;
      const built = buildSummaryFacts(game, review, level, { username });
      if (!built) return Promise.resolve();
      return run<GameSummary>(summaryKey(game.id, level), (signal) => service.summarizeGame(built.facts, game.id, signal));
    },
    describePatterns: (key, facts) => run<PatternNarrative>(key, (signal) => service.describePatterns(facts, signal)),
    planTraining: (key, facts) => run<TrainingPlan>(key, (signal) => service.trainingPlan(facts, signal)),
    reset: () => {
      aborter.abort();
      aborter = new AbortController();
      set({ entries: {} });
    },
  };
});

/** What a request would send, shown before the first call and on demand ("What is sent"). */
export interface SentPreview {
  provider: string;
  endpoint: string;
  model: string;
  system: string;
  user: string;
}

export function previewMove(game: GameRecord, review: GameReview, ply: number, username: string): SentPreview | undefined {
  const { coachLevel, geminiModel } = usePreferences.getState();
  const built = buildMoveFacts(game, review, ply, coachLevel, { username });
  if (!built) return undefined;
  const prompt = movePrompt(built.facts);
  return { provider: "Google Gemini", endpoint: `${GEMINI_ORIGIN}/v1beta/models/${geminiModel}:generateContent`, model: geminiModel, ...prompt };
}

export function previewSummary(game: GameRecord, review: GameReview, username: string): SentPreview | undefined {
  const { coachLevel, geminiModel } = usePreferences.getState();
  const built = buildSummaryFacts(game, review, coachLevel, { username });
  if (!built) return undefined;
  const prompt = summaryPrompt(built.facts);
  return { provider: "Google Gemini", endpoint: `${GEMINI_ORIGIN}/v1beta/models/${geminiModel}:generateContent`, model: geminiModel, ...prompt };
}

export function previewText(user: string): SentPreview {
  const { coachLevel, geminiModel } = usePreferences.getState();
  return { provider: "Google Gemini", endpoint: `${GEMINI_ORIGIN}/v1beta/models/${geminiModel}:generateContent`, model: geminiModel, system: systemPrompt(coachLevel), user };
}
