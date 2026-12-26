import { resolveUserColor } from "@/core/game/record";
import { METHODOLOGY_V1 } from "@/core/methodology/v1";
import { HIDDEN_MOTIFS } from "@/core/motifs";
import type { MotifId } from "@/core/motifs";
import { buildPatternReport, buildPractice, type PatternReport, type PracticePlan, type StatsGame } from "@/core/stats";
import type { Repositories } from "@/infra/storage/repositories";
import { strongestComplete } from "../batch/batchRunner";
import { loadReview, type ReviewDeriver } from "../review/reviewService";

// The detectors the owner's precision review hid (roadmap Phase 4 item 13) live in core/motifs/hidden.ts, so the
// Patterns page, the move panel and the coach all leave them out. Re-exported here for the callers of the service.
export { HIDDEN_MOTIFS };

export interface LoadedStats {
  games: StatsGame[];
  /** Saved games where neither player matches the username (left out). */
  notMatched: number;
  /** Games of the owner without a complete analysis (left out until they are analysed). */
  notAnalysed: number;
  /** The preset of the analysis each game's review comes from, so a link can open the review that was counted. */
  presets: Record<string, string>;
}

const timeClassOf = (game: StatsGame["game"]): string => (game.source.kind === "chesscom" ? (game.source.timeClass ?? "other") : "other");
const yieldToMain = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * The owner's analysed games with their reviews, read from storage (decision Q7: computed on the fly
 * from the cached reviews, not stored). One review per game: the one of its strongest complete analysis.
 * A review that is not cached is derived (and cached) with the deriver. Games are handled one at a time
 * with a turn for the main thread between them.
 */
export async function loadStatsGames(
  repos: Repositories,
  username: string,
  deriver: ReviewDeriver,
  options: { signal?: AbortSignal; onStorageError?: (error: unknown) => void } = {},
): Promise<LoadedStats> {
  const stored = await repos.games.list();
  const games: StatsGame[] = [];
  let notMatched = 0;
  let notAnalysed = 0;
  const presets: Record<string, string> = {};
  for (const game of stored) {
    options.signal?.throwIfAborted();
    const owner = resolveUserColor(game, username);
    if (!owner) {
      notMatched++;
      continue;
    }
    const raw = strongestComplete(await repos.analyses.listForGame(game.id));
    if (!raw) {
      notAnalysed++;
      continue;
    }
    const { review } = await loadReview(game, raw, { reviews: () => Promise.resolve(repos.reviews), deriver, ...(options.onStorageError ? { onStorageError: options.onStorageError } : {}) }, options.signal);
    games.push({ game, review, owner, timeClass: timeClassOf(game) });
    presets[game.id] = raw.settings.preset;
    await yieldToMain();
  }
  return { games, notMatched, notAnalysed, presets };
}

export interface PatternsView {
  report: PatternReport;
  practice: PracticePlan[];
  notAnalysed: number;
  /** The time classes present among the owner's analysed games, for the filter. */
  timeClasses: string[];
}

export function buildPatternsView(loaded: LoadedStats, options: { timeClasses?: readonly string[]; hidden?: readonly MotifId[]; now?: () => number } = {}): PatternsView {
  const report = buildPatternReport(loaded.games, {
    config: METHODOLOGY_V1,
    generatedAt: (options.now ?? Date.now)(),
    gamesNotMatched: loaded.notMatched,
    hidden: options.hidden ?? HIDDEN_MOTIFS,
    ...(options.timeClasses ? { timeClasses: options.timeClasses } : {}),
  });
  const included = options.timeClasses ? loaded.games.filter((g) => options.timeClasses!.includes(g.timeClass)) : loaded.games;
  return {
    report,
    practice: buildPractice(report.claims, included),
    notAnalysed: loaded.notAnalysed,
    timeClasses: [...new Set(loaded.games.map((g) => g.timeClass))].sort(),
  };
}
