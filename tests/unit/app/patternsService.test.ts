import { describe, expect, it, vi } from "vitest";
import { runBatch } from "@/app/batch/batchRunner";
import { HIDDEN_MOTIFS, buildPatternsView, loadStatsGames } from "@/app/patterns/patternsService";
import { METHODOLOGY_V1 } from "@/core/methodology/v1";
import { EMPTY_OPENING_INDEX } from "@/core/openings";
import { deriveReview } from "@/core/review";
import type { ChessComGame } from "@/infra/chesscom";
import { memoryRepositories } from "@/infra/storage/repositories";
import { FakeSearcher } from "../../helpers/fakeSearcher";
import { readJsonFixture } from "../../helpers/fixtures";
import { gameFromUci } from "../../helpers/games";

vi.setConfig({ testTimeout: 120_000 });

const source = readJsonFixture<{ games: ChessComGame[] }>("chesscom", "api", "month-hikaru.json").games;
const deriver = { derive: vi.fn((game: Parameters<typeof deriveReview>[0]["game"], raw: Parameters<typeof deriveReview>[0]["raw"]) => Promise.resolve(deriveReview({ game, raw, index: EMPTY_OPENING_INDEX, config: METHODOLOGY_V1 }))) };

async function prepared() {
  const repos = memoryRepositories();
  await runBatch(
    {
      client: { getArchives: () => Promise.resolve([{ year: 2026, month: 9, url: "a" }]), getMonthGames: () => Promise.resolve({ games: source, skipped: 0 }) },
      repositories: () => Promise.resolve(repos),
      searcher: () => new FakeSearcher(),
      deriver,
      saveGame: async (record) => void (await repos.games.put(record, 1)),
      yieldToMain: () => Promise.resolve(),
    },
    { username: "hikaru", count: 3, preset: "quick", signal: new AbortController().signal, onProgress: () => undefined },
  );
  return repos;
}

describe("the owner's statistics, read from storage", () => {
  it("loads the owner's analysed games with their reviews, and counts the rest", async () => {
    const repos = await prepared();
    await repos.games.put(await gameFromUci(["e2e4", "e7e5"]), 2); // a game of someone else, saved in this browser
    const loaded = await loadStatsGames(repos, "Hikaru", deriver);
    expect(loaded.games).toHaveLength(3);
    expect(loaded.notMatched).toBe(1);
    expect(loaded.notAnalysed).toBe(0);
    for (const g of loaded.games) {
      expect(g.review.methodologyVersion).toBe(METHODOLOGY_V1.version);
      expect(g.timeClass).toBe("blitz");
      expect(["w", "b"]).toContain(g.owner);
    }
  });

  it("matches the username ignoring case, and finds nothing for another name", async () => {
    const repos = await prepared();
    expect((await loadStatsGames(repos, "HIKARU", deriver)).games).toHaveLength(3);
    const other = await loadStatsGames(repos, "somebody-else", deriver);
    expect(other.games).toEqual([]);
    expect(other.notMatched).toBe(3);
  });

  it("a saved game without a complete analysis is counted as not analysed, not guessed", async () => {
    const repos = await prepared();
    const g = source[0]!; // the oldest: not among the 3 newest the batch handled
    const { importChessComGame } = await import("@/app/importService");
    await repos.games.put(await importChessComGame(g), 3);
    expect(await loadStatsGames(repos, "hikaru", deriver)).toMatchObject({ notAnalysed: 1 });
  });

  it("derives a review that is not cached yet, and caches it", async () => {
    const repos = await prepared();
    const [game] = await repos.games.list();
    const [raw] = await repos.analyses.listForGame(game!.id);
    // Forget the cached reviews by pointing at fresh ones.
    const fresh = memoryRepositories();
    await fresh.games.put(game!, 1);
    await fresh.analyses.save(raw!, 1);
    deriver.derive.mockClear();
    await loadStatsGames(fresh, "hikaru", deriver);
    expect(deriver.derive).toHaveBeenCalledTimes(1);
    expect(await fresh.reviews.get(raw!.id, METHODOLOGY_V1.version)).toBeDefined();
    deriver.derive.mockClear();
    await loadStatsGames(fresh, "hikaru", deriver);
    expect(deriver.derive).not.toHaveBeenCalled(); // from the cache this time
  });

  it("builds the view: below the gates it shows only how many more games are needed", async () => {
    const view = buildPatternsView(await loadStatsGames(await prepared(), "hikaru", deriver), { now: () => 5 });
    expect(view.report).toMatchObject({ gamesAnalysed: 3, moreGamesNeeded: 7, claims: [], generatedAt: 5 });
    expect(view.practice).toEqual([]);
    expect(view.timeClasses).toEqual(["blitz"]);
    // The owner's precision review (2026-12-27): late castling hidden; three more until a fresh sample is approved.
    expect(HIDDEN_MOTIFS).toEqual(["late_castling", "allowed_mate", "missed_capture", "opening_deviation"]);
  });
});
