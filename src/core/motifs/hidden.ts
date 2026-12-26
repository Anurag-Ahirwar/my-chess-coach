import type { MotifId, MotifTag } from "./types";

/**
 * Detectors hidden from every display after the owner's precision review (display only: the tags are still
 * computed and stored, so showing one again needs no re-derivation). A detector goes here when fewer than 8 of
 * 10 sampled tags were right; the roadmap records each decision.
 *
 * - late_castling (2026-12-27): 3 of 6 right; in half the cases the loss had nothing to do with the king.
 * - allowed_mate (5 of 10, then 6 of 10 on the re-sample under 1.3.0): its rule changed again in 1.4.0, and it
 *   stays hidden until the owner approves a fresh sample of 10 tags. Remove an id here only on the owner's word.
 *
 * missed_capture and opening_deviation failed the first sample (6 and 7 of 10), were changed in 1.3.0 and passed
 * the re-sample 10 of 10 (owner's marks, 2026-12-27): shown again.
 */
export const HIDDEN_MOTIFS: readonly MotifId[] = ["late_castling", "allowed_mate"];

/** The tags a player is shown: the hidden detectors' tags are left out. */
export function visibleMotifs<T extends Pick<MotifTag, "id">>(tags: readonly T[]): T[] {
  return tags.filter((tag) => !HIDDEN_MOTIFS.includes(tag.id));
}
