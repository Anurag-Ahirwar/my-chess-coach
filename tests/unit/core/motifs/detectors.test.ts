import { describe, expect, it } from "vitest";
import { fromSan, idsOf, mirrorCase, mirrorTag, tagsOf, type MotifCase } from "../../../helpers/motifs";

/**
 * The Phase 4 motif detectors (docs/AI_COACH_DESIGN.md §4). Each has positive positions, negative
 * positions (including the obvious false positives), a mirror test, and a test that it says nothing
 * when its inputs are missing. Engine lines are written by hand, so every case is checkable by eye.
 */

/** A positive case, its mirror, and the same case with each input removed. */
function commonTests(id: string, positives: Record<string, MotifCase>, needs: ("before" | "after")[]) {
  describe(`${id}: mirror and missing input`, () => {
    it.each(Object.entries(positives))("mirror: %s gives the same tag for the other colour", (_name, spec) => {
      const tags = tagsOf(spec).filter((t) => t.id === id);
      const mirrored = tagsOf(mirrorCase(spec)).filter((t) => t.id === id);
      expect(tags).toHaveLength(1);
      expect(mirrored).toHaveLength(1);
      expect({ id: mirrored[0]!.id, side: mirrored[0]!.side, squares: mirrored[0]!.evidence.squares }).toEqual({
        id: id,
        side: mirrorTag(tags[0]!).side,
        squares: mirrorTag(tags[0]!).evidence.squares,
      });
    });
    it.each(Object.entries(positives))("%s: no tag when an evaluation is missing", (_name, spec) => {
      for (const omit of needs) expect(idsOf({ ...spec, omit })).not.toContain(id);
      expect(idsOf({ ...spec, omit: "both" })).toEqual([]);
    });
  });
}

// ------------------------------------------------------------------------------------------------
describe("allowed_mate and missed_mate (the mate rules of 1.1.0)", () => {
  const foolsMate: MotifCase = {
    moves: fromSan("f3 e5 g4"),
    test: 2,
    refutation: ["d8h4"],
    afterScore: { kind: "mate", moves: -1 },
    reasons: ["mate:allowed", "band:blunder"],
    winLoss: 90,
  };
  const blackAllows: MotifCase = {
    moves: fromSan("e4 e5 Bc4 Nc6 Qh5 Nf6"),
    test: 5,
    refutation: ["h5f7"],
    afterScore: { kind: "mate", moves: 1 },
    reasons: ["mate:allowed", "band:blunder"],
    winLoss: 90,
  };
  const missedMate: MotifCase = {
    startFen: "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1",
    moves: ["h2h3"],
    test: 0,
    bestPv: ["a1a8"],
    beforeScore: { kind: "mate", moves: 1 },
    reasons: ["mate:lost", "band:best", "mate:minimum:blunder"],
    winLoss: 40,
  };

  it("allowed_mate: the mate rule fired, outside a decided position", () => {
    for (const spec of [foolsMate, blackAllows]) {
      const tags = tagsOf(spec);
      expect(tags.map((t) => t.id)).toEqual(["allowed_mate"]);
      expect(tags[0]!.evidence).toMatchObject({ mateIn: 1, lineStart: "after" });
    }
    expect(tagsOf(foolsMate)[0]).toMatchObject({ side: "w", confidence: "high" });
    expect(tagsOf(blackAllows)[0]).toMatchObject({ side: "b" });
  });
  it("missed_mate: Mate lost fired, outside a decided position", () => {
    const tags = tagsOf(missedMate);
    expect(tags.map((t) => t.id)).toEqual(["missed_mate"]);
    expect(tags[0]!.evidence).toMatchObject({ mateIn: 1, line: ["Ra8#"], lineStart: "before" });
  });
  it("neither when the position was already decided (mate:decided)", () => {
    expect(idsOf({ ...foolsMate, reasons: ["mate:allowed", "mate:decided", "band:best"] })).toEqual([]);
    expect(idsOf({ ...missedMate, reasons: ["mate:lost", "mate:decided", "band:best"] })).toEqual([]);
  });
  it("neither without the rule, or when the score is not a mate", () => {
    expect(idsOf({ ...foolsMate, reasons: ["band:blunder"], winLoss: 3 })).toEqual([]);
    expect(idsOf({ ...foolsMate, afterScore: { kind: "cp", value: -300 } })).toEqual([]);
    expect(idsOf({ ...missedMate, beforeScore: { kind: "cp", value: 300 } })).toEqual([]);
  });
  it("takes precedence over every other tactical tag", () => {
    // The queen capture of the bad_capture case below, but with Mate allowed on record.
    const spec: MotifCase = { startFen: "4k3/2p5/3p4/8/8/8/8/3QK3 w - - 0 1", moves: ["d1d6"], test: 0, refutation: ["c7d6"], winLoss: 60, reasons: ["mate:allowed"], afterScore: { kind: "mate", moves: -2 } };
    expect(idsOf(spec)).toEqual(["allowed_mate"]);
  });
  commonTests("allowed_mate", { "fool's mate": foolsMate, "Black allows mate": blackAllows }, ["after"]);
  commonTests("missed_mate", { "Ra8#": missedMate }, ["before"]);
});

// ------------------------------------------------------------------------------------------------
describe("bad_capture", () => {
  // Qxd6 cxd6: the queen (9) for a pawn (1).
  const queenForPawn: MotifCase = { startFen: "4k3/2p5/3p4/8/8/8/8/3QK3 w - - 0 1", moves: ["d1d6"], test: 0, refutation: ["c7d6", "e1e2"], winLoss: 60 };
  // Bxe4 dxe4: a bishop (3) for a pawn (1): net exactly −2, the boundary.
  const bishopForPawn: MotifCase = { startFen: "4k3/8/8/3p4/4p3/8/6B1/4K3 w - - 0 1", moves: ["g2e4"], test: 0, refutation: ["d5e4", "e1e2"], winLoss: 30 };

  it("a capture whose exchange loses material, confirmed by the engine's line", () => {
    const tags = tagsOf(queenForPawn);
    expect(tags.map((t) => t.id)).toEqual(["bad_capture"]);
    expect(tags[0]!.evidence).toMatchObject({ squares: ["d6"], moveSan: "Qxd6", lineStart: "after" });
    expect(idsOf(bishopForPawn)).toEqual(["bad_capture"]); // net −2 is enough
  });
  it("not an even trade (a bishop takes a bishop that a pawn defends)", () => {
    const evenTrade: MotifCase = { startFen: "4k3/8/8/3p4/4b3/8/6B1/4K3 w - - 0 1", moves: ["g2e4"], test: 0, refutation: ["d5e4", "e1e2"], winLoss: 60 };
    expect(idsOf(evenTrade)).toEqual([]);
  });
  it("not when the engine likes the move (a deliberate sacrifice, a desperado): below the cost rule", () => {
    expect(idsOf({ ...queenForPawn, winLoss: 4.99 })).toEqual([]);
    expect(idsOf({ ...queenForPawn, winLoss: 5 })).toEqual(["bad_capture"]);
  });
  it("not when the engine's line does not win the material back", () => {
    expect(idsOf({ ...queenForPawn, refutation: ["e8f7", "e1e2"] })).toEqual([]);
  });
  it("is not also a hanging piece: the capturing piece belongs to bad_capture", () => {
    expect(idsOf(queenForPawn)).toEqual(["bad_capture"]);
  });
  commonTests("bad_capture", { "queen for a pawn": queenForPawn, "bishop for a pawn": bishopForPawn }, ["after"]);
});

// ------------------------------------------------------------------------------------------------
describe("hanging_piece", () => {
  // e3-e4 gives up the pawn that defended the knight on d4; Bb6 takes it.
  const loosened: MotifCase = { startFen: "4k3/8/1b6/8/3N4/4P3/8/4K3 w - - 0 1", moves: ["e3e4"], test: 0, refutation: ["b6d4", "e1d2", "d4b6"], winLoss: 30 };
  // The queen steps onto a square a pawn attacks.
  const queenSteps: MotifCase = { startFen: "4k3/8/8/2p5/8/8/8/3QK3 w - - 0 1", moves: ["d1d4"], test: 0, refutation: ["c5d4", "e1e2"], winLoss: 60 };

  it("a piece the move leaves en prise, which the engine's line takes", () => {
    const tags = tagsOf(loosened);
    expect(tags.map((t) => t.id)).toEqual(["hanging_piece"]);
    expect(tags[0]!.evidence).toMatchObject({ squares: ["d4"], moveSan: "Bxd4", pvPly: 1, lineStart: "after" });
    expect(idsOf(queenSteps)).toEqual(["hanging_piece"]);
  });
  it("not a piece that is defended (the pawn on e3 still covers d4)", () => {
    const defended: MotifCase = { startFen: "4k3/8/1b6/8/3N4/4P3/P7/4K3 w - - 0 1", moves: ["a2a3"], test: 0, refutation: ["b6d4", "e3d4"], winLoss: 30 };
    expect(idsOf(defended)).toEqual([]);
  });
  it("not when the engine's line does not take it (a poisoned piece)", () => {
    expect(idsOf({ ...loosened, refutation: ["e8d8", "e1d2"] })).toEqual([]);
  });
  it("not below the cost rule: 4.99 no, 5 yes", () => {
    expect(idsOf({ ...loosened, winLoss: 4.99 })).toEqual([]);
    expect(idsOf({ ...loosened, winLoss: 5 })).toEqual(["hanging_piece"]);
  });
  commonTests("hanging_piece", { "knight loosened": loosened, "queen steps forward": queenSteps }, ["after"]);
});

// ------------------------------------------------------------------------------------------------
describe("ignored_threat", () => {
  // 1.Rb1 Bb6 (attacks the knight on d4) 2.Rb2?: the threat is still there and Black takes the knight.
  const ignored: MotifCase = { startFen: "4k3/2b5/8/8/3N4/8/8/R3K3 w - - 0 1", moves: ["a1b1", "c7b6", "b1b2"], test: 2, refutation: ["b6d4", "e1d2", "d4b6"], winLoss: 30 };
  // 1.e4 e5 2.Bc4 Nc6 3.Qh5 (threatens Qxf7#) Nf6??
  const mateThreat: MotifCase = { moves: fromSan("e4 e5 Bc4 Nc6 Qh5 Nf6"), test: 5, refutation: ["h5f7"], winLoss: 90 };

  it("a threat the opponent's last move created, which the move does not deal with", () => {
    const tags = tagsOf(ignored);
    expect(tags.map((t) => t.id)).toEqual(["ignored_threat"]);
    expect(tags[0]!.evidence).toMatchObject({ squares: ["d4"], moveSan: "Bb6", lineStart: "after" });
  });
  it("a mate in one the opponent's last move threatened", () => {
    const tags = tagsOf(mateThreat);
    expect(tags.map((t) => t.id)).toEqual(["ignored_threat"]);
    expect(tags[0]!.evidence.note).toMatch(/Checkmate in one/);
  });
  it("not a threat that was already there: that is a hanging piece, not an ignored threat", () => {
    const alreadyThere: MotifCase = { startFen: "4k3/8/1b6/8/3N4/8/8/R3K3 w - - 0 1", moves: ["a1b1", "e8d8", "b1b2"], test: 2, refutation: ["b6d4", "e1d2", "d4b6"], winLoss: 30 };
    expect(idsOf(alreadyThere)).toEqual(["hanging_piece"]);
  });
  it("not when the move deals with the threat (the knight steps away, or the rook defends it)", () => {
    expect(idsOf({ ...ignored, moves: ["a1b1", "c7b6", "d4e2"], refutation: ["e8d8"] })).toEqual([]);
    // Rd1 defends the knight: Bxd4 Rxd4 is a trade, so the threat is gone even though the engine's line captures on d4.
    expect(idsOf({ ...ignored, moves: ["a1b1", "c7b6", "b1d1"], refutation: ["b6d4", "d1d4", "e8d8"] })).toEqual([]);
  });
  it("not when the engine's line does not carry the threat out", () => {
    expect(idsOf({ ...ignored, refutation: ["e8d8", "e1d2"] })).toEqual([]);
  });
  it("needs a Mistake or worse: 9.99 gives nothing at all (a created threat is not a hanging piece), 10 gives the tag", () => {
    expect(idsOf({ ...ignored, winLoss: 9.99 })).toEqual([]);
    expect(idsOf({ ...ignored, winLoss: 10 })).toEqual(["ignored_threat"]);
  });
  it("has nothing to compare with on a side's first move", () => {
    expect(idsOf({ startFen: "4k3/2b5/8/8/3N4/8/8/R3K3 w - - 0 1", moves: ["a1b1"], test: 0, refutation: ["c7b6"], winLoss: 30 })).toEqual([]);
  });
  commonTests("ignored_threat", { "knight attacked by Bb6": ignored, "mate in one": mateThreat }, ["after"]);
});

// ------------------------------------------------------------------------------------------------
describe("missed_capture", () => {
  const rookTakesQueen: MotifCase = { startFen: "4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1", moves: ["e1e2"], test: 0, bestPv: ["d1d5", "e8f7"], winLoss: 40 };
  const bishopTakesRook: MotifCase = { startFen: "4k3/8/8/8/8/r7/8/2B1K3 w - - 0 1", moves: ["e1e2"], test: 0, bestPv: ["c1a3", "e8e7"], winLoss: 25 };

  it("the engine's best move wins material by capturing, and the owner played something else", () => {
    const tags = tagsOf(rookTakesQueen);
    expect(tags.map((t) => t.id)).toEqual(["missed_capture"]);
    expect(tags[0]!.evidence).toMatchObject({ squares: ["d5"], moveSan: "Rxd5", lineStart: "before" });
    expect(idsOf(bishopTakesRook)).toEqual(["missed_capture"]);
  });
  it("not when the gain is under 2 points (a pawn)", () => {
    expect(idsOf({ startFen: "4k3/8/8/3p4/8/8/8/3RK3 w - - 0 1", moves: ["e1e2"], test: 0, bestPv: ["d1d5", "e8e7"], winLoss: 40 })).toEqual([]);
  });
  it("not when the material comes back within the window", () => {
    const traded: MotifCase = { startFen: "4k3/8/4p3/3p4/8/8/8/3RK3 w - - 0 1", moves: ["e1e2"], test: 0, bestPv: ["d1d5", "e6d5", "e2e1"], winLoss: 40 };
    expect(idsOf(traded)).toEqual([]);
  });
  it("not when the best move is not a capture, or when the owner played it", () => {
    expect(idsOf({ ...rookTakesQueen, bestPv: ["d1d4", "e8f7"] })).toEqual([]);
    expect(idsOf({ ...rookTakesQueen, moves: ["d1d5"], bestPv: ["d1d5", "e8f7"], winLoss: 0 })).toEqual([]);
  });
  it("not below the cost rule: 4.99 no, 5 yes", () => {
    expect(idsOf({ ...rookTakesQueen, winLoss: 4.99 })).toEqual([]);
    expect(idsOf({ ...rookTakesQueen, winLoss: 5 })).toEqual(["missed_capture"]);
  });
  it("not when the owner captured the same piece with a different piece (a worse capture, not a missed one)", () => {
    const quiet: MotifCase = { startFen: "4k3/8/8/3q4/8/8/Q7/3RK3 w - - 0 1", moves: ["a2a3"], test: 0, bestPv: ["d1d5", "e8f7"], winLoss: 40 };
    const takes: MotifCase = { ...quiet, moves: ["a2d5"] };
    expect(idsOf(quiet)).toEqual(["missed_capture"]);
    expect(idsOf(takes)).toEqual([]);
  });
  commonTests("missed_capture", { "rook takes queen": rookTakesQueen, "bishop takes rook": bishopTakesRook }, ["before"]);
});

// ------------------------------------------------------------------------------------------------
describe("fork and missed_fork", () => {
  // The owner (White) plays a2-a3; Black's Ne2+ forks the king on g1 and the rook on c1, and wins it.
  const knightFork: MotifCase = { startFen: "4k3/8/8/8/3n4/8/P7/2R3K1 w - - 0 1", moves: ["a2a3"], test: 0, refutation: ["d4e2", "g1h1", "e2c1", "h1g1"], winLoss: 30 };
  // ...d5-d4 forks two knights; the swing is exactly 2.
  const pawnFork: MotifCase = { startFen: "4k3/8/8/3p4/8/2N1N3/8/4K3 w - - 0 1", moves: ["e1e2"], test: 0, refutation: ["d5d4", "c3b5", "d4e3", "e2e3"], winLoss: 30 };
  // White could play Ne7+, forking the king and the queen.
  const missedKnightFork: MotifCase = { startFen: "2q3k1/p7/8/3N4/8/8/P7/4K3 w - - 0 1", moves: ["a2a3"], test: 0, bestPv: ["d5e7", "g8h8", "e7c8", "a7a6"], winLoss: 40 };

  it("fork: the opponent's line forks two pieces (or the king and a piece) and wins material", () => {
    const tags = tagsOf(knightFork);
    expect(tags.map((t) => t.id)).toEqual(["fork"]);
    expect(tags[0]!.evidence).toMatchObject({ moveSan: "Ne2+", pvPly: 1 });
    expect(tags[0]!.evidence.squares).toEqual(expect.arrayContaining(["e2", "c1", "g1"]));
    expect(idsOf(pawnFork)).toEqual(["fork"]); // a pawn forking two knights
  });
  it("missed_fork: the best line forks and wins material, and the owner played something else", () => {
    const tags = tagsOf(missedKnightFork);
    expect(tags.map((t) => t.id)).toEqual(["missed_fork"]);
    expect(tags[0]!.evidence).toMatchObject({ moveSan: "Ne7+", lineStart: "before" });
  });
  it("fork: check plus another piece of any value counts (king + piece), but only if material is won", () => {
    // A rook checks on d1 and attacks the bishop on a1 (a rook is worth more than a bishop, but the rule here is king + piece).
    const rookFork: MotifCase = { startFen: "3rk3/8/8/8/8/8/P7/B5K1 w - - 0 1", moves: ["a2a3"], test: 0, refutation: ["d8d1", "g1f2", "d1a1", "f2e3"], winLoss: 30 };
    const tags = tagsOf(rookFork);
    expect(tags.map((t) => t.id)).toEqual(["fork"]);
    expect(tags[0]!.evidence.squares).toEqual(["d1", "g1", "a1"]);
    // The knight's check and a pawn is a fork in pattern, but winning the pawn is a swing of 1, below 2.
    const cheap: MotifCase = { startFen: "4k3/8/8/8/3n4/6P1/P7/6K1 w - - 0 1", moves: ["a2a3"], test: 0, refutation: ["d4e2", "g1h1", "e2g3", "h1g2"], winLoss: 30 };
    expect(idsOf(cheap)).toEqual([]);
  });
  it("not a fork when the pieces attacked are worth no more than the forker and there is no check", () => {
    // A rook attacks two knights on its rank; the line wins one, but a rook is worth more than a knight.
    const knights: MotifCase = { startFen: "3rk3/8/8/8/N6N/8/P7/4K3 w - - 0 1", moves: ["a2a3"], test: 0, refutation: ["d8d4", "e1e2", "d4a4", "e2e3"], winLoss: 30 };
    expect(idsOf(knights)).toEqual([]);
  });
  it("a capture that gives check is not a fork for what it captures: that is a missed capture", () => {
    // Nxf7+ wins a pawn with check and attacks the d6 pawn: a fork in pattern, but only one more pawn is won after the move.
    const spec: MotifCase = { startFen: "7k/5p2/3p4/6N1/8/8/P7/4K3 w - - 0 1", moves: ["a2a3"], test: 0, bestPv: ["g5f7", "h8g8", "f7d6", "g8f8"], winLoss: 40 };
    expect(idsOf(spec)).toEqual(["missed_capture"]);
  });
  it("not when the forking piece is simply captured (no material swing)", () => {
    const defendedSquare: MotifCase = { startFen: "4k3/8/8/8/3n4/8/P7/2RQ2K1 w - - 0 1", moves: ["a2a3"], test: 0, refutation: ["d4e2", "d1e2"], winLoss: 30 };
    expect(idsOf(defendedSquare)).toEqual([]);
  });
  it("not below the cost rule: 4.99 no, 5 yes", () => {
    expect(idsOf({ ...knightFork, winLoss: 4.99 })).toEqual([]);
    expect(idsOf({ ...knightFork, winLoss: 5 })).toEqual(["fork"]);
    expect(idsOf({ ...missedKnightFork, winLoss: 4.99 })).toEqual([]);
  });
  it("missed_fork: not when the owner played the fork", () => {
    expect(idsOf({ ...missedKnightFork, moves: ["d5e7"], winLoss: 0 })).toEqual([]);
  });
  commonTests("fork", { "knight fork": knightFork, "pawn fork": pawnFork }, ["after"]);
  commonTests("missed_fork", { "Ne7+": missedKnightFork }, ["before"]);
});

// ------------------------------------------------------------------------------------------------
describe("late_castling", () => {
  // White never castles, has traded off the e-pawn, and after 13.b5 Black's line gives check.
  const twelve = "e4 d5 exd5 Qxd5 Nc3 Qd8 Nf3 Nf6 Bc4 e6 d3 Be7 Bd2 O-O Qe2 b6 a3 Bb7 h3 Nbd7 Rb1 c5 b4 a6";
  const whiteLate: MotifCase = { moves: [...fromSan(twelve), "b4b5"], test: 24, refutation: ["b7f3", "e1f1", "f3g2"], winLoss: 30 };
  // Black never castles and has no d-pawn; after 13.Rb2 Rb8?? White's line gives check.
  const blackTwelve = "e4 d5 exd5 Qxd5 Nc3 Qa5 Nf3 Nf6 Bc4 c6 d4 Bf5 Bd2 e6 Qe2 Nbd7 a3 Bd6 h3 h6 Rb1 a6 b4 Qc7";
  const blackLate: MotifCase = { moves: [...fromSan(blackTwelve), "b1b2", "a8b8"], test: 25, refutation: ["c4a6", "b8c8", "e2e6"], winLoss: 25 };

  it("the first costly move after the king stayed home past move 12, when the line gives check", () => {
    const white = tagsOf(whiteLate);
    expect(white.map((t) => t.id)).toContain("late_castling");
    expect(white.find((t) => t.id === "late_castling")).toMatchObject({ side: "w", evidence: { squares: ["e1"], moveSan: "b5" } });
    const black = tagsOf(blackLate);
    expect(black.find((t) => t.id === "late_castling")).toMatchObject({ side: "b", evidence: { squares: ["e8"] } });
  });
  it("not when the king castled in time", () => {
    const castled = fromSan("e4 d5 exd5 Qxd5 Nc3 Qd8 Nf3 Nf6 Bc4 e6 O-O Be7 d3 O-O Bd2 b6 Qe2 Bb7 a3 Nbd7 Rab1 c5 b4 a6");
    expect(idsOf({ moves: [...castled, "b4b5"], test: 24, refutation: ["b7f3", "g1h1", "f3g2"], winLoss: 30 })).not.toContain("late_castling");
  });
  it("not when both the d- and e-files are closed by the owner's own pawns", () => {
    // White keeps pawns on d3 and e4 and never castles; the engine's line gives check (Qxh1+), but the king is safe behind its pawns.
    const closed = fromSan("e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 Bb3 a6 Nbd2 Be6 Qe2 Qd7 h3 h6 Nf1 O-O-O Ne3 Bxb3 axb3 Rhe8");
    expect(closed).toHaveLength(24);
    expect(idsOf({ moves: [...closed, "b3b4"], test: 24, refutation: ["d7h3", "b4b5", "h3h1"], winLoss: 30 })).not.toContain("late_castling");
  });
  it("not without a check or a mate in the engine's line", () => {
    expect(idsOf({ ...whiteLate, refutation: ["b7f3", "e1f1", "f3e4"] })).not.toContain("late_castling");
  });
  it("not below a Mistake (9.99 no, 10 yes)", () => {
    expect(idsOf({ ...whiteLate, winLoss: 9.99 })).not.toContain("late_castling");
    expect(idsOf({ ...whiteLate, winLoss: 10 })).toContain("late_castling");
  });
  it("not when the costly move comes more than 6 plies after the 12th move", () => {
    const slow = fromSan(`${twelve} Rb2 Rb8 Rb1 Ra8 Rb2 Rb8`);
    expect(slow).toHaveLength(30);
    expect(idsOf({ moves: [...slow, "b4b5"], test: 30, refutation: ["b7f3", "e1f1", "f3g2"], winLoss: 30 })).not.toContain("late_castling");
  });
  it("only from the standard start position, and nothing when the game is too short", () => {
    const sameButNumbered = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 2";
    expect(idsOf({ startFen: sameButNumbered, moves: [...fromSan(twelve, sameButNumbered), "b4b5"], test: 24, refutation: ["b7f3", "e1f1", "f3g2"], winLoss: 30 })).not.toContain("late_castling");
    expect(idsOf({ moves: fromSan("e4 e5 Nf3 Nc6 Bc4 Nf6"), test: 4, refutation: ["f6e4"], winLoss: 30 })).toEqual([]);
  });
  it("missing input: nothing when the evaluation is missing", () => {
    expect(idsOf({ ...whiteLate, omit: "after" })).toEqual([]);
    expect(idsOf({ ...whiteLate, omit: "both" })).toEqual([]);
  });
});
