import type { Fen, San, Uci } from "../chess/types";

/**
 * The coach (Phase 5, docs/AI_COACH_DESIGN.md): verified facts in, explanations out. Every chess
 * fact comes from code; the LLM only phrases it, and what it writes is checked (validate.ts).
 */

export const COACH_LEVELS = ["beginner", "intermediate", "advanced"] as const;
export type CoachLevel = (typeof COACH_LEVELS)[number];

export type CatalogueRole = "played" | "best" | "best_line" | "second_best" | "refutation";
export type SideName = "white" | "black";

/** One move the output may refer to. `id` is the only way a text refers to it (design §3, §6). */
export interface CatalogueEntry {
  id: string;
  san: San;
  role: CatalogueRole;
  by: SideName;
  /** A pre-formatted evaluation, for context only: the model never quotes it and the validator checks. */
  evalAfter?: string;
}

/** What the app needs to show a catalogue move; never sent to a provider. */
export interface CatalogueView {
  id: string;
  san: San;
  uci: Uci;
  /** "13. Ng5" or "12... Nf6": the move with its number, as a chip shows it. */
  label: string;
  fenAfter: Fen;
}

export interface MotifFact {
  id: string;
  side: SideName;
  /** The catalogue id of the move that matters (the forking, capturing or mating move), when it is in the catalogue. */
  moveId?: string;
  squares?: string[];
  /** A short fact in plain words. */
  note?: string;
  /** missed_capture: the engine's line shows the opponent taking back, so the capture wins material but is not free. */
  recapture?: boolean;
  confidence: "high" | "medium";
}

export interface MoveFacts {
  task: "explain_move";
  level: CoachLevel;
  game: {
    playerColor?: SideName;
    opening?: { eco: string; name: string };
    timeClass?: string;
    result?: string;
    movesSan: San[];
  };
  moment: {
    ply: number;
    moveNumber: number;
    mover: SideName;
    fenBefore: Fen;
    label?: string;
    evalBefore?: string;
    phase: string;
    material: { white: number; black: number };
    clock?: { moverSecondsLeft: number; initialSeconds?: number };
    motifs: MotifFact[];
  };
  moveCatalog: CatalogueEntry[];
}

export interface MomentFacts {
  /** 1-based ply of the key moment. */
  ply: number;
  moveNumber: number;
  mover: SideName;
  label: string;
  phase: string;
  /** Whether this is the player's move or the opponent's. */
  by: "player" | "opponent";
  isTurningPoint: boolean;
  fenBefore: Fen;
  motifs: MotifFact[];
  /** `k<ply>.P`, `k<ply>.B1` and the refutation `k<ply>.R1`. */
  moveCatalog: CatalogueEntry[];
}

export interface SummaryFacts {
  task: "summarize_game";
  level: CoachLevel;
  game: MoveFacts["game"] & { accuracy?: { player?: string; opponent?: string }; moveCount: number };
  keyMoments: MomentFacts[];
  /** The phases in which the player's moves are weakest, by Win% lost, computed by code. */
  weakestPhase?: string;
}
