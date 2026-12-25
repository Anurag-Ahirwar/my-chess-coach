import { Chess } from "chess.js";
import { fenMoveInfo, moveNumberLabel, toUci } from "../chess/notation";
import type { Fen, San } from "../chess/types";
import { formatScore } from "../eval/format";
import type { Score } from "../engine/types";
import type { CatalogueEntry, CatalogueRole, CatalogueView, SideName } from "./types";

/**
 * The move catalogue (design §3): the closed set of moves a coach text may refer to. Built by code from
 * the review's engine lines and the game record; every entry is replayed with chess.js, so every move in
 * it is legal by construction. A line stops at the first move that is not legal (it never happens with a
 * stored review, but the catalogue never trusts it).
 */

export const MAX_BEST_LINE = 6;
export const MAX_REFUTATION_LINE = 6;

export interface MoveLine {
  /** The catalogue ids in order, then the same entries for display. */
  entries: CatalogueEntry[];
  views: CatalogueView[];
}

export interface CatalogueInput {
  /** The position before the played move. */
  fenBefore: Fen;
  playedSan: San;
  playedEvalAfter?: Score;
  bestLineSan: readonly San[];
  bestEvalAfter?: Score;
  secondBestSan?: San;
  refutationSan: readonly San[];
  /** Prefix for ids in a summary's key moment: "k22." */
  prefix?: string;
}

const sideOf = (turn: "w" | "b"): SideName => (turn === "w" ? "white" : "black");

/** Replays SAN moves from a FEN; stops at the first one that is not legal. */
function replay(fen: Fen, sans: readonly San[], max: number): { san: San; uci: string; by: SideName; fenAfter: Fen; label: string }[] {
  const out: { san: San; uci: string; by: SideName; fenAfter: Fen; label: string }[] = [];
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return out;
  }
  for (const san of sans.slice(0, max)) {
    const info = fenMoveInfo(chess.fen());
    const turn = chess.turn();
    let move;
    try {
      move = chess.move(san);
    } catch {
      break;
    }
    out.push({
      san: move.san,
      uci: toUci(move),
      by: sideOf(turn),
      fenAfter: chess.fen(),
      label: `${moveNumberLabel(info.fullmove, turn)} ${move.san}`,
    });
  }
  return out;
}

export function buildCatalogue(input: CatalogueInput): MoveLine {
  const prefix = input.prefix ?? "";
  const entries: CatalogueEntry[] = [];
  const views: CatalogueView[] = [];
  const add = (id: string, role: CatalogueRole, move: ReturnType<typeof replay>[number], evalAfter?: Score) => {
    entries.push({ id: `${prefix}${id}`, san: move.san, role, by: move.by, ...(evalAfter ? { evalAfter: formatScore(evalAfter) } : {}) });
    views.push({ id: `${prefix}${id}`, san: move.san, uci: move.uci, label: move.label, fenAfter: move.fenAfter });
  };

  const played = replay(input.fenBefore, [input.playedSan], 1)[0];
  if (!played) return { entries, views };
  add("P", "played", played, input.playedEvalAfter);

  // Best line from the same position as the played move.
  const best = replay(input.fenBefore, input.bestLineSan, prefix ? 1 : MAX_BEST_LINE);
  best.forEach((move, i) => add(`B${i + 1}`, i === 0 ? "best" : "best_line", move, i === 0 ? input.bestEvalAfter : undefined));

  // Second best (not in a summary's key moments, which keep the player's move, the best move and the engine's reply only).
  if (input.secondBestSan && !prefix) {
    const second = replay(input.fenBefore, [input.secondBestSan], 1)[0];
    if (second) add("A1", "second_best", second);
  }

  // The engine's reply to the played move.
  const refutation = replay(played.fenAfter, input.refutationSan, prefix ? 1 : MAX_REFUTATION_LINE);
  refutation.forEach((move, i) => add(`R${i + 1}`, "refutation", move));
  return { entries, views };
}
