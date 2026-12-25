import type { Phase } from "../accuracy";
import type { Color } from "../chess/types";
import type { GameRecord } from "../game/types";
import type { MethodologyConfig } from "../methodology/v1";
import { ALL_MOTIF_IDS, CONTEXT_MOTIFS, TACTICAL_MOTIFS, type MotifId } from "../motifs";
import type { GameReview } from "../review";
import { evidenceLevel, moreGamesNeeded, wilsonLower, type EvidenceLevel } from "./gates";

/** One analysed game of the owner, with its review. */
export interface StatsGame {
  game: GameRecord;
  review: GameReview;
  /** The owner's colour in this game. */
  owner: Color;
  /** "bullet", "blitz", "rapid", "daily", or "other" (PGN imports have no time class). */
  timeClass: string;
}

export interface PatternClaim {
  motif: MotifId;
  level: Exclude<EvidenceLevel, "insufficient">;
  occurrences: number;
  /** Games with the motif at least once (k). */
  games: number;
  /** Games in the gate for this motif (n): all games, or for time trouble only games with clocks. */
  totalGamesConsidered: number;
  ratePerGame: number;
  ratePer100Moves: number;
  shareOfGames: number;
  wilsonLower90: number;
  /** The sum of the Win% loss of the tagged moves: the ranking key. */
  totalWinPctLost: number;
  /** Newest game first, then by ply. */
  evidence: { gameId: string; plyIndex: number }[];
  byPhase: Partial<Record<Phase, number>>;
  byTimeClass: Partial<Record<string, number>>;
  /** opening_deviation only: the openings, by name and colour, most often first. */
  openings?: { eco: string; name: string; color: Color; occurrences: number }[];
}

export interface PatternReport {
  generatedAt: number;
  gamesAnalysed: number;
  gamesNotMatched: number;
  filter: { timeClasses?: string[] };
  methodologyVersion: string;
  claims: PatternClaim[];
  uncoveredWinPctLost: number;
  /** Win% lost on the owner's tagged moves, to show the share the patterns explain. */
  totalWinPctLost: number;
  moreGamesNeeded?: number;
}

export interface ReportOptions {
  config: MethodologyConfig;
  generatedAt: number;
  /** Games saved in the browser where neither player matches the username (shown, never analysed). */
  gamesNotMatched?: number;
  /** Time classes to include; all when absent. */
  timeClasses?: readonly string[];
  /** Detectors hidden in the UI after the owner's precision review (display only). */
  hidden?: readonly MotifId[];
  /** Games with fewer owner moves are left out (aborted games). */
  minOwnerMoves?: number;
}

export const MIN_OWNER_MOVES = 5;
const PHASE4_MOTIFS: readonly MotifId[] = [...TACTICAL_MOTIFS, ...CONTEXT_MOTIFS];

const hasClocks = (game: GameRecord): boolean => game.timeControl?.kind === "live" && game.plies.some((p) => p.clockSeconds !== undefined);

interface Occurrence {
  gameId: string;
  playedAt: number;
  plyIndex: number;
  winLoss: number;
  phase: Phase;
  timeClass: string;
  color: Color;
  opening?: { eco: string; name: string };
}

/**
 * The recurring-weakness report (docs/AI_COACH_DESIGN.md §11): the owner's motif tags, counted per
 * game, gated on evidence, ranked by total Win% lost. Pure and deterministic. Nothing below the
 * Emerging gate is returned, and no count of a motif below it either.
 */
export function buildPatternReport(all: readonly StatsGame[], options: ReportOptions): PatternReport {
  const minMoves = options.minOwnerMoves ?? MIN_OWNER_MOVES;
  const games = all.filter(
    (g) => (!options.timeClasses || options.timeClasses.includes(g.timeClass)) && g.review.moves.filter((m) => m.color === g.owner).length >= minMoves,
  );
  const hidden = new Set(options.hidden ?? []);
  const cfg = options.config.motifs;
  const occurrences = new Map<MotifId, Occurrence[]>();
  let totalLost = 0;
  let uncovered = 0;
  for (const g of games) {
    const playedAt = g.game.playedAt ?? 0;
    for (const move of g.review.moves) {
      if (move.color !== g.owner) continue;
      const loss = move.winLoss ?? 0;
      const costly = loss >= cfg.minLoss && move.label !== "book" && move.label !== "forced";
      if (costly) totalLost += loss;
      const tactical = move.motifs.some((t) => (TACTICAL_MOTIFS as readonly MotifId[]).includes(t.id));
      if (costly && !tactical) uncovered += loss;
      for (const tag of move.motifs) {
        const list = occurrences.get(tag.id) ?? [];
        list.push({
          gameId: g.game.id,
          playedAt,
          plyIndex: move.plyIndex,
          winLoss: loss,
          phase: move.phase,
          timeClass: g.timeClass,
          color: g.owner,
          ...(tag.evidence.opening ? { opening: tag.evidence.opening } : {}),
        });
        occurrences.set(tag.id, list);
      }
    }
  }

  const claims: PatternClaim[] = [];
  for (const motif of PHASE4_MOTIFS) {
    if (hidden.has(motif)) continue;
    const list = occurrences.get(motif) ?? [];
    // Time management counts only games that have clock data (§11).
    const pool = motif === "time_trouble" ? games.filter((g) => hasClocks(g.game)) : games;
    const inPool = new Set(pool.map((g) => g.game.id));
    const used = list.filter((o) => inPool.has(o.gameId));
    const motifGames = new Set(used.map((o) => o.gameId)).size;
    const level = evidenceLevel(pool.length, motifGames, used.length);
    if (level === "insufficient") continue;
    const poolMoves = pool.reduce((sum, g) => sum + g.review.moves.filter((m) => m.color === g.owner).length, 0);
    const byPhase: PatternClaim["byPhase"] = {};
    const byTimeClass: PatternClaim["byTimeClass"] = {};
    for (const o of used) {
      byPhase[o.phase] = (byPhase[o.phase] ?? 0) + 1;
      byTimeClass[o.timeClass] = (byTimeClass[o.timeClass] ?? 0) + 1;
    }
    const evidence = [...used]
      .sort((a, b) => b.playedAt - a.playedAt || (a.gameId < b.gameId ? -1 : a.gameId > b.gameId ? 1 : 0) || a.plyIndex - b.plyIndex)
      .map((o) => ({ gameId: o.gameId, plyIndex: o.plyIndex }));
    const claim: PatternClaim = {
      motif,
      level,
      occurrences: used.length,
      games: motifGames,
      totalGamesConsidered: pool.length,
      ratePerGame: used.length / pool.length,
      ratePer100Moves: poolMoves === 0 ? 0 : (100 * used.length) / poolMoves,
      shareOfGames: motifGames / pool.length,
      wilsonLower90: wilsonLower(motifGames, pool.length),
      totalWinPctLost: used.reduce((sum, o) => sum + o.winLoss, 0),
      evidence,
      byPhase,
      byTimeClass,
    };
    if (motif === "opening_deviation") {
      const groups = new Map<string, { eco: string; name: string; color: Color; occurrences: number }>();
      for (const o of used) {
        if (!o.opening) continue;
        const key = `${o.opening.eco}|${o.opening.name}|${o.color}`;
        const group = groups.get(key) ?? { ...o.opening, color: o.color, occurrences: 0 };
        group.occurrences++;
        groups.set(key, group);
      }
      claim.openings = [...groups.values()].sort((a, b) => b.occurrences - a.occurrences || a.name.localeCompare(b.name));
    }
    claims.push(claim);
  }
  // Ranked by total Win% lost, then by count, then by motif id.
  claims.sort((a, b) => b.totalWinPctLost - a.totalWinPctLost || b.occurrences - a.occurrences || ALL_MOTIF_IDS.indexOf(a.motif) - ALL_MOTIF_IDS.indexOf(b.motif));

  const more = moreGamesNeeded(games.length);
  return {
    generatedAt: options.generatedAt,
    gamesAnalysed: games.length,
    gamesNotMatched: options.gamesNotMatched ?? 0,
    filter: options.timeClasses ? { timeClasses: [...options.timeClasses] } : {},
    methodologyVersion: options.config.version,
    claims,
    uncoveredWinPctLost: uncovered,
    totalWinPctLost: totalLost,
    ...(more !== undefined ? { moreGamesNeeded: more } : {}),
  };
}
