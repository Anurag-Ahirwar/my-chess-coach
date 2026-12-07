import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useGames } from "@/app/games";
import { STORAGE_WAIT_MS, resetRepositoriesForTests, useStorageStatus } from "@/app/storage";
import type { GameRecord, StoredGame } from "@/core/game/types";
import { memoryRepositories, type Repositories } from "@/infra/storage/repositories";
import { gameFromUci } from "../../helpers/games";

/**
 * Opening a saved game and the Home list with slow or stalled storage (owner decision O5,
 * 2026-12-04): after the storage wait the page says why, and the read keeps going.
 */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => (resolve = res));
  return { promise, resolve };
}
const stored = (game: GameRecord): StoredGame => ({ ...game, schemaVersion: 1, createdAt: 1, updatedAt: 1 });
const state = () => useGames.getState();

beforeEach(() => {
  useGames.setState({ byId: {}, order: [], listLoaded: false, missing: {}, unsaved: {}, slowLoads: {}, listSlow: false });
});
afterEach(() => {
  resetRepositoriesForTests();
  vi.useRealTimers();
});

describe("opening a saved game", () => {
  it("normal storage: no slow flag and no banner", async () => {
    const game = await gameFromUci(["e2e4", "e7e5"]);
    const repos = memoryRepositories();
    await repos.games.put(game, 1);
    resetRepositoriesForTests(Promise.resolve(repos));
    await state().load(game.id, 50);
    expect(state().byId[game.id]).toBeDefined();
    expect(state().slowLoads).toEqual({});
    expect(useStorageStatus.getState().problem).toBeUndefined();
  });

  it("past the wait it is marked slow and the banner says so; it opens when storage answers", async () => {
    const game = await gameFromUci(["d2d4", "d7d5"]);
    const answer = deferred<StoredGame | undefined>();
    const base = memoryRepositories();
    resetRepositoriesForTests(Promise.resolve<Repositories>({ ...base, games: { ...base.games, get: () => answer.promise } }));
    const done = state().load(game.id, 20);
    await vi.waitFor(() => expect(state().slowLoads).toEqual({ [game.id]: true }));
    expect(useStorageStatus.getState().problem).toMatchObject({ kind: "slow" });
    expect(state().missing).toEqual({}); // slow is not "not found"
    answer.resolve(stored(game));
    await done;
    expect(state().byId[game.id]).toBeDefined();
    expect(state().slowLoads).toEqual({});
  });

  it("storage that answers late with nothing: not found, and no longer slow", async () => {
    const answer = deferred<StoredGame | undefined>();
    const base = memoryRepositories();
    resetRepositoriesForTests(Promise.resolve<Repositories>({ ...base, games: { ...base.games, get: () => answer.promise } }));
    const done = state().load("pgn:none", 20);
    await vi.waitFor(() => expect(state().slowLoads).toEqual({ "pgn:none": true }));
    answer.resolve(undefined);
    await done;
    expect(state().missing).toEqual({ "pgn:none": true });
    expect(state().slowLoads).toEqual({});
  });

  it("a copy imported while storage was slow is kept when the stored one arrives", async () => {
    const game = await gameFromUci(["c2c4", "e7e5"]);
    const answer = deferred<StoredGame | undefined>();
    const base = memoryRepositories();
    resetRepositoriesForTests(Promise.resolve<Repositories>({ ...base, games: { ...base.games, get: () => answer.promise } }));
    const done = state().load(game.id, 20);
    const imported = { ...game, warnings: ["imported now"] };
    useGames.setState((s) => ({ byId: { ...s.byId, [game.id]: imported } }));
    answer.resolve(stored(game));
    await done;
    expect(state().byId[game.id]).toBe(imported);
  });

  it("waits STORAGE_WAIT_MS (3 s) by default before saying storage is slow", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    resetRepositoriesForTests(new Promise<Repositories>(() => undefined));
    void state().load("pgn:x");
    await vi.advanceTimersByTimeAsync(STORAGE_WAIT_MS - 1);
    expect(state().slowLoads).toEqual({});
    await vi.advanceTimersByTimeAsync(1);
    expect(state().slowLoads).toEqual({ "pgn:x": true });
  });
});

describe("the Home list", () => {
  it("past the wait the list is marked slow; the games appear when storage answers", async () => {
    const game = await gameFromUci(["g1f3", "g8f6"]);
    const answer = deferred<StoredGame[]>();
    const base = memoryRepositories();
    resetRepositoriesForTests(Promise.resolve<Repositories>({ ...base, games: { ...base.games, list: () => answer.promise } }));
    const done = state().loadAll(20);
    await vi.waitFor(() => expect(state().listSlow).toBe(true));
    expect(state().listLoaded).toBe(false);
    answer.resolve([stored(game)]);
    await done;
    expect(state()).toMatchObject({ listLoaded: true, listSlow: false, order: [game.id] });
  });

  it("normal storage: never marked slow", async () => {
    resetRepositoriesForTests(Promise.resolve(memoryRepositories()));
    await state().loadAll(50);
    expect(state()).toMatchObject({ listLoaded: true, listSlow: false });
  });
});
