import { stripTokens, tokenize, type TextPart } from "./tokens";
import type { CatalogueEntry, MoveFacts, SummaryFacts } from "./types";
import type { GameSummary, MoveExplanation, PatternNarrative, TrainingPlan } from "./schemas";

/**
 * The validator (design §7): checks that a coach text refers only to moves of the catalogue, writes no
 * move notation or evaluation of its own, and mentions only what it was given. It does NOT check that a
 * description of a move is true (§7.3): that stays a documented limit, reduced by supplying motif evidence.
 */

export type Validation = { ok: true } | { ok: false; errors: string[] };

const verdict = (errors: string[]): Validation => (errors.length === 0 ? { ok: true } : { ok: false, errors });

// Notation that can only be a move, never a bare square (§7.2 check 4).
const MOVE_NOTATION: [RegExp, string][] = [
  [/(?<![\w-])(?:O-O(?:-O)?|0-0(?:-0)?)(?![\w-])/, "castling written as text"],
  [/\b[KQRBN][a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?(?![\w])/, "a piece move written as text"],
  [/\b[a-h]x[a-h][1-8]/, "a pawn capture written as text"],
  [/\b[a-h][18]=?[QRBN]\b/, "a promotion written as text"],
  [/\b[a-h][1-8][+#]/, "a move with check or mate written as text"],
  [/\b\d+\.(?=[a-hKQRBNO0][a-h1-8xO-])/, "move-number notation"],
  [/\b\d+\.\.\.\s*[a-hKQRBNO]/, "move-number notation"],
];
// A pawn push written as a bare square after a move verb (a heuristic, §7.2 check 5, §7.3 limit 3).
const BARE_PAWN_MOVE = /\b(?:play|played|playing|push|pushed|advance|advanced|move to|answer with|respond with)\s+(?:the\s+)?([a-h][1-8])\b/i;
// Evaluation-like numbers (§7.2 check 7): the app renders every number from engine data.
const EVAL_NUMBERS: [RegExp, string][] = [
  [/[+\-−]\s?\d+\.\d{1,2}\b/, "an evaluation"],
  [/\b\d+\.\d{1,2}\b/, "a decimal number"],
  [/\d+(?:\.\d+)?\s?%/, "a percentage"],
  [/centipawn/i, "centipawns"],
  [/\bcp\b/i, "centipawns"],
  [/accuracy of \d+/i, "an accuracy figure"],
  [/\bmate in \d+/i, "a mate distance"],
  [/\bwin(?:ning)? (?:chance|probability|percentage)s? (?:of|at|is|was) \d+/i, "a winning-chance figure"],
];

const GOOD = new Set(["best", "excellent", "good", "book", "great", "brilliant"]);
const BAD = new Set(["blunder", "mistake", "miss", "inaccuracy"]);
const PRAISE = /\b(brilliant|excellent|great|fantastic|superb|strong move|good move|best move you)\b/i;
const CRITICISM = /\b(blunder|mistake|error|terrible|awful|losing move)\b/i;

export interface TextContext {
  /** The ids a text may refer to. */
  ids: ReadonlySet<string>;
}

/** The checks every prose field goes through. Returns the parts too, for the structured checks. */
export function checkText(field: string, text: string, ctx: TextContext): { errors: string[]; parts: TextPart[] } {
  const errors: string[] = [];
  const result = tokenize(text);
  if (!result.ok) return { errors: [`${field}: ${result.error}`], parts: [] };
  for (const part of result.parts) {
    if (part.kind === "move" && !ctx.ids.has(part.id)) errors.push(`${field}: the move "${part.id}" is not in the move catalogue.`);
  }
  const bare = stripTokens(result.parts);
  for (const [pattern, what] of MOVE_NOTATION) {
    const match = pattern.exec(bare);
    if (match) errors.push(`${field}: ${what} ("${match[0]}"); write moves as [[m:ID]] tokens.`);
  }
  const verb = BARE_PAWN_MOVE.exec(bare);
  if (verb) errors.push(`${field}: "${verb[0]}" names a move as a bare square; write moves as [[m:ID]] tokens.`);
  for (const [pattern, what] of EVAL_NUMBERS) {
    const match = pattern.exec(bare);
    if (match) errors.push(`${field}: contains ${what} ("${match[0]}"); the app shows every number, so write none.`);
  }
  return { errors, parts: result.parts };
}

const idsOf = (catalogue: readonly CatalogueEntry[]) => new Set(catalogue.map((e) => e.id));

/** `mistake` ↔ played, `best` ↔ best, `punishment` ↔ refutation, `alternative` ↔ second best or a later move of the best line. */
function roleMatches(role: string, entry: CatalogueEntry, catalogue: readonly CatalogueEntry[]): boolean {
  switch (role) {
    case "mistake":
      return entry.role === "played";
    case "best":
      // The played move is also the best move when the engine's best move is the same move.
      return entry.role === "best" || (entry.role === "played" && catalogue.some((e) => e.role === "best" && e.san === entry.san));
    case "punishment":
      return entry.role === "refutation";
    case "alternative":
      return entry.role === "second_best" || entry.role === "best_line";
    default:
      return false;
  }
}

export function validateMoveExplanation(output: MoveExplanation, facts: MoveFacts): Validation {
  const ctx = { ids: idsOf(facts.moveCatalog) };
  const errors: string[] = [];
  const fields: [string, string | undefined][] = [
    ["headline", output.headline],
    ["whatHappened", output.whatHappened],
    ["whyBestIsBetter", output.whyBestIsBetter],
    ["keyIdea", output.keyIdea],
  ];
  for (const [field, text] of fields) if (text !== undefined) errors.push(...checkText(field, text, ctx).errors);
  const byId = new Map(facts.moveCatalog.map((e) => [e.id, e]));
  for (const key of output.keyMoves) {
    const entry = byId.get(key.moveId);
    if (!entry) errors.push(`keyMoves: the move "${key.moveId}" is not in the move catalogue.`);
    else if (!roleMatches(key.role, entry, facts.moveCatalog)) errors.push(`keyMoves: "${key.moveId}" is the ${entry.role.replace("_", " ")} move, not a "${key.role}".`);
  }
  const supplied = new Set(facts.moment.motifs.map((m) => m.id));
  for (const id of output.motifIdsUsed) if (!supplied.has(id)) errors.push(`motifIdsUsed: "${id}" was not supplied.`);
  const label = facts.moment.label;
  if (label && BAD.has(label) && PRAISE.test(stripTokens(tokenOnly(output.headline)))) errors.push(`headline: praises a move labelled ${label}.`);
  if (label && GOOD.has(label) && CRITICISM.test(stripTokens(tokenOnly(output.headline)))) errors.push(`headline: criticises a move labelled ${label}.`);
  return verdict(errors);
}

function tokenOnly(text: string): TextPart[] {
  const r = tokenize(text);
  return r.ok ? r.parts : [];
}

export function validateGameSummary(output: GameSummary, facts: SummaryFacts): Validation {
  const ids = new Set(facts.keyMoments.flatMap((m) => m.moveCatalog.map((e) => e.id)));
  const plies = new Set(facts.keyMoments.map((m) => m.ply));
  const ctx = { ids };
  const errors: string[] = [];
  errors.push(...checkText("overview", output.overview, ctx).errors);
  const moments: [string, { ply: number; note: string }[]][] = [
    ["strongestMoments", output.strongestMoments],
    ["biggestMistakes", output.biggestMistakes],
    ["turningPoints", output.turningPoints],
  ];
  for (const [field, list] of moments) {
    list.forEach((m, i) => {
      if (!plies.has(m.ply)) errors.push(`${field}[${i}]: ply ${m.ply} is not one of the supplied key moments.`);
      errors.push(...checkText(`${field}[${i}]`, m.note, ctx).errors);
    });
  }
  for (const phase of ["opening", "middlegame", "endgame"] as const) {
    const note = output.phases[phase]?.note;
    if (note !== undefined) errors.push(...checkText(`phases.${phase}`, note, ctx).errors);
  }
  output.improvements.forEach((item, i) => {
    errors.push(...checkText(`improvements[${i}].title`, item.title, ctx).errors);
    errors.push(...checkText(`improvements[${i}].detail`, item.detail, ctx).errors);
  });
  return verdict(errors);
}

/** `motifIds` are the patterns the narrative was given; it may mention no other. */
export function validatePatternNarrative(output: PatternNarrative, motifIds: readonly string[], motifNames: readonly string[] = []): Validation {
  const supplied = new Set(motifIds);
  const ctx = { ids: new Set<string>() };
  const errors: string[] = [];
  errors.push(...checkText("overview", output.overview, ctx).errors, ...checkText("focus", output.focus, ctx).errors);
  const seen = new Set<string>();
  output.patterns.forEach((p, i) => {
    if (!supplied.has(p.motif)) errors.push(`patterns[${i}]: "${p.motif}" is not one of the supplied patterns.`);
    if (seen.has(p.motif)) errors.push(`patterns[${i}]: "${p.motif}" is described twice.`);
    seen.add(p.motif);
    errors.push(...checkText(`patterns[${i}]`, p.text, ctx).errors);
  });
  void motifNames;
  return verdict(errors);
}

/** `drillIds` are the candidate drills the code chose; the plan may use no other. */
export function validateTrainingPlan(output: TrainingPlan, drillIds: readonly string[]): Validation {
  const supplied = new Set(drillIds);
  const ctx = { ids: new Set<string>() };
  const errors: string[] = [];
  const seen = new Set<string>();
  output.items.forEach((item, i) => {
    if (!supplied.has(item.drillId)) errors.push(`items[${i}]: "${item.drillId}" is not one of the supplied drills.`);
    if (seen.has(item.drillId)) errors.push(`items[${i}]: "${item.drillId}" is used twice.`);
    seen.add(item.drillId);
    errors.push(...checkText(`items[${i}]`, item.text, ctx).errors);
  });
  return verdict(errors);
}
