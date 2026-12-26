import type { MotifId, MotifTag } from "@/core/motifs";
import type { PatternClaim } from "@/core/stats";

/**
 * How motifs are SHOWN (presentation only): plain words for a chess player, no engine jargon. The
 * wording states a fact about the move, never a judgement of the player. Colour is never the only
 * carrier of meaning: every motif has a name.
 */

export interface MotifInfo {
  /** Short name, as a noun phrase ("Hanging pieces"). */
  name: string;
  /** What the pattern means, one sentence. */
  meaning: string;
  /** For the single move: what happened, in the owner's voice-neutral words. */
  moveText: (tag: MotifTag) => string;
}

const squares = (tag: MotifTag): string => (tag.evidence.squares?.length ? ` (${tag.evidence.squares.join(", ")})` : "");

export const MOTIF_INFO: Readonly<Partial<Record<MotifId, MotifInfo>>> = {
  allowed_mate: {
    name: "Allowing a forced checkmate",
    meaning: "A move after which the opponent could force checkmate.",
    moveText: (tag) => `After this move the opponent can force checkmate${tag.evidence.mateIn ? ` in ${tag.evidence.mateIn}` : ""}.`,
  },
  missed_mate: {
    name: "Missing a forced checkmate",
    meaning: "A move that passed up a forced checkmate.",
    moveText: (tag) => `There was a forced checkmate${tag.evidence.mateIn ? ` in ${tag.evidence.mateIn}` : ""} that this move gave up.`,
  },
  bad_capture: {
    name: "Captures that lose material",
    meaning: "A capture that loses more in the exchange than it wins.",
    moveText: (tag) => `${tag.evidence.note ?? "This capture loses material in the exchange."}`,
  },
  ignored_threat: {
    name: "Ignoring a threat",
    meaning: "The opponent's last move threatened something, and the reply did not deal with it.",
    moveText: (tag) => `${tag.evidence.note ?? "The opponent's last move created a threat that this move did not deal with."}`,
  },
  hanging_piece: {
    name: "Hanging pieces",
    meaning: "A piece left where it can be captured for free.",
    moveText: (tag) => `A piece${squares(tag)} was left where it could be captured for free.`,
  },
  fork: {
    name: "Walking into forks",
    meaning: "A move after which one enemy piece attacks two of yours at once.",
    moveText: (tag) => `After this move the opponent could attack two pieces at once${tag.evidence.moveSan ? ` with ${tag.evidence.moveSan}` : ""}${squares(tag)}.`,
  },
  missed_fork: {
    name: "Missed forks",
    meaning: "A chance to attack two pieces at once that was not taken.",
    moveText: (tag) => `A fork was available${tag.evidence.moveSan ? ` with ${tag.evidence.moveSan}` : ""}${squares(tag)}.`,
  },
  missed_capture: {
    name: "Missed captures that win material",
    meaning: "A capture that wins material was available, and a different move was played.",
    moveText: (tag) =>
      tag.evidence.recapture
        ? `A capture${tag.evidence.moveSan ? ` (${tag.evidence.moveSan})` : ""} that wins material was available.`
        : `A free capture${tag.evidence.moveSan ? ` (${tag.evidence.moveSan})` : ""} was available.`,
  },
  late_castling: {
    name: "Late castling",
    meaning: "Castling not done within the first dozen moves, with the king still in the centre.",
    moveText: () => "The king is still in the centre well after the opening and castling was not played.",
  },
  opening_deviation: {
    name: "Leaving the opening book early",
    meaning: "A move that leaves known opening theory for one that costs something.",
    moveText: (tag) =>
      `This leaves known theory${tag.evidence.opening ? ` in the ${tag.evidence.opening.name}` : ""}${tag.evidence.bookMoves?.length ? `; the book moves were ${tag.evidence.bookMoves.join(", ")}` : ""}.`,
  },
  time_trouble: {
    name: "Mistakes in time trouble",
    meaning: "A costly move played with little time left on the clock.",
    moveText: (tag) =>
      `Played with ${tag.evidence.secondsLeft !== undefined ? `${Math.round(tag.evidence.secondsLeft)} seconds` : "little time"} left on the clock.`,
  },
};

export function motifName(id: MotifId): string {
  return MOTIF_INFO[id]?.name ?? id;
}

export function motifText(tag: MotifTag): string {
  return MOTIF_INFO[tag.id]?.moveText(tag) ?? "";
}

const TIME_CLASS_NAMES: Record<string, string> = { bullet: "Bullet", blitz: "Blitz", rapid: "Rapid", daily: "Daily", other: "Other" };
export const timeClassName = (timeClass: string): string => TIME_CLASS_NAMES[timeClass] ?? timeClass;

/** "Possible pattern" (Emerging) or "Recurring weakness" (Established), as the design names them. */
export const levelName = (level: PatternClaim["level"]): string => (level === "established" ? "Recurring weakness" : "Possible pattern");

export const percent = (share: number): string => `${Math.round(share * 100)}%`;
