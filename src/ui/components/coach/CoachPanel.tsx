import { useMemo, useState } from "react";
import { Link } from "react-router";
import type { CoachResult } from "@/app/coach/coachService";
import { moveKey, previewMove, useCoach, type SentPreview } from "@/app/coach/coachStore";
import { useCoachKey } from "@/app/coach/keyStore";
import { usePreferences } from "@/app/prefs";
import { buildMoveFacts } from "@/core/coach/facts";
import type { MoveExplanation } from "@/core/coach/schemas";
import { explainMoveTemplate } from "@/core/coach/templates";
import type { CatalogueView } from "@/core/coach/types";
import type { GameRecord } from "@/core/game/types";
import type { GameReview } from "@/core/review";
import { Button } from "../primitives";
import { CoachText } from "./CoachText";
import { SentPreviewBox } from "./SentPreviewBox";

const REASONS: Record<string, string> = {
  validation_failed: "The AI's answer did not pass the checks",
  provider_error: "The AI could not be reached",
  cancelled: "The request was cancelled",
};

/**
 * The coach for one move: the built-in explanation always (made from the engine's facts, no key), and an
 * AI-worded version on request. Every move in either text is a chip from the engine's own lines.
 */
export function CoachPanel({ game, review, ply, username, onShow }: { game: GameRecord; review: GameReview; ply: number; username: string; onShow: (view: CatalogueView) => void }) {
  const level = usePreferences((s) => s.coachLevel);
  const consent = usePreferences((s) => s.coachConsent);
  const update = usePreferences((s) => s.update);
  const hasKey = useCoachKey((s) => s.apiKey !== "");
  const entry = useCoach((s) => s.entries[moveKey(game.id, ply, level)]);
  const explainWithAi = useCoach((s) => s.explainMove);
  const [asking, setAsking] = useState<SentPreview | undefined>(undefined);
  const [square, setSquare] = useState<string | undefined>(undefined);

  const built = useMemo(() => buildMoveFacts(game, review, ply, level, { username }), [game, review, ply, level, username]);
  const template = useMemo(() => (built ? explainMoveTemplate(built.facts) : undefined), [built]);
  const catalogue = useMemo(() => new Map((built?.line.views ?? []).map((v) => [v.id, v])), [built]);
  if (!built || !template) return null;

  // The entry key names the task and move, so this entry always holds a move explanation.
  const result = entry?.result as CoachResult<MoveExplanation> | undefined;
  const ai = result?.source === "llm" ? result : undefined;
  const shown: MoveExplanation = ai ? ai.value : template;
  const send = () => {
    setAsking(undefined);
    void explainWithAi(game, review, ply, username);
  };
  const ask = () => {
    if (consent) return send();
    setAsking(previewMove(game, review, ply, username));
  };

  return (
    <section aria-label="Coach" className="flex flex-col gap-2 text-sm" data-testid="coach-panel" data-source={ai ? "llm" : "template"}>
      <h3 className="flex flex-wrap items-center gap-2 font-semibold">
        Coach
        <span className="rounded-full border border-border bg-surface-2 px-2 py-0.5 text-xs font-normal" data-testid="coach-source">
          {ai ? `AI wording (${ai.model})${ai.cached ? ", saved" : ""}` : "Built-in explanation"}
        </span>
      </h3>
      <p className="font-medium">
        <CoachText text={shown.headline} catalogue={catalogue} onMove={onShow} onSquare={setSquare} />
      </p>
      <p>
        <CoachText text={shown.whatHappened} catalogue={catalogue} onMove={onShow} onSquare={setSquare} />
      </p>
      {shown.whyBestIsBetter && (
        <p>
          <CoachText text={shown.whyBestIsBetter} catalogue={catalogue} onMove={onShow} onSquare={setSquare} />
        </p>
      )}
      <p className="text-muted">
        <span className="font-medium text-text">Key idea: </span>
        <CoachText text={shown.keyIdea} catalogue={catalogue} onMove={onShow} onSquare={setSquare} />
      </p>
      {square && <p className="sr-only" aria-live="polite">Square {square}</p>}
      <p className="text-xs text-muted">
        {ai
          ? "Written by an AI from the engine's facts; every move shown is one of the engine's lines, but the description of it can still be wrong. Check it on the board."
          : "Made by the app from the engine's facts, with no AI."}
      </p>
      {result?.source === "template" && result.reason !== "no_key" && (
        <p role="status" className="rounded-md border border-border bg-surface-2 px-2 py-1" data-testid="coach-fallback">
          {REASONS[result.reason] ?? "The AI text is not available"}
          {result.detail ? `: ${result.detail}` : ""}. Showing the built-in explanation.
        </p>
      )}
      {entry?.status === "loading" ? (
        <p role="status" className="text-muted">Asking the AI…</p>
      ) : hasKey ? (
        !asking && (
          <div>
            <Button onClick={ask} data-testid="explain-with-ai">
              {ai ? "Ask again" : "Explain with AI"}
            </Button>
          </div>
        )
      ) : (
        <p className="text-xs text-muted">
          Want the explanation worded by an AI? Add your own Gemini key in the <Link to="/coach" className="text-accent underline">Coach settings</Link>.
        </p>
      )}
      {asking && (
        <SentPreviewBox
          preview={asking}
          onConfirm={() => {
            update({ coachConsent: true });
            send();
          }}
          onCancel={() => setAsking(undefined)}
        />
      )}
      {hasKey && !asking && <WhatIsSent game={game} review={review} ply={ply} username={username} />}
    </section>
  );
}

function WhatIsSent({ game, review, ply, username }: { game: GameRecord; review: GameReview; ply: number; username: string }) {
  const [open, setOpen] = useState(false);
  const preview = open ? previewMove(game, review, ply, username) : undefined;
  return (
    <details onToggle={(event) => setOpen((event.target as HTMLDetailsElement).open)}>
      <summary className="cursor-pointer text-xs text-accent">What is sent</summary>
      {preview && <SentPreviewBox preview={preview} />}
    </details>
  );
}
