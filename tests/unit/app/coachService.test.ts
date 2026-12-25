import { describe, expect, it } from "vitest";
import { CoachService, type CoachDeps } from "@/app/coach/coachService";
import { PROMPT_VERSION } from "@/core/coach/prompts";
import type { MoveExplanation } from "@/core/coach/schemas";
import type { MoveFacts, SummaryFacts } from "@/core/coach/types";
import { LLMError, type GenerateRequest, type GenerateResult, type LLMProvider } from "@/infra/llm/types";
import { memoryRepositories } from "@/infra/storage/repositories";

const facts: MoveFacts = {
  task: "explain_move",
  level: "intermediate",
  game: { movesSan: ["e4"] },
  moment: { ply: 22, moveNumber: 11, mover: "black", fenBefore: "x", label: "blunder", phase: "middlegame", material: { white: 39, black: 39 }, motifs: [{ id: "hanging_piece", side: "black", confidence: "high", squares: ["c3"] }] },
  moveCatalog: [
    { id: "P", san: "Nxc3", role: "played", by: "black" },
    { id: "B1", san: "Be6", role: "best", by: "black" },
    { id: "R1", san: "bxc3", role: "refutation", by: "white" },
  ],
};
const good: MoveExplanation = {
  headline: "[[m:P]] was a blunder.",
  whatHappened: "After [[m:P]], [[m:R1]] wins the knight on [[sq:c3]].",
  whyBestIsBetter: "[[m:B1]] was safe.",
  keyIdea: "Check what each capture allows.",
  keyMoves: [{ moveId: "P", role: "mistake" }, { moveId: "B1", role: "best" }],
  motifIdsUsed: ["hanging_piece"],
};
const bad: MoveExplanation = { ...good, whatHappened: "You should play Nf3 now." };

type Reply = MoveExplanation | Error;
function fakeProvider(replies: Reply[]) {
  const calls: GenerateRequest<unknown>[] = [];
  const provider: LLMProvider = {
    id: "gemini",
    generate: <T,>(request: GenerateRequest<T>): Promise<GenerateResult<T>> => {
      calls.push(request);
      const next = replies.shift();
      if (!next) return Promise.reject(new Error("no more replies"));
      if (next instanceof Error) return Promise.reject(next);
      return Promise.resolve({ data: next as T, usage: { inputTokens: 100, outputTokens: 40 }, model: request.model, latencyMs: 5 });
    },
  };
  return { provider, calls };
}

function service(provider: LLMProvider | undefined, extra: Partial<CoachDeps> = {}) {
  const repos = memoryRepositories();
  const errors: unknown[] = [];
  const s = new CoachService({
    provider: () => provider,
    model: () => "test-model",
    repositories: () => Promise.resolve(repos),
    now: () => 1000,
    hash: (text) => Promise.resolve(`h${text.length}:${text.slice(0, 40)}`),
    onStorageError: (e) => errors.push(e),
    ...extra,
  });
  return { s, repos, errors };
}

describe("CoachService.explainMove", () => {
  it("with no key it returns the template, and never calls anything", async () => {
    const { s } = service(undefined);
    const result = await s.explainMove(facts, "g1");
    expect(result).toMatchObject({ ok: true, source: "template", reason: "no_key" });
    expect(result.value.headline).toBe("[[m:P]] was a blunder.");
  });

  it("returns a validated AI text, caches it and records the usage", async () => {
    const { provider, calls } = fakeProvider([good]);
    const { s, repos } = service(provider);
    const result = await s.explainMove(facts, "g1");
    expect(result).toMatchObject({ ok: true, source: "llm", cached: false, model: "test-model", usage: { inputTokens: 100, outputTokens: 40 } });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.system).toContain("[[m:ID]]");
    expect(calls[0]!.user).toContain(JSON.stringify(facts));
    expect(calls[0]!.temperature).toBeLessThanOrEqual(0.4);
    const stored = await repos.explanations.listForGame("g1");
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ task: "explain_move", provider: "gemini", model: "test-model", level: "intermediate", promptVersion: PROMPT_VERSION });
    expect(await repos.usage.since(0)).toMatchObject([{ task: "explain_move", inputTokens: 100, outputTokens: 40, ok: true }]);
  });

  it("serves the cached text on the second request with no call", async () => {
    const { provider, calls } = fakeProvider([good]);
    const { s } = service(provider);
    await s.explainMove(facts, "g1");
    const again = await s.explainMove(facts, "g1");
    expect(again).toMatchObject({ source: "llm", cached: true });
    expect(calls).toHaveLength(1);
  });

  it("does not share the cache across levels, models or prompt wording", async () => {
    const { provider, calls } = fakeProvider([good, good]);
    const { s } = service(provider);
    await s.explainMove(facts, "g1");
    await s.explainMove({ ...facts, level: "beginner" }, "g1");
    expect(calls).toHaveLength(2);
  });

  it("a rejected answer gets one corrective retry that includes the validator's errors", async () => {
    const { provider, calls } = fakeProvider([bad, good]);
    const { s } = service(provider);
    const result = await s.explainMove(facts, "g1");
    expect(result).toMatchObject({ source: "llm", cached: false, usage: { inputTokens: 200, outputTokens: 80 } });
    expect(calls).toHaveLength(2);
    expect(calls[1]!.user).toContain("Your previous answer was rejected");
    expect(calls[1]!.user).toContain("piece move");
  });

  it("two rejected answers fall back to the template, and nothing bad is cached", async () => {
    const { provider, calls } = fakeProvider([bad, bad]);
    const { s, repos } = service(provider);
    const result = await s.explainMove(facts, "g1");
    expect(result).toMatchObject({ source: "template", reason: "validation_failed" });
    expect(result.source === "template" && result.detail).toContain("whatHappened");
    expect(calls).toHaveLength(2);
    expect(await repos.explanations.listForGame("g1")).toEqual([]);
  });

  it("an answer in the wrong shape also gets the one retry", async () => {
    const { provider, calls } = fakeProvider([new LLMError("bad_response", "The answer did not match the expected shape"), good]);
    const { s } = service(provider);
    expect((await s.explainMove(facts, "g1")).source).toBe("llm");
    expect(calls[1]!.user).toContain("did not match the expected shape");
  });

  it.each([
    ["auth", "The key was not accepted"],
    ["rate_limit", "Too many requests"],
    ["network", "offline"],
    ["timeout", "too long"],
    ["bad_request", "model not found"],
  ] as const)("a %s error falls back to the template with the reason, without a retry", async (kind, message) => {
    const { provider, calls } = fakeProvider([new LLMError(kind, message), good]);
    const { s, repos } = service(provider);
    const result = await s.explainMove(facts, "g1");
    expect(result).toMatchObject({ source: "template", reason: "provider_error", detail: message });
    expect(calls).toHaveLength(1);
    expect(await repos.usage.since(0)).toMatchObject([{ ok: false, inputTokens: 0 }]);
  });

  it("a cancelled request returns the template quietly", async () => {
    const abort = new AbortController();
    abort.abort();
    const { provider, calls } = fakeProvider([good]);
    const { s } = service(provider);
    expect(await s.explainMove(facts, "g1", abort.signal)).toMatchObject({ source: "template", reason: "cancelled" });
    expect(calls).toHaveLength(0);
    const { provider: p2 } = fakeProvider([new LLMError("cancelled", "stop")]);
    expect(await service(p2).s.explainMove(facts, "g1")).toMatchObject({ source: "template", reason: "cancelled" });
  });

  it("a cached text that the validator would now reject is not served", async () => {
    const { provider, calls } = fakeProvider([good, good]);
    const { s, repos } = service(provider);
    await s.explainMove(facts, "g1");
    const [record] = await repos.explanations.listForGame("g1");
    await repos.explanations.put({ ...record!, value: bad });
    const result = await s.explainMove(facts, "g1");
    expect(result).toMatchObject({ source: "llm", cached: false });
    expect(calls).toHaveLength(2);
  });

  it("a storage failure never blocks the explanation", async () => {
    const { provider } = fakeProvider([good]);
    const { s, errors } = service(provider, { repositories: () => Promise.reject(new Error("storage down")) });
    expect(await s.explainMove(facts, "g1")).toMatchObject({ source: "llm", cached: false });
    expect(errors).toHaveLength(1);
  });

  it("allows at most two requests at once", async () => {
    let active = 0;
    let peak = 0;
    const provider: LLMProvider = {
      id: "gemini",
      generate: async <T,>(request: GenerateRequest<T>): Promise<GenerateResult<T>> => {
        active++;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 10));
        active--;
        return { data: good as T, usage: { inputTokens: 1, outputTokens: 1 }, model: request.model, latencyMs: 1 };
      },
    };
    const { s } = service(provider);
    await Promise.all([1, 2, 3, 4, 5].map((n) => s.explainMove({ ...facts, moment: { ...facts.moment, ply: n } }, "g1")));
    expect(peak).toBe(2);
  });
});

describe("CoachService: summaries, patterns and plans", () => {
  const summaryFacts: SummaryFacts = {
    task: "summarize_game",
    level: "beginner",
    game: { movesSan: [], moveCount: 30 },
    keyMoments: [{ ply: 22, moveNumber: 11, mover: "black", label: "blunder", phase: "middlegame", by: "player", isTurningPoint: false, fenBefore: "x", motifs: [], moveCatalog: [{ id: "k22.P", san: "Nxc3", role: "played", by: "black" }] }],
  };
  it("a summary falls back to the template with no key, and validates AI text against the key moments", async () => {
    expect(await service(undefined).s.summarizeGame(summaryFacts, "g1")).toMatchObject({ source: "template", reason: "no_key" });
    const summary = {
      overview: "One clear mistake.",
      strongestMoments: [],
      biggestMistakes: [{ ply: 9, note: "Not a supplied moment." }],
      turningPoints: [],
      phases: {},
      improvements: [
        { title: "a", detail: "Check threats." },
        { title: "b", detail: "Check pieces." },
        { title: "c", detail: "Check captures." },
      ],
    };
    const calls: unknown[] = [];
    const provider: LLMProvider = { id: "gemini", generate: <T,>(r: GenerateRequest<T>) => (calls.push(r), Promise.resolve({ data: summary as T, usage: { inputTokens: 1, outputTokens: 1 }, model: r.model, latencyMs: 1 })) };
    const result = await service(provider).s.summarizeGame(summaryFacts, "g1");
    expect(result).toMatchObject({ source: "template", reason: "validation_failed" });
    expect(calls).toHaveLength(2);
  });

  it("a pattern narrative may mention only the supplied patterns; a plan only the supplied drills", async () => {
    const patterns = [{ motif: "hanging_piece", name: "Hanging pieces", level: "established" as const, occurrences: 9, games: 6, totalGames: 30 }];
    const narrative = { overview: "Pieces hang.", patterns: [{ motif: "pin", text: "Pins." }], focus: "Check pieces." };
    const provider: LLMProvider = { id: "gemini", generate: <T,>(r: GenerateRequest<T>) => Promise.resolve({ data: narrative as T, usage: { inputTokens: 1, outputTokens: 1 }, model: r.model, latencyMs: 1 }) };
    const result = await service(provider).s.describePatterns({ task: "describe_patterns", level: "beginner", patterns });
    expect(result).toMatchObject({ source: "template", reason: "validation_failed" });
    expect(result.value.patterns.map((p) => p.motif)).toEqual(["hanging_piece"]);

    const drills = [{ id: "d1", motif: "hanging_piece", kind: "positions" as const, title: "Your own positions" }];
    const plan = { items: [{ drillId: "invented", text: "Do this." }] };
    const p2: LLMProvider = { id: "gemini", generate: <T,>(r: GenerateRequest<T>) => Promise.resolve({ data: plan as T, usage: { inputTokens: 1, outputTokens: 1 }, model: r.model, latencyMs: 1 }) };
    const planResult = await service(p2).s.trainingPlan({ task: "training_plan", level: "beginner", patterns, drills });
    expect(planResult).toMatchObject({ source: "template", reason: "validation_failed" });
    expect(planResult.value.items.map((i) => i.drillId)).toEqual(["d1"]);
  });
});
