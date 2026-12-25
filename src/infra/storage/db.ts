import Dexie, { type DexieOptions, type Table } from "dexie";
import type { RawAnalysis } from "@/core/engine/analysis";
import type { StoredGame } from "@/core/game/types";
import type { GameReview } from "@/core/review";

/** A cached past month of Chess.com games (decision D5): past months never change. */
export interface HttpCacheEntry {
  url: string;
  fetchedAt: number;
  body: unknown;
}

/**
 * A cached GameReview (docs/DATA_MODELS.md §11, Phase 3 decision Q1). Derived data, never
 * authoritative: only reviews of complete analyses are stored, and a configHash mismatch means the
 * review is derived again.
 */
export interface ReviewRecord {
  rawAnalysisId: string;
  methodologyVersion: string;
  gameId: string;
  configHash: string;
  derivedAt: number;
  schemaVersion: 1;
  review: GameReview;
}

/**
 * A validated coach text (Phase 5, docs/DATA_MODELS.md §11): derived data like a review, keyed by a hash of
 * the prompt version, provider, model, level, task and facts, so reopening a game makes no new call.
 */
export interface ExplanationRecord {
  id: string;
  gameId: string;
  task: "explain_move" | "summarize_game" | "describe_patterns" | "training_plan";
  provider: string;
  model: string;
  level: string;
  promptVersion: string;
  createdAt: number;
  /** The validated output (MoveExplanation, GameSummary, PatternNarrative or TrainingPlan). */
  value: unknown;
  usage: { inputTokens: number; outputTokens: number };
  schemaVersion: 1;
}

/** One call to a provider, for the usage ledger (tokens, never the text and never the key). */
export interface UsageRecord {
  id: string;
  at: number;
  provider: string;
  model: string;
  task: ExplanationRecord["task"];
  inputTokens: number;
  outputTokens: number;
  ok: boolean;
  schemaVersion: 1;
}

export const DATABASE_NAME = "chess-coach";

/**
 * IndexedDB schema (docs/DATA_MODELS.md §11, decision D1). Version 1 declares only the tables
 * Phase 2 uses; later phases add tables with a version bump. Migrations never drop user data.
 * Version 2 (Phase 3) adds `reviews`. Version 3 (Phase 5) adds `explanations` and `usage`.
 */
export class AppDatabase extends Dexie {
  games!: Table<StoredGame, string>;
  rawAnalyses!: Table<RawAnalysis, string>;
  httpCache!: Table<HttpCacheEntry, string>;
  reviews!: Table<ReviewRecord, [string, string]>;
  explanations!: Table<ExplanationRecord, string>;
  usage!: Table<UsageRecord, string>;

  constructor(name: string = DATABASE_NAME, options?: DexieOptions) {
    super(name, options);
    this.version(1).stores({
      games: "id, playedAt, createdAt",
      rawAnalyses: "id, gameId, completedAt",
      httpCache: "url, fetchedAt",
    });
    // Version 2 (Phase 3): adds only the review cache. The v1 tables are unchanged, so opening an
    // existing v1 database needs no data migration and touches no stored record.
    this.version(2).stores({
      reviews: "[rawAnalysisId+methodologyVersion], gameId",
    });
    // Version 3 (Phase 5): the coach's cached texts and the usage ledger. No existing table changes.
    this.version(3).stores({
      explanations: "id, gameId, createdAt",
      usage: "id, at",
    });
  }
}
