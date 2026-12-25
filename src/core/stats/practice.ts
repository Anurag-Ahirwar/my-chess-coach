import type { Color, Fen, San, Uci } from "../chess/types";
import type { MotifId } from "../motifs";
import type { PatternClaim, StatsGame } from "./report";

/**
 * Practice candidates, built by code from the patterns at Emerging or Established (docs/AI_COACH_DESIGN.md
 * §12.1). No LLM, no scheduling: "find the better move" on the owner's own positions, plain links to Lichess
 * puzzle themes, and opening repair.
 */

export interface OwnPosition {
  motif: MotifId;
  gameId: string;
  /** The ply of the move (1-based); the position shown is the one before it. */
  plyIndex: number;
  fen: Fen;
  color: Color;
  playedSan: San;
  /** The engine's best move there, when it is stored. */
  bestSan?: San;
  bestUci?: Uci;
  bestLineSan: San[];
  winLoss: number;
}

export interface ThemedPuzzle {
  theme: string;
  label: string;
  url: string;
}

export interface OpeningRepair {
  eco: string;
  name: string;
  color: Color;
  occurrences: number;
  /** Up to 3 of the owner's games where they left theory here, newest first. */
  examples: { gameId: string; plyIndex: number; playedSan: San; bookMoves: San[]; fen: Fen }[];
}

export interface PracticePlan {
  motif: MotifId;
  positions: OwnPosition[];
  puzzles: ThemedPuzzle[];
  openings: OpeningRepair[];
}

/**
 * Lichess puzzle themes by motif. Every page returned HTTP 200 on 2026-12-26 (a made-up theme returns a
 * redirect), and the links are plain links: nothing is fetched. Motifs with no matching theme have none,
 * rather than a misleading link.
 */
export const THEMES: Partial<Record<MotifId, { theme: string; label: string }[]>> = {
  hanging_piece: [{ theme: "hangingPiece", label: "Hanging pieces" }],
  missed_capture: [{ theme: "hangingPiece", label: "Hanging pieces" }],
  missed_mate: [
    { theme: "mateIn1", label: "Mate in 1" },
    { theme: "mateIn2", label: "Mate in 2" },
    { theme: "mateIn3", label: "Mate in 3" },
  ],
  allowed_mate: [{ theme: "defensiveMove", label: "Defensive moves" }],
  ignored_threat: [{ theme: "defensiveMove", label: "Defensive moves" }],
  fork: [{ theme: "fork", label: "Forks" }],
  missed_fork: [{ theme: "fork", label: "Forks" }],
  late_castling: [{ theme: "exposedKing", label: "Exposed king" }],
  opening_deviation: [{ theme: "opening", label: "Opening puzzles" }],
};

export const puzzleUrl = (theme: string): string => `https://lichess.org/training/${theme}`;

const MAX_POSITIONS = 5;
const MAX_EXAMPLES = 3;

export function buildPractice(claims: readonly PatternClaim[], games: readonly StatsGame[]): PracticePlan[] {
  const byId = new Map(games.map((g) => [g.game.id, g]));
  return claims.map((claim) => {
    const positions: OwnPosition[] = [];
    for (const { gameId, plyIndex } of claim.evidence) {
      if (positions.length >= MAX_POSITIONS) break;
      const g = byId.get(gameId);
      const move = g?.review.moves[plyIndex - 1];
      if (!g || !move) continue;
      const fen = plyIndex === 1 ? g.game.startFen : g.game.plies[plyIndex - 2]?.fenAfter;
      if (fen === undefined) continue;
      positions.push({
        motif: claim.motif,
        gameId,
        plyIndex,
        fen,
        color: move.color,
        playedSan: move.san,
        ...(move.bestMove ? { bestSan: move.bestMove.san, bestUci: move.bestMove.uci } : {}),
        bestLineSan: move.bestLineSan,
        winLoss: move.winLoss ?? 0,
      });
    }
    const puzzles = (THEMES[claim.motif] ?? []).map((t) => ({ ...t, url: puzzleUrl(t.theme) }));
    const openings: OpeningRepair[] = [];
    if (claim.motif === "opening_deviation") {
      const wanted = new Map((claim.openings ?? []).filter((o) => o.occurrences >= 2).map((o) => [`${o.eco}|${o.name}|${o.color}`, o]));
      for (const [key, group] of wanted) {
        const examples: OpeningRepair["examples"] = [];
        for (const { gameId, plyIndex } of claim.evidence) {
          if (examples.length >= MAX_EXAMPLES) break;
          const g = byId.get(gameId);
          const move = g?.review.moves[plyIndex - 1];
          const tag = move?.motifs.find((t) => t.id === "opening_deviation");
          if (!g || !move || !tag?.evidence.opening) continue;
          if (`${tag.evidence.opening.eco}|${tag.evidence.opening.name}|${g.owner}` !== key) continue;
          const fen = plyIndex === 1 ? g.game.startFen : g.game.plies[plyIndex - 2]?.fenAfter;
          if (fen === undefined) continue;
          examples.push({ gameId, plyIndex, playedSan: move.san, bookMoves: tag.evidence.bookMoves ?? [], fen });
        }
        openings.push({ eco: group.eco, name: group.name, color: group.color, occurrences: group.occurrences, examples });
      }
    }
    return { motif: claim.motif, positions, puzzles, openings };
  });
}
