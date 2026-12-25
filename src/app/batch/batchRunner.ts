import { isAnalysisComplete, PRESETS, type RawAnalysis } from "@/core/engine/analysis";
import type { PresetName } from "@/core/engine/types";
import type { GameRecord } from "@/core/game/types";
import { resolveUserColor } from "@/core/game/record";
import type { ChessComClient, ChessComGame } from "@/infra/chesscom";
import type { Repositories } from "@/infra/storage/repositories";
import { AnalysisController, type LockManagerLike } from "../analysis/analysisController";
import type { PositionSearcher } from "../analysis/analyzeGame";
import { GameImportError, importChessComGame, isAnalysable } from "../importService";
import { loadReview, type ReviewDeriver } from "../review/reviewService";

/**
 * Batch analysis (Phase 4, docs/TECHNICAL_ARCHITECTURE.md §6.3): "analyse my last N games". Stateless and
 * idempotent: it works out what is missing each time it runs, so pausing is an abort and resuming (also
 * after a reload) is running it again. A game with a complete analysis at the chosen preset or a stronger
 * one is not analysed again; a half-done game resumes from its saved positions; every game ends with its
 * review cached, which is what the patterns are computed from.
 */

/** The owner needs at least 5 moves in a game for it to count (AI_COACH_DESIGN §11): 9 plies. */
export const MIN_PLIES = 9;

export interface BatchDeps {
  client: Pick<ChessComClient, "getArchives" | "getMonthGames">;
  repositories: () => Promise<Repositories>;
  searcher: () => PositionSearcher;
  deriver: ReviewDeriver;
  /** Adds the game to the app's games (memory and storage). */
  saveGame: (record: GameRecord) => Promise<void>;
  locks?: LockManagerLike | undefined;
  onStorageError?: (error: unknown) => void;
  /** Gives the main thread a turn between games. */
  yieldToMain?: () => Promise<void>;
}

export interface BatchOptions {
  username: string;
  /** How many games to bring up to date (1 to 200). */
  count: number;
  preset: Extract<PresetName, "quick" | "standard">;
  signal: AbortSignal;
  onProgress: (progress: BatchProgress) => void;
}

export interface BatchProgress {
  stage: "listing" | "analysing" | "reviewing" | "done" | "paused" | "error";
  /** Games brought up to date, out of `target`. */
  finished: number;
  target: number;
  /** The game being worked on: 1-based number, and the positions of its analysis. */
  current?: { number: number; positionsDone: number; positionsTotal: number };
  analysed: number;
  reused: number;
  failed: number;
  /** Games left out: not standard chess, too short, or unreadable. */
  skipped: number;
  error?: string;
}

const RANK: Record<string, number> = { custom: 0, quick: 1, standard: 2, deep: 3 };
const rank = (preset: string) => RANK[preset] ?? 0;

/** The strongest complete analysis of a game, by preset. */
export function strongestComplete(analyses: readonly RawAnalysis[]): RawAnalysis | undefined {
  return analyses.filter(isAnalysisComplete).sort((a, b) => rank(b.settings.preset) - rank(a.settings.preset))[0];
}

const defaultYield = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** The owner's games, newest first, month by month (the client's serial queue and cache apply). */
async function* ownerGames(client: BatchDeps["client"], username: string): AsyncGenerator<ChessComGame> {
  for (const month of await client.getArchives(username)) {
    const { games } = await client.getMonthGames(username, month.year, month.month);
    for (const game of [...games].sort((a, b) => (b.end_time ?? 0) - (a.end_time ?? 0))) yield game;
  }
}

export async function runBatch(deps: BatchDeps, options: BatchOptions): Promise<BatchProgress> {
  const target = Math.max(1, Math.min(200, Math.floor(options.count)));
  const state: BatchProgress = { stage: "listing", finished: 0, target, analysed: 0, reused: 0, failed: 0, skipped: 0 };
  const emit = (patch: Partial<BatchProgress> = {}) => {
    Object.assign(state, patch);
    options.onProgress({ ...state });
  };
  const yieldToMain = deps.yieldToMain ?? defaultYield;
  emit();
  try {
    const repos = await deps.repositories();
    let number = 0;
    for await (const source of ownerGames(deps.client, options.username)) {
      if (options.signal.aborted) return finish("paused");
      if (!isAnalysable(source)) {
        emit({ skipped: state.skipped + 1 });
        continue;
      }
      let record: GameRecord;
      try {
        record = await importChessComGame(source);
      } catch (error) {
        if (!(error instanceof GameImportError)) throw error;
        emit({ skipped: state.skipped + 1 });
        continue;
      }
      if (record.plies.length < MIN_PLIES || resolveUserColor(record, options.username) === undefined) {
        emit({ skipped: state.skipped + 1 });
        continue;
      }
      number++;
      emit({ stage: "analysing", current: { number, positionsDone: 0, positionsTotal: record.plies.length + 1 } });
      await deps.saveGame(record);

      const raw = await ensureAnalysis(record);
      if (options.signal.aborted) return finish("paused");
      if (raw) {
        emit({ stage: "reviewing" });
        try {
          await loadReview(record, raw, { reviews: () => Promise.resolve(repos.reviews), deriver: deps.deriver, ...(deps.onStorageError ? { onStorageError: deps.onStorageError } : {}) }, options.signal);
        } catch (error) {
          if (options.signal.aborted) return finish("paused");
          emit({ failed: state.failed + 1 });
          deps.onStorageError?.(error);
        }
      }
      emit({ finished: state.finished + 1 });
      if (state.finished >= target) break;
      await yieldToMain();
    }
    return finish("done");
  } catch (error) {
    if (options.signal.aborted) return finish("paused");
    return finish("error", error instanceof Error ? error.message : String(error));
  }

  function finish(stage: "done" | "paused" | "error", message?: string): BatchProgress {
    emit({ stage, ...(message ? { error: message } : {}) });
    return { ...state };
  }

  /** The complete analysis to review: a stored one at the preset or stronger, else a run (resuming a partial one). */
  async function ensureAnalysis(record: GameRecord): Promise<RawAnalysis | undefined> {
    const repos = await deps.repositories();
    const best = strongestComplete(await repos.analyses.listForGame(record.id));
    if (best && rank(best.settings.preset) >= rank(options.preset)) {
      emit({ reused: state.reused + 1 });
      return best;
    }
    const controller = new AnalysisController({
      searcher: deps.searcher,
      analyses: () => Promise.resolve(repos.analyses),
      priority: "batch",
      locks: deps.locks,
      ...(deps.onStorageError ? { onStorageError: deps.onStorageError } : {}),
      onState: (s) => {
        if (s.analysis) emit({ current: { number: state.current?.number ?? 0, positionsDone: s.analysis.completedCount, positionsTotal: s.analysis.totalCount } });
      },
    });
    const stop = () => void controller.cancel();
    options.signal.addEventListener("abort", stop, { once: true });
    try {
      const final = await controller.start(record, PRESETS[options.preset]);
      if (final.status === "cancelled" || options.signal.aborted) return undefined;
      if (final.analysis && isAnalysisComplete(final.analysis)) {
        emit({ analysed: state.analysed + 1 });
        return final.analysis;
      }
      emit({ failed: state.failed + 1 });
      return undefined;
    } finally {
      options.signal.removeEventListener("abort", stop);
    }
  }
}
