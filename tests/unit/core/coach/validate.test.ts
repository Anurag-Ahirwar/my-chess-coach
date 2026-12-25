import { describe, expect, it } from "vitest";
import { GameSummarySchema, MoveExplanationSchema, PatternNarrativeSchema, TrainingPlanSchema, type GameSummary, type MoveExplanation } from "@/core/coach/schemas";
import { stripTokens, tokenize } from "@/core/coach/tokens";
import type { MoveFacts, SummaryFacts } from "@/core/coach/types";
import { checkText, validateGameSummary, validateMoveExplanation, validatePatternNarrative, validateTrainingPlan } from "@/core/coach/validate";

const facts: MoveFacts = {
  task: "explain_move",
  level: "intermediate",
  game: { movesSan: ["e4", "e5"] },
  moment: { ply: 22, moveNumber: 11, mover: "black", fenBefore: "8/8/8/8/8/8/8/K6k w - - 0 1", label: "blunder", phase: "middlegame", material: { white: 39, black: 39 }, motifs: [{ id: "fork", side: "white", confidence: "high", squares: ["f7", "h7"] }] },
  moveCatalog: [
    { id: "P", san: "Nxc3", role: "played", by: "black" },
    { id: "B1", san: "Be6", role: "best", by: "black" },
    { id: "B2", san: "Re1", role: "best_line", by: "white" },
    { id: "A1", san: "Nb6", role: "second_best", by: "black" },
    { id: "R1", san: "bxc3", role: "refutation", by: "white" },
    { id: "R2", san: "Qf6", role: "refutation", by: "black" },
  ],
};
const good: MoveExplanation = {
  headline: "[[m:P]] was a blunder.",
  whatHappened: "After [[m:P]], your opponent plays [[m:R1]] and can fork the pawns on [[sq:f7]] and [[sq:h7]].",
  whyBestIsBetter: "[[m:B1]] keeps everything protected.",
  keyIdea: "Check what your opponent's reply attacks.",
  keyMoves: [
    { moveId: "P", role: "mistake" },
    { moveId: "B1", role: "best" },
    { moveId: "R1", role: "punishment" },
    { moveId: "A1", role: "alternative" },
  ],
  motifIdsUsed: ["fork"],
};
const check = (patch: Partial<MoveExplanation>) => validateMoveExplanation({ ...good, ...patch }, facts);
const errorsOf = (patch: Partial<MoveExplanation>) => {
  const r = check(patch);
  return r.ok ? [] : r.errors;
};

describe("tokens", () => {
  it("splits text into text, move and square parts", () => {
    expect(tokenize("Play [[m:B1]] on [[sq:e4]], not [[m:k22.P]].")).toEqual({
      ok: true,
      parts: [
        { kind: "text", text: "Play " },
        { kind: "move", id: "B1" },
        { kind: "text", text: " on " },
        { kind: "square", square: "e4" },
        { kind: "text", text: ", not " },
        { kind: "move", id: "k22.P" },
        { kind: "text", text: "." },
      ],
    });
    expect(tokenize("")).toEqual({ ok: true, parts: [] });
    const parsed = tokenize("a [[m:P]] b [[sq:a1]]");
    expect(parsed.ok && stripTokens(parsed.parts)).toBe("a ◆ b ◇");
  });
  it.each([
    ["unclosed", "see [[m:P"],
    ["stray close", "see P]] here"],
    ["unknown kind", "see [[x:P]]"],
    ["empty", "see [[]]"],
    ["bad move id", "see [[m:Q9]]"],
    ["bad square", "see [[sq:i9]]"],
    ["upper-case square", "see [[sq:E4]]"],
    ["nested", "see [[m:[[m:P]]]]"],
    ["no colon", "see [[m]]"],
  ])("rejects a malformed token: %s", (_name, text) => {
    expect(tokenize(text).ok).toBe(false);
  });
});

describe("validator: accepts", () => {
  it("a good explanation", () => {
    expect(check({})).toEqual({ ok: true });
  });
  it.each([
    "The f7 and h7 pawns are weak.",
    "The c3 knight is pinned.",
    "Your king on g1 has no escape squares, and the h2 pawn cannot move.",
    "It happened on move 23, when the queen sat on d1.",
    "After [[m:P]], [[m:R1]] wins a piece.",
    "Look at [[m:B1]]; then [[m:B2]]!",
    "A fork (see [[sq:f7]]) works.",
    "You had 3 pieces under attack.",
    "The pawns on e4 and e5 face each other.",
    "Black plays on the e-file, 12. Black is better.",
  ])("square-heavy and number-light prose: %s", (text) => {
    expect(errorsOf({ whatHappened: text })).toEqual([]);
  });
});

describe("validator: rejects (adversarial outputs)", () => {
  const rejects = (name: string, patch: Partial<MoveExplanation>, includes: string) => {
    it(name, () => {
      const errors = errorsOf(patch);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.join("\n")).toContain(includes);
    });
  };
  rejects("an invented move id", { whatHappened: "Then [[m:R7]] wins." }, "not in the move catalogue");
  rejects("an id from another task", { whatHappened: "Then [[m:k22.P]] wins." }, "not in the move catalogue");
  rejects("an invented move written as SAN text", { whatHappened: "Then Qxf7# ends it." }, "piece move");
  rejects("a piece move", { whatHappened: "You should have played Nf3." }, "piece move");
  rejects("castling in prose", { whatHappened: "You should castle with O-O now." }, "castling");
  rejects("castling with zeros", { whatHappened: "Play 0-0-0 at once." }, "castling");
  rejects("move-number notation", { whatHappened: "After 12...e5 the knight falls." }, "move-number");
  rejects("move-number notation, white", { whatHappened: "After 12.Nf3 the plan works." }, "move-number");
  rejects("a pawn capture", { whatHappened: "Then exd5 opens the file; or dxc3 wins." }, "pawn capture");
  rejects("a promotion", { whatHappened: "The pawn promotes with e8=Q soon." }, "promotion");
  rejects("a check written as text", { whatHappened: "A check on e7+ follows." }, "check or mate");
  rejects("a bare pawn move after a verb", { whatHappened: "You should play e5 here." }, "bare square");
  rejects("a bare pawn move, 'push'", { whatHappened: "Push the pawn, advance e4 next." }, "bare square");
  rejects("a made-up evaluation", { whatHappened: "The position is +2.50 for White." }, "evaluation");
  rejects("a decimal number", { whatHappened: "You lost 3.2 points." }, "decimal");
  rejects("a percentage", { whatHappened: "Your winning chances fell by 40%." }, "percentage");
  rejects("centipawns", { whatHappened: "It cost 150 centipawns." }, "centipawns");
  rejects("a mate distance", { whatHappened: "There is mate in 3 for White." }, "mate distance");
  rejects("an accuracy figure", { whatHappened: "An accuracy of 75 is fine." }, "accuracy");
  rejects("a malformed token", { whatHappened: "See [[m:P and then." }, "Unclosed");
  rejects("an unknown token kind", { whatHappened: "See [[piece:knight]]." }, "Unknown token kind");
  rejects("a key move not in the catalogue", { keyMoves: [{ moveId: "B7", role: "best" }] }, "not in the move catalogue");
  rejects("a role mismatch", { keyMoves: [{ moveId: "B1", role: "mistake" }] }, "not a \"mistake\"");
  rejects("a role mismatch: best is not a punishment", { keyMoves: [{ moveId: "B1", role: "punishment" }] }, "punishment");
  rejects("an unknown motif", { motifIdsUsed: ["pin"] }, "was not supplied");
  rejects("praise for a blunder", { headline: "[[m:P]] was a brilliant move." }, "praises");
  it("criticism of a good move", () => {
    const r = validateMoveExplanation({ ...good, headline: "[[m:P]] was a terrible blunder." }, { ...facts, moment: { ...facts.moment, label: "best" } });
    expect(r.ok).toBe(false);
  });
  it("checks every prose field", () => {
    for (const field of ["headline", "whatHappened", "whyBestIsBetter", "keyIdea"] as const) {
      expect(errorsOf({ [field]: "Then Qxf7# ends it." }).join("\n"), field).toContain(field);
    }
  });
});

describe("validator: roles", () => {
  it.each([
    ["P", "mistake", true],
    ["B1", "best", true],
    ["B2", "alternative", true],
    ["A1", "alternative", true],
    ["R1", "punishment", true],
    ["R2", "punishment", true],
    ["B2", "best", false],
    ["R1", "alternative", false],
    ["A1", "best", false],
    ["P", "best", false], // the played move is not the best one here
  ] as const)("%s as %s -> %s", (moveId, role, ok) => {
    expect(check({ keyMoves: [{ moveId, role }] }).ok).toBe(ok);
  });
});

describe("limits documented in the design (§7.3): what the validator does not catch", () => {
  it("a valid token described wrongly passes (chess-semantic correctness is not checked)", () => {
    expect(check({ whatHappened: "[[m:R1]] attacks your queen on [[sq:a1]]." }).ok).toBe(true);
  });
  it("a move described in words passes", () => {
    expect(check({ whatHappened: "Take the pawn with the knight." }).ok).toBe(true);
  });
  it("a bare pawn move not after a listed verb passes", () => {
    expect(check({ whatHappened: "e5 was the way." }).ok).toBe(true);
  });
});

describe("checkText", () => {
  it("reports each problem with the field name", () => {
    const { errors } = checkText("f", "[[m:Z1]] 3.5 and Nf3", { ids: new Set(["P"]) });
    expect(errors.length).toBeGreaterThanOrEqual(1);
    expect(errors.every((e) => e.startsWith("f:"))).toBe(true);
  });
});

describe("other schemas and validators", () => {
  const summaryFacts: SummaryFacts = {
    task: "summarize_game",
    level: "beginner",
    game: { movesSan: [], moveCount: 30 },
    keyMoments: [
      { ply: 22, moveNumber: 11, mover: "black", label: "blunder", phase: "middlegame", by: "player", isTurningPoint: true, fenBefore: "x", motifs: [], moveCatalog: [{ id: "k22.P", san: "Nxc3", role: "played", by: "black" }, { id: "k22.B1", san: "Be6", role: "best", by: "black" }] },
    ],
  };
  const summary: GameSummary = {
    overview: "A hard game with one clear mistake.",
    strongestMoments: [],
    biggestMistakes: [{ ply: 22, note: "[[m:k22.P]] was the mistake; [[m:k22.B1]] was better." }],
    turningPoints: [{ ply: 22, note: "The game turned here." }],
    phases: { middlegame: { note: "Most trouble came here." } },
    improvements: [
      { title: "Check threats", detail: "Ask what the last move threatens." },
      { title: "Check pieces", detail: "Make sure nothing hangs." },
      { title: "Look at checks", detail: "Look at checks first." },
    ],
  };
  it("accepts a good summary and parses it with the schema", () => {
    expect(GameSummarySchema.safeParse(summary).success).toBe(true);
    expect(validateGameSummary(summary, summaryFacts)).toEqual({ ok: true });
  });
  it.each([
    ["a ply that was not supplied", { biggestMistakes: [{ ply: 9, note: "x" }] }, "not one of the supplied key moments"],
    ["a move id of another moment", { turningPoints: [{ ply: 22, note: "See [[m:k30.P]]." }] }, "not in the move catalogue"],
    ["notation in the overview", { overview: "You missed Qxf7#." }, "overview"],
    ["a number in a phase note", { phases: { opening: { note: "Accuracy of 80 here." } } }, "phases.opening"],
    ["notation in an improvement", { improvements: [{ title: "x", detail: "Play Nf3." }, summary.improvements[1]!, summary.improvements[2]!] }, "improvements[0]"],
  ] as const)("rejects %s", (_n, patch, text) => {
    const r = validateGameSummary({ ...summary, ...patch } as GameSummary, summaryFacts);
    expect(r.ok).toBe(false);
    expect(r.ok ? "" : r.errors.join("\n")).toContain(text);
  });
  it("needs exactly three improvements (schema)", () => {
    expect(GameSummarySchema.safeParse({ ...summary, improvements: summary.improvements.slice(0, 2) }).success).toBe(false);
  });

  it("a pattern narrative may mention only the supplied patterns", () => {
    const narrative = { overview: "Two things repeat.", patterns: [{ motif: "hanging_piece", text: "Pieces were left hanging." }], focus: "Start there." };
    expect(PatternNarrativeSchema.safeParse(narrative).success).toBe(true);
    expect(validatePatternNarrative(narrative, ["hanging_piece", "fork"])).toEqual({ ok: true });
    expect(validatePatternNarrative({ ...narrative, patterns: [{ motif: "pin", text: "Pins." }] }, ["hanging_piece"]).ok).toBe(false);
    expect(validatePatternNarrative({ ...narrative, patterns: [narrative.patterns[0]!, narrative.patterns[0]!] }, ["hanging_piece"]).ok).toBe(false);
    expect(validatePatternNarrative({ ...narrative, focus: "Win 40% more." }, ["hanging_piece"]).ok).toBe(false);
  });

  it("a training plan may use only the supplied drills, once each", () => {
    const plan = { items: [{ drillId: "d1", text: "Fork puzzles." }, { drillId: "d2", text: "Your own positions." }] };
    expect(TrainingPlanSchema.safeParse(plan).success).toBe(true);
    expect(validateTrainingPlan(plan, ["d1", "d2", "d3"])).toEqual({ ok: true });
    expect(validateTrainingPlan(plan, ["d1"]).ok).toBe(false);
    expect(validateTrainingPlan({ items: [plan.items[0]!, plan.items[0]!] }, ["d1"]).ok).toBe(false);
    expect(validateTrainingPlan({ items: [{ drillId: "d1", text: "Play Nf3." }] }, ["d1"]).ok).toBe(false);
    expect(TrainingPlanSchema.safeParse({ items: [] }).success).toBe(false);
  });

  it("schema limits", () => {
    expect(MoveExplanationSchema.safeParse({ ...good, headline: "x".repeat(121) }).success).toBe(false);
    expect(MoveExplanationSchema.safeParse({ ...good, keyMoves: Array(7).fill({ moveId: "P", role: "mistake" }) }).success).toBe(false);
    expect(MoveExplanationSchema.safeParse({ ...good, keyMoves: [{ moveId: "zz", role: "mistake" }] }).success).toBe(false);
    expect(MoveExplanationSchema.safeParse({ headline: "x" }).success).toBe(false);
  });
});

describe("validator: the played move that is also the best move", () => {
  it("may be called best, and only then", () => {
    const same = { ...facts, moveCatalog: facts.moveCatalog.map((e) => (e.id === "B1" ? { ...e, san: "Nxc3" } : e)) };
    expect(validateMoveExplanation({ ...good, keyMoves: [{ moveId: "P", role: "best" }] }, same).ok).toBe(true);
    expect(validateMoveExplanation({ ...good, keyMoves: [{ moveId: "P", role: "best" }] }, facts).ok).toBe(false);
  });
});
