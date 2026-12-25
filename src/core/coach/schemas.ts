import { z } from "zod";

/** The shapes a coach text must have (design §6). Prose fields are CoachText: plain text with [[m:ID]] and [[sq:e4]] tokens. */

export const MoveId = z.string().regex(/^(P|[BR][1-9]\d?|A1|k\d{1,3}\.(P|B1|R1))$/);
export const CoachText = (max: number) => z.string().min(1).max(max);

export const KEY_MOVE_ROLES = ["mistake", "best", "punishment", "alternative"] as const;

export const MoveExplanationSchema = z.object({
  headline: CoachText(120),
  whatHappened: CoachText(700),
  whyBestIsBetter: CoachText(700).optional(),
  keyIdea: CoachText(240),
  keyMoves: z.array(z.object({ moveId: MoveId, role: z.enum(KEY_MOVE_ROLES) })).max(6),
  motifIdsUsed: z.array(z.string()).max(5),
});
export type MoveExplanation = z.infer<typeof MoveExplanationSchema>;

const Moment = z.object({ ply: z.number().int().positive(), note: CoachText(300) });
const PhaseNote = z.object({ note: CoachText(400) });
export const GameSummarySchema = z.object({
  overview: CoachText(800),
  strongestMoments: z.array(Moment).max(3),
  biggestMistakes: z.array(Moment).max(3),
  turningPoints: z.array(Moment).max(3),
  phases: z.object({ opening: PhaseNote.optional(), middlegame: PhaseNote.optional(), endgame: PhaseNote.optional() }),
  improvements: z.array(z.object({ title: z.string().min(1).max(80), detail: CoachText(300) })).length(3),
});
export type GameSummary = z.infer<typeof GameSummarySchema>;

export const PatternNarrativeSchema = z.object({
  overview: CoachText(600),
  patterns: z.array(z.object({ motif: z.string().min(1).max(40), text: CoachText(400) })).max(6),
  focus: CoachText(300),
});
export type PatternNarrative = z.infer<typeof PatternNarrativeSchema>;

export const TrainingPlanSchema = z.object({
  items: z.array(z.object({ drillId: z.string().min(1).max(60), text: CoachText(240) })).min(1).max(5),
});
export type TrainingPlan = z.infer<typeof TrainingPlanSchema>;
