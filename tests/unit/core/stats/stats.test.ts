import { describe, expect, it } from "vitest";
import { METHODOLOGY_V1 } from "@/core/methodology/v1";
import { GATES, buildPatternReport, buildPractice, evidenceLevel, moreGamesNeeded, puzzleUrl, wilsonLower, type StatsGame } from "@/core/stats";
import { fakeGame, gamesWith } from "../../../helpers/stats";

const report = (games: StatsGame[], extra: Partial<Parameters<typeof buildPatternReport>[1]> = {}) =>
  buildPatternReport(games, { config: METHODOLOGY_V1, generatedAt: 1, ...extra });
const claimOf = (games: StatsGame[], motif = "hanging_piece") => report(games).claims.find((c) => c.motif === motif);

describe("the Wilson bound", () => {
  it("matches known values and handles no games", () => {
    expect(wilsonLower(8, 25)).toBeCloseTo(0.1907, 4);
    expect(wilsonLower(7, 25)).toBeCloseTo(0.1595, 4);
    expect(wilsonLower(12, 50)).toBeCloseTo(0.1557, 4);
    expect(wilsonLower(11, 50)).toBeCloseTo(0.1394, 4);
    expect(wilsonLower(0, 10)).toBe(0);
    expect(wilsonLower(10, 10)).toBeLessThan(1);
    expect(wilsonLower(1, 0)).toBe(0);
  });
});

describe("evidence gates, at their exact boundaries (AI_COACH_DESIGN §11)", () => {
  it("Insufficient: 9 games, however often the motif occurs", () => {
    expect(evidenceLevel(9, 9, 50)).toBe("insufficient");
    expect(evidenceLevel(10, 3, 5)).toBe("emerging");
  });
  it("Insufficient: the motif in 2 games; Emerging from 3", () => {
    expect(evidenceLevel(20, 2, 9)).toBe("insufficient");
    expect(evidenceLevel(20, 3, 5)).toBe("emerging");
  });
  it("Insufficient: 4 occurrences (the gap in the table); Emerging from 5", () => {
    expect(evidenceLevel(20, 3, 3)).toBe("insufficient");
    expect(evidenceLevel(20, 4, 4)).toBe("insufficient");
    expect(evidenceLevel(20, 4, 5)).toBe("emerging");
  });
  it("Established needs 25 games: 24 is at most Emerging", () => {
    expect(evidenceLevel(24, 12, 20)).toBe("emerging");
    expect(evidenceLevel(25, 12, 20)).toBe("established");
  });
  it("Established needs the motif in 8 games: 7 is Emerging", () => {
    expect(evidenceLevel(25, 7, 20)).toBe("emerging");
    expect(evidenceLevel(25, 8, 20)).toBe("established");
  });
  it("Established needs the Wilson bound ≥ 0.15: 7 of 30 fails, 8 of 30 passes; 11 of 50 fails, 12 of 50 passes", () => {
    expect(evidenceLevel(30, 7, 9)).toBe("emerging");
    expect(evidenceLevel(30, 8, 9)).toBe("established");
    expect(evidenceLevel(50, 11, 20)).toBe("emerging");
    expect(evidenceLevel(50, 12, 20)).toBe("established");
    expect(evidenceLevel(100, 20, 30)).toBe("emerging");
    expect(evidenceLevel(100, 21, 30)).toBe("established");
  });
  it("says how many more games are needed only below 10", () => {
    expect(moreGamesNeeded(0)).toBe(10);
    expect(moreGamesNeeded(9)).toBe(1);
    expect(moreGamesNeeded(10)).toBeUndefined();
    expect(GATES.emergingGames).toBe(10);
  });
});

describe("the pattern report", () => {
  it("shows nothing below the gates: no claim, and only 'N more games'", () => {
    const r = report(gamesWith(9, "hanging_piece", 9, 3));
    expect(r.claims).toEqual([]);
    expect(r.gamesAnalysed).toBe(9);
    expect(r.moreGamesNeeded).toBe(1);
  });
  it("with 10 games and nothing frequent enough: no claims and no projection", () => {
    const r = report(gamesWith(10, "hanging_piece", 2, 3));
    expect(r.claims).toEqual([]);
    expect(r.moreGamesNeeded).toBeUndefined();
  });
  it("an Emerging claim at the first boundary: 10 games, 3 with it, 5 occurrences", () => {
    const games = gamesWith(10, "hanging_piece", 3, 2).map((g, k) => (k === 2 ? fakeGame({ id: "g3", playedAt: 1_002, moves: [{ ply: 11, loss: 10, tags: ["hanging_piece"] }] }) : g));
    const c = claimOf(games)!;
    expect(c).toMatchObject({ level: "emerging", occurrences: 5, games: 3, totalGamesConsidered: 10 });
    expect(claimOf(gamesWith(10, "hanging_piece", 3, 1))).toBeUndefined(); // 3 occurrences: below the gate
  });
  it("counts, rates, the Wilson bound and Win% lost", () => {
    const c = claimOf(gamesWith(30, "hanging_piece", 8, 2))!;
    expect(c.level).toBe("established");
    expect(c).toMatchObject({ occurrences: 16, games: 8, totalGamesConsidered: 30, totalWinPctLost: 160 });
    expect(c.ratePerGame).toBeCloseTo(16 / 30, 10);
    expect(c.shareOfGames).toBeCloseTo(8 / 30, 10);
    expect(c.wilsonLower90).toBeCloseTo(wilsonLower(8, 30), 10);
    // 20 owner moves per game (White owns 20 of 40 plies).
    expect(c.ratePer100Moves).toBeCloseTo((100 * 16) / (30 * 20), 10);
  });
  it("counts only the owner's moves", () => {
    const games = Array.from({ length: 12 }, (_, k) =>
      fakeGame({ id: `g${k}`, owner: "b", playedAt: k, moves: [{ ply: 11, loss: 10, tags: ["hanging_piece"] }, { ply: 12, loss: 10, tags: ["hanging_piece"] }] }),
    );
    // Ply 11 is White's (the opponent's); only Black's ply 12 counts: 12 occurrences in 12 games.
    expect(claimOf(games)).toMatchObject({ occurrences: 12, games: 12 });
  });
  it("ranks by total Win% lost, not by count", () => {
    const games = Array.from({ length: 12 }, (_, k) =>
      fakeGame({
        id: `g${k}`,
        playedAt: k,
        moves: [
          { ply: 11, loss: 6, tags: ["missed_capture"] }, // frequent, cheap
          { ply: 13, loss: 6, tags: ["missed_capture"] },
          { ply: 15, loss: 40, tags: ["hanging_piece"] }, // rarer, costly
        ],
      }),
    );
    const claims = report(games).claims;
    expect(claims.map((c) => [c.motif, c.occurrences, c.totalWinPctLost])).toEqual([
      ["hanging_piece", 12, 480],
      ["missed_capture", 24, 144],
    ]);
  });
  it("breaks ties by count and then by motif order", () => {
    const games = Array.from({ length: 12 }, (_, k) => fakeGame({ id: `g${k}`, playedAt: k, moves: [{ ply: 11, loss: 10, tags: ["missed_capture"] }, { ply: 13, loss: 10, tags: ["hanging_piece"] }] }));
    expect(report(games).claims.map((c) => c.motif)).toEqual(["hanging_piece", "missed_capture"]);
  });
  it("lists evidence newest game first, then by ply", () => {
    const games = Array.from({ length: 10 }, (_, k) => fakeGame({ id: `g${k}`, playedAt: 100 + k, moves: k < 5 ? [{ ply: 15, loss: 10, tags: ["fork"] }, { ply: 11, loss: 10, tags: ["fork"] }] : [] }));
    const c = claimOf(games, "fork")!;
    expect(c.evidence.slice(0, 4)).toEqual([
      { gameId: "g4", plyIndex: 11 },
      { gameId: "g4", plyIndex: 15 },
      { gameId: "g3", plyIndex: 11 },
      { gameId: "g3", plyIndex: 15 },
    ]);
    expect(c.evidence).toHaveLength(10);
  });
  it("splits by phase and time class", () => {
    const games = Array.from({ length: 10 }, (_, k) =>
      fakeGame({ id: `g${k}`, playedAt: k, timeClass: k % 2 ? "bullet" : "rapid", moves: [{ ply: 11, loss: 10, tags: ["fork"], phase: k < 6 ? "middlegame" : "endgame" }] }),
    );
    expect(claimOf(games, "fork")).toMatchObject({ byPhase: { middlegame: 6, endgame: 4 }, byTimeClass: { bullet: 5, rapid: 5 } });
  });
  it("time trouble counts only games that have clock data", () => {
    const withClocks = Array.from({ length: 10 }, (_, k) => fakeGame({ id: `c${k}`, playedAt: k, clocks: true, moves: k < 5 ? [{ ply: 11, loss: 10, tags: ["time_trouble"] }] : [] }));
    const without = Array.from({ length: 15 }, (_, k) => fakeGame({ id: `n${k}`, playedAt: 50 + k, timeControl: { kind: "daily", secondsPerMove: 86_400 } }));
    const c = claimOf([...withClocks, ...without], "time_trouble")!;
    expect(c).toMatchObject({ games: 5, totalGamesConsidered: 10, occurrences: 5 });
    // Fewer than 10 games with clocks: not shown, even with 25 games in all.
    expect(claimOf([...withClocks.slice(0, 9), ...without], "time_trouble")).toBeUndefined();
  });
  it("filters by time class and re-runs the gates on what is left", () => {
    const games = [...gamesWith(10, "hanging_piece", 5, 1, { timeClass: "blitz" }), ...gamesWith(10, "hanging_piece", 0, 0, { timeClass: "bullet" }).map((g, k) => ({ ...g, game: { ...g.game, id: `b${k}` } }))];
    expect(report(games).gamesAnalysed).toBe(20);
    const blitz = report(games, { timeClasses: ["blitz"] });
    expect(blitz.gamesAnalysed).toBe(10);
    expect(blitz.filter).toEqual({ timeClasses: ["blitz"] });
    expect(claimOf(games)).toMatchObject({ games: 5, totalGamesConsidered: 20 });
    expect(report(games, { timeClasses: ["bullet"] }).claims).toEqual([]);
  });
  it("leaves out games with fewer than 5 moves by the owner, and hidden detectors", () => {
    const short = gamesWith(10, "hanging_piece", 10, 1, { plies: 8 });
    expect(report(short).gamesAnalysed).toBe(0);
    const games = gamesWith(12, "hanging_piece", 12, 1);
    expect(report(games).claims).toHaveLength(1);
    expect(report(games, { hidden: ["hanging_piece"] }).claims).toEqual([]);
  });
  it("reports the lost Win% that no tactical pattern covers", () => {
    const games = Array.from({ length: 10 }, (_, k) =>
      fakeGame({ id: `g${k}`, playedAt: k, moves: [{ ply: 11, loss: 20, tags: ["hanging_piece"] }, { ply: 13, loss: 15 }, { ply: 15, loss: 3 }, { ply: 17, loss: 8, label: "book" }] }),
    );
    const r = report(games);
    expect(r.totalWinPctLost).toBe(10 * (20 + 15)); // 3 is below the cost gate, and a Book move never counts
    expect(r.uncoveredWinPctLost).toBe(10 * 15);
  });
  it("groups opening deviations by opening and colour", () => {
    const italian = { eco: "C50", name: "Italian Game" };
    const games = Array.from({ length: 10 }, (_, k) =>
      fakeGame({ id: `g${k}`, playedAt: k, owner: k < 7 ? "w" : "b", moves: [{ ply: k < 7 ? 9 : 10, loss: 8, tags: [{ id: "opening_deviation", opening: k < 8 ? italian : { eco: "B01", name: "Scandinavian" }, bookMoves: ["Bc5"] }] }] }),
    );
    const c = claimOf(games, "opening_deviation")!;
    expect(c.openings).toEqual([
      { ...italian, color: "w", occurrences: 7 },
      { eco: "C50", name: "Italian Game", color: "b", occurrences: 1 },
      { eco: "B01", name: "Scandinavian", color: "b", occurrences: 2 },
    ].sort((a, b) => b.occurrences - a.occurrences || a.name.localeCompare(b.name)));
  });
});

describe("practice candidates", () => {
  const games = Array.from({ length: 12 }, (_, k) => fakeGame({ id: `g${k}`, playedAt: 100 + k, moves: [{ ply: 11, loss: 30, tags: ["hanging_piece"] }] }));

  it("own positions: newest first, at most 5, from the position before the move", () => {
    const claims = report(games).claims;
    const [plan] = buildPractice(claims, games);
    expect(plan!.positions.map((p) => p.gameId)).toEqual(["g11", "g10", "g9", "g8", "g7"]);
    expect(plan!.positions[0]).toMatchObject({ plyIndex: 11, color: "w", playedSan: "m11", winLoss: 30 });
    expect(plan!.positions[0]!.fen).toBe(games[11]!.game.plies[9]!.fenAfter);
  });
  it("themed puzzles are plain links, and motifs with no matching theme have none", () => {
    const [hanging] = buildPractice(report(games).claims, games);
    expect(hanging!.puzzles).toEqual([{ theme: "hangingPiece", label: "Hanging pieces", url: "https://lichess.org/training/hangingPiece" }]);
    expect(puzzleUrl("fork")).toBe("https://lichess.org/training/fork");
    const timeGames = Array.from({ length: 10 }, (_, k) => fakeGame({ id: `t${k}`, clocks: true, playedAt: k, moves: [{ ply: 11, loss: 12, tags: ["time_trouble"] }] }));
    expect(buildPractice(report(timeGames).claims, timeGames)[0]!.puzzles).toEqual([]);
  });
  it("opening repair appears when the same opening and colour repeat", () => {
    const italian = { eco: "C50", name: "Italian Game" };
    const g = Array.from({ length: 10 }, (_, k) => fakeGame({ id: `o${k}`, playedAt: k, moves: [{ ply: 9, loss: 8, tags: [{ id: "opening_deviation", opening: italian, bookMoves: ["Bc5", "Nf6"] }] }] }));
    const [plan] = buildPractice(report(g).claims, g);
    expect(plan!.openings).toHaveLength(1);
    expect(plan!.openings[0]).toMatchObject({ eco: "C50", color: "w", occurrences: 10 });
    expect(plan!.openings[0]!.examples).toHaveLength(3);
    expect(plan!.openings[0]!.examples[0]).toMatchObject({ gameId: "o9", playedSan: "m9", bookMoves: ["Bc5", "Nf6"] });
  });
  it("a single deviation is not an opening repair", () => {
    const g = Array.from({ length: 10 }, (_, k) => fakeGame({ id: `o${k}`, playedAt: k, moves: k < 5 ? [{ ply: 9, loss: 8, tags: [{ id: "opening_deviation", opening: { eco: `C${k}0`, name: `Opening ${k}` }, bookMoves: [] }] }] : [] }));
    expect(buildPractice(report(g).claims, g)[0]!.openings).toEqual([]);
  });
});
