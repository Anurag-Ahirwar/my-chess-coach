import type { z } from "zod";
import { GameSummarySchema, MoveExplanationSchema, PatternNarrativeSchema, TrainingPlanSchema, type GameSummary, type MoveExplanation, type PatternNarrative, type TrainingPlan } from "@/core/coach/schemas";
import { PROMPT_VERSION, movePrompt, patternPrompt, planPrompt, summaryPrompt, withCorrection, type PatternFacts, type PlanFacts, type Prompt } from "@/core/coach/prompts";
import { explainMoveTemplate, patternNarrativeTemplate, summaryTemplate, trainingPlanTemplate } from "@/core/coach/templates";
import type { MoveFacts, SummaryFacts } from "@/core/coach/types";
import { validateGameSummary, validateMoveExplanation, validatePatternNarrative, validateTrainingPlan, type Validation } from "@/core/coach/validate";
import { LLMError, type LLMProvider, type TokenUsage } from "@/infra/llm/types";
import type { ExplanationRepository, UsageRepository } from "@/infra/storage/repositories";

/**
 * The coach (docs/AI_COACH_DESIGN.md §2, §5.2): facts in, a checked text out. The order is always the
 * same: the cache, then the provider, then the validator, then one corrective retry, then the template.
 * The template path needs no key, so the app is fully useful without one.
 */

export type CoachFallbackReason = "no_key" | "validation_failed" | "provider_error" | "cancelled";

export type CoachResult<T> =
  | { ok: true; source: "llm"; value: T; usage: TokenUsage; cached: boolean; model: string }
  | { ok: true; source: "template"; value: T; reason: CoachFallbackReason; /** Why the AI text was not used, in plain words. */ detail?: string };

type Task = "explain_move" | "summarize_game" | "describe_patterns" | "training_plan";

export interface CoachDeps {
  /** The provider for the current key, or undefined with no key. */
  provider: () => LLMProvider | undefined;
  model: () => string;
  repositories: () => Promise<{ explanations: ExplanationRepository; usage: UsageRepository }>;
  now?: () => number;
  /** A hex digest of a string; SHA-256 by default. */
  hash?: (text: string) => Promise<string>;
  onStorageError?: (error: unknown) => void;
  /** At most this many requests in flight (design §5.2: 2). */
  concurrency?: number;
}

const TIMEOUT: Record<Task, number> = { explain_move: 30_000, summarize_game: 60_000, describe_patterns: 60_000, training_plan: 60_000 };
const MAX_OUTPUT: Record<Task, number> = { explain_move: 1200, summarize_game: 2500, describe_patterns: 1500, training_plan: 1000 };

async function sha256(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

interface RunArgs<T> {
  task: Task;
  gameId: string;
  level: string;
  facts: unknown;
  prompt: Prompt;
  schema: z.ZodType<T>;
  schemaName: string;
  validate: (value: T) => Validation;
  template: () => T;
  signal?: AbortSignal | undefined;
}

export class CoachService {
  private readonly now: () => number;
  private readonly hash: (text: string) => Promise<string>;
  private readonly limit: number;
  private active = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(private readonly deps: CoachDeps) {
    this.now = deps.now ?? Date.now;
    this.hash = deps.hash ?? sha256;
    this.limit = deps.concurrency ?? 2;
  }

  explainMove(facts: MoveFacts, gameId: string, signal?: AbortSignal): Promise<CoachResult<MoveExplanation>> {
    return this.run<MoveExplanation>({
      task: "explain_move",
      gameId,
      level: facts.level,
      facts,
      prompt: movePrompt(facts),
      schema: MoveExplanationSchema,
      schemaName: "MoveExplanation",
      validate: (value) => validateMoveExplanation(value, facts),
      template: () => explainMoveTemplate(facts),
      signal,
    });
  }

  summarizeGame(facts: SummaryFacts, gameId: string, signal?: AbortSignal): Promise<CoachResult<GameSummary>> {
    return this.run<GameSummary>({
      task: "summarize_game",
      gameId,
      level: facts.level,
      facts,
      prompt: summaryPrompt(facts),
      schema: GameSummarySchema,
      schemaName: "GameSummary",
      validate: (value) => validateGameSummary(value, facts),
      template: () => summaryTemplate(facts),
      signal,
    });
  }

  describePatterns(facts: PatternFacts, signal?: AbortSignal): Promise<CoachResult<PatternNarrative>> {
    const ids = facts.patterns.map((p) => p.motif);
    return this.run<PatternNarrative>({
      task: "describe_patterns",
      gameId: "",
      level: facts.level,
      facts,
      prompt: patternPrompt(facts),
      schema: PatternNarrativeSchema,
      schemaName: "PatternNarrative",
      validate: (value) => validatePatternNarrative(value, ids),
      template: () => patternNarrativeTemplate(facts.patterns),
      signal,
    });
  }

  trainingPlan(facts: PlanFacts, signal?: AbortSignal): Promise<CoachResult<TrainingPlan>> {
    const ids = facts.drills.map((d) => d.id);
    return this.run<TrainingPlan>({
      task: "training_plan",
      gameId: "",
      level: facts.level,
      facts,
      prompt: planPrompt(facts),
      schema: TrainingPlanSchema,
      schemaName: "TrainingPlan",
      validate: (value) => validateTrainingPlan(value, ids),
      template: () => trainingPlanTemplate(facts.drills),
      signal,
    });
  }

  private async run<T>(args: RunArgs<T>): Promise<CoachResult<T>> {
    const provider = this.deps.provider();
    const model = this.deps.model();
    const fallback = (reason: CoachFallbackReason, detail?: string): CoachResult<T> => ({ ok: true, source: "template", value: args.template(), reason, ...(detail ? { detail } : {}) });
    if (!provider) return fallback("no_key");

    // 1. The cache: the same prompt version, provider, model, level, task and facts give the same text.
    const id = await this.hash([PROMPT_VERSION, provider.id, model, args.level, args.task, JSON.stringify(args.facts)].join("\n"));
    let repos: Awaited<ReturnType<CoachDeps["repositories"]>> | undefined;
    try {
      repos = await this.deps.repositories();
      const hit = await repos.explanations.get(id);
      if (hit) {
        const parsed = args.schema.safeParse(hit.value);
        // A cached text is checked again: a stricter validator never serves what it would now reject.
        if (parsed.success && args.validate(parsed.data).ok) return { ok: true, source: "llm", value: parsed.data, usage: hit.usage, cached: true, model: hit.model };
      }
    } catch (error) {
      this.deps.onStorageError?.(error);
    }

    // 2. The provider, then the validator, with one corrective retry.
    let prompt = args.prompt;
    let usage: TokenUsage = { inputTokens: 0, outputTokens: 0 };
    let lastErrors: string[] = [];
    for (let attempt = 0; attempt < 2; attempt++) {
      if (args.signal?.aborted) return fallback("cancelled");
      let value: T;
      try {
        const result = await this.limited(() =>
          provider.generate({ model, system: prompt.system, user: prompt.user, schema: args.schema, schemaName: args.schemaName, maxOutputTokens: MAX_OUTPUT[args.task], temperature: 0.3, timeoutMs: TIMEOUT[args.task] }, args.signal),
        );
        value = result.data;
        usage = { inputTokens: usage.inputTokens + result.usage.inputTokens, outputTokens: usage.outputTokens + result.usage.outputTokens };
        await this.ledger(repos, args.task, provider.id, model, result.usage, true);
      } catch (error) {
        const failure = error instanceof LLMError ? error : new LLMError("network", error instanceof Error ? error.message : String(error));
        if (failure.kind === "cancelled") return fallback("cancelled");
        await this.ledger(repos, args.task, provider.id, model, { inputTokens: 0, outputTokens: 0 }, false);
        // A bad answer (not JSON, wrong shape) gets the same one corrective retry as a rejected one.
        if (failure.kind === "bad_response" && attempt === 0) {
          lastErrors = [failure.message];
          prompt = withCorrection(args.prompt, lastErrors);
          continue;
        }
        return fallback("provider_error", failure.message);
      }
      const verdict = args.validate(value);
      if (verdict.ok) {
        try {
          await repos?.explanations.put({ id, gameId: args.gameId, task: args.task, provider: provider.id, model, level: args.level, promptVersion: PROMPT_VERSION, createdAt: this.now(), value, usage, schemaVersion: 1 });
        } catch (error) {
          this.deps.onStorageError?.(error);
        }
        return { ok: true, source: "llm", value, usage, cached: false, model };
      }
      lastErrors = verdict.errors;
      prompt = withCorrection(args.prompt, lastErrors);
    }
    return fallback("validation_failed", lastErrors.slice(0, 3).join(" "));
  }

  private async ledger(repos: Awaited<ReturnType<CoachDeps["repositories"]>> | undefined, task: Task, provider: string, model: string, usage: TokenUsage, ok: boolean): Promise<void> {
    if (!repos) return;
    try {
      await repos.usage.add({ id: `${this.now()}-${Math.random().toString(36).slice(2, 8)}`, at: this.now(), provider, model, task, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, ok, schemaVersion: 1 });
    } catch (error) {
      this.deps.onStorageError?.(error);
    }
  }

  private async limited<R>(work: () => Promise<R>): Promise<R> {
    if (this.active >= this.limit) await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.active++;
    try {
      return await work();
    } finally {
      this.active--;
      this.waiting.shift()?.();
    }
  }
}
