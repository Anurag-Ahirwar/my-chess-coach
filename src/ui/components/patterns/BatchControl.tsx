import { useId } from "react";
import { useBatch } from "@/app/batch/batchStore";
import { usePreferences } from "@/app/prefs";
import { Button, Card } from "../primitives";

/**
 * "Analyse my latest games": brings the owner's latest Chess.com games up to date in the background
 * (decision Q2: Quick by default, 50 games). Pausing keeps what is done; starting again carries on.
 */
export function BatchControl({ username, onProgress }: { username: string; onProgress?: () => void }) {
  const sizeId = useId();
  const presetId = useId();
  const batchSize = usePreferences((state) => state.batchSize);
  const batchPreset = usePreferences((state) => state.batchPreset);
  const update = usePreferences((state) => state.update);
  const status = useBatch((state) => state.status);
  const start = useBatch((state) => state.start);
  const pause = useBatch((state) => state.pause);
  const running = status === "running";

  const run = () => void start(username).then(() => onProgress?.());

  return (
    <Card title="Analyse my latest games">
      <p className="text-sm text-muted">
        Patterns come from your own games, so they need analysis. This analyses your latest games from Chess.com one after another, in the background
        of this page. You can pause and carry on later; nothing is repeated.
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label htmlFor={sizeId} className="flex flex-col gap-1 text-sm">
          Games
          <input
            id={sizeId}
            type="number"
            min={1}
            max={200}
            value={batchSize}
            disabled={running}
            onChange={(event) => {
              const value = Number(event.target.value);
              if (Number.isFinite(value)) update({ batchSize: Math.max(1, Math.min(200, Math.round(value))) });
            }}
            className="w-24 rounded-md border border-border bg-bg px-2 py-2 text-text"
          />
        </label>
        <label htmlFor={presetId} className="flex flex-col gap-1 text-sm">
          Depth
          <select
            id={presetId}
            value={batchPreset}
            disabled={running}
            onChange={(event) => update({ batchPreset: event.target.value === "standard" ? "standard" : "quick" })}
            className="rounded-md border border-border bg-bg px-2 py-2 text-text"
          >
            <option value="quick">Quick (about 6 seconds a game)</option>
            <option value="standard">Standard (slower, deeper)</option>
          </select>
        </label>
        {running ? (
          <Button onClick={pause}>Pause</Button>
        ) : (
          <Button variant="primary" onClick={run}>
            {status === "paused" ? "Resume" : "Analyse"} {batchSize} games
          </Button>
        )}
      </div>
      <BatchStatus />
    </Card>
  );
}

function BatchStatus() {
  const status = useBatch((state) => state.status);
  const progress = useBatch((state) => state.progress);
  if (!progress) return running(status) ? <p className="mt-3 text-sm text-muted" role="status">Looking up your games…</p> : null;
  const { finished, target, current, stage } = progress;
  const parts = [`${progress.analysed} analysed`, `${progress.reused} already done`];
  if (progress.skipped > 0) parts.push(`${progress.skipped} left out (not standard chess, too short or unreadable)`);
  if (progress.failed > 0) parts.push(`${progress.failed} failed`);
  return (
    <div className="mt-3 flex flex-col gap-1 text-sm" role="status" data-testid="batch-status">
      {status === "running" && (
        <>
          <progress className="w-full max-w-md" max={target} value={finished} aria-label="Games brought up to date" />
          <span>
            {finished} of {target} games
            {current && stage !== "listing" ? ` — game ${current.number}: ${stage === "reviewing" ? "preparing the review" : `position ${current.positionsDone} of ${current.positionsTotal}`}` : ""}
          </span>
        </>
      )}
      {status === "paused" && <span>Paused at {finished} of {target} games. Press Resume to carry on.</span>}
      {status === "done" && <span>Done: {finished} of {target} games are up to date.</span>}
      {status === "error" && (
        <span role="alert" className="text-danger">
          Stopped: {progress.error ?? "something went wrong"}. What was done is saved. Press the button to try again.
        </span>
      )}
      <span className="text-muted">{parts.join(" · ")}</span>
    </div>
  );
}

const running = (status: string) => status === "running";
