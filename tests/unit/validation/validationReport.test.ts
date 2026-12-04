import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { RawAnalysis } from "@/core/engine/analysis";
import { METHODOLOGY_V1, withConfig } from "@/core/methodology/v1";
import { EMPTY_OPENING_INDEX } from "@/core/openings";
import { deriveReview } from "@/core/review";
import { readFixture } from "../../helpers/fixtures";
import { gameFromPgn, gameFromUci } from "../../helpers/games";
import { realOpeningIndex } from "../../helpers/openings";
import { rawFromScores } from "../../helpers/review";
import { checkGraph, checkLines, checkSummary, moveName, pearson, renderReport, validateGame, type GameValidation } from "../../helpers/validationReport";

/** The Stage 3 validation report tool (tests/helpers/validationReport.ts) is itself tested here. */
// Each test derives whole reviews (twice, for U2) and the first builds the opening index: slow under coverage.
vi.setConfig({ testTimeout: 60_000 });
const GAMES = ["06-blitz", "19-rapid", "10-bullet", "12-blitz", "14-blitz", "23-daily", "07-bullet", "02-blitz", "16-rapid", "21-daily"];
const RAW = join(import.meta.dirname, "..", "..", "fixtures", "review", "raw");

async function regression(name: string) {
  const game = await gameFromPgn(readFixture("pgn", "chesscom", `${name}.pgn`));
  const raw = JSON.parse(readFileSync(join(RAW, `${name}.standard.json`), "utf8")) as RawAnalysis;
  return { game, raw, fens: [game.startFen, ...game.plies.map((p) => p.fenAfter)] };
}

describe("on the 10 regression games", () => {
  const results: GameValidation[] = [];
  it.each(GAMES)("%s: every check passes, and U2 leaves accuracy unchanged", async (name) => {
    const { game, raw } = await regression(name);
    const v = validateGame({ name, game, raw, index: realOpeningIndex().index, config: METHODOLOGY_V1 });
    for (const check of v.checks) expect(check.failures, `${name} ${check.id}`).toEqual([]);
    expect(v.u2.accuracyUnchanged).toBe(true);
    results.push(v);
  });

  it("flags a downgraded engine top move with the searches behind it (02-blitz 36...Qf3 without the decided-position rule)", async () => {
    const { game, raw } = await regression("02-blitz");
    const v = validateGame({ name: "02-blitz", game, raw, index: realOpeningIndex().index, config: withConfig(METHODOLOGY_V1, { mate: { decidedAtCp: Infinity } }) });
    const qf3 = v.flags.find((f) => f.move === "36...Qf3");
    expect(qf3).toMatchObject({ cause: "mate:lost" });
    expect(qf3!.kinds).toEqual(expect.arrayContaining(["best-downgraded", "mate-rule"]));
    expect(qf3!.before?.score).toMatch(/^mate -/); // Black was mating (White POV: negative)
    expect(qf3!.after?.score).toMatch(/^-/);
    expect(qf3!.before?.nodes).toBeGreaterThan(0);
    // Under 1.1.0 it is not flagged at all: the position stays decided.
    const now = validateGame({ name: "02-blitz", game, raw, index: realOpeningIndex().index, config: METHODOLOGY_V1 });
    expect(now.flags.find((f) => f.move === "36...Qf3")).toBeUndefined();
  });

  it("renders a report with every section", () => {
    const text = renderReport("Regression games", results);
    for (const heading of ["## 1. Automated checks: all pass", "## 2.", "## 3.", "## 4.", "## 5.", "## 6."]) expect(text).toContain(heading);
    expect(text).toContain("Accuracy and ACPL unchanged in every game: yes");
  });
});

describe("each check catches a planted fault", () => {
  const derive = (game: Awaited<ReturnType<typeof regression>>["game"], raw: RawAnalysis) => deriveReview({ game, raw, index: realOpeningIndex().index, config: METHODOLOGY_V1 });

  it("an illegal move inside an engine line", async () => {
    const { game, raw, fens } = await regression("06-blitz");
    const bad = structuredClone(raw);
    const k = bad.positions.findIndex((p) => p?.status === "done" && p.lines[0]!.pv.length > 2);
    const p = bad.positions[k]!;
    if (p.status !== "done") throw new Error("unexpected");
    p.lines[0]!.pv[1] = "a1a1";
    const check = checkLines(bad, fens, derive(game, bad));
    expect(check.ok).toBe(false);
    expect(check.failures.join()).toContain(`position ${k}: line 1 has an illegal move at 1`);
  });

  it("a refutation that differs from the stored line", async () => {
    const { game, raw, fens } = await regression("06-blitz");
    const review = derive(game, raw);
    review.moves[10]!.refutationSan = ["Qh5"];
    expect(checkLines(raw, fens, review).failures).toContain("move 10: refutation shown differs from the stored line");
  });

  it("a graph point that isn't the stored score, a missing gap, and a wrong-side value", async () => {
    const { game, raw } = await regression("06-blitz");
    const review = derive(game, raw);
    review.winSeries[5] = review.winSeries[5]! + 1;
    expect(checkGraph(raw, review).failures.join()).toContain("position 5: graph");
    const failedRaw = structuredClone(raw);
    failedRaw.positions[7] = { positionIndex: 7, status: "failed", error: "x", lines: [] };
    const shownAnyway = derive(game, raw); // the review of the old data still shows position 7
    expect(checkGraph(failedRaw, shownAnyway).failures).toContain(`position 7: graph shows ${shownAnyway.winSeries[7]} but there is no score (a gap is expected)`);
    const flipped = derive(game, raw);
    const k = raw.positions.findIndex((p) => p?.status === "done" && p.lines[0]!.score.kind === "cp" && Math.abs(p.lines[0]!.score.value) > 100);
    flipped.winSeries[k] = 100 - flipped.winSeries[k]!;
    expect(checkGraph(raw, flipped).failures.join()).toContain("wrong side");
  });

  it("a summary number that doesn't match the moves", async () => {
    const { game, raw } = await regression("06-blitz");
    const review = derive(game, raw);
    review.white.labelCounts.best++;
    review.black.countedMoves--;
    review.moves[3]!.phase = "endgame";
    const failures = checkSummary(review, METHODOLOGY_V1).failures.join("\n");
    expect(failures).toContain("White: best count");
    expect(failures).toContain("Black: counted moves");
    expect(failures).toContain("move 3: phase endgame doesn't match the phase boundaries (opening)");
  });

  it("a phase accuracy shown too early, or missing (§6.5 slices include the move entering the phase)", async () => {
    // 02-blitz: Black has 6 counted endgame moves, one of them the move into the endgame.
    const { game, raw } = await regression("02-blitz");
    const review = derive(game, raw);
    expect(review.black.accuracyByPhase.endgame).toBeDefined();
    expect(checkSummary(review, METHODOLOGY_V1).ok).toBe(true);
    delete review.black.accuracyByPhase.endgame;
    expect(checkSummary(review, METHODOLOGY_V1).failures).toContain("Black: endgame accuracy missing with 6 counted moves");
    const shortGame = await gameFromUci(["e2e4", "e7e5", "g1f3"]);
    const shortReview = deriveReview({ game: shortGame, raw: rawFromScores(shortGame, [0, 1, 2, 3].map((value) => ({ score: { kind: "cp" as const, value } }))), index: EMPTY_OPENING_INDEX, config: METHODOLOGY_V1 });
    shortReview.white.accuracyByPhase.opening = 90;
    expect(checkSummary(shortReview, METHODOLOGY_V1).failures).toContain("White: opening accuracy shown with only 2 counted moves");
  });
});

describe("U2 dry run", () => {
  it("a 17-point Win% loss is a Mistake at 20 and a Blunder at 15; accuracy is the same", async () => {
    const game = await gameFromUci(["e2e4", "e7e5"]);
    const raw = rawFromScores(game, [
      { score: { kind: "cp", value: 0 }, best: "d2d4" },
      { score: { kind: "cp", value: -192 } },
      { score: { kind: "cp", value: -192 } },
    ]);
    const v = validateGame({ name: "synthetic", game, raw, index: EMPTY_OPENING_INDEX, config: METHODOLOGY_V1 });
    expect(v.labels.white.mistake).toBe(1);
    expect(v.u2.changes).toEqual([{ move: "1. e4", from: "mistake", to: "blunder" }]);
    expect(v.u2.labels.white.blunder).toBe(1);
    expect(v.u2.accuracyUnchanged).toBe(true);
    expect(v.flags.map((f) => f.move)).toEqual(["1. e4"]);
  });
});

describe("helpers", () => {
  it("names moves from the FEN", () => {
    expect(moveName("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", "e4")).toBe("1. e4");
    expect(moveName("8/8/8/8/8/8/8/k6K b - - 0 36", "Qf3")).toBe("36...Qf3");
  });
  it("computes Pearson r, and refuses with too few pairs or no spread", () => {
    expect(pearson([[1, 2], [2, 4], [3, 6]])).toBeCloseTo(1, 12);
    expect(pearson([[1, 3], [2, 2], [3, 1]])).toBeCloseTo(-1, 12);
    expect(pearson([[1, 2], [2, 4]])).toBeUndefined();
    expect(pearson([[1, 2], [1, 3], [1, 4]])).toBeUndefined();
  });
});
