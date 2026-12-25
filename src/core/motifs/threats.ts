import { Chess, type Square } from "chess.js";
import type { MaterialValues } from "../chess/material";
import { see } from "../chess/see";
import type { Color, Fen } from "../chess/types";

/** True when the side to move has a legal move that checkmates (one move generation: SAN carries the "#"). */
export function hasMateInOne(fen: Fen): boolean {
  return new Chess(fen).moves({ verbose: true }).some((move) => move.san.endsWith("#"));
}

/** True when `owner` has a non-king piece on `square`. */
export function ownerPieceAt(fen: Fen, square: string, owner: Color): boolean {
  const piece = new Chess(fen).get(square as Square);
  return piece !== undefined && piece.color === owner && piece.type !== "k";
}

/**
 * True when, in `fen` with the OPPONENT to move, `owner` has a non-king piece on `square` and the
 * opponent's SEE there is at least `minSee` (methodology §5.11). Static: no engine search.
 */
export function threatenedAt(fen: Fen, square: string, owner: Color, values: MaterialValues, minSee: number): boolean {
  return ownerPieceAt(fen, square, owner) && see(fen, square, values).value >= minSee;
}
