import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AnalysisController } from "@/app/analysis/analysisController";
import { useAnalysis, type AnalysisView } from "@/app/analysis/analysisStore";
import type * as EngineModule from "@/app/analysis/engine";
import { resetRepositoriesForTests } from "@/app/storage";
import { PRESETS } from "@/core/engine/analysis";
import { memoryRepositories, type Repositories } from "@/infra/storage/repositories";
import { FakeLocks } from "../../helpers/fakeLocks";
import { FakeSearcher } from "../../helpers/fakeSearcher";
import { gameFromUci } from "../../helpers/games";

/**
 * Polish 3.1, fix 3 (owner, 2026-12-26): a second tab analysing the same game says another tab is
 * analysing it, and shows the result when that tab finishes, instead of staying "Failed". This is the
 * real analysis store with a fake lock manager standing in for navigator.locks, and a fake engine.
 */
vi.mock("@/app/analysis/engine", async (original) => ({
  ...(await original<typeof EngineModule>()),
  getEnginePool: () => new FakeSearcher(),
}));

const locks = new FakeLocks();
vi.stubGlobal("navigator", { locks, hardwareConcurrency: 4 });

let repos: Repositories;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const game = () => gameFromUci(["e2e4", "e7e5", "g1f3"]);

/** The "other tab": analyses the game to the end and saves it. */
async function otherTabAnalyses(preset: keyof typeof PRESETS = "quick") {
  const g = await game();
  const instance = new AnalysisController({ searcher: () => new FakeSearcher(), analyses: () => Promise.resolve(repos.analyses), onState: () => undefined });
  await instance.start(g, PRESETS[preset]);
}

beforeEach(() => {
  repos = memoryRepositories();
  resetRepositoriesForTests(Promise.resolve(repos));
  useAnalysis.setState({ view: undefined });
  locks.held = true;
});
afterEach(async () => {
  locks.release(); // lets any waiting run end
  await useAnalysis.getState().stop();
  resetRepositoriesForTests();
});

describe("a second tab analysing the same game", () => {
  it("says another tab is analysing it (not Failed), then shows the finished analysis, with no reload", async () => {
    await otherTabAnalyses();
    const g = await game();
    const seen: AnalysisView["status"][] = [];
    const stop = useAnalysis.subscribe((state) => state.view && seen.push(state.view.status));
    const started = useAnalysis.getState().start(g, "quick");
    await vi.waitFor(() => expect(useAnalysis.getState().view?.status).toBe("elsewhere"));
    expect(useAnalysis.getState().view?.error).toBeUndefined();
    locks.release();
    await started;
    stop();
    expect(useAnalysis.getState().view).toMatchObject({ status: "saved", reused: true, preset: "quick" });
    expect(useAnalysis.getState().view?.analysis?.completedCount).toBe(4);
    expect(seen).not.toContain("failed");
    expect(seen).toContain("elsewhere");
  });

  it("shows the controls again (not analysed) when the other tab saved nothing", async () => {
    const g = await game();
    const started = useAnalysis.getState().start(g, "quick");
    await vi.waitFor(() => expect(useAnalysis.getState().view?.status).toBe("elsewhere"));
    locks.release();
    await started;
    expect(useAnalysis.getState().view).toMatchObject({ status: "none", analysis: undefined });
  });

  it("does not replace what is shown now when the wait ends after the user chose another preset", async () => {
    await otherTabAnalyses();
    const g = await game();
    const started = useAnalysis.getState().start(g, "quick");
    await vi.waitFor(() => expect(useAnalysis.getState().view?.status).toBe("elsewhere"));
    await useAnalysis.getState().show(g, "standard"); // the user switched presets while waiting
    expect(useAnalysis.getState().view).toMatchObject({ preset: "standard", status: "none" });
    locks.release();
    await started;
    await pause(20);
    expect(useAnalysis.getState().view).toMatchObject({ preset: "standard", status: "none" });
  });
});
