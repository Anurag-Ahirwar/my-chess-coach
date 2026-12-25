import { create } from "zustand";
import { startReviewWorker } from "@/infra/review/browserWorker";
import { ReviewWorkerClient } from "@/infra/review/reviewWorkerClient";
import { getEnginePool, resolvePoolSize } from "../analysis/engine";
import { browserLocks } from "../analysis/locks";
import { useGames } from "../games";
import { chessComClient } from "../importService";
import { usePreferences } from "../prefs";
import { getRepositories, reportStorageError } from "../storage";
import { runBatch, type BatchProgress } from "./batchRunner";

export type BatchStatus = "idle" | "running" | "paused" | "done" | "error";

interface BatchStore {
  status: BatchStatus;
  progress: BatchProgress | undefined;
  /** Starts, or resumes, bringing the latest games up to date. */
  start: (username: string) => Promise<void>;
  /** Stops after the engine's current positions; what is done stays saved, and starting again carries on. */
  pause: () => void;
}

let abort: AbortController | undefined;

export const useBatch = create<BatchStore>((set, get) => ({
  status: "idle",
  progress: undefined,

  start: async (username) => {
    if (get().status === "running") return;
    const prefs = usePreferences.getState();
    const own = new AbortController();
    abort = own;
    const deriver = new ReviewWorkerClient(startReviewWorker); // its own Worker: the review page's requests never collide with ours
    set({ status: "running", progress: undefined });
    try {
      const result = await runBatch(
        {
          client: chessComClient,
          repositories: getRepositories,
          searcher: () => getEnginePool(resolvePoolSize(prefs.workerCount)),
          deriver,
          saveGame: (record) => useGames.getState().add([record]),
          locks: browserLocks(),
          onStorageError: reportStorageError,
        },
        { username, count: prefs.batchSize, preset: prefs.batchPreset, signal: own.signal, onProgress: (progress) => set({ progress }) },
      );
      set({ status: result.stage === "paused" ? "paused" : result.stage === "error" ? "error" : "done", progress: result });
    } finally {
      deriver.dispose();
      if (abort === own) abort = undefined;
    }
  },

  pause: () => abort?.abort(),
}));
