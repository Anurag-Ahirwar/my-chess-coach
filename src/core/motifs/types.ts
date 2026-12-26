import type { Color, San } from "../chess/types";

/**
 * Motif tags (docs/AI_COACH_DESIGN.md §4, docs/DATA_MODELS.md §6). The tactical motifs are listed
 * in their order of precedence: a move carries at most one of them, the first that applies.
 */
export const TACTICAL_MOTIFS = [
  "allowed_mate",
  "missed_mate",
  "bad_capture",
  "ignored_threat",
  "hanging_piece",
  "fork",
  "missed_fork",
  "missed_capture",
] as const;

/** Context tags: independent of the order above; a move can carry one tactical and several of these. */
export const CONTEXT_MOTIFS = ["late_castling", "opening_deviation", "time_trouble"] as const;

/** Specified but not built yet (roadmap Phase 6, only if Phase 4 data shows a need). */
export const LATER_MOTIFS = ["back_rank", "pin", "skewer", "promotion", "king_safety"] as const;

export type TacticalMotifId = (typeof TACTICAL_MOTIFS)[number];
export type ContextMotifId = (typeof CONTEXT_MOTIFS)[number];
export type MotifId = TacticalMotifId | ContextMotifId | (typeof LATER_MOTIFS)[number];

export const ALL_MOTIF_IDS = [...TACTICAL_MOTIFS, ...CONTEXT_MOTIFS, ...LATER_MOTIFS] as const;

export interface MotifEvidence {
  /** Squares involved: attacked, threatened, the king, the target of a capture. */
  squares?: string[];
  /** The move that matters: the forking or capturing move, or the move that created the threat. */
  moveSan?: San;
  /** The confirming engine line, replayed with chess.js. */
  line?: San[];
  /** Where `line` starts: the position before the played move (missed_* tags) or after it (the others). */
  lineStart?: "before" | "after";
  /** 1-based ply in `line` where the cost shows. */
  pvPly?: number;
  /** allowed_mate / missed_mate: the mate distance, in moves. */
  mateIn?: number;
  /** opening_deviation: the deepest named position before the move. */
  opening?: { eco: string; name: string };
  /** opening_deviation: the book moves at that position (legal moves whose result is in the opening index). */
  bookMoves?: San[];
  /** time_trouble: the clock before the move, and its share of the initial time. */
  secondsLeft?: number;
  clockShare?: number;
  /** missed_capture (1.3.0): the engine's line shows the opponent taking back, so the capture wins material but is not free. */
  recapture?: boolean;
  /** A short fact in plain words, never a judgement. */
  note?: string;
}

export interface MotifTag {
  id: MotifId;
  /** The colour of the player who made the move (the player the tag is about). */
  side: Color;
  /** Phase 4 detectors emit "high" only: a detector never guesses. */
  confidence: "high" | "medium";
  evidence: MotifEvidence;
}
