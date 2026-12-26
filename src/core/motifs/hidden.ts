import type { MotifId, MotifTag } from "./types";

/**
 * Detectors hidden from every display after the owner's precision review (display only: the tags are still
 * computed and stored, so showing one again needs no re-derivation). A detector goes here when fewer than 8 of
 * 10 sampled tags were right; the roadmap records each decision.
 *
 * - late_castling (2026-12-27): 3 of 6 right; in half the cases the loss had nothing to do with the king.
 *
 * Remove an id here only on the owner's word. Shown again after a failed first sample and a changed rule:
 * - missed_capture (6 of 10, then 10 of 10) and opening_deviation (7 of 10, then 10 of 10), methodology 1.3.0;
 * - allowed_mate (5 of 10, 6 of 10, then 12 of 12 under the 1.4.0 rule), approved by the owner on 2026-12-27.
 */
export const HIDDEN_MOTIFS: readonly MotifId[] = ["late_castling"];

/** The tags a player is shown: the hidden detectors' tags are left out. */
export function visibleMotifs<T extends Pick<MotifTag, "id">>(tags: readonly T[]): T[] {
  return tags.filter((tag) => !HIDDEN_MOTIFS.includes(tag.id));
}
