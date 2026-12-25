import Dexie from "dexie";
import { IDBKeyRange, indexedDB } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { AppDatabase, type ExplanationRecord, type UsageRecord } from "@/infra/storage/db";
import { dexieRepositories, memoryRepositories, type Repositories } from "@/infra/storage/repositories";
import { testDatabase } from "../../helpers/storage";

const explanation = (id: string, gameId = "g1"): ExplanationRecord => ({
  id,
  gameId,
  task: "explain_move",
  provider: "gemini",
  model: "gemini-helium",
  level: "beginner",
  promptVersion: "1",
  createdAt: 5,
  value: { headline: "[[m:P]] was a blunder." },
  usage: { inputTokens: 100, outputTokens: 20 },
  schemaVersion: 1,
});
const usage = (id: string, at: number): UsageRecord => ({ id, at, provider: "gemini", model: "m", task: "explain_move", inputTokens: 10, outputTokens: 5, ok: true, schemaVersion: 1 });

describe("Dexie schema v3 (Phase 5)", () => {
  it("opens a version 2 database with its records intact and adds empty explanations and usage tables", async () => {
    const name = `v2-to-v3-${Date.now()}`;
    const v2 = new Dexie(name, { indexedDB, IDBKeyRange });
    v2.version(1).stores({ games: "id, playedAt, createdAt", rawAnalyses: "id, gameId, completedAt", httpCache: "url, fetchedAt" });
    v2.version(2).stores({ reviews: "[rawAnalysisId+methodologyVersion], gameId" });
    await v2.table("httpCache").put({ url: "u", fetchedAt: 1, body: { games: [] } });
    v2.close();
    const v3 = new AppDatabase(name, { indexedDB, IDBKeyRange });
    await v3.open();
    expect(v3.verno).toBe(3);
    expect(await v3.httpCache.count()).toBe(1);
    expect(await v3.explanations.count()).toBe(0);
    expect(await v3.usage.count()).toBe(0);
    v3.close();
  });
});

describe.each([
  ["IndexedDB", (): Repositories => dexieRepositories(testDatabase(), () => undefined)],
  ["memory", (): Repositories => memoryRepositories()],
])("explanations and usage (%s)", (_name, make) => {
  it("stores and reads an explanation, lists per game, replaces by id", async () => {
    const r = make();
    await r.explanations.put(explanation("a"));
    await r.explanations.put(explanation("b", "g2"));
    expect(await r.explanations.get("a")).toEqual(explanation("a"));
    expect(await r.explanations.get("zzz")).toBeUndefined();
    expect((await r.explanations.listForGame("g1")).map((e) => e.id)).toEqual(["a"]);
    await r.explanations.put({ ...explanation("a"), createdAt: 9 });
    expect((await r.explanations.get("a"))?.createdAt).toBe(9);
  });
  it("refuses an invalid explanation", async () => {
    const r = make();
    await expect(r.explanations.put({ ...explanation("a"), task: "other" } as unknown as ExplanationRecord)).rejects.toMatchObject({ kind: "invalid_record" });
    await expect(r.usage.add({ ...usage("u", 1), inputTokens: -1 })).rejects.toMatchObject({ kind: "invalid_record" });
  });
  it("keeps a usage ledger, read from a time on, oldest first", async () => {
    const r = make();
    await r.usage.add(usage("u2", 20));
    await r.usage.add(usage("u1", 10));
    await r.usage.add(usage("u3", 30));
    expect((await r.usage.since(15)).map((u) => u.id)).toEqual(["u2", "u3"]);
    expect((await r.usage.since(0)).map((u) => u.id)).toEqual(["u1", "u2", "u3"]);
  });
  it("never stores a key or text: the ledger holds counts only", async () => {
    const r = make();
    await r.usage.add(usage("u1", 1));
    expect(Object.keys((await r.usage.since(0))[0]!).sort()).toEqual(["at", "id", "inputTokens", "model", "ok", "outputTokens", "provider", "schemaVersion", "task"]);
  });
});
