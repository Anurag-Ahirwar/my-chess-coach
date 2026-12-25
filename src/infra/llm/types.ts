import type { z } from "zod";

/**
 * The transport side of the coach (docs/AI_COACH_DESIGN.md §5): vendor-specific and tiny. The domain
 * (what to ask, how to check the answer) lives in core/coach and app/coach and knows no vendor.
 */

export type ProviderId = "gemini" | "claude" | "openai";

export interface GenerateRequest<T> {
  model: string;
  system: string;
  /** The JSON-serialised facts and the task instructions. */
  user: string;
  /** Converted to a JSON Schema for the vendor; the answer is always re-parsed with it. */
  schema: z.ZodType<T>;
  schemaName: string;
  maxOutputTokens: number;
  /** Low (0.2 to 0.4) for factual tasks. */
  temperature: number;
  timeoutMs: number;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface GenerateResult<T> {
  /** Already parsed by the schema. */
  data: T;
  usage: TokenUsage;
  model: string;
  latencyMs: number;
}

export interface LLMProvider {
  readonly id: ProviderId;
  generate<T>(request: GenerateRequest<T>, signal?: AbortSignal): Promise<GenerateResult<T>>;
}

/** The error taxonomy (design §5.1), the same for every vendor. */
export type LLMErrorKind =
  | "auth" // 401/403, or a key the vendor does not accept: check the key
  | "rate_limit" // 429
  | "timeout"
  | "bad_response" // not JSON, or JSON that does not match the schema
  | "bad_request" // 400/404: the request or the model name was refused
  | "network" // the request did not get through
  | "cancelled";

export class LLMError extends Error {
  constructor(
    readonly kind: LLMErrorKind,
    message: string,
    readonly status?: number,
    /** Seconds the vendor asked us to wait (Retry-After), if any. */
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "LLMError";
  }
  /** Worth another try: a network failure, a rate limit or a server error. */
  get retryable(): boolean {
    return this.kind === "network" || this.kind === "rate_limit";
  }
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;
