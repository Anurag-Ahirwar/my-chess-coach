import { useMemo, useState } from "react";
import { Link } from "react-router";
import type { CoachResult } from "@/app/coach/coachService";
import { previewText, useCoach, type SentPreview } from "@/app/coach/coachStore";
import { useCoachKey } from "@/app/coach/keyStore";
import { usePreferences } from "@/app/prefs";
import { patternPrompt, planPrompt, type PatternFacts, type PlanFacts } from "@/core/coach/prompts";
import { drillCandidates, patternSummaries } from "@/core/coach/drills";
import type { PatternNarrative, TrainingPlan } from "@/core/coach/schemas";
import { patternNarrativeTemplate, trainingPlanTemplate } from "@/core/coach/templates";
import type { PatternReport, PracticePlan } from "@/core/stats";
import { motifName } from "../../review/motifs";
import { Button, Card } from "../primitives";
import { SentPreviewBox } from "./SentPreviewBox";

/** The drill's place on the page: the pattern's card holds the positions, puzzles and opening links. */
const drillAnchor = (drillId: string, motif: string) => `#claim-${drillId.startsWith("opening:") ? motif : drillId.split(":")[1] ?? motif}`;

/**
 * The coach's reading of the Patterns page: what the patterns say and a short training plan. Both come only from
 * patterns that passed the evidence gate and from drills the app built; an AI can reword and choose, nothing else.
 */
export function CoachPatterns({ report, practice }: { report: PatternReport; practice: readonly PracticePlan[] }) {
  const level = usePreferences((s) => s.coachLevel);
  const consent = usePreferences((s) => s.coachConsent);
  const update = usePreferences((s) => s.update);
  const hasKey = useCoachKey((s) => s.apiKey !== "");
  const describe = useCoach((s) => s.describePatterns);
  const plan = useCoach((s) => s.planTraining);
  const [asking, setAsking] = useState<SentPreview | undefined>(undefined);

  const patterns = useMemo(() => patternSummaries(report.claims, motifName), [report.claims]);
  const drills = useMemo(() => drillCandidates(report.claims, practice, motifName), [report.claims, practice]);
  const patternFacts = useMemo<PatternFacts>(() => ({ task: "describe_patterns", level, patterns }), [level, patterns]);
  const planFacts = useMemo<PlanFacts>(() => ({ task: "training_plan", level, patterns, drills }), [level, patterns, drills]);
  const signature = patterns.map((p) => `${p.motif}${p.level[0]}${p.occurrences}`).join(",") + "|" + drills.map((d) => d.id).join(",");
  const narrativeKey = `patterns:${level}:${signature}`;
  const planKey = `plan:${level}:${signature}`;
  const narrativeEntry = useCoach((s) => s.entries[narrativeKey]);
  const planEntry = useCoach((s) => s.entries[planKey]);

  const narrativeResult = narrativeEntry?.result as CoachResult<PatternNarrative> | undefined;
  const planResult = planEntry?.result as CoachResult<TrainingPlan> | undefined;
  const narrativeAi = narrativeResult?.source === "llm" ? narrativeResult : undefined;
  const planAi = planResult?.source === "llm" ? planResult : undefined;
  const narrative = useMemo(() => narrativeAi?.value ?? patternNarrativeTemplate(patterns), [narrativeAi, patterns]);
  const trainingPlan = useMemo(() => planAi?.value ?? trainingPlanTemplate(drills), [planAi, drills]);
  if (patterns.length === 0) return null;

  const loading = narrativeEntry?.status === "loading" || planEntry?.status === "loading";
  const send = () => {
    setAsking(undefined);
    void describe(narrativeKey, patternFacts);
    if (drills.length > 0) void plan(planKey, planFacts);
  };
  const ask = () => (consent ? send() : setAsking(previewText(`${patternPrompt(patternFacts).user}\n\n----\n\n${planPrompt(planFacts).user}`)));
  const failed = [narrativeResult, planResult].find((r) => r?.source === "template" && r.reason !== "no_key");
  const names = new Map(patterns.map((p) => [p.motif, p.name]));
  const drillById = new Map(drills.map((d) => [d.id, d]));

  return (
    <Card title="Coach's reading">
      <div className="flex flex-col gap-3 text-sm" data-testid="coach-patterns" data-source={narrativeAi || planAi ? "llm" : "template"}>
        <p className="text-xs text-muted" data-testid="coach-patterns-source">
          {narrativeAi || planAi ? "Worded by an AI from the patterns below. The patterns and drills were chosen by the app." : "Built-in reading, made from the patterns below with no AI."}
        </p>
        <p>{narrative.overview}</p>
        {narrative.patterns.length > 0 && (
          <ul className="flex flex-col gap-1">
            {narrative.patterns.map((p) => (
              <li key={p.motif}>
                <span className="font-medium">{names.get(p.motif) ?? p.motif}: </span>
                {p.text}
              </li>
            ))}
          </ul>
        )}
        <p>
          <span className="font-medium">Start with: </span>
          {narrative.focus}
        </p>
        {trainingPlan.items.length > 0 && (
          <div>
            <h3 className="font-medium">Training plan</h3>
            <ol className="mt-1 list-decimal pl-5" data-testid="training-plan">
              {trainingPlan.items.map((item) => {
                const drill = drillById.get(item.drillId);
                return (
                  <li key={item.drillId}>
                    {item.text}
                    {drill && (
                      <>
                        {" "}
                        <a className="text-accent underline" href={drillAnchor(drill.id, drill.motif)}>
                          Go to it
                        </a>
                      </>
                    )}
                  </li>
                );
              })}
            </ol>
          </div>
        )}
        {failed?.source === "template" && (
          <p role="status" className="rounded-md border border-border bg-surface-2 px-2 py-1" data-testid="coach-patterns-fallback">
            The AI text is not available{failed.detail ? `: ${failed.detail}` : ""}. Showing the built-in reading.
          </p>
        )}
        {loading ? (
          <p role="status" className="text-muted">Asking the AI…</p>
        ) : hasKey ? (
          !asking && (
            <div>
              <Button onClick={ask} data-testid="patterns-with-ai">
                {narrativeAi ? "Ask again" : "Word this with AI"}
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
