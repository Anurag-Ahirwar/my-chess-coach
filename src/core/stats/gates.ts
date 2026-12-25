/**
 * The evidence gates of the recurring-weakness report (docs/AI_COACH_DESIGN.md §11, with the
 * clarifications of 2026-12-26). Pure functions; the boundaries are tested exactly.
 */

/** z for a two-sided 90% interval: the lower bound is the one-sided 95% bound. */
export const Z_90 = 1.6448536269514722;

/** The lower end of the Wilson score interval for `k` successes in `n` trials. 0 when n is 0. */
export function wilsonLower(k: number, n: number, z: number = Z_90): number {
  if (n <= 0) return 0;
  const p = k / n;
  const z2 = z * z;
  return (p + z2 / (2 * n) - z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)) / (1 + z2 / n);
}

export type EvidenceLevel = "insufficient" | "emerging" | "established";

export const GATES = {
  /** Emerging: at least this many games analysed... */
  emergingGames: 10,
  /** ...the motif in at least this many of them... */
  emergingMotifGames: 3,
  /** ...and at least this many occurrences. */
  emergingOccurrences: 5,
  /** Established: at least this many games, the motif in at least this many, and the Wilson bound at least this. */
  establishedGames: 25,
  establishedMotifGames: 8,
  establishedWilson: 0.15,
} as const;

/**
 * The level of a motif seen `occurrences` times in `motifGames` of `games` analysed games. Anything
 * below Emerging (including 3 or 4 occurrences in 3 or more games: the gap in the §11 table) is
 * Insufficient and is not shown.
 */
export function evidenceLevel(games: number, motifGames: number, occurrences: number): EvidenceLevel {
  if (games < GATES.emergingGames || motifGames < GATES.emergingMotifGames || occurrences < GATES.emergingOccurrences) return "insufficient";
  if (games >= GATES.establishedGames && motifGames >= GATES.establishedMotifGames && wilsonLower(motifGames, games) >= GATES.establishedWilson) return "established";
  return "emerging";
}

/** "Analyse N more games" applies only below 10 games; with 10 or more there is no projection (§11). */
export function moreGamesNeeded(games: number): number | undefined {
  return games < GATES.emergingGames ? GATES.emergingGames - games : undefined;
}
