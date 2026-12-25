import type { PatternClaim, PracticePlan } from "@/core/stats";
import type { DrillCandidate, PatternSummary } from "./templates";

/**
 * What the coach is allowed to talk about on the Patterns page: only the patterns the evidence gate lets
 * through (Emerging or Established) and only drills the code built. The AI chooses and words, never invents.
 */

export function patternSummaries(claims: readonly PatternClaim[], nameOf: (motif: PatternClaim["motif"]) => string): PatternSummary[] {
  return claims.map((c) => ({
    motif: c.motif,
    name: nameOf(c.motif),
    level: c.level,
    occurrences: c.occurrences,
    games: c.games,
    totalGames: c.totalGamesConsidered,
  }));
}

const colourName = (c: "w" | "b") => (c === "w" ? "White" : "Black");

/** Drill ids: `positions:<motif>`, `puzzles:<motif>`, `opening:<eco>:<w|b>`. Most useful (highest-ranked pattern) first. */
export function drillCandidates(claims: readonly PatternClaim[], practice: readonly PracticePlan[], nameOf: (motif: PatternClaim["motif"]) => string): DrillCandidate[] {
  const drills: DrillCandidate[] = [];
  const seen = new Set<string>();
  const add = (drill: DrillCandidate) => {
    if (seen.has(drill.id)) return;
    seen.add(drill.id);
    drills.push(drill);
  };
  for (const claim of claims) {
    const plan = practice.find((p) => p.motif === claim.motif);
    if (!plan) continue;
    const name = nameOf(claim.motif).toLowerCase();
    if (plan.positions.length > 0) {
      add({ id: `positions:${claim.motif}`, motif: claim.motif, kind: "positions", title: `Replay your own positions: ${name} (${plan.positions.length} from your games)` });
    }
    if (plan.puzzles.length > 0) {
      add({ id: `puzzles:${claim.motif}`, motif: claim.motif, kind: "puzzles", title: `Solve puzzles on the theme: ${name}` });
    }
    for (const opening of plan.openings.slice(0, 2)) {
      add({ id: `opening:${opening.eco}:${opening.color}`, motif: claim.motif, kind: "opening", title: `Repair your ${opening.name} as ${colourName(opening.color)} (you left the book ${opening.occurrences} times)` });
    }
  }
  return drills;
}
