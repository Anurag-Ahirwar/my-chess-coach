import { describe, expect, it } from "vitest";
import { drillCandidates, patternSummaries } from "@/core/coach/drills";
import { validateTrainingPlan } from "@/core/coach/validate";
import { trainingPlanTemplate } from "@/core/coach/templates";
import type { PatternClaim, PracticePlan } from "@/core/stats";
import { estimateCost, startOfMonth, totalUsage } from "@/app/coach/usage";

const claim = (motif: PatternClaim["motif"], level: PatternClaim["level"] = "emerging"): PatternClaim => ({
  motif,
  level,
  occurrences: 6,
  games: 4,
  totalGamesConsidered: 30,
  ratePerGame: 0.2,
  ratePer100Moves: 1,
  shareOfGames: 0.13,
  wilsonLower90: 0.07,
  totalWinPctLost: 80,
  evidence: [],
  byPhase: {},
  byTimeClass: {},
});
const plan = (motif: PatternClaim["motif"], positions: number, puzzles: number, openings: PracticePlan["openings"] = []): PracticePlan => ({
  motif,
  positions: Array.from({ length: positions }, (_, k) => ({ motif, gameId: `g${k}`, plyIndex: 5, fen: "x", color: "w" as const, playedSan: "e4", bestLineSan: [], winLoss: 20 })),
  puzzles: Array.from({ length: puzzles }, () => ({ theme: "fork", label: "Forks", url: "https://lichess.org/training/fork" })),
  openings,
});
const nameOf = (m: string) => `Name of ${m}`;

describe("pattern summaries and drill candidates", () => {
  it("summarise only the supplied claims, with counts and no game data", () => {
    const summaries = patternSummaries([claim("fork"), claim("hanging_piece", "established")], nameOf);
    expect(summaries).toEqual([
      { motif: "fork", name: "Name of fork", level: "emerging", occurrences: 6, games: 4, totalGames: 30 },
      { motif: "hanging_piece", name: "Name of hanging_piece", level: "established", occurrences: 6, games: 4, totalGames: 30 },
    ]);
  });

  it("builds drills from the practice plan only: positions, puzzles, opening repair, in pattern order", () => {
    const openings = [
      { eco: "B20", name: "Sicilian Defense", color: "b" as const, occurrences: 4, examples: [] },
      { eco: "C50", name: "Italian Game", color: "w" as const, occurrences: 3, examples: [] },
      { eco: "D00", name: "Queen's Pawn", color: "w" as const, occurrences: 2, examples: [] },
    ];
    const drills = drillCandidates([claim("fork"), claim("opening_deviation")], [plan("fork", 3, 1), plan("opening_deviation", 0, 1, openings)], nameOf);
    expect(drills.map((d) => d.id)).toEqual(["positions:fork", "puzzles:fork", "puzzles:opening_deviation", "opening:B20:b", "opening:C50:w"]);
    expect(drills[0]!.title).toContain("3 from your games");
    expect(drills[3]!.title).toBe("Repair your Sicilian Defense as Black (you left the book 4 times)");
  });

  it("offers no drill for a pattern without practice material, and never repeats an id", () => {
    expect(drillCandidates([claim("fork")], [plan("fork", 0, 0)], nameOf)).toEqual([]);
    expect(drillCandidates([claim("fork")], [], nameOf)).toEqual([]);
    const twice = drillCandidates([claim("fork"), claim("fork")], [plan("fork", 1, 0)], nameOf);
    expect(twice).toHaveLength(1);
  });

  it("the template plan built from them passes the plan validator", () => {
    const drills = drillCandidates([claim("fork")], [plan("fork", 2, 1)], nameOf);
    expect(validateTrainingPlan(trainingPlanTemplate(drills), drills.map((d) => d.id))).toEqual({ ok: true });
  });
});

describe("usage totals", () => {
  const record = (inputTokens: number, outputTokens: number, ok = true) => ({ id: "x", at: 1, provider: "gemini", model: "m", task: "explain_move" as const, inputTokens, outputTokens, ok, schemaVersion: 1 as const });
  it("adds calls, failures and tokens", () => {
    expect(totalUsage([record(10, 5), record(20, 0, false)])).toEqual({ calls: 2, failed: 1, inputTokens: 30, outputTokens: 5 });
    expect(totalUsage([])).toEqual({ calls: 0, failed: 0, inputTokens: 0, outputTokens: 0 });
  });
  it("estimates a cost only from the player's own prices", () => {
    const totals = { calls: 1, failed: 0, inputTokens: 1_000_000, outputTokens: 500_000 };
    expect(estimateCost(totals, 0, 0)).toBeUndefined();
    expect(estimateCost(totals, 0.5, 2)).toBeCloseTo(1.5);
    expect(estimateCost(totals, 0, 2)).toBeCloseTo(1);
  });
  it("finds the start of the month in local time", () => {
    const t = new Date(2026, 11, 26, 15, 30).getTime();
    expect(new Date(startOfMonth(t))).toEqual(new Date(2026, 11, 1));
  });
});
