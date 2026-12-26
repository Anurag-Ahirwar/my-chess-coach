import type { GameSummary, MoveExplanation, PatternNarrative, TrainingPlan } from "./schemas";
import type { CatalogueEntry, MomentFacts, MotifFact, MoveFacts, SummaryFacts } from "./types";

/**
 * Template explanations (design §9): deterministic, built only from the facts, so they are correct by
 * construction but narrow. They use the same CoachText tokens as AI text and go through the same
 * validator in the tests. They are what the coach shows with no key, and when the AI fails.
 */

const LABEL_WORD: Record<string, string> = {
  brilliant: "a brilliant move",
  great: "a great move",
  best: "the best move",
  excellent: "an excellent move",
  good: "a good move",
  book: "a book move",
  forced: "a forced move",
  inaccuracy: "an inaccuracy",
  mistake: "a mistake",
  miss: "a missed chance",
  blunder: "a blunder",
};

const find = (catalogue: readonly CatalogueEntry[], role: CatalogueEntry["role"], index = 0) => catalogue.filter((e) => e.role === role)[index];
const firstOf = (entries: readonly CatalogueEntry[], suffix: string) => entries.find((e) => e.id.endsWith(suffix));

const MOTIF_LESSON: Record<string, string> = {
  allowed_mate: "Before each move, ask whether your opponent has a check or a forcing move that leads to checkmate.",
  missed_mate: "When the opponent's king looks exposed, look at every check first: a forced checkmate is worth finding.",
  bad_capture: "Before capturing, count what each side can take back: a capture is only good if you come out ahead.",
  ignored_threat: "After each opponent move, ask what it threatens before you pick your own move.",
  hanging_piece: "Before moving, check that every piece of yours is protected or safe from capture.",
  fork: "Before moving, look at the squares your opponent's knight and pawns can jump to: can they attack two things at once?",
  missed_fork: "Look for a move that attacks two pieces at once; the opponent can only save one.",
  missed_capture: "Before a quiet move, check whether you can win material by capturing.",
  late_castling: "Castle early to keep your king safe and bring your rook into play.",
  opening_deviation: "In the opening, follow known theory for as long as you know it and look up where you left it.",
  time_trouble: "Keep an eye on the clock: a quick safe move beats a long think that leaves you short of time.",
};

/** What happened, from the supplied motif facts only. */
function motifSentence(motif: MotifFact, facts: MoveFacts["moveCatalog"]): string | undefined {
  const squares = (motif.squares ?? []).slice(0, 3).map((s) => `[[sq:${s}]]`);
  const withMove = motif.moveId ? `[[m:${motif.moveId}]]` : undefined;
  const reply = find(facts, "refutation");
  switch (motif.id) {
    case "allowed_mate":
      return `After [[m:P]], your opponent can force checkmate${reply ? `, starting with [[m:${reply.id}]]` : ""}.`;
    case "missed_mate":
      return `There was a forced checkmate here${find(facts, "best") ? `, starting with [[m:${find(facts, "best")!.id}]]` : ""}.`;
    case "hanging_piece":
      return squares.length ? `After [[m:P]], a piece on ${squares.join(" or ")} could be captured for free${withMove ? ` with ${withMove}` : ""}.` : `After [[m:P]], a piece could be captured for free${withMove ? ` with ${withMove}` : ""}.`;
    case "bad_capture":
      return "This capture loses more material than it wins once your opponent recaptures.";
    case "ignored_threat":
      return "Your opponent's last move created a threat that this move did not deal with.";
    case "fork":
      return `After [[m:P]], your opponent can attack two pieces at once${withMove ? ` with ${withMove}` : ""}${squares.length ? `, hitting ${squares.join(" and ")}` : ""} (a fork).`;
    case "missed_fork":
      return `You could have attacked two pieces at once${withMove ? ` with ${withMove}` : ""}${squares.length ? `, hitting ${squares.join(" and ")}` : ""} (a fork).`;
    case "missed_capture":
      return motif.recapture
        ? `A capture${withMove ? ` (${withMove})` : ""} could have won material, even after your opponent takes back.`
        : `A piece could have been won for nothing${withMove ? ` with ${withMove}` : ""}.`;
    case "late_castling":
      return "Your king was still in the centre well after the opening and you had not castled.";
    case "opening_deviation":
      return "This move left known opening theory and it cost you.";
    case "time_trouble":
      return "This move was played with very little time left on your clock.";
    default:
      return undefined;
  }
}

/** The mover's own side: facts are written for the player, but a move of the opponent is described neutrally. */
export function explainMoveTemplate(facts: MoveFacts): MoveExplanation {
  const { moment, moveCatalog } = facts;
  const label = moment.label;
  const word = label ? (LABEL_WORD[label] ?? "a move") : undefined;
  const best = find(moveCatalog, "best");
  const bestLine = moveCatalog.filter((e) => e.role === "best_line");
  const reply = find(moveCatalog, "refutation");
  const played = find(moveCatalog, "played");
  const playedIsBest = best !== undefined && played !== undefined && best.san === played.san;

  const headline = word ? `[[m:P]] was ${word}.` : "[[m:P]]";
  const sentences: string[] = [];
  for (const motif of moment.motifs) {
    const sentence = motifSentence(motif, moveCatalog);
    if (sentence) sentences.push(sentence);
  }
  if (sentences.length === 0 && reply && label && ["blunder", "mistake", "miss", "inaccuracy"].includes(label)) {
    sentences.push(`Your opponent's best reply was [[m:${reply.id}]].`);
  }
  if (sentences.length === 0 && (!label || !["blunder", "mistake", "miss", "inaccuracy"].includes(label))) {
    sentences.push(playedIsBest ? "This is the move the engine also preferred." : "The engine found no problem with this move.");
  }
  const whyBest =
    best && !playedIsBest
      ? `The engine's best move was [[m:${best.id}]]${bestLine[0] ? `, and the line continues [[m:${bestLine[0].id}]]` : ""}.`
      : undefined;

  const motifLesson = moment.motifs.map((m) => MOTIF_LESSON[m.id]).find((l) => l !== undefined);
  const keyIdea =
    motifLesson ??
    (label && ["blunder", "mistake", "miss", "inaccuracy"].includes(label)
      ? "Before you move, check what your opponent's best reply would do."
      : "Keep checking your opponent's threats before each move.");

  const keyMoves: MoveExplanation["keyMoves"] = [{ moveId: "P", role: "mistake" }];
  if (best && !playedIsBest) keyMoves.push({ moveId: best.id, role: "best" });
  if (reply && (label === "blunder" || label === "mistake" || label === "miss")) keyMoves.push({ moveId: reply.id, role: "punishment" });
  if (playedIsBest) keyMoves.splice(0, 1, { moveId: "P", role: "best" });

  return {
    headline,
    whatHappened: sentences.join(" "),
    ...(whyBest ? { whyBestIsBetter: whyBest } : {}),
    keyIdea,
    keyMoves,
    motifIdsUsed: [...new Set(moment.motifs.map((m) => m.id))].slice(0, 5),
  };
}

const PHASE_NAMES: Record<string, string> = { opening: "the opening", middlegame: "the middlegame", endgame: "the endgame" };

function momentNote(moment: MomentFacts): string {
  const p = firstOf(moment.moveCatalog, ".P");
  const best = firstOf(moment.moveCatalog, ".B1");
  const label = LABEL_WORD[moment.label] ?? "a move";
  const sentences = [`${p ? `[[m:${p.id}]]` : "This move"} was ${label}.`];
  const motif = moment.motifs.map((m) => motifSentenceForMoment(m, moment)).find((s) => s !== undefined);
  if (motif) sentences.push(motif);
  else if (best && best.san !== p?.san) sentences.push(`The engine preferred [[m:${best.id}]].`);
  return sentences.join(" ");
}

function motifSentenceForMoment(motif: MotifFact, moment: MomentFacts): string | undefined {
  const refutation = firstOf(moment.moveCatalog, ".R1");
  const best = firstOf(moment.moveCatalog, ".B1");
  const p = firstOf(moment.moveCatalog, ".P");
  const squares = (motif.squares ?? []).slice(0, 2).map((s) => `[[sq:${s}]]`).join(" and ");
  switch (motif.id) {
    case "allowed_mate":
      return `It allowed a forced checkmate${refutation ? `, starting with [[m:${refutation.id}]]` : ""}.`;
    case "missed_mate":
      return `It missed a forced checkmate${best ? `, starting with [[m:${best.id}]]` : ""}.`;
    case "hanging_piece":
      return `It left a piece${squares ? ` on ${squares}` : ""} to be captured for free${p ? "" : ""}.`;
    case "fork":
      return `It walked into a fork${squares ? ` of ${squares}` : ""}.`;
    case "missed_fork":
      return "It missed a chance to attack two pieces at once.";
    case "missed_capture":
      return motif.recapture ? "It missed a capture that wins material." : "It missed a free capture.";
    case "bad_capture":
      return "It was a capture that lost material.";
    case "ignored_threat":
      return "It ignored a threat from the last move.";
    case "time_trouble":
      return "It was played with little time left.";
    default:
      return undefined;
  }
}

export function summaryTemplate(facts: SummaryFacts): GameSummary {
  const mine = facts.keyMoments.filter((m) => m.by === "player");
  const mistakes = mine.filter((m) => ["blunder", "miss", "mistake"].includes(m.label));
  const turning = facts.keyMoments.filter((m) => m.isTurningPoint);
  const weakest = facts.weakestPhase ? PHASE_NAMES[facts.weakestPhase] : undefined;
  const overview =
    mistakes.length === 0
      ? "The engine found no serious mistake in the moments it checked."
      : `The engine marked ${mistakes.length} serious ${mistakes.length === 1 ? "mistake" : "mistakes"} of yours${weakest ? `; your weakest phase was ${weakest}` : ""}.`;
  const phases: GameSummary["phases"] = {};
  for (const phase of ["opening", "middlegame", "endgame"] as const) {
    const inPhase = mine.filter((m) => m.phase === phase && ["blunder", "miss", "mistake"].includes(m.label));
    if (inPhase.length > 0) phases[phase] = { note: `${inPhase.length} serious ${inPhase.length === 1 ? "mistake" : "mistakes"} in ${PHASE_NAMES[phase]}.` };
  }
  const motifIds = [...new Set(mine.flatMap((m) => m.motifs.map((x) => x.id)))];
  const improvements = motifIds
    .map((id) => MOTIF_LESSON[id])
    .filter((l): l is string => l !== undefined)
    .slice(0, 3)
    .map((detail) => ({ title: detail.split(":")[0]!.slice(0, 60).replace(/[.]$/, ""), detail }));
  const fillers = [
    { title: "Check threats", detail: "Before each move, ask what your opponent's last move threatens." },
    { title: "Check your pieces", detail: "Before each move, make sure none of your pieces can be captured for free." },
    { title: "Look for checks", detail: "Look at every check and capture first: they decide most games." },
  ];
  while (improvements.length < 3) improvements.push(fillers[improvements.length]!);
  return {
    overview,
    strongestMoments: [],
    biggestMistakes: mistakes.slice(0, 3).map((m) => ({ ply: m.ply, note: momentNote(m) })),
    turningPoints: turning.slice(0, 3).map((m) => ({ ply: m.ply, note: momentNote(m) })),
    phases,
    improvements,
  };
}

export interface PatternSummary {
  motif: string;
  /** The plain-language name shown on the Patterns page. */
  name: string;
  level: "emerging" | "established";
  occurrences: number;
  games: number;
  totalGames: number;
}

export function patternNarrativeTemplate(patterns: readonly PatternSummary[]): PatternNarrative {
  const top = patterns.slice(0, 5);
  return {
    overview:
      top.length === 0
        ? "No repeated pattern has shown up yet."
        : `The patterns below repeat across your games, ranked by how much they cost you. ${top[0]!.name} costs you the most.`,
    patterns: top.map((p) => ({
      motif: p.motif,
      text: `${p.name}: ${p.occurrences} ${p.occurrences === 1 ? "time" : "times"} in ${p.games} of ${p.totalGames} games${p.level === "established" ? ", often enough that it is a recurring weakness" : ", a possible pattern worth watching"}. ${MOTIF_LESSON[p.motif] ?? ""}`.trim(),
    })),
    focus: top.length === 0 ? "Analyse more games to see patterns." : `Start with ${top[0]!.name.toLowerCase()}.`,
  };
}

export interface DrillCandidate {
  id: string;
  motif: string;
  kind: "positions" | "puzzles" | "opening";
  /** What it is, in the app's words: "Your own positions: hanging pieces". */
  title: string;
}

export function trainingPlanTemplate(drills: readonly DrillCandidate[]): TrainingPlan {
  return { items: drills.slice(0, 5).map((d) => ({ drillId: d.id, text: d.title })) };
}
