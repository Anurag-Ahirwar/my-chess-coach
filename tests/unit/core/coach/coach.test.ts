import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { Chess } from "chess.js";
import { buildMoveFacts, buildSummaryFacts, materialOfFen } from "@/core/coach/facts";
import { selectKeyMoments } from "@/core/coach/keyMoments";
import { GameSummarySchema, MoveExplanationSchema } from "@/core/coach/schemas";
import { explainMoveTemplate, patternNarrativeTemplate, summaryTemplate, trainingPlanTemplate } from "@/core/coach/templates";
import { validateGameSummary, validateMoveExplanation, validatePatternNarrative, validateTrainingPlan } from "@/core/coach/validate";
import { tokenize } from "@/core/coach/tokens";
import type { RawAnalysis } from "@/core/engine/analysis";
import type { GameRecord } from "@/core/game/types";
import { METHODOLOGY_V1 } from "@/core/methodology/v1";
import { deriveReview, type GameReview } from "@/core/review";
import { readFixture } from "../../../helpers/fixtures";
import { gameFromPgn } from "../../../helpers/games";
import { realOpeningIndex } from "../../../helpers/openings";

// Every move of ten whole games is explained, validated and replayed: slow under coverage.
vi.setConfig({ testTimeout: 120_000 });
const NAMES = ["02-blitz", "06-blitz", "07-bullet", "10-bullet", "12-blitz", "14-blitz", "16-rapid", "19-rapid", "21-daily", "23-daily"] as const;
interface Case {
  name: string;
  game: GameRecord;
  review: GameReview;
}
const cases: Case[] = [];

beforeAll(async () => {
  const index = realOpeningIndex().index;
  for (const name of NAMES) {
    const game = await gameFromPgn(readFixture("pgn", "chesscom", `${name}.pgn`));
    const raw = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "..", "fixtures", "review", "raw", `${name}.standard.json`), "utf8")) as RawAnalysis;
    cases.push({ name, game, review: deriveReview({ game, raw, index, config: METHODOLOGY_V1 }) });
  }
}, 120_000);

describe("the coach on the 10 regression games", () => {
  it("every graded move: facts, catalogue and template pass the schema and the validator", () => {
    let explained = 0;
    for (const { name, game, review } of cases) {
      for (const move of review.moves) {
        const built = buildMoveFacts(game, review, move.plyIndex, "intermediate", { username: "Hikaru" });
        if (!built) continue;
        const { facts, line } = built;
        const template = explainMoveTemplate(facts);
        expect(MoveExplanationSchema.safeParse(template).success, `${name} ply ${move.plyIndex}`).toBe(true);
        const verdict = validateMoveExplanation(template, facts);
        expect(verdict, `${name} ply ${move.plyIndex}: ${JSON.stringify(template)}`).toEqual({ ok: true });
        // Every catalogue move is legal: replay each line from its start.
        expect(line.views).toHaveLength(facts.moveCatalog.length);
        expect(facts.moveCatalog[0]).toMatchObject({ id: "P", role: "played", san: move.san });
        explained++;
      }
    }
    expect(explained).toBeGreaterThan(1000);
  });

  it("catalogue ids follow the grammar and each move can be played from its line", () => {
    const { game, review } = cases[0]!;
    const ply = review.moves.findIndex((m) => m.label === "blunder" || m.label === "mistake") + 1;
    expect(ply).toBeGreaterThan(0);
    const { facts, line } = buildMoveFacts(game, review, ply, "beginner")!;
    for (const e of facts.moveCatalog) expect(e.id).toMatch(/^(P|B[1-9]|R[1-9]|A1)$/);
    const ids = facts.moveCatalog.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    // Best line: from the position before the move; refutation: from the position after it.
    const before = ply === 1 ? game.startFen : game.plies[ply - 2]!.fenAfter;
    const best = new Chess(before);
    for (const v of line.views.filter((x) => /^B\d/.test(x.id))) expect(() => best.move(v.san)).not.toThrow();
    const after = new Chess(game.plies[ply - 1]!.fenAfter);
    for (const v of line.views.filter((x) => /^R\d/.test(x.id))) expect(() => after.move(v.san)).not.toThrow();
    for (const v of line.views) expect(v.label).toMatch(/^\d+\.{1,3} \S+/);
  });

  it("the facts hold no player name, header, comment or URL (privacy snapshot)", () => {
    for (const { game, review } of cases) {
      const ply = review.moves.findIndex((m) => m.graded && m.label === "blunder") + 1 || 5;
      const built = buildMoveFacts(game, review, ply, "advanced", { username: "Hikaru" })!;
      const text = JSON.stringify(built.facts);
      for (const secret of [game.white.name, game.black.name, "Hikaru", "chess.com", "Live Chess", String(game.headers["Event"] ?? "zzzz")]) {
        expect(text.toLowerCase(), `facts contain "${secret}"`).not.toContain(secret.toLowerCase());
      }
      expect(Object.keys(built.facts).sort()).toEqual(["game", "level", "moment", "moveCatalog", "task"]);
      expect(Object.keys(built.facts.game).sort().every((k) => ["movesSan", "opening", "playerColor", "result", "timeClass"].includes(k))).toBe(true);
    }
  });

  it("the facts never change with the username except for the player's colour", () => {
    const { game, review } = cases[0]!;
    const a = buildMoveFacts(game, review, 12, "beginner", { username: "Hikaru" })!.facts;
    const b = buildMoveFacts(game, review, 12, "beginner")!.facts;
    expect(b.game.playerColor).toBeUndefined();
    expect(a.game.playerColor).toBeDefined();
    const { playerColor: _ignored, ...rest } = a.game;
    void _ignored;
    expect({ ...a, game: rest }).toEqual(b);
  });

  it("the level changes only the level field of the facts", () => {
    const { game, review } = cases[1]!;
    const levels = (["beginner", "intermediate", "advanced"] as const).map((l) => ({ ...buildMoveFacts(game, review, 20, l)!.facts, level: "x" }));
    expect(levels[0]).toEqual(levels[1]);
    expect(levels[1]).toEqual(levels[2]);
  });

  it("is deterministic", () => {
    const { game, review } = cases[2]!;
    expect(JSON.stringify(buildMoveFacts(game, review, 37, "beginner")!.facts)).toBe(JSON.stringify(buildMoveFacts(game, review, 37, "beginner")!.facts));
  });

  it("a motif's move is replaced by its catalogue id", () => {
    // 07-bullet ply 37 carries a hanging-piece tag.
    const { game, review } = cases.find((c) => c.name === "07-bullet")!;
    const { facts } = buildMoveFacts(game, review, 37, "beginner")!;
    expect(facts.moment.motifs.map((m) => m.id)).toEqual(["hanging_piece"]);
    for (const m of facts.moment.motifs) if (m.moveId) expect(facts.moveCatalog.some((e) => e.id === m.moveId)).toBe(true);
    const text = explainMoveTemplate(facts).whatHappened;
    expect(text).toContain("[[m:P]]");
    expect(text).toContain("captured for free");
  });

  it("returns nothing for a ply outside the game", () => {
    const { game, review } = cases[0]!;
    expect(buildMoveFacts(game, review, 0, "beginner")).toBeUndefined();
    expect(buildMoveFacts(game, review, 9999, "beginner")).toBeUndefined();
  });

  it("the summary: key moments, small catalogues, a template that passes", () => {
    for (const { name, game, review } of cases) {
      const built = buildSummaryFacts(game, review, "intermediate", { username: "Hikaru" });
      if (!built) continue;
      const { facts } = built;
      const summary = summaryTemplate(facts);
      expect(GameSummarySchema.safeParse(summary).success, name).toBe(true);
      expect(validateGameSummary(summary, facts), `${name}: ${JSON.stringify(summary)}`).toEqual({ ok: true });
      for (const moment of facts.keyMoments) {
        for (const e of moment.moveCatalog) expect(e.id.startsWith(`k${moment.ply}.`), e.id).toBe(true);
        expect(moment.moveCatalog.length).toBeLessThanOrEqual(3);
      }
      expect(JSON.stringify(facts).toLowerCase()).not.toContain("hikaru");
    }
  });

  it("template text is deterministic and parses as CoachText", () => {
    const { game, review } = cases[0]!;
    const { facts } = buildMoveFacts(game, review, 69, "beginner", { username: "Hikaru" })!;
    const t = explainMoveTemplate(facts);
    expect(t).toEqual(explainMoveTemplate(facts));
    for (const text of [t.headline, t.whatHappened, t.keyIdea, t.whyBestIsBetter ?? ""]) expect(tokenize(text).ok).toBe(true);
  });
});

describe("key moments", () => {
  it("at most 6 of the player's and 2 of the opponent's, serious mistakes only, in game order", () => {
    for (const { review } of cases) {
      for (const owner of ["w", "b"] as const) {
        const moments = selectKeyMoments(review, owner);
        expect(moments.filter((m) => m.color === owner && !m.turningPoint || m.color === owner).length).toBeLessThanOrEqual(7);
        expect(moments.filter((m) => m.color !== owner && !m.turningPoint).length).toBeLessThanOrEqual(2);
        expect(moments.map((m) => m.ply)).toEqual([...moments.map((m) => m.ply)].sort((a, b) => a - b));
        for (const m of moments) {
          const move = review.moves[m.ply - 1]!;
          expect(m.turningPoint || ["blunder", "miss", "mistake"].includes(move.label ?? "")).toBe(true);
          expect(m.turningPoint).toBe(m.ply === review.turningPoint);
        }
        expect(new Set(moments.map((m) => m.ply)).size).toBe(moments.length);
      }
    }
  });
  it("includes the turning point even when it is not a mistake", () => {
    const withTp = cases.find((c) => c.review.turningPoint !== undefined)!;
    expect(selectKeyMoments(withTp.review, "w").some((m) => m.ply === withTp.review.turningPoint)).toBe(true);
  });
  it("ranks the player's moments by what they cost", () => {
    const { review } = cases.find((c) => c.name === "16-rapid")!;
    const moments = selectKeyMoments(review, "w").filter((m) => m.color === "w" && !m.turningPoint);
    const all = review.moves.filter((m) => m.color === "w" && ["blunder", "miss", "mistake"].includes(m.label ?? "")).sort((a, b) => (b.winLoss ?? 0) - (a.winLoss ?? 0));
    if (all.length > 6) expect(moments.some((m) => m.ply === all[0]!.plyIndex)).toBe(true);
  });
});

describe("pattern and plan templates", () => {
  it("narrate only what they are given, and pass the validators", () => {
    const patterns = [
      { motif: "hanging_piece", name: "Hanging pieces", level: "established" as const, occurrences: 12, games: 9, totalGames: 30 },
      { motif: "fork", name: "Walking into forks", level: "emerging" as const, occurrences: 5, games: 4, totalGames: 30 },
    ];
    const narrative = patternNarrativeTemplate(patterns);
    expect(narrative.patterns.map((p) => p.motif)).toEqual(["hanging_piece", "fork"]);
    expect(validatePatternNarrative(narrative, patterns.map((p) => p.motif))).toEqual({ ok: true });
    expect(patternNarrativeTemplate([]).patterns).toEqual([]);
    const drills = [
      { id: "positions:hanging_piece", motif: "hanging_piece", kind: "positions" as const, title: "Your own positions: hanging pieces" },
      { id: "puzzles:fork", motif: "fork", kind: "puzzles" as const, title: "Fork puzzles on Lichess" },
    ];
    const plan = trainingPlanTemplate(drills);
    expect(plan.items.map((i) => i.drillId)).toEqual(["positions:hanging_piece", "puzzles:fork"]);
    expect(validateTrainingPlan(plan, drills.map((d) => d.id))).toEqual({ ok: true });
  });
});

describe("material", () => {
  it("counts pawns 1, minors 3, rooks 5, queens 9", () => {
    expect(materialOfFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1")).toEqual({ white: 39, black: 39 });
    expect(materialOfFen("4k3/8/8/8/8/8/8/Q3K3 w - - 0 1")).toEqual({ white: 9, black: 0 });
  });
});
