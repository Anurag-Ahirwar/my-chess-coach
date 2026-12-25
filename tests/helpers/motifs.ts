import { Chess } from "chess.js";
import type { Phase } from "@/core/accuracy";
import { parseUci, toEpd } from "@/core/chess/notation";
import { STANDARD_START_FEN } from "@/core/chess/position";
import type { Color, Fen, Ply, Uci } from "@/core/chess/types";
import type { Label, PositionEval } from "@/core/classify";
import type { Score } from "@/core/engine/types";
import type { TimeControl } from "@/core/game/types";
import { METHODOLOGY_V1, type MethodologyConfig } from "@/core/methodology/v1";
import { detectMotifs, type MotifMove, type MotifTag, type MotifsInput } from "@/core/motifs";
import type { OpeningIndex } from "@/core/openings";
import { mirrorFen, mirrorUci, negate } from "./review";

/**
 * Hand-built input for the motif detectors (TEST HELPER). A case is a game (UCI moves from a start
 * position), the index of the move under test, the engine's lines before and after it, and the move's
 * Win% loss. Every other move is "best" with no loss, so it never gets a tag.
 */
export interface MotifCase {
  startFen?: Fen;
  /** The whole game in UCI. */
  moves: Uci[];
  /** Index (0-based) of the move under test. */
  test: number;
  /** The engine's best line at the position before the tested move; its first move is the bestmove. */
  bestPv?: Uci[];
  /** The engine's line at the position after it (the opponent moves first). */
  refutation?: Uci[];
  /** The tested move's Win% loss. */
  winLoss: number;
  /** White-POV scores before and after (default cp 0). */
  beforeScore?: Score;
  afterScore?: Score;
  /** Label reasons of the tested move (e.g. "mate:allowed"). */
  reasons?: string[];
  label?: Label;
  phase?: Phase;
  /** Remove an evaluation to test a detector with missing input. */
  omit?: "before" | "after" | "both";
  /** Mover's clock after each ply (seconds), and the time control, for time_trouble. */
  clocks?: (number | undefined)[];
  timeControl?: TimeControl;
  /** The first `bookPlies` plies are in the opening index, plus `bookSiblings` (positions after other moves). */
  bookPlies?: number;
  /** UCI moves at the position of ply `bookPlies` that are also theory (their resulting position is in the index). */
  bookSiblings?: Uci[];
  /** [eco, name] for the position after the last book ply. */
  openingName?: [string, string];
  config?: MethodologyConfig;
}

export function buildInput(spec: MotifCase): MotifsInput {
  const startFen = spec.startFen ?? STANDARD_START_FEN;
  const chess = new Chess(startFen);
  const fens: Fen[] = [startFen];
  const plies: Ply[] = [];
  for (const uci of spec.moves) {
    const parts = parseUci(uci);
    if (!parts) throw new Error(`bad UCI ${uci}`);
    const color: Color = chess.turn();
    const move = chess.move(parts);
    fens.push(chess.fen());
    const ply: Ply = { index: plies.length + 1, uci, san: move.san, color, fenAfter: chess.fen() };
    const clock = spec.clocks?.[plies.length];
    if (clock !== undefined) ply.clockSeconds = clock;
    plies.push(ply);
  }

  const evals: (PositionEval | undefined)[] = fens.map(() => undefined);
  const evalOf = (score: Score, pv: Uci[] | undefined): PositionEval => ({
    score,
    lines: pv && pv.length > 0 ? [{ rank: 1, score, depth: 20, nodes: 1, pv }] : [],
    ...(pv && pv.length > 0 ? { bestMove: pv[0]! } : {}),
  });
  const i = spec.test;
  if (spec.omit !== "before" && spec.omit !== "both") evals[i] = evalOf(spec.beforeScore ?? { kind: "cp", value: 0 }, spec.bestPv);
  if (spec.omit !== "after" && spec.omit !== "both") evals[i + 1] = evalOf(spec.afterScore ?? { kind: "cp", value: 0 }, spec.refutation);

  const missing = spec.omit !== undefined;
  const moves: MotifMove[] = plies.map((_, k): MotifMove => {
    if (k !== i) return { label: "best", winLoss: 0, reasons: [], phase: "middlegame" };
    return {
      ...(missing ? {} : { label: spec.label ?? "mistake", winLoss: spec.winLoss }),
      reasons: spec.reasons ?? [],
      phase: spec.phase ?? "middlegame",
    };
  });

  const bookPlies = spec.bookPlies ?? 0;
  const book = new Set<string>(fens.slice(1, bookPlies + 1).map(toEpd));
  if (spec.bookSiblings) {
    const sibling = new Chess(fens[bookPlies]);
    for (const uci of spec.bookSiblings) {
      const parts = parseUci(uci);
      if (!parts) throw new Error(`bad UCI ${uci}`);
      sibling.move(parts);
      book.add(toEpd(sibling.fen()));
      sibling.undo();
    }
  }
  const names = new Map<string, { eco: string; name: string }>();
  if (spec.openingName && bookPlies > 0) names.set(toEpd(fens[bookPlies]!), { eco: spec.openingName[0], name: spec.openingName[1] });
  const index: OpeningIndex = { commit: "test", has: (epd) => book.has(epd) || names.has(epd), name: (epd) => names.get(epd) };

  return {
    startFen,
    fens,
    plies,
    evals,
    moves,
    bookChain: bookPlies,
    index,
    ...(spec.timeControl ? { timeControl: spec.timeControl } : {}),
    config: spec.config ?? METHODOLOGY_V1,
  };
}

/** The tags of the move under test. */
export function tagsOf(spec: MotifCase): MotifTag[] {
  return detectMotifs(buildInput(spec))[spec.test] ?? [];
}

export const idsOf = (spec: MotifCase): string[] => tagsOf(spec).map((t) => t.id);

const mirrorSquare = (square: string) => `${square[0]}${9 - Number(square[1])}`;

/** The same case with the board flipped and the colours swapped (methodology §2.2 test invariant). */
export function mirrorCase(spec: MotifCase): MotifCase {
  const mirrored: MotifCase = {
    ...spec,
    startFen: mirrorFen(spec.startFen ?? STANDARD_START_FEN),
    moves: spec.moves.map(mirrorUci),
    ...(spec.bestPv ? { bestPv: spec.bestPv.map(mirrorUci) } : {}),
    ...(spec.refutation ? { refutation: spec.refutation.map(mirrorUci) } : {}),
    ...(spec.beforeScore ? { beforeScore: negate(spec.beforeScore) } : {}),
    ...(spec.afterScore ? { afterScore: negate(spec.afterScore) } : {}),
    ...(spec.bookSiblings ? { bookSiblings: spec.bookSiblings.map(mirrorUci) } : {}),
  };
  return mirrored;
}

/** A tag with its squares mirrored, for comparing a case with its mirror. */
export function mirrorTag(tag: MotifTag): MotifTag {
  return {
    ...tag,
    side: tag.side === "w" ? "b" : "w",
    evidence: { ...tag.evidence, ...(tag.evidence.squares ? { squares: tag.evidence.squares.map(mirrorSquare) } : {}) },
  };
}

/** UCI moves for a game written in SAN (space separated), from the standard start or `startFen`. */
export function fromSan(sans: string, startFen?: Fen): Uci[] {
  const chess = new Chess(startFen);
  return sans.split(" ").map((san) => {
    const move = chess.move(san);
    return `${move.from}${move.to}${move.promotion ?? ""}`;
  });
}
