import type { Color, Ply } from "@/core/chess/types";
import { STANDARD_START_FEN } from "@/core/chess/position";
import type { Label } from "@/core/classify";
import type { GameRecord, TimeControl } from "@/core/game/types";
import { METHODOLOGY_V1 } from "@/core/methodology/v1";
import type { MotifId, MotifTag } from "@/core/motifs";
import type { GameReview, MoveAnalysis } from "@/core/review";
import type { StatsGame } from "@/core/stats";

/** A synthetic game for the statistics tests (TEST HELPER): only what the aggregation reads. */
export interface FakeMove {
  /** 1-based ply. */
  ply: number;
  loss?: number;
  tags?: (MotifId | { id: MotifId; opening?: { eco: string; name: string }; bookMoves?: string[] })[];
  label?: Label;
  phase?: "opening" | "middlegame" | "endgame";
}

export interface FakeGame {
  id: string;
  playedAt?: number;
  owner?: Color;
  timeClass?: string;
  /** Total plies (default 40). */
  plies?: number;
  moves?: FakeMove[];
  clocks?: boolean;
  timeControl?: TimeControl;
}

export function fakeGame(spec: FakeGame): StatsGame {
  const owner = spec.owner ?? "w";
  const total = spec.plies ?? 40;
  const plies: Ply[] = Array.from({ length: total }, (_, k) => ({
    index: k + 1,
    uci: "a1a1",
    san: `m${k + 1}`,
    color: k % 2 === 0 ? "w" : "b",
    fenAfter: `${STANDARD_START_FEN.split(" ")[0]} ${k % 2 === 0 ? "b" : "w"} - - 0 ${Math.floor(k / 2) + 1}`,
    ...(spec.clocks ? { clockSeconds: 100 - k } : {}),
  }));
  const byPly = new Map((spec.moves ?? []).map((m) => [m.ply, m]));
  const moves: MoveAnalysis[] = plies.map((ply) => {
    const m = byPly.get(ply.index);
    const tags: MotifTag[] = (m?.tags ?? []).map((t) => {
      const id = typeof t === "string" ? t : t.id;
      const evidence = typeof t === "string" ? {} : { ...(t.opening ? { opening: t.opening } : {}), ...(t.bookMoves ? { bookMoves: t.bookMoves } : {}) };
      return { id, side: ply.color, confidence: "high", evidence };
    });
    return {
      plyIndex: ply.index,
      color: ply.color,
      san: ply.san,
      uci: ply.uci,
      bestLineSan: [],
      refutationSan: [],
      labelReasons: [],
      countsTowardAccuracy: true,
      phase: m?.phase ?? "middlegame",
      motifs: tags,
      graded: true,
      label: m?.label ?? "best",
      winLoss: m?.loss ?? 0,
    };
  });
  const game: GameRecord = {
    id: spec.id,
    source: { kind: "pgn" },
    pgn: "",
    headers: {},
    startFen: STANDARD_START_FEN,
    plies,
    white: { name: "w" },
    black: { name: "b" },
    result: "*",
    terminal: null,
    warnings: [],
    ...(spec.playedAt !== undefined ? { playedAt: spec.playedAt } : {}),
    ...(spec.timeControl ? { timeControl: spec.timeControl } : spec.clocks ? { timeControl: { kind: "live" as const, initialSeconds: 180, incrementSeconds: 0 } } : {}),
  };
  const review = {
    gameId: spec.id,
    rawAnalysisId: `${spec.id}|raw`,
    methodologyVersion: METHODOLOGY_V1.version,
    configHash: "test",
    accuracyMode: "default",
    moves,
    winSeries: [],
    phaseBoundaries: {},
    coverage: { total: total + 1, analysed: total + 1, failed: 0, pending: 0, complete: true },
    keyMoments: [],
  } as unknown as GameReview;
  return { game, review, owner, timeClass: spec.timeClass ?? "blitz" };
}

/** n games (ids g1..gn, oldest first), the first `withMotif` of which have `occurrencesEach` of the motif on the owner's moves. */
export function gamesWith(n: number, motif: MotifId, withMotif: number, occurrencesEach = 1, extra: Partial<FakeGame> = {}): StatsGame[] {
  return Array.from({ length: n }, (_, k) =>
    fakeGame({
      id: `g${k + 1}`,
      playedAt: 1_000 + k,
      ...extra,
      moves: k < withMotif ? Array.from({ length: occurrencesEach }, (_, j) => ({ ply: 11 + 2 * j, loss: 10, tags: [motif], label: "mistake" as const })) : [],
    }),
  );
}
