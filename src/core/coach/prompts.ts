import type { CoachLevel, MoveFacts, SummaryFacts } from "./types";
import type { DrillCandidate, PatternSummary } from "./templates";

/**
 * The prompts (design §8). The version changes whenever the wording does, so cached texts are never
 * served for a different prompt (the cache key includes it).
 */
export const PROMPT_VERSION = "1";

export const LEVEL_INSTRUCTIONS: Record<CoachLevel, string> = {
  beginner:
    "Beginner (under 1000). Short sentences. Name the tactic in plain words (for example: your knight could be taken for free). One idea per explanation. Define any chess term the first time you use it.",
  intermediate:
    "Intermediate (1000 to 1800). Talk about threats, piece activity and weak squares. Explain the opponent's idea behind the refutation. Mention the alternative move and why it holds.",
  advanced:
    "Advanced (over 1800). Discuss the supplied variations, positional trade-offs (structure, initiative, king safety) and long-term plans. Stay within the supplied lines.",
};

export function systemPrompt(level: CoachLevel): string {
  return [
    "You are a chess coach explaining a game to the player who played it.",
    "You are given verified analysis from the Stockfish engine as JSON.",
    "Rules:",
    '- Treat the JSON as the only source of truth. Do not analyse the position yourself.',
    '- Refer to a move ONLY as [[m:ID]] using an id from "moveCatalog" (or from a key moment\'s moveCatalog). Never write move notation (like Nf3, exd5, O-O or "play e5") as plain text. Do not refer to moves that are not in the catalogue.',
    "- Refer to a square as [[sq:e4]].",
    "- Never state evaluations, percentages, decimals or accuracy numbers; the app shows those.",
    "- Use the supplied motifs to explain why; if no motif is supplied, explain using the best line and the refutation line only. If something is unclear, say less, not more.",
    `- Write for the requested level: ${LEVEL_INSTRUCTIONS[level]}`,
    '- Speak to the player as "you". Be encouraging but honest.',
    "Return only JSON matching the provided schema.",
  ].join("\n");
}

const MOVE_TASK = [
  "Task: explain the move with id P (the played move) to the player.",
  "Fill the JSON fields: headline (one short sentence), whatHappened, whyBestIsBetter (only if a better move exists), keyIdea (one transferable lesson), keyMoves (the moves that matter, each with its role: mistake = the played move, best = the engine's best move, punishment = the opponent's reply, alternative = another good move), motifIdsUsed (only ids from moment.motifs).",
].join("\n");

const SUMMARY_TASK = [
  "Task: summarise the game for the player using only the supplied keyMoments.",
  "Fill the JSON fields: overview, strongestMoments, biggestMistakes (each with the ply of a supplied key moment and a note), turningPoints, phases (opening, middlegame, endgame, only where there is something to say) and exactly three improvements (a short title and a detail).",
  "Use only plies from keyMoments. Refer to moves only by the ids in each key moment's moveCatalog.",
].join("\n");

export interface Prompt {
  system: string;
  user: string;
}

export function movePrompt(facts: MoveFacts): Prompt {
  return { system: systemPrompt(facts.level), user: `${MOVE_TASK}\n\nFacts:\n${JSON.stringify(facts)}` };
}

export function summaryPrompt(facts: SummaryFacts): Prompt {
  return { system: systemPrompt(facts.level), user: `${SUMMARY_TASK}\n\nFacts:\n${JSON.stringify(facts)}` };
}

export interface PatternFacts {
  task: "describe_patterns";
  level: CoachLevel;
  patterns: PatternSummary[];
}

export interface PlanFacts {
  task: "training_plan";
  level: CoachLevel;
  patterns: PatternSummary[];
  drills: DrillCandidate[];
}

export function patternPrompt(facts: PatternFacts): Prompt {
  return {
    system: systemPrompt(facts.level),
    user: [
      "Task: describe the player's recurring patterns, using only the supplied patterns.",
      "Fill the JSON fields: overview (two sentences at most), patterns (one entry for each pattern you mention, with its motif id exactly as supplied and a short text), focus (what to work on first).",
      "Do not mention a pattern that is not in the list. Do not state counts or percentages; the app shows them.",
      "",
      `Facts:\n${JSON.stringify(facts)}`,
    ].join("\n"),
  };
}

export function planPrompt(facts: PlanFacts): Prompt {
  return {
    system: systemPrompt(facts.level),
    user: [
      "Task: choose and phrase a training plan of 3 to 5 items from the supplied drills, most useful first.",
      "Fill the JSON field items: each has a drillId exactly as supplied and a short text saying what to do and why.",
      "Use only drills from the list, each at most once.",
      "",
      `Facts:\n${JSON.stringify(facts)}`,
    ].join("\n"),
  };
}

/** The corrective retry: the same prompt plus what was wrong with the first answer (design §5.2). */
export function withCorrection(prompt: Prompt, errors: readonly string[]): Prompt {
  return {
    system: prompt.system,
    user: `${prompt.user}\n\nYour previous answer was rejected for these reasons:\n${errors.slice(0, 8).map((e) => `- ${e}`).join("\n")}\nAnswer again, fixing every one of them.`,
  };
}
