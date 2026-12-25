import { z } from "zod";
import { LLMError, type FetchLike, type GenerateRequest, type GenerateResult, type LLMProvider } from "./types";

/**
 * The Gemini adapter (Phase 5): REST generateContent with a JSON response schema, called from the browser
 * with the user's own key (sent in a header, never in the URL). The model id is a setting, not an
 * assumption. Retries, timeouts and the error taxonomy follow docs/AI_COACH_DESIGN.md §5.2.
 */

export const GEMINI_ORIGIN = "https://generativelanguage.googleapis.com";
/** The default model (docs/models, checked 2026-12-26: "high-volume workloads"); editable in the settings. */
export const DEFAULT_GEMINI_MODEL = "gemini-helium";

export interface GeminiOptions {
  apiKey: string;
  fetch?: FetchLike;
  /** Waits between attempts; replaced in tests. */
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  now?: () => number;
  /** Retries after the first attempt for network errors, 429 and 5xx (design §5.2: 2, after 1 s and 3 s). */
  maxRetries?: number;
}

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  promptFeedback?: { blockReason?: string };
}

const BACKOFF_MS = [1000, 3000];

/** The request body in the shape the current docs show (generationConfig.responseFormat), or the older flat fields. */
export function buildBody(request: GenerateRequest<unknown>, style: "current" | "legacy"): unknown {
  const { $schema: _ignored, ...schema } = z.toJSONSchema(request.schema, { target: "draft-7" }) as Record<string, unknown>;
  void _ignored;
  const config =
    style === "current"
      ? { temperature: request.temperature, maxOutputTokens: request.maxOutputTokens, responseFormat: { text: { mimeType: "APPLICATION_JSON", schema } } }
      : { temperature: request.temperature, maxOutputTokens: request.maxOutputTokens, responseMimeType: "application/json", responseJsonSchema: schema };
  return {
    systemInstruction: { parts: [{ text: request.system }] },
    contents: [{ role: "user", parts: [{ text: request.user }] }],
    generationConfig: config,
  };
}

export class GeminiProvider implements LLMProvider {
  readonly id = "gemini" as const;
  private readonly fetchFn: FetchLike;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;
  private readonly now: () => number;
  private readonly maxRetries: number;

  constructor(private readonly options: GeminiOptions) {
    this.fetchFn = options.fetch ?? ((input, init) => fetch(input, init));
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.random = options.random ?? Math.random;
    this.now = options.now ?? Date.now;
    this.maxRetries = options.maxRetries ?? 2;
  }

  async generate<T>(request: GenerateRequest<T>, signal?: AbortSignal): Promise<GenerateResult<T>> {
    const started = this.now();
    let style: "current" | "legacy" = "current";
    let attempt = 0;
    for (;;) {
      if (signal?.aborted) throw new LLMError("cancelled", "The request was cancelled.");
      try {
        const text = await this.call(request, style, signal);
        const data = this.parse(request, text.text);
        return { data, usage: text.usage, model: request.model, latencyMs: this.now() - started };
      } catch (error) {
        const failure = error instanceof LLMError ? error : new LLMError("network", error instanceof Error ? error.message : String(error));
        // A vendor that does not know the newer field names answers 400: try the older flat fields once.
        if (style === "current" && failure.kind === "bad_request" && /responseFormat|response_format/i.test(failure.message)) {
          style = "legacy";
          continue;
        }
        if (!failure.retryable || attempt >= this.maxRetries) throw failure;
        const base = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)]!;
        const wait = failure.retryAfterSeconds !== undefined ? failure.retryAfterSeconds * 1000 : base * (0.75 + this.random() * 0.5);
        attempt++;
        await this.sleep(Math.min(wait, 30_000));
      }
    }
  }

  private async call<T>(request: GenerateRequest<T>, style: "current" | "legacy", outer?: AbortSignal): Promise<{ text: string; usage: { inputTokens: number; outputTokens: number } }> {
    const controller = new AbortController();
    const onOuter = () => controller.abort();
    outer?.addEventListener("abort", onOuter, { once: true });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, request.timeoutMs);
    try {
      let response: Response;
      try {
        response = await this.fetchFn(`${GEMINI_ORIGIN}/v1beta/models/${encodeURIComponent(request.model)}:generateContent`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": this.options.apiKey },
          body: JSON.stringify(buildBody(request, style)),
          signal: controller.signal,
          // The key is a credential: never send cookies or a referrer along with it.
          credentials: "omit",
          referrerPolicy: "no-referrer",
        });
      } catch {
        if (timedOut) throw new LLMError("timeout", `The request took longer than ${Math.round(request.timeoutMs / 1000)} seconds.`);
        if (outer?.aborted) throw new LLMError("cancelled", "The request was cancelled.");
        throw new LLMError("network", "The request did not get through. Check your connection.");
      }
      if (!response.ok) throw await this.failure(response);
      let body: GeminiResponse;
      try {
        body = (await response.json()) as GeminiResponse;
      } catch {
        throw new LLMError("bad_response", "The answer was not JSON.");
      }
      if (body.promptFeedback?.blockReason) throw new LLMError("bad_response", `The request was blocked (${body.promptFeedback.blockReason}).`);
      const candidate = body.candidates?.[0];
      const text = (candidate?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? "").join("");
      if (!text) throw new LLMError("bad_response", `The answer was empty${candidate?.finishReason ? ` (${candidate.finishReason})` : ""}.`);
      if (candidate?.finishReason === "MAX_TOKENS") throw new LLMError("bad_response", "The answer was cut off.");
      return { text, usage: { inputTokens: body.usageMetadata?.promptTokenCount ?? 0, outputTokens: body.usageMetadata?.candidatesTokenCount ?? 0 } };
    } finally {
      clearTimeout(timer);
      outer?.removeEventListener("abort", onOuter);
    }
  }

  private parse<T>(request: GenerateRequest<T>, text: string): T {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new LLMError("bad_response", "The answer was not valid JSON.");
    }
    const parsed = request.schema.safeParse(json);
    if (!parsed.success) throw new LLMError("bad_response", `The answer did not match the expected shape: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ")}`);
    return parsed.data;
  }

  private async failure(response: Response): Promise<LLMError> {
    let message = `HTTP ${response.status}`;
    try {
      const body = (await response.json()) as { error?: { message?: string; status?: string } };
      if (body.error?.message) message = body.error.message;
    } catch {
      // keep the status line
    }
    const retryAfter = Number(response.headers.get("retry-after"));
    const retryAfterSeconds = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined;
    const status = response.status;
    if (status === 401 || status === 403 || (status === 400 && /api key|API_KEY/i.test(message))) return new LLMError("auth", `The key was not accepted: ${message}`, status);
    if (status === 429) return new LLMError("rate_limit", `Too many requests: ${message}`, status, retryAfterSeconds);
    if (status === 404) return new LLMError("bad_request", `The model was not found: ${message}`, status);
    if (status === 400) return new LLMError("bad_request", message, status);
    if (status >= 500) return new LLMError("network", `The service had a problem (${status}).`, status, retryAfterSeconds);
    return new LLMError("bad_request", message, status);
  }
}
