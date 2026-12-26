import { describe, expect, it } from "vitest";
import { METHODOLOGY_V1 } from "@/core/methodology/v1";
import { HIDDEN_MOTIFS, visibleMotifs, type MotifTag } from "@/core/motifs";
import { fromSan, idsOf, tagsOf, type MotifCase } from "../../../helpers/motifs";

/**
 * Methodology 1.3.0: the owner's precision review of the Phase 4 detectors (2026-12-27) and the five changes
 * it asked for. Written before the code: each of these failed against 1.2.0.
 */

const live = (initialSeconds: number) => ({ kind: "live" as const, initialSeconds, incrementSeconds: 0 });

// ---- one positive case per detector, with the label and cost its rule asks for
const foolsMate: MotifCase = { moves: fromSan("f3 e5 g4"), test: 2, refutation: ["d8h4"], afterScore: { kind: "mate", moves: -1 }, reasons: ["mate:allowed", "band:blunder"], winLoss: 90, label: "blunder" };
const missedMate: MotifCase = { startFen: "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1", moves: ["h2h3"], test: 0, bestPv: ["a1a8"], beforeScore: { kind: "mate", moves: 1 }, reasons: ["mate:lost", "band:best", "mate:minimum:blunder"], winLoss: 40, label: "blunder" };
const badCapture: MotifCase = { startFen: "4k3/2p5/3p4/8/8/8/8/3QK3 w - - 0 1", moves: ["d1d6"], test: 0, refutation: ["c7d6", "e1e2"], winLoss: 60 };
const ignoredThreat: MotifCase = { startFen: "4k3/2b5/8/8/3N4/8/8/R3K3 w - - 0 1", moves: ["a1b1", "c7b6", "b1b2"], test: 2, refutation: ["b6d4", "e1d2", "d4b6"], winLoss: 30 };
const hangingPiece: MotifCase = { startFen: "4k3/8/1b6/8/3N4/4P3/8/4K3 w - - 0 1", moves: ["e3e4"], test: 0, refutation: ["b6d4", "e1d2", "d4b6"], winLoss: 30 };
const forkCase: MotifCase = { startFen: "4k3/8/8/8/3n4/8/P7/2R3K1 w - - 0 1", moves: ["a2a3"], test: 0, refutation: ["d4e2", "g1h1", "e2c1", "h1g1"], winLoss: 30 };
const missedFork: MotifCase = { startFen: "2q3k1/p7/8/3N4/8/8/P7/4K3 w - - 0 1", moves: ["a2a3"], test: 0, bestPv: ["d5e7", "g8h8", "e7c8", "a7a6"], winLoss: 40 };
const missedCapture: MotifCase = { startFen: "4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1", moves: ["e1e2"], test: 0, bestPv: ["d1d5", "e8f7"], winLoss: 40 };
const twelve = "e4 d5 exd5 Qxd5 Nc3 Qd8 Nf3 Nf6 Bc4 e6 d3 Be7 Bd2 O-O Qe2 b6 a3 Bb7 h3 Nbd7 Rb1 c5 b4 a6";
const lateCastling: MotifCase = { moves: [...fromSan(twelve), "b4b5"], test: 24, refutation: ["b7f3", "e1f1", "f3g2"], winLoss: 30 };
const deviation: MotifCase = { moves: fromSan("e4 e5 Nf3 Nc6 Bc4 a6"), test: 5, bookPlies: 5, bookSiblings: ["f8c5", "g8f6"], openingName: ["C50", "Italian Game"], winLoss: 12, phase: "opening" };
const timeTrouble: MotifCase = { moves: fromSan("e4 e5 Nf3 Nc6 Bc4 Nf6"), test: 4, clocks: [179, 179, 15, 170, 10], timeControl: live(180), winLoss: 12 };

const INACCURACY_UP: [string, MotifCase, string][] = [
  ["bad_capture", badCapture, "bad_capture"],
  ["hanging_piece", hangingPiece, "hanging_piece"],
  ["fork", forkCase, "fork"],
  ["missed_fork", missedFork, "missed_fork"],
  ["missed_capture", missedCapture, "missed_capture"],
];
const MISTAKE_UP: [string, MotifCase, string][] = [
  ["ignored_threat", ignoredThreat, "ignored_threat"],
  ["late_castling", lateCastling, "late_castling"],
  ["opening_deviation", deviation, "opening_deviation"],
  ["time_trouble", timeTrouble, "time_trouble"],
];
const MATES: [string, MotifCase, string][] = [
  ["allowed_mate", foolsMate, "allowed_mate"],
  ["missed_mate", missedMate, "missed_mate"],
];

describe("every detector needs the move's label, not only the raw Win% drop (the G49 time-trouble bug)", () => {
  it.each([...INACCURACY_UP, ...MISTAKE_UP, ...MATES])("%s: its positive case is tagged (control)", (_n, spec, id) => {
    expect(idsOf(spec)).toContain(id);
  });

  it.each([...INACCURACY_UP, ...MISTAKE_UP, ...MATES])("%s: never on the engine's top move, however big the Win% drop looks", (_n, spec, id) => {
    expect(idsOf({ ...spec, label: "best", reasons: [...(spec.reasons ?? []), "engine:best"] })).not.toContain(id);
    expect(idsOf({ ...spec, label: "best" })).not.toContain(id);
    // The move is the one the engine's own line before it starts with, whatever its label says.
    const bestMove = spec.moves[spec.test]!;
    expect(idsOf({ ...spec, bestPv: [bestMove, ...(spec.bestPv ?? []).slice(1)] })).not.toContain(id);
  });

  it.each(INACCURACY_UP)("%s: needs an Inaccuracy or worse (Good and Excellent give nothing; Inaccuracy, Mistake, Blunder and Miss do)", (_n, spec, id) => {
    for (const label of ["best", "excellent", "good"] as const) expect(idsOf({ ...spec, label })).not.toContain(id);
    for (const label of ["inaccuracy", "mistake", "blunder", "miss"] as const) expect(idsOf({ ...spec, label })).toContain(id);
  });

  it.each(MISTAKE_UP)("%s: needs a Mistake or worse (Inaccuracy gives nothing; Mistake, Blunder and Miss do)", (_n, spec, id) => {
    for (const label of ["best", "good", "inaccuracy"] as const) expect(idsOf({ ...spec, label })).not.toContain(id);
    for (const label of ["mistake", "blunder", "miss"] as const) expect(idsOf({ ...spec, label })).toContain(id);
  });

  it.each(MATES)("%s: the mate rules give a Mistake or worse, so a lesser label means no tag", (_n, spec, id) => {
    for (const label of ["best", "good", "inaccuracy"] as const) expect(idsOf({ ...spec, label })).not.toContain(id);
    for (const label of ["mistake", "blunder", "miss"] as const) expect(idsOf({ ...spec, label })).toContain(id);
  });

  it("the G49 case: time trouble, a 12% drop, but the engine's own best move", () => {
    expect(idsOf({ ...timeTrouble, label: "best", reasons: ["band:best", "engine:best"], winLoss: 12 })).toEqual([]);
  });
});

describe("allowed_mate: only a mate in 1, or a move that lost at least 10% (decisions of 2026-12-27, tightened by the second review)", () => {
  const mateIn = (moves: number, winLoss: number): MotifCase => ({ ...foolsMate, afterScore: { kind: "mate", moves: -moves }, winLoss });

  it("walking into a mate in 1 is tagged even when it cost little; a mate in 2 or more is not", () => {
    expect(idsOf(mateIn(1, 3))).toEqual(["allowed_mate"]);
    expect(idsOf(mateIn(2, 3))).toEqual([]);
    expect(idsOf(mateIn(3, 3))).toEqual([]);
    expect(idsOf(mateIn(4, 3))).toEqual([]);
    expect(idsOf(mateIn(10, 3))).toEqual([]);
  });
  it("a mate in 2 or 3 is tagged once the move lost 10%: 9.99 no, 10 yes", () => {
    expect(idsOf(mateIn(2, 9.99))).toEqual([]);
    expect(idsOf(mateIn(2, 10))).toEqual(["allowed_mate"]);
    expect(idsOf(mateIn(3, 9.99))).toEqual([]);
    expect(idsOf(mateIn(3, 10))).toEqual(["allowed_mate"]);
  });
  it("a deep mate is tagged once the move lost 10%: 9.99 no, 10 yes", () => {
    expect(idsOf(mateIn(4, 9.99))).toEqual([]);
    expect(idsOf(mateIn(4, 10))).toEqual(["allowed_mate"]);
    expect(idsOf(mateIn(12, 89))).toEqual(["allowed_mate"]);
  });
  it("works for Black as well", () => {
    const black: MotifCase = { moves: fromSan("e4 e5 Bc4 Nc6 Qh5 Nf6"), test: 5, refutation: ["h5f7"], afterScore: { kind: "mate", moves: 6 }, reasons: ["mate:allowed", "band:mistake"], label: "mistake", winLoss: 4 };
    expect(idsOf(black)).toEqual([]);
    expect(idsOf({ ...black, afterScore: { kind: "mate", moves: 3 } })).toEqual([]);
    expect(idsOf({ ...black, afterScore: { kind: "mate", moves: 1 } })).toEqual(["allowed_mate"]);
    expect(idsOf({ ...black, winLoss: 10 })).toEqual(["allowed_mate"]);
  });
  it("the thresholds are in the config", () => {
    expect(METHODOLOGY_V1.motifs.allowedMateMaxMoves).toBe(1);
    expect(METHODOLOGY_V1.motifs.minLossStrict).toBe(10);
  });
  it("missed_mate is unchanged: any mate distance still counts", () => {
    expect(idsOf({ ...missedMate, beforeScore: { kind: "mate", moves: 7 }, winLoss: 2 })).toEqual(["missed_mate"]);
  });
});

describe("missed_capture: not when the move played was itself a capture (decision of 2026-12-27)", () => {
  // The owner captures a pawn on a2 with the other rook while the engine's best was Rxd5 winning the queen.
  const capturesElsewhere: MotifCase = { startFen: "4k3/8/8/3q4/8/8/p7/R2RK3 w - - 0 1", moves: ["a1a2"], test: 0, bestPv: ["d1d5", "e8f7"], winLoss: 40 };
  const quietInstead: MotifCase = { ...capturesElsewhere, moves: ["e1e2"] };

  it("a quiet move that misses the capture is tagged (control); a capture of anything else is not", () => {
    expect(idsOf(quietInstead)).toEqual(["missed_capture"]);
    expect(idsOf(capturesElsewhere)).toEqual([]);
  });
  it("a capture with promotion, or en passant, is a capture too", () => {
    const promotes: MotifCase = { startFen: "1r2k3/P7/8/3q4/8/8/8/3RK3 w - - 0 1", moves: ["a7b8q"], test: 0, bestPv: ["d1d5", "e8f7"], winLoss: 40 };
    expect(idsOf(promotes)).toEqual([]);
    const enPassant: MotifCase = { startFen: "4k3/8/8/3Pp3/3q4/8/8/3RK3 w - e6 0 2", moves: ["d5e6"], test: 0, bestPv: ["d1d4", "e8f7"], winLoss: 40 };
    expect(idsOf(enPassant)).toEqual([]);
  });
  it("a move that is not a capture but promotes is still tagged", () => {
    const quietPromotion: MotifCase = { startFen: "4k3/P7/8/3q4/8/8/8/3RK3 w - - 0 1", moves: ["a7a8q"], test: 0, bestPv: ["d1d5", "e8f7"], winLoss: 40 };
    expect(idsOf(quietPromotion)).toEqual(["missed_capture"]);
  });
});

describe("missed_capture wording: 'won material' when the engine's line needs a recapture", () => {
  // The queen on d5 is guarded by the pawn on e6: Rxd5 exd5 still wins queen for rook (+4).
  const guarded: MotifCase = { startFen: "4k3/8/4p3/3q4/8/8/8/3RK3 w - - 0 1", moves: ["e1e2"], test: 0, bestPv: ["d1d5", "e6d5", "e2e1"], winLoss: 40 };
  const free: MotifCase = { startFen: "4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1", moves: ["e1e2"], test: 0, bestPv: ["d1d5", "e8f7", "e2e1"], winLoss: 40 };

  it("records that the capture is answered by a recapture", () => {
    expect(tagsOf(guarded)[0]).toMatchObject({ id: "missed_capture", evidence: { recapture: true } });
  });
  it("a capture nobody can take back is free: no recapture flag", () => {
    const [tag] = tagsOf(free);
    expect(tag).toMatchObject({ id: "missed_capture" });
    expect(tag!.evidence.recapture).toBeUndefined();
  });
  it("the words follow the flag", async () => {
    const { MOTIF_INFO, motifText } = await import("@/ui/review/motifs");
    const text = (tag: MotifTag | undefined) => motifText(tag!);
    expect(text(tagsOf(free)[0])).toMatch(/free capture/);
    expect(text(tagsOf(guarded)[0])).not.toMatch(/free/);
    expect(text(tagsOf(guarded)[0])).toMatch(/wins material/);
    // The pattern's own name no longer promises "free" captures.
    expect(MOTIF_INFO.missed_capture!.name).not.toMatch(/free/i);
  });
});

describe("opening_deviation: from 10% (decision of 2026-12-27)", () => {
  it("9.99 no, 10 yes; the old threshold of 5 no longer tags", () => {
    expect(idsOf({ ...deviation, winLoss: 5 })).toEqual([]);
    expect(idsOf({ ...deviation, winLoss: 9.99 })).toEqual([]);
    expect(idsOf({ ...deviation, winLoss: 10 })).toEqual(["opening_deviation"]);
  });
});

describe("failed detectors are hidden from every display (decision of 2026-12-27), and stay computed", () => {
  it("hides late_castling (3 of 6) and, until the owner approves a fresh sample, allowed_mate (6 of 10 on the re-sample); missed_capture and opening_deviation passed 10 of 10 and are shown", () => {
    expect(HIDDEN_MOTIFS).toEqual(["late_castling", "allowed_mate"]);
  });
  it("is still detected, so showing it again needs no re-derivation", () => {
    expect(idsOf(lateCastling)).toContain("late_castling");
  });
  it("visibleMotifs drops it and nothing else", () => {
    const tags = tagsOf({ ...lateCastling, moves: lateCastling.moves, test: 24 });
    const ids = (list: MotifTag[]) => list.map((t) => t.id);
    expect(ids(tags)).toContain("late_castling");
    expect(ids(visibleMotifs(tags))).not.toContain("late_castling");
    expect(ids(visibleMotifs(tags)).length).toBe(ids(tags).length - 1);
  });
});
