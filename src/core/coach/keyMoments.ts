import type { Color } from "../chess/types";
import type { GameReview, MoveAnalysis } from "../review";

/**
 * Key-moment selection (design §10): deterministic, for the summary and for the explanations offered
 * up front. Candidates are the player's Blunders, Misses and Mistakes plus the turning point; ranked
 * by the Win% they cost; up to 6 for the player and 2 for the opponent; every phase that has a
 * candidate is represented.
 */

export interface KeyMoment {
  /** 1-based ply. */
  ply: number;
  color: Color;
  /** The Win% the move cost (0 for a turning point that was not a mistake). */
  loss: number;
  turningPoint: boolean;
}

const SERIOUS = new Set(["blunder", "miss", "mistake"]);
export const MAX_PLAYER_MOMENTS = 6;
export const MAX_OPPONENT_MOMENTS = 2;

const cost = (move: MoveAnalysis) => move.winLoss ?? 0;

/** `owner` is the player's colour; without it every move is "the player's" (a game of an unknown user). */
export function selectKeyMoments(review: GameReview, owner: Color | undefined): KeyMoment[] {
  const mine = (move: MoveAnalysis) => owner === undefined || move.color === owner;
  const candidates = review.moves.filter((m) => m.graded && m.label !== undefined && SERIOUS.has(m.label));
  const rank = (a: MoveAnalysis, b: MoveAnalysis) => cost(b) - cost(a) || a.plyIndex - b.plyIndex;

  const player = candidates.filter(mine).sort(rank);
  const opponent = owner === undefined ? [] : candidates.filter((m) => !mine(m)).sort(rank);
  let picked = player.slice(0, MAX_PLAYER_MOMENTS);

  // Each phase that has a candidate is represented at least once: swap the cheapest pick for the best of a missing phase.
  for (const phase of ["opening", "middlegame", "endgame"] as const) {
    const best = player.find((m) => m.phase === phase);
    if (!best || picked.some((m) => m.phase === phase)) continue;
    if (picked.length < MAX_PLAYER_MOMENTS) picked = [...picked, best];
    else {
      // Never remove the only representative of another phase.
      const removable = [...picked].reverse().find((m) => picked.filter((x) => x.phase === m.phase).length > 1);
      if (removable) picked = [...picked.filter((m) => m !== removable), best];
    }
  }
  const chosen = [...picked, ...opponent.slice(0, MAX_OPPONENT_MOMENTS)];

  const turning = review.turningPoint;
  const moments: KeyMoment[] = chosen.map((m) => ({ ply: m.plyIndex, color: m.color, loss: cost(m), turningPoint: m.plyIndex === turning }));
  if (turning !== undefined && !moments.some((m) => m.ply === turning)) {
    const move = review.moves[turning - 1];
    if (move) moments.push({ ply: turning, color: move.color, loss: cost(move), turningPoint: true });
  }
  return moments.sort((a, b) => a.ply - b.ply);
}
