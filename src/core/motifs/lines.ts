import { Chess, type Move } from "chess.js";
import { parseUci } from "../chess/notation";
import { materialBalance, type MaterialValues, type PieceType } from "../chess/material";
import type { Color, Fen, San, Uci } from "../chess/types";

/** One legal move of an engine line, replayed with chess.js. */
export interface Step {
  uci: Uci;
  san: San;
  color: Color;
  piece: PieceType;
  captured?: PieceType;
  promotion?: PieceType;
  from: string;
  to: string;
  /** The move gives check (or mate). */
  check: boolean;
  /** The move checkmates. */
  mate: boolean;
  fenAfter: Fen;
}

function stepOf(chess: Chess, move: Move, uci: Uci): Step {
  const step: Step = {
    uci,
    san: move.san,
    color: move.color,
    piece: move.piece,
    from: move.from,
    to: move.to,
    check: move.san.endsWith("+") || move.san.endsWith("#"),
    mate: move.san.endsWith("#"),
    fenAfter: chess.fen(),
  };
  if (move.captured) step.captured = move.captured;
  if (move.promotion) step.promotion = move.promotion;
  return step;
}

/**
 * Replays up to `maxPlies` moves of a UCI line from `fen`. Stops at the first illegal move (an engine
 * line is never trusted), so the result may be shorter than the line; it never throws.
 */
export function walkLine(fen: Fen, line: readonly Uci[], maxPlies: number): Step[] {
  const steps: Step[] = [];
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return steps;
  }
  for (const uci of line.slice(0, maxPlies)) {
    const parts = parseUci(uci);
    if (!parts) break;
    let move: Move;
    try {
      move = chess.move(parts);
    } catch {
      break;
    }
    steps.push(stepOf(chess, move, uci));
  }
  return steps;
}

/** The SAN of the first `n` steps. */
export const sanOf = (steps: readonly Step[], n: number): San[] => steps.slice(0, n).map((s) => s.san);

/**
 * The checkpoint of a window: how many plies of the line to look at. At most `window` and at most the
 * length of the line, and an even number (the other side has replied, so a capture sequence is settled)
 * unless the line itself ends on an odd ply. 0 when the line is empty.
 */
export function checkpoint(length: number, window: number): number {
  const n = Math.min(window, length);
  if (n <= 0) return 0;
  return n % 2 === 1 && n < length ? n - 1 : n;
}

/** `color`'s material balance after the first `n` plies of a line (n = 0: the position it starts from). */
export function balanceAfter(startFen: Fen, steps: readonly Step[], n: number, color: Color, values: MaterialValues): number {
  const fen = n === 0 ? startFen : steps[n - 1]?.fenAfter;
  return fen === undefined ? Number.NaN : materialBalance(fen, color, values);
}
