import { create } from "zustand";
import { startReviewWorker } from "@/infra/review/browserWorker";
import { ReviewWorkerClient } from "@/infra/review/reviewWorkerClient";
import { getRepositories, reportStorageError } from "../storage";
import { loadStatsGames, type LoadedStats } from "./patternsService";

interface PatternsStore {
  status: "idle" | "loading" | "ready" | "error";
  loaded: LoadedStats | undefined;
  /** The username the loaded games were matched for. */
  username: string | undefined;
  error: string | undefined;
  load: (username: string) => Promise<void>;
}

let generation = 0;

/** The owner's games and reviews, read from storage for the Patterns page (computed on the fly, decision Q7). */
export const usePatterns = create<PatternsStore>((set) => ({
  status: "idle",
  loaded: undefined,
  username: undefined,
  error: undefined,

  load: async (username) => {
    const mine = ++generation;
    set({ status: "loading", error: undefined });
    const deriver = new ReviewWorkerClient(startReviewWorker);
    try {
      const repos = await getRepositories();
      const loaded = await loadStatsGames(repos, username, deriver, { onStorageError: reportStorageError });
      if (mine === generation) set({ status: "ready", loaded, username });
    } catch (error) {
      if (mine === generation) set({ status: "error", error: error instanceof Error ? error.message : String(error) });
    } finally {
      deriver.dispose();
    }
  },
}));
