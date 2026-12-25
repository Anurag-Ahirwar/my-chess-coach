import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { GeminiProvider, buildBody, DEFAULT_GEMINI_MODEL, GEMINI_ORIGIN } from "@/infra/llm/gemini";
import { LLMError, type GenerateRequest } from "@/infra/llm/types";

/** Contract tests for the Gemini adapter, with a fake fetch (no network, no key). */
const Schema = z.object({ answer: z.string(), n: z.number() });
const request: GenerateRequest<z.infer<typeof Schema>> = {
  model: DEFAULT_GEMINI_MODEL,
  system: "system text",
  user: '{"facts":1}',
  schema: Schema,
  schemaName: "Answer",
  maxOutputTokens: 500,
  temperature: 0.3,
  timeoutMs: 5_000,
};
const ok = (text: string, usage = { promptTokenCount: 120, candidatesTokenCount: 30 }) =>
  new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }], usageMetadata: usage }), { status: 200 });
const fail = (status: number, message: string, headers: Record<string, string> = {}) => new Response(JSON.stringify({ error: { code: status, message } }), { status, headers });

function provider(responses: (Response | Error)[], extra: { maxRetries?: number } = {}) {
  const calls: { url: string; init: RequestInit }[] = [];
  const queue = [...responses];
  const sleeps: number[] = [];
  const p = new GeminiProvider({
    apiKey: "KEY-123",
    fetch: (url, init) => {
      calls.push({ url, init });
      const next = queue.shift();
      if (!next) throw new Error("no more responses");
      return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
    },
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
    random: () => 0.5,
    ...extra,
  });
  return { p, calls, sleeps };
}

describe("GeminiProvider", () => {
  it("sends the key in a header, never in the URL, with the schema and no credentials", async () => {
    const { p, calls } = provider([ok('{"answer":"hi","n":1}')]);
    const result = await p.generate(request);
    expect(result.data).toEqual({ answer: "hi", n: 1 });
    expect(result.usage).toEqual({ inputTokens: 120, outputTokens: 30 });
    expect(result.model).toBe(DEFAULT_GEMINI_MODEL);
    const [call] = calls;
    expect(call!.url).toBe(`${GEMINI_ORIGIN}/v1beta/models/${DEFAULT_GEMINI_MODEL}:generateContent`);
    expect(call!.url).not.toContain("KEY-123");
    expect((call!.init.headers as Record<string, string>)["x-goog-api-key"]).toBe("KEY-123");
    expect(call!.init.credentials).toBe("omit");
    expect(call!.init.referrerPolicy).toBe("no-referrer");
    interface Body {
      systemInstruction: { parts: { text: string }[] };
      contents: { parts: { text: string }[] }[];
      generationConfig: { temperature: number; maxOutputTokens: number; responseFormat: { text: { mimeType: string; schema: { $schema?: string; properties: { answer: { type: string } } } } } };
    }
    const body = JSON.parse(call!.init.body as string) as Body;
    expect(JSON.stringify(body)).not.toContain("KEY-123");
    expect(body.systemInstruction.parts[0]!.text).toBe("system text");
    expect(body.contents[0]!.parts[0]!.text).toBe('{"facts":1}');
    expect(body.generationConfig.temperature).toBe(0.3);
    expect(body.generationConfig.maxOutputTokens).toBe(500);
    expect(body.generationConfig.responseFormat.text.mimeType).toBe("APPLICATION_JSON");
    expect(body.generationConfig.responseFormat.text.schema.properties.answer.type).toBe("string");
    expect(body.generationConfig.responseFormat.text.schema.$schema).toBeUndefined();
  });

  it("falls back to the older field names once when the newer ones are refused", async () => {
    const { p, calls } = provider([fail(400, 'Unknown name "responseFormat" at generation_config'), ok('{"answer":"x","n":2}')]);
    expect((await p.generate(request)).data.n).toBe(2);
    expect(calls).toHaveLength(2);
    const legacy = JSON.parse(calls[1]!.init.body as string) as { generationConfig: Record<string, unknown> };
    expect(legacy.generationConfig["responseMimeType"]).toBe("application/json");
    expect(legacy.generationConfig["responseJsonSchema"]).toBeDefined();
    expect(buildBody(request, "legacy")).toEqual(JSON.parse(calls[1]!.init.body as string));
  });

  it("joins the text parts and ignores thought parts", async () => {
    const response = new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "thinking...", thought: true }, { text: '{"answer":"a",' }, { text: '"n":3}' }] } }] }));
    expect((await provider([response]).p.generate(request)).data).toEqual({ answer: "a", n: 3 });
  });

  describe("errors", () => {
    const kind = async (response: Response | Error, extra?: { maxRetries?: number }) => {
      const { p } = provider([response], extra ?? { maxRetries: 0 });
      return p.generate(request).then(
        () => "ok",
        (error: unknown) => (error instanceof LLMError ? error : new Error(String(error))),
      );
    };
    it.each([
      [401, "auth"],
      [403, "auth"],
      [404, "bad_request"],
      [400, "bad_request"],
      [429, "rate_limit"],
      [500, "network"],
      [503, "network"],
    ] as const)("HTTP %i is %s", async (status, expected) => {
      const error = (await kind(fail(status, "nope"))) as LLMError;
      expect(error.kind).toBe(expected);
      expect(error.status).toBe(status);
    });
    it("a 400 about the API key is an auth error", async () => {
      expect(((await kind(fail(400, "API key not valid. Please pass a valid API key."))) as LLMError).kind).toBe("auth");
    });
    it("not JSON, wrong shape, empty, blocked and cut off are bad_response", async () => {
      expect(((await kind(ok("not json"))) as LLMError).kind).toBe("bad_response");
      expect(((await kind(ok('{"answer":1}'))) as LLMError).message).toContain("did not match");
      expect(((await kind(new Response(JSON.stringify({ candidates: [] })))) as LLMError).kind).toBe("bad_response");
      expect(((await kind(new Response(JSON.stringify({ promptFeedback: { blockReason: "SAFETY" } })))) as LLMError).message).toContain("blocked");
      expect(((await kind(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "{" }] }, finishReason: "MAX_TOKENS" }] })))) as LLMError).message).toContain("cut off");
      expect(((await kind(new Response("<html>", { status: 200 }))) as LLMError).kind).toBe("bad_response");
    });
    it("a failed fetch is a network error, with a message that does not leak the key", async () => {
      const error = (await kind(new TypeError("Failed to fetch KEY-123"))) as LLMError;
      expect(error.kind).toBe("network");
      expect(error.message).not.toContain("KEY-123");
    });
    it("a request that takes too long is a timeout", async () => {
      vi.useFakeTimers();
      try {
        const p = new GeminiProvider({
          apiKey: "k",
          fetch: (_url, init) => new Promise((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))),
        });
        const pending = p.generate({ ...request, timeoutMs: 1000 }).catch((e: unknown) => e);
        await vi.advanceTimersByTimeAsync(1001);
        expect(((await pending) as LLMError).kind).toBe("timeout");
      } finally {
        vi.useRealTimers();
      }
    });
    it("an aborted signal cancels, without a retry", async () => {
      const abort = new AbortController();
      abort.abort();
      const { p, calls } = provider([ok("{}")]);
      await expect(p.generate(request, abort.signal)).rejects.toMatchObject({ kind: "cancelled" });
      expect(calls).toHaveLength(0);
    });
  });

  describe("retries", () => {
    it("retries network errors, 429 and 5xx up to twice, after about 1 s and 3 s", async () => {
      const { p, calls, sleeps } = provider([fail(503, "busy"), fail(429, "slow down"), ok('{"answer":"ok","n":1}')]);
      expect((await p.generate(request)).data.answer).toBe("ok");
      expect(calls).toHaveLength(3);
      expect(sleeps).toEqual([1000, 3000]);
    });
    it("gives up after the second retry with the last error", async () => {
      const { p, calls } = provider([fail(503, "a"), fail(503, "b"), fail(503, "c"), ok("{}")]);
      await expect(p.generate(request)).rejects.toMatchObject({ kind: "network", status: 503 });
      expect(calls).toHaveLength(3);
    });
    it("honours Retry-After", async () => {
      const { p, sleeps } = provider([fail(429, "slow", { "retry-after": "7" }), ok('{"answer":"ok","n":1}')]);
      await p.generate(request);
      expect(sleeps).toEqual([7000]);
    });
    it.each([400, 401, 403, 404])("does not retry HTTP %i", async (status) => {
      const { p, calls } = provider([fail(status, "no"), ok("{}")]);
      await expect(p.generate(request)).rejects.toBeInstanceOf(LLMError);
      expect(calls).toHaveLength(1);
    });
    it("does not retry a bad answer (the coach's own corrective retry handles it)", async () => {
      const { p, calls } = provider([ok("nope"), ok('{"answer":"ok","n":1}')]);
      await expect(p.generate(request)).rejects.toMatchObject({ kind: "bad_response" });
      expect(calls).toHaveLength(1);
    });
  });
});
