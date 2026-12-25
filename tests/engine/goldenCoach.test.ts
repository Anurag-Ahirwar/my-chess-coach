// Phase 5 exit criterion: how often does the real Gemini give a text that passes the validator on the FIRST try,
// and what does it say? Needs the owner's own key, so it never runs in CI and is never part of `npm run check`.
//
//   put the key in local/gemini-key.txt (gitignored) or set GEMINI_API_KEY, then:  npm run golden:coach
//   COACH_GOLDEN_DRY=1 npm run golden:coach   uses a fake provider that answers with the built-in text (checks the harness only)
//
// It asks about up to 30 mistakes and 5 game summaries from the 10 committed regression games, calls the provider
// directly (no retry), validates the answer, and writes local/validation/coach-golden.md + .json with the
// first-try pass rate, the validator's complaints, tokens and latency, and every answer for the owner to mark
// as "correct" or "incorrect claim". The key is never written anywhere.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildMoveFacts, buildSummaryFacts } from "@/core/coach/facts";
import { PROMPT_VERSION, movePrompt, summaryPrompt } from "@/core/coach/prompts";
import { GameSummarySchema, MoveExplanationSchema } from "@/core/coach/schemas";
import { explainMoveTemplate, summaryTemplate } from "@/core/coach/templates";
import { validateGameSummary, validateMoveExplanation, type Validation } from "@/core/coach/validate";
import type { RawAnalysis } from "@/core/engine/analysis";
import { METHODOLOGY_V1 } from "@/core/methodology/v1";
import { deriveReview } from "@/core/review";
import { DEFAULT_GEMINI_MODEL, GeminiProvider } from "@/infra/llm/gemini";
import type { GenerateRequest, GenerateResult, LLMProvider } from "@/infra/llm/types";
import { readFixture } from "../helpers/fixtures";
import { gameFromPgn } from "../helpers/games";
import { realOpeningIndex } from "../helpers/openings";

const ROOT = join(import.meta.dirname, "..", "..");
const OUT = join(ROOT, "local", "validation");
const KEY_FILE = join(ROOT, "local", "gemini-key.txt");
const NAMES = ["02-blitz", "06-blitz", "07-bullet", "10-bullet", "12-blitz", "14-blitz", "16-rapid", "19-rapid", "21-daily", "23-daily"] as const;
const ASKED = process.env["npm_lifecycle_event"] === "golden:coach" || process.env["COACH_GOLDEN"] !== undefined;
const DRY = process.env["COACH_GOLDEN_DRY"] !== undefined;
const key = process.env["GEMINI_API_KEY"]?.trim() || (existsSync(KEY_FILE) ? readFileSync(KEY_FILE, "utf8").trim() : "");
const model = process.env["GEMINI_MODEL"]?.trim() || DEFAULT_GEMINI_MODEL;
const MAX_MOVES = 30;
const MAX_SUMMARIES = 5;

interface Row {
  kind: "move" | "summary";
  where: string;
  firstTryOk: boolean;
  errors: string[];
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  failure?: string;
  answer?: unknown;
}

describe.skipIf(!ASKED || (!key && !DRY))("coach golden set (manual, needs a key)", () => {
  it("measures the first-try validator pass rate on real answers", async () => {
    const dryProvider = (): LLMProvider => ({
      id: "gemini",
      generate: <T,>(): Promise<GenerateResult<T>> => Promise.reject(new Error("replaced per call")),
    });
    const real = DRY ? dryProvider() : new GeminiProvider({ apiKey: key });
    const index = realOpeningIndex().index;
    const rows: Row[] = [];
    let moves = 0;
    let summaries = 0;
    for (const name of NAMES) {
      const game = await gameFromPgn(readFixture("pgn", "chesscom", `${name}.pgn`));
      const raw = JSON.parse(readFileSync(join(ROOT, "tests", "fixtures", "review", "raw", `${name}.standard.json`), "utf8")) as RawAnalysis;
      const review = deriveReview({ game, raw, index, config: METHODOLOGY_V1 });
      const owner = "Hikaru";
      const call = async <T,>(request: GenerateRequest<T>, dry: unknown): Promise<GenerateResult<T>> => {
        if (DRY) return { data: dry as T, usage: { inputTokens: 0, outputTokens: 0 }, model: "dry", latencyMs: 0 };
        return real.generate(request);
      };
      for (const move of review.moves) {
        if (moves >= MAX_MOVES) break;
        if (!(move.label === "blunder" || move.label === "mistake" || move.label === "miss")) continue;
        const built = buildMoveFacts(game, review, move.plyIndex, "intermediate", { username: owner });
        if (!built) continue;
        moves++;
        const prompt = movePrompt(built.facts);
        const where = `${name} ply ${move.plyIndex} (${move.label})`;
        const row: Row = { kind: "move", where, firstTryOk: false, errors: [], inputTokens: 0, outputTokens: 0, latencyMs: 0 };
        try {
          const started = Date.now();
          const result = await call({ model, system: prompt.system, user: prompt.user, schema: MoveExplanationSchema, schemaName: "MoveExplanation", maxOutputTokens: 1200, temperature: 0.3, timeoutMs: 30_000 }, explainMoveTemplate(built.facts));
          row.latencyMs = Date.now() - started;
          row.inputTokens = result.usage.inputTokens;
          row.outputTokens = result.usage.outputTokens;
          row.answer = result.data;
          const verdict: Validation = validateMoveExplanation(result.data, built.facts);
          row.firstTryOk = verdict.ok;
          if (!verdict.ok) row.errors = verdict.errors;
        } catch (error) {
          row.failure = error instanceof Error ? error.message : String(error);
        }
        rows.push(row);
      }
      if (summaries < MAX_SUMMARIES) {
        const built = buildSummaryFacts(game, review, "intermediate", { username: owner });
        if (built) {
          summaries++;
          const prompt = summaryPrompt(built.facts);
          const row: Row = { kind: "summary", where: name, firstTryOk: false, errors: [], inputTokens: 0, outputTokens: 0, latencyMs: 0 };
          try {
            const started = Date.now();
            const result = await call({ model, system: prompt.system, user: prompt.user, schema: GameSummarySchema, schemaName: "GameSummary", maxOutputTokens: 2500, temperature: 0.3, timeoutMs: 60_000 }, summaryTemplate(built.facts));
            row.latencyMs = Date.now() - started;
            row.inputTokens = result.usage.inputTokens;
            row.outputTokens = result.usage.outputTokens;
            row.answer = result.data;
            const verdict = validateGameSummary(result.data, built.facts);
            row.firstTryOk = verdict.ok;
            if (!verdict.ok) row.errors = verdict.errors;
          } catch (error) {
            row.failure = error instanceof Error ? error.message : String(error);
          }
          rows.push(row);
        }
      }
    }
    const asked = rows.length;
    const passed = rows.filter((r) => r.firstTryOk).length;
    const failed = rows.filter((r) => r.failure !== undefined).length;
    const rate = asked > 0 ? passed / asked : 0;
    const tokens = rows.reduce((s, r) => ({ i: s.i + r.inputTokens, o: s.o + r.outputTokens }), { i: 0, o: 0 });
    const latencies = rows.filter((r) => r.latencyMs > 0).map((r) => r.latencyMs).sort((a, b) => a - b);
    const p50 = latencies[Math.floor(latencies.length / 2)] ?? 0;
    const complaints = new Map<string, number>();
    for (const r of rows) for (const e of r.errors) complaints.set(e.replace(/"[^"]*"/g, '"…"').replace(/\d+/g, "N").slice(0, 90), (complaints.get(e.replace(/"[^"]*"/g, '"…"').replace(/\d+/g, "N").slice(0, 90)) ?? 0) + 1);
    mkdirSync(OUT, { recursive: true });
    const lines = [
      `# Coach golden set${DRY ? " (DRY RUN: the built-in text stood in for the AI; numbers mean nothing)" : ""}`,
      "",
      `Model ${DRY ? "dry" : model}, prompt version ${PROMPT_VERSION}, ${asked} requests (${rows.filter((r) => r.kind === "move").length} moves, ${rows.filter((r) => r.kind === "summary").length} summaries).`,
      "",
      `- **First-try validator pass rate: ${(rate * 100).toFixed(1)}%** (${passed} of ${asked}); the exit criterion is 95% or more.`,
      `- Requests that failed outright (network, key, quota): ${failed}`,
      `- Tokens: ${tokens.i} in, ${tokens.o} out. Median latency ${p50} ms.`,
      "",
      "## What the validator complained about",
      ...(complaints.size ? [...complaints].sort((a, b) => b[1] - a[1]).map(([e, n]) => `- ${n}× ${e}`) : ["- nothing"]),
      "",
      "## Answers to mark (the second exit criterion: incorrect-claim rate, judged by the owner)",
      "",
      "A claim is incorrect if the text says something about the position that is false, or that the facts don't support, even though it passed the validator.",
      "",
      ...rows.flatMap((r, k) => [`### ${k + 1}. ${r.kind} ${r.where}`, r.failure ? `Failed: ${r.failure}` : `Validator: ${r.firstTryOk ? "passed" : `rejected: ${r.errors.join(" ")}`}`, "```json", JSON.stringify(r.answer ?? null, null, 1), "```", "- [ ] correct  - [ ] incorrect claim  Note:", ""]),
    ];
    writeFileSync(join(OUT, "coach-golden.md"), lines.join("\n"));
    writeFileSync(join(OUT, "coach-golden.json"), JSON.stringify({ model: DRY ? "dry" : model, promptVersion: PROMPT_VERSION, asked, passed, failed, rate, tokens, p50, rows }, null, 1));
    expect(asked).toBeGreaterThan(0);
    if (DRY) expect(passed).toBe(asked);
  }, 1_800_000);
});
