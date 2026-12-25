import { useMemo, useState } from "react";
import { Link } from "react-router";
import type { CoachResult } from "@/app/coach/coachService";
import { previewSummary, summaryKey, useCoach, type SentPreview } from "@/app/coach/coachStore";
import { useCoachKey } from "@/app/coach/keyStore";
import { usePreferences } from "@/app/prefs";
import { buildSummaryFacts } from "@/core/coach/facts";
import type { GameSummary } from "@/core/coach/schemas";
import { summaryTemplate } from "@/core/coach/templates";
import type { CatalogueView } from "@/core/coach/types";
import type { GameRecord } from "@/core/game/types";
import type { GameReview } from "@/core/review";
import { Button, Card } from "../primitives";
import { CoachText } from "./CoachText";
import { SentPreviewBox } from "./SentPreviewBox";

const PHASES = [
  ["opening", "Opening"],
  ["middlegame", "Middlegame"],
  ["endgame", "Endgame"],
] as const;

/**
 * The game's story in a few moments: a built-in summary (no key needed) and an AI-worded one on request.
 * Only the key moments the app selected are ever described.
 */
export function CoachSummary({ game, review, username, onSelectPly, onShow }: { game: GameRecord; review: GameReview; username: string; onSelectPly: (ply: number) => void; onShow: (view: CatalogueView) => void }) {
  const level = usePreferences((s) => s.coachLevel);
  const consent = usePreferences((s) => s.coachConsent);
  const update = usePreferences((s) => s.update);
  const hasKey = useCoachKey((s) => s.apiKey !== "");
  const entry = useCoach((s) => s.entries[summaryKey(game.id, level)]);
  const summarize = useCoach((s) => s.summarize);
  const [asking, setAsking] = useState<SentPreview | undefined>(undefined);

  const built = useMemo(() => buildSummaryFacts(game, review, level, { username }), [game, review, level, username]);
  const template = useMemo(() => (built ? summaryTemplate(built.facts) : undefined), [built]);
  const catalogue = useMemo(() => {
    const map = new Map<string, CatalogueView>();
    for (const line of built?.lines.values() ?? []) for (const view of line.views) map.set(view.id, view);
    return map;
  }, [built]);
  if (review.coverage.pending > 0 || !built || !template) return null;

  const result = entry?.result as CoachResult<GameSummary> | undefined;
  const ai = result?.source === "llm" ? result : undefined;
  const shown = ai ? ai.value : template;
  const send = () => {
    setAsking(undefined);
    void summarize(game, review, username);
  };
  const ask = () => (consent ? send() : setAsking(previewSummary(game, review, username)));
  const text = (value: string) => <CoachText text={value} catalogue={catalogue} onMove={onShow} />;
  const moments = (title: string, list: GameSummary["strongestMoments"]) =>
    list.length > 0 && (
      <div>
        <h4 className="font-medium">{title}</h4>
        <ul className="mt-1 flex flex-col gap-1">
          {list.map((m) => (
            <li key={m.ply}>
              <button type="button" className="mr-1 text-accent underline" onClick={() => onSelectPly(m.ply)}>
                Go to move {Math.ceil(m.ply / 2)}
              </button>
              {text(m.note)}
            </li>
          ))}
        </ul>
      </div>
    );

  return (
    <Card title="Coach summary">
      <div className="flex flex-col gap-3 text-sm" data-testid="coach-summary" data-source={ai ? "llm" : "template"}>
        <p className="text-xs text-muted" data-testid="coach-summary-source">
          {ai ? `AI wording (${ai.model})${ai.cached ? ", saved" : ""}. The moments were chosen by the app.` : "Built-in summary, made from the engine's facts with no AI."}
        </p>
        <p>{text(shown.overview)}</p>
        {moments("Biggest mistakes", shown.biggestMistakes)}
        {moments("Turning points", shown.turningPoints)}
        {moments("Best moments", shown.strongestMoments)}
        {PHASES.map(([key, name]) => {
          const note = shown.phases[key];
          return note ? (
            <p key={key}>
              <span className="font-medium">{name}: </span>
              {text(note.note)}
            </p>
          ) : null;
        })}
        <div>
          <h4 className="font-medium">Three things to work on</h4>
          <ol className="mt-1 list-decimal pl-5">
            {shown.improvements.map((item) => (
              <li key={item.title}>
                <span className="font-medium">{item.title}. </span>
                {text(item.detail)}
              </li>
            ))}
          </ol>
        </div>
        {result?.source === "template" && result.reason !== "no_key" && (
          <p role="status" className="rounded-md border border-border bg-surface-2 px-2 py-1" data-testid="coach-summary-fallback">
            The AI text is not available{result.detail ? `: ${result.detail}` : ""}. Showing the built-in summary.
          </p>
        )}
        {entry?.status === "loading" ? (
          <p role="status" className="text-muted">Asking the AI…</p>
        ) : hasKey ? (
          !asking && (
            <div>
              <Button onClick={ask} data-testid="summarize-with-ai">
                {ai ? "Ask again" : "Summarise with AI"}
              </Button>
            </div>
          )
        ) : (
          <p className="text-xs text-muted">
            Want this worded by an AI? Add your own Gemini key in the <Link to="/coach" className="text-accent underline">Coach settings</Link>.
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
      </div>
    </Card>
  );
}
