import { describe, expect, it, vi } from "vitest";
import { MIN_PLIES, runBatch, strongestComplete, type BatchDeps, type BatchProgress } from "@/app/batch/batchRunner";
import { isAnalysisComplete, PRESETS } from "@/core/engine/analysis";
import { METHODOLOGY_V1 } from "@/core/methodology/v1";
import { EMPTY_OPENING_INDEX } from "@/core/openings";
import { deriveReview } from "@/core/review";
import type { ChessComGame } from "@/infra/chesscom";
import { memoryRepositories } from "@/infra/storage/repositories";
import { FakeSearcher, delayedLegalReply } from "../../helpers/fakeSearcher";
import { readJsonFixture } from "../../helpers/fixtures";

/** Batch analysis (Phase 4 Stage 4): idempotent, resumable, cache-reusing. Real games, a fake engine. */
// Whole games are replayed, analysed and reviewed several times per test: slow under coverage.
vi.setConfig({ testTimeout: 120_000 });
const source = readJsonFixture<{ games: ChessComGame[] }>("chesscom", "api", "month-hikaru.json").games;
const NEWEST_FIRST = [...source].sort((a, b) => (b.end_time ?? 0) - (a.end_time ?? 0));

function setup(options: { searcher?: FakeSearcher; games?: ChessComGame[]; months?: number } = {}) {
  const repos = memoryRepositories();
  const searcher = options.searcher ?? new FakeSearcher();
  const games = options.games ?? source;
  const client = {
    getArchives: vi.fn(() => Promise.resolve([{ year: 2026, month: 9, url: "a" }, ...(options.months === 2 ? [{ year: 2026, month: 8, url: "b" }] : [])])),
    getMonthGames: vi.fn((_user: string, _year: number, month: number) => Promise.resolve({ games: month === 9 ? games : [], skipped: 0 })),
  };
  const deps: BatchDeps = {
    client,
    repositories: () => Promise.resolve(repos),
    searcher: () => searcher,
    deriver: { derive: (game, raw) => Promise.resolve(deriveReview({ game, raw, index: EMPTY_OPENING_INDEX, config: METHODOLOGY_V1 })) },
    saveGame: async (record) => void (await repos.games.put(record, 1)),
    yieldToMain: () => Promise.resolve(),
  };
  const run = (count: number, preset: "quick" | "standard" = "quick", signal = new AbortController().signal, onProgress: (p: BatchProgress) => void = () => undefined) =>
    runBatch(deps, { username: "hikaru", count, preset, signal, onProgress });
  return { repos, searcher, client, deps, run };
}

describe("runBatch", () => {
  it("brings the newest N games up to date: saved, analysed to the end, reviewed and cached", async () => {
    const { repos, run, client } = setup();
    const stages: string[] = [];
    const result = await run(4, "quick", undefined, (p) => stages.push(p.stage));
    expect(result).toMatchObject({ stage: "done", finished: 4, target: 4, analysed: 4, reused: 0, failed: 0, skipped: 0 });
    expect(stages[0]).toBe("listing");
    expect(stages).toEqual(expect.arrayContaining(["analysing", "reviewing", "done"]));
    const stored = await repos.games.list();
    expect(stored).toHaveLength(4);
    // The four newest, by end time.
    expect(stored.map((g) => g.source.kind === "chesscom" && g.source.endTime).sort()).toEqual(NEWEST_FIRST.slice(0, 4).map((g) => g.end_time).sort());
    for (const game of stored) {
      const analyses = await repos.analyses.listForGame(game.id);
      expect(analyses).toHaveLength(1);
      expect(isAnalysisComplete(analyses[0]!)).toBe(true);
      expect((await repos.reviews.get(analyses[0]!.id, METHODOLOGY_V1.version))?.review.coverage.complete).toBe(true);
    }
    expect(client.getArchives).toHaveBeenCalledTimes(1);
    expect(client.getMonthGames).toHaveBeenCalledTimes(1); // months are fetched only as far as needed
  });

  it("a second run does no engine work: every game is reused", async () => {
    const { run, searcher } = setup();
    await run(3);
    const requests = searcher.requests.length;
    expect(requests).toBeGreaterThan(0);
    expect(await run(3)).toMatchObject({ stage: "done", finished: 3, analysed: 0, reused: 3 });
    expect(searcher.requests).toHaveLength(requests);
  });

  it("stops when the games run out, and fetches the next month only then", async () => {
    const { run, client } = setup({ months: 2 });
    expect(await run(50)).toMatchObject({ stage: "done", finished: 6, target: 50 });
    expect(client.getMonthGames).toHaveBeenCalledTimes(2);
  });

  it("uses a stronger stored analysis for a Quick batch, and analyses again for a Standard one", async () => {
    const { run, searcher } = setup();
    await run(1, "standard");
    const afterStandard = searcher.requests.length;
    expect(await run(1, "quick")).toMatchObject({ reused: 1, analysed: 0 });
    expect(searcher.requests).toHaveLength(afterStandard);
    const quickFirst = setup();
    await quickFirst.run(1, "quick");
    expect(await quickFirst.run(1, "standard")).toMatchObject({ analysed: 1, reused: 0 });
  });

  it("leaves out games that are not standard chess, are too short, or are not the owner's", async () => {
    const standard = NEWEST_FIRST[0]!;
    const variant: ChessComGame = { ...standard, rules: "chess960", uuid: "variant" };
    const tiny: ChessComGame = { ...standard, uuid: "tiny", pgn: '[Event "x"]\n[White "Hikaru"]\n[Black "player-01"]\n[Result "*"]\n\n1. e4 e5 2. Nf3 *\n' };
    const { run, repos } = setup({ games: [variant, tiny, ...NEWEST_FIRST.slice(0, 2)] });
    expect(await run(2)).toMatchObject({ stage: "done", finished: 2, skipped: 2 });
    expect(await repos.games.list()).toHaveLength(2);
    expect(MIN_PLIES).toBe(9);
  });

  it("pauses at once when stopped, keeps what is done, and a second run carries on without repeating it", async () => {
    const searcher = new FakeSearcher(delayedLegalReply(2));
    const { run, repos } = setup({ searcher });
    const abort = new AbortController();
    const first = await run(4, "quick", abort.signal, (p) => {
      if (p.current && p.current.number === 2 && p.current.positionsDone >= 10) abort.abort();
    });
    expect(first.stage).toBe("paused");
    expect(first.finished).toBe(1);
    // Game 1 is complete and reviewed; game 2 is saved with the positions done so far.
    const [firstGame, partial] = [...(await repos.games.list())].sort((a, b) => a.createdAt - b.createdAt);
    expect(isAnalysisComplete((await repos.analyses.listForGame(firstGame!.id))[0]!)).toBe(true);
    const partials = await repos.analyses.listForGame(partial!.id);
    if (partials[0]) expect(isAnalysisComplete(partials[0])).toBe(false);

    const before = searcher.requests.length;
    const second = await run(4);
    expect(second).toMatchObject({ stage: "done", finished: 4, reused: 1 });
    expect(second.analysed).toBe(3);
    // Positions already analysed are not searched again: fewer than 3 whole games of searches.
    const wholeGames = (await repos.games.list()).slice(1).reduce((sum, g) => sum + g.plies.length + 1, 0);
    expect(searcher.requests.length - before).toBeLessThan(wholeGames);
  });

  it("stops before doing anything when already stopped", async () => {
    const abort = new AbortController();
    abort.abort();
    const { run, repos } = setup();
    expect(await run(3, "quick", abort.signal)).toMatchObject({ stage: "paused", finished: 0 });
    expect(await repos.games.list()).toEqual([]);
  });

  it("reports an error instead of throwing when Chess.com cannot be reached", async () => {
    const { run, deps } = setup();
    deps.client.getArchives = () => Promise.reject(new Error("offline"));
    expect(await run(3)).toMatchObject({ stage: "error", error: "offline", finished: 0 });
  });

  it("counts a game whose analysis fails, and carries on", async () => {
    const searcher = new FakeSearcher((request, index) => (index % 2 === 1 ? new Error("engine hiccup") : delayedLegalReply(0)(request)));
    const { run } = setup({ searcher });
    const result = await run(2);
    expect(result.stage).toBe("done");
    expect(result.finished).toBe(2);
    expect(result.failed).toBeGreaterThan(0);
  });
});

describe("strongestComplete", () => {
  it("prefers the strongest preset among complete analyses, and ignores partial ones", async () => {
    const { run, repos } = setup();
    await run(1, "quick");
    const [game] = await repos.games.list();
    const [quick] = await repos.analyses.listForGame(game!.id);
    const standard = { ...structuredClone(quick!), id: `${quick!.id}-s`, settings: { ...PRESETS.standard } };
    const partial = { ...structuredClone(quick!), id: `${quick!.id}-d`, settings: { ...PRESETS.deep }, completedCount: 1 };
    delete (partial as { completedAt?: number }).completedAt;
    expect(strongestComplete([quick!, standard, partial])?.settings.preset).toBe("standard");
    expect(strongestComplete([partial])).toBeUndefined();
  });
});
