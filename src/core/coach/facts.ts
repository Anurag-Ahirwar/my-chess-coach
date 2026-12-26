import type { Color, Fen } from "../chess/types";
import { fenMoveInfo } from "../chess/notation";
import { materialOf, pieceCounts } from "../chess/material";
import { formatScore } from "../eval/format";
import type { GameRecord } from "../game/types";
import { resolveUserColor } from "../game/record";
import { visibleMotifs, type MotifTag } from "../motifs";
import type { GameReview, MoveAnalysis } from "../review";
import { buildCatalogue, type MoveLine } from "./catalogue";
import { selectKeyMoments } from "./keyMoments";
import type { CoachLevel, MomentFacts, MotifFact, MoveFacts, SideName, SummaryFacts } from "./types";

/**
 * CoachFacts builders (design §3). The facts are the ONLY thing a provider ever sees: computed by code
 * from the review, with player names, PGN headers and comments left out.
 */

const VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9 } as const;
const side = (color: Color): SideName => (color === "w" ? "white" : "black");

export interface FactsOptions {
  /** The owner's username, to say which colour "you" are. Never sent. */
  username?: string;
}

export function materialOfFen(fen: Fen): { white: number; black: number } {
  const counts = pieceCounts(fen);
  return { white: materialOf(counts, "w", VALUES), black: materialOf(counts, "b", VALUES) };
}

function gameFacts(game: GameRecord, review: GameReview, ply: number, options: FactsOptions): MoveFacts["game"] {
  const owner = options.username ? resolveUserColor(game, options.username) : undefined;
  return {
    ...(owner ? { playerColor: side(owner) } : {}),
    ...(review.opening ? { opening: { eco: review.opening.eco, name: review.opening.name } } : {}),
    ...(game.source.kind === "chesscom" && game.source.timeClass ? { timeClass: game.source.timeClass } : {}),
    result: game.result,
    movesSan: game.plies.slice(0, ply).map((p) => p.san),
  };
}

/** Motif tags as facts: the move a tag points at is replaced by its catalogue id when it is in the catalogue. */
export function motifFacts(tags: readonly MotifTag[], line: MoveLine): MotifFact[] {
  return visibleMotifs(tags).map((tag) => {
    const named = tag.evidence.moveSan;
    // The catalogue knows the played move, the best line and the engine's reply; the first match of the same text wins.
    const entry = named ? (line.entries.find((e) => e.san === named && e.role !== "played") ?? line.entries.find((e) => e.san === named)) : undefined;
    return {
      id: tag.id,
      side: side(tag.side),
      ...(entry ? { moveId: entry.id } : {}),
      ...(tag.evidence.squares?.length ? { squares: tag.evidence.squares } : {}),
      ...(tag.evidence.note ? { note: tag.evidence.note } : {}),
      ...(tag.evidence.recapture ? { recapture: true } : {}),
      confidence: tag.confidence,
    };
  });
}

export function catalogueOf(game: GameRecord, move: MoveAnalysis, prefix?: string): MoveLine {
  const fenBefore = move.plyIndex === 1 ? game.startFen : game.plies[move.plyIndex - 2]!.fenAfter;
  return buildCatalogue({
    fenBefore,
    playedSan: move.san,
    ...(move.scoreAfter ? { playedEvalAfter: move.scoreAfter } : {}),
    bestLineSan: move.bestLineSan,
    ...(move.bestMove && move.scoreBefore ? { bestEvalAfter: move.scoreBefore } : {}),
    ...(move.secondBest ? { secondBestSan: move.secondBest.san } : {}),
    refutationSan: move.refutationSan,
    ...(prefix ? { prefix } : {}),
  });
}

/** Facts for "explain this move", with the catalogue the answer may refer to. Undefined when the move can't be explained. */
export function buildMoveFacts(
  game: GameRecord,
  review: GameReview,
  ply: number,
  level: CoachLevel,
  options: FactsOptions = {},
): { facts: MoveFacts; line: MoveLine } | undefined {
  const move = review.moves[ply - 1];
  if (!move || !game.plies[ply - 1]) return undefined;
  const line = catalogueOf(game, move);
  if (line.entries.length === 0) return undefined;
  const fenBefore = ply === 1 ? game.startFen : game.plies[ply - 2]!.fenAfter;
  const info = fenMoveInfo(fenBefore);
  const clock = move.clockSeconds;
  const initial = game.timeControl && game.timeControl.kind === "live" ? game.timeControl.initialSeconds : undefined;
  return {
    line,
    facts: {
      task: "explain_move",
      level,
      game: gameFacts(game, review, ply, options),
      moment: {
        ply,
        moveNumber: info.fullmove,
        mover: side(move.color),
        fenBefore,
        ...(move.label ? { label: move.label } : {}),
        ...(move.scoreBefore ? { evalBefore: formatScore(move.scoreBefore) } : {}),
        phase: move.phase,
        material: materialOfFen(fenBefore),
        ...(clock !== undefined ? { clock: { moverSecondsLeft: Math.round(clock), ...(initial !== undefined ? { initialSeconds: initial } : {}) } } : {}),
        motifs: motifFacts(move.motifs, line),
      },
      moveCatalog: line.entries,
    },
  };
}

/** Facts for the game summary: the key moments (selected by code) with their small catalogues. */
export function buildSummaryFacts(
  game: GameRecord,
  review: GameReview,
  level: CoachLevel,
  options: FactsOptions = {},
): { facts: SummaryFacts; lines: Map<number, MoveLine> } | undefined {
  const owner = options.username ? resolveUserColor(game, options.username) : undefined;
  const picked = selectKeyMoments(review, owner);
  if (picked.length === 0) return undefined;
  const lines = new Map<number, MoveLine>();
  const keyMoments: MomentFacts[] = [];
  for (const moment of picked) {
    const move = review.moves[moment.ply - 1];
    if (!move) continue;
    const line = catalogueOf(game, move, `k${moment.ply}.`);
    if (line.entries.length === 0) continue;
    lines.set(moment.ply, line);
    const fenBefore = moment.ply === 1 ? game.startFen : game.plies[moment.ply - 2]!.fenAfter;
    keyMoments.push({
      ply: moment.ply,
      moveNumber: fenMoveInfo(fenBefore).fullmove,
      mover: side(move.color),
      label: move.label ?? "ungraded",
      phase: move.phase,
      by: owner === undefined || move.color === owner ? "player" : "opponent",
      isTurningPoint: moment.turningPoint,
      fenBefore,
      motifs: motifFacts(move.motifs, line),
      moveCatalog: line.entries,
    });
  }
  if (keyMoments.length === 0) return undefined;
  const summary = owner === "b" ? review.black : review.white;
  const other = owner === "b" ? review.white : review.black;
  const weakest = Object.entries(summary.accuracyByPhase).sort((a, b) => a[1] - b[1])[0];
  return {
    lines,
    facts: {
      task: "summarize_game",
      level,
      game: {
        ...gameFacts(game, review, game.plies.length, options),
        moveCount: Math.ceil(game.plies.length / 2),
        ...(summary.accuracy !== undefined || other.accuracy !== undefined
          ? { accuracy: { ...(summary.accuracy !== undefined ? { player: summary.accuracy.toFixed(0) } : {}), ...(other.accuracy !== undefined ? { opponent: other.accuracy.toFixed(0) } : {}) } }
          : {}),
      },
      keyMoments,
      ...(weakest ? { weakestPhase: weakest[0] } : {}),
    },
  };
}
