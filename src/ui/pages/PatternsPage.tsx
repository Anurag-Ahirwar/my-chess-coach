import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { useBatch } from "@/app/batch/batchStore";
import { buildPatternsView } from "@/app/patterns/patternsService";
import { usePatterns } from "@/app/patterns/patternsStore";
import { usePreferences } from "@/app/prefs";
import type { PatternClaim } from "@/core/stats";
import { CoachPatterns } from "../components/coach/CoachPatterns";
import { BatchControl } from "../components/patterns/BatchControl";
import { PracticeSection, reviewLink } from "../components/patterns/PracticeSection";
import { Button, Card, ErrorMessage } from "../components/primitives";
import { levelName, MOTIF_INFO, motifName, percent, timeClassName } from "../review/motifs";

export function PatternsPage() {
  const username = usePreferences((state) => state.chesscomUsername);
  const status = usePatterns((state) => state.status);
  const loaded = usePatterns((state) => state.loaded);
  const error = usePatterns((state) => state.error);
  const load = usePatterns((state) => state.load);
  const batchStatus = useBatch((state) => state.status);
  const [timeClasses, setTimeClasses] = useState<string[] | undefined>(undefined);

  useEffect(() => {
    if (username) void load(username);
  }, [username, load]);
  // Show the patterns as the batch brings games up to date, and once more when it ends.
  const finished = useBatch((state) => state.progress?.finished ?? 0);
  useEffect(() => {
    if (username && batchStatus !== "running" && batchStatus !== "idle") void load(username);
  }, [batchStatus, username, load]);
  useEffect(() => {
    if (username && batchStatus === "running" && finished > 0 && finished % 10 === 0) void load(username);
  }, [finished, batchStatus, username, load]);

  const view = useMemo(() => (loaded ? buildPatternsView(loaded, timeClasses ? { timeClasses } : {}) : undefined), [loaded, timeClasses]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Your patterns</h1>
        <p className="mt-1 text-muted">
          Mistakes that repeat across your own games, found by the same engine analysis as the game review. Nothing here is guessed: a pattern is shown only
          when it happens often enough to be more than chance.
        </p>
      </div>

      {!username ? <UsernamePrompt /> : <BatchControl username={username} />}

      {username && status === "error" && <ErrorMessage>Your games could not be read: {error}</ErrorMessage>}
      {username && status === "loading" && !view && (
        <p className="text-muted" role="status">
          Reading your analysed games…
        </p>
      )}

      {username && view && (
        <>
          <Summary
            games={view.report.gamesAnalysed}
            notAnalysed={view.notAnalysed}
            notMatched={view.report.gamesNotMatched}
            timeClasses={view.timeClasses}
            selected={timeClasses}
            onChange={setTimeClasses}
          />
          <Claims view={view} presets={loaded?.presets ?? {}} />
        </>
      )}
    </div>
  );
}

function UsernamePrompt() {
  const update = usePreferences((state) => state.update);
  const [name, setName] = useState("");
  return (
    <Card title="Who are you on Chess.com?">
      <p className="text-sm text-muted">
        Patterns are about your own moves, so the app needs to know which player you are. This stays in this browser. You can also set it by finding your
        games on <Link to="/" className="text-accent underline">the Review a game page</Link>.
      </p>
      <form
        className="mt-3 flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const trimmed = name.trim();
          if (trimmed) update({ chesscomUsername: trimmed });
        }}
      >
        <label className="flex flex-col gap-1 text-sm">
          Chess.com username
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="off"
            spellCheck={false}
            className="rounded-md border border-border bg-bg px-2 py-2 text-text"
          />
        </label>
        <Button type="submit" variant="primary" disabled={name.trim() === ""}>
          Use this name
        </Button>
      </form>
    </Card>
  );
}

function Summary({
  games,
  notAnalysed,
  notMatched,
  timeClasses,
  selected,
  onChange,
}: {
  games: number;
  notAnalysed: number;
  notMatched: number;
  timeClasses: string[];
  selected: string[] | undefined;
  onChange: (value: string[] | undefined) => void;
}) {
  const toggle = (timeClass: string) => {
    const current = selected ?? timeClasses;
    const next = current.includes(timeClass) ? current.filter((c) => c !== timeClass) : [...current, timeClass];
    onChange(next.length === 0 || next.length === timeClasses.length ? undefined : next);
  };
  return (
    <Card title="Games counted">
      <p className="text-sm" data-testid="games-counted">
        {games} analysed {games === 1 ? "game" : "games"} of yours{selected ? ` (${selected.map(timeClassName).join(", ")} only)` : ""}.
        {notAnalysed > 0 && ` ${notAnalysed} saved ${notAnalysed === 1 ? "game isn't" : "games aren't"} analysed yet and ${notAnalysed === 1 ? "is" : "are"} left out.`}
        {notMatched > 0 && ` ${notMatched} saved ${notMatched === 1 ? "game doesn't" : "games don't"} include your username and ${notMatched === 1 ? "is" : "are"} left out.`}
      </p>
      {timeClasses.length > 1 && (
        <fieldset className="mt-3">
          <legend className="text-sm text-muted">Time controls</legend>
          <div className="mt-1 flex flex-wrap gap-4">
            {timeClasses.map((timeClass) => (
              <label key={timeClass} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={selected ? selected.includes(timeClass) : true} onChange={() => toggle(timeClass)} />
                {timeClassName(timeClass)}
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </Card>
  );
}

function Claims({ view, presets }: { view: NonNullable<ReturnType<typeof buildPatternsView>>; presets: Readonly<Record<string, string>> }) {
  const { report, practice } = view;
  if (report.claims.length === 0) {
    return (
      <Card title="Patterns">
        <p data-testid="no-patterns">
          {report.moreGamesNeeded !== undefined
            ? `Analyse ${report.moreGamesNeeded} more ${report.moreGamesNeeded === 1 ? "game" : "games"} to look for patterns. With fewer than 10 games a repeat can easily be chance.`
            : `No repeated pattern found in your ${report.gamesAnalysed} games yet. That is good news, or a sign more games are needed.`}
        </p>
      </Card>
    );
  }
  const coveredPct = report.totalWinPctLost > 0 ? Math.max(0, 1 - report.uncoveredWinPctLost / report.totalWinPctLost) : 0;
  return (
    <>
      <CoachPatterns report={report} practice={practice} />
      <ol className="flex flex-col gap-4" data-testid="claims">
        {report.claims.map((claim, index) => (
          <li key={claim.motif} id={`claim-${claim.motif}`}>
            <ClaimCard claim={claim} rank={index + 1} presets={presets} plan={practice.find((p) => p.motif === claim.motif)} />
          </li>
        ))}
      </ol>
      <Card title="About these numbers">
        <ul className="list-disc pl-5 text-sm text-muted">
          <li>Patterns are ranked by how much winning chance they cost you in total, not by how often they happen.</li>
          <li>
            The tactical patterns never overlap: one move gets at most one of them. Late castling, opening and time-trouble patterns can overlap with them,
            so the same mistake can appear under two of them.
          </li>
          <li>
            The patterns above explain about {percent(coveredPct)} of the winning chance lost on your marked moves; the rest has no repeating cause we can
            name.
          </li>
          <li>A &ldquo;possible pattern&rdquo; has appeared a few times; a &ldquo;recurring weakness&rdquo; has appeared often enough that chance is unlikely.</li>
        </ul>
      </Card>
    </>
  );
}

function ClaimCard({ claim, rank, presets, plan }: { claim: PatternClaim; rank: number; presets: Readonly<Record<string, string>>; plan: ReturnType<typeof buildPatternsView>["practice"][number] | undefined }) {
  const info = MOTIF_INFO[claim.motif];
  const phases = Object.entries(claim.byPhase).filter(([, n]) => n && n > 0);
  const classes = Object.entries(claim.byTimeClass).filter(([, n]) => n && n > 0);
  const examples = claim.evidence.slice(0, 5);
  return (
    <Card className="flex flex-col gap-2">
      <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold" data-testid={`claim-${claim.motif}`}>
        <span>
          {rank}. {motifName(claim.motif)}
        </span>
        <span
          className={`rounded-full border px-2 py-0.5 text-xs font-medium ${claim.level === "established" ? "border-danger bg-danger-surface text-danger" : "border-border bg-surface-2 text-text"}`}
        >
          {levelName(claim.level)}
        </span>
      </h2>
      {info && <p className="text-sm text-muted">{info.meaning}</p>}
      <p className="text-sm">
        Happened {claim.occurrences} {claim.occurrences === 1 ? "time" : "times"} in {claim.games} of {claim.totalGamesConsidered} games ({percent(claim.shareOfGames)}),
        about {claim.ratePer100Moves.toFixed(1)} per 100 of your moves. Together these cost about {Math.round(claim.totalWinPctLost)} points of winning chance.
        {claim.motif === "time_trouble" && " Counted over games that have clock times."}
      </p>
      {(phases.length > 0 || classes.length > 0) && (
        <p className="text-sm text-muted">
          {phases.length > 0 && <>By phase: {phases.map(([phase, n]) => `${phase} ${n}`).join(", ")}. </>}
          {classes.length > 1 && <>By time control: {classes.map(([c, n]) => `${timeClassName(c)} ${n}`).join(", ")}.</>}
        </p>
      )}
      {claim.openings && claim.openings.length > 0 && (
        <p className="text-sm text-muted">
          Most often in: {claim.openings.slice(0, 3).map((o) => `${o.name} as ${o.color === "w" ? "White" : "Black"} (${o.occurrences})`).join("; ")}.
        </p>
      )}
      <div className="text-sm">
        <span className="text-muted">Examples: </span>
        <ul className="inline-flex flex-wrap gap-x-3 gap-y-1">
          {examples.map((example, i) => (
            <li key={`${example.gameId}-${example.plyIndex}`}>
              <Link to={reviewLink(example.gameId, example.plyIndex, presets)} className="text-accent underline" aria-label={`${motifName(claim.motif)} example ${i + 1}: move ${example.plyIndex}`}>
                Move {Math.ceil(example.plyIndex / 2)}
                {example.plyIndex % 2 === 0 ? "…" : ""} (game {i + 1})
              </Link>
            </li>
          ))}
        </ul>
      </div>
      {plan && (plan.positions.length > 0 || plan.puzzles.length > 0 || plan.openings.length > 0) && (
        <details>
          <summary className="cursor-pointer text-sm font-medium text-accent">Practise this</summary>
          <PracticeSection plan={plan} presetByGame={presets} />
        </details>
      )}
    </Card>
  );
}
