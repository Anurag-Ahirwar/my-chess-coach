import { useState } from "react";
import { Link } from "react-router";
import type { OwnPosition, PracticePlan } from "@/core/stats";
import { motifName } from "@/ui/review/motifs";
import { Button } from "../primitives";
import { ReviewBoard, type BoardArrow } from "../review/ReviewBoard";
import { numberedLine } from "@/ui/review/presentation";

/**
 * Practice from the owner's own patterns, built by code (no AI): "find the better move" on their own
 * positions, plain links to Lichess puzzle themes, and opening repair.
 */
export function PracticeSection({ plan, presetByGame }: { plan: PracticePlan; presetByGame: Readonly<Record<string, string>> }) {
  return (
    <div className="mt-4 flex flex-col gap-4 border-t border-border pt-3" data-testid={`practice-${plan.motif}`}>
      <h4 className="font-semibold">Practise: {motifName(plan.motif).toLowerCase()}</h4>
      {plan.positions.length > 0 && (
        <section aria-label="Your own positions" className="flex flex-col gap-3">
          <p className="text-sm text-muted">Your own positions. Look for the better move, then reveal the engine&apos;s answer.</p>
          <ul className="grid gap-4 sm:grid-cols-2">
            {plan.positions.map((position) => (
              <li key={`${position.gameId}-${position.plyIndex}`}>
                <PositionExercise position={position} presetByGame={presetByGame} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {plan.puzzles.length > 0 && (
        <section aria-label="Puzzles on Lichess" className="flex flex-col gap-1 text-sm">
          <p className="text-muted">Puzzles on the same theme (a plain link to Lichess; this app sends nothing there).</p>
          <ul className="flex flex-wrap gap-3">
            {plan.puzzles.map((puzzle) => (
              <li key={puzzle.theme}>
                <a href={puzzle.url} target="_blank" rel="noreferrer noopener" className="text-accent underline">
                  {puzzle.label} puzzles
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {plan.openings.length > 0 && (
        <section aria-label="Opening repair" className="flex flex-col gap-2 text-sm">
          <p className="text-muted">Openings where you left known theory more than once.</p>
          <ul className="flex flex-col gap-2">
            {plan.openings.map((opening) => (
              <li key={`${opening.eco}-${opening.color}`}>
                <span className="font-medium">
                  {opening.name} as {opening.color === "w" ? "White" : "Black"}
                </span>{" "}
                <span className="text-muted">({opening.occurrences} games)</span>
                <ul className="ml-4 mt-1 list-disc">
                  {opening.examples.map((example) => (
                    <li key={`${example.gameId}-${example.plyIndex}`}>
                      You played <span className="font-mono">{example.playedSan}</span>
                      {example.bookMoves.length > 0 && (
                        <>
                          ; the book moves were <span className="font-mono">{example.bookMoves.join(", ")}</span>
                        </>
                      )}{" "}
                      <Link to={reviewLink(example.gameId, example.plyIndex, presetByGame)} className="text-accent underline">
                        Open the game
                      </Link>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function reviewLink(gameId: string, plyIndex: number, presetByGame: Readonly<Record<string, string>>): string {
  const preset = presetByGame[gameId];
  return `/review/${encodeURIComponent(gameId)}?move=${plyIndex}${preset ? `&preset=${preset}` : ""}`;
}

function PositionExercise({ position, presetByGame }: { position: OwnPosition; presetByGame: Readonly<Record<string, string>> }) {
  const [revealed, setRevealed] = useState(false);
  const arrows: BoardArrow[] = [];
  const best = position.bestUci;
  if (revealed && best) arrows.push({ uci: best, kind: "best" });
  return (
    <div className="flex flex-col gap-2">
      <div className="max-w-xs">
        <ReviewBoard
          fen={position.fen}
          orientation={position.color === "w" ? "white" : "black"}
          label={`${position.color === "w" ? "White" : "Black"} to move. Find the better move.`}
          arrows={arrows}
        />
      </div>
      <p className="text-sm">{position.color === "w" ? "White" : "Black"} to move. In the game you played <span className="font-mono">{position.playedSan}</span>.</p>
      {revealed ? (
        <p className="text-sm" data-testid="exercise-answer">
          {position.bestSan ? (
            <>
              The engine preferred <span className="font-mono font-semibold">{position.bestSan}</span>
              {position.bestLineSan.length > 1 && (
                <>
                  {" "}
                  — <span className="font-mono">{numberedLine(position.fen, position.bestLineSan)}</span>
                </>
              )}
              .
            </>
          ) : (
            "No stored engine move for this position."
          )}{" "}
          <Link to={reviewLink(position.gameId, position.plyIndex, presetByGame)} className="text-accent underline">
            Open the game
          </Link>
        </p>
      ) : (
        <Button onClick={() => setRevealed(true)}>Show the better move</Button>
      )}
    </div>
  );
}
