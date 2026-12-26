import { MoveContext, TACTICAL_DETECTORS, lateCastling, openingDeviation, timeTrouble, type MotifsInput } from "./detectors";
import { ALL_MOTIF_IDS, type MotifTag } from "./types";

export { ALL_MOTIF_IDS, CONTEXT_MOTIFS, LATER_MOTIFS, TACTICAL_MOTIFS } from "./types";
export { HIDDEN_MOTIFS, visibleMotifs } from "./hidden";
export type { ContextMotifId, MotifEvidence, MotifId, MotifTag, TacticalMotifId } from "./types";
export type { MotifMove, MotifsInput } from "./detectors";

/**
 * Motif tags for every move of a game (docs/AI_COACH_DESIGN.md §4), for both colours. Pure and
 * deterministic: the same input always gives the same tags, every line is replayed with chess.js, and
 * a detector whose inputs are missing emits nothing. Index i holds the tags of ply i + 1.
 *
 * A move carries at most one tactical tag (the first that applies, in the order of TACTICAL_DETECTORS)
 * and any context tags (late castling, opening deviation, time trouble) after it.
 */
export function detectMotifs(input: MotifsInput): MotifTag[][] {
  const out: MotifTag[][] = input.plies.map(() => []);
  const cfg = input.config.motifs;
  const contexts = new Map<number, MoveContext | null>();

  /** A move the detectors may look at: it has a label other than Book or Forced and a Win% loss. */
  const eligible = (i: number): boolean => {
    const move = input.moves[i];
    return move !== undefined && move.label !== undefined && move.label !== "forced" && move.label !== "book" && move.winLoss !== undefined;
  };
  const contextOf = (i: number): MoveContext | undefined => {
    if (!eligible(i) || !input.fens[i] || !input.fens[i + 1]) return undefined;
    let context = contexts.get(i);
    if (context === undefined) {
      context = new MoveContext(input, i);
      contexts.set(i, context);
    }
    return context ?? undefined;
  };

  input.plies.forEach((_, i) => {
    const move = input.moves[i];
    if (!move || !eligible(i)) return;
    const mateRule = move.reasons.includes("mate:allowed") || move.reasons.includes("mate:lost");
    if ((move.winLoss ?? 0) < cfg.minLoss && !mateRule) return;
    const context = contextOf(i)!;
    for (const detect of TACTICAL_DETECTORS) {
      const tag = detect(context);
      if (tag) {
        out[i]!.push(tag);
        break;
      }
    }
  });

  const context: { index: number; tag: MotifTag }[] = [];
  const deviation = openingDeviation(input);
  if (deviation) context.push(deviation);
  context.push(...lateCastling(input, contextOf));
  input.plies.forEach((_, i) => {
    const c = contextOf(i);
    const tag = c && timeTrouble(c);
    if (tag) context.push({ index: i, tag });
  });
  for (const { index, tag } of context) out[index]!.push(tag);

  // Tactical first, then context tags in their fixed order.
  const rank = (tag: MotifTag) => ALL_MOTIF_IDS.indexOf(tag.id);
  for (const tags of out) tags.sort((a, b) => rank(a) - rank(b));
  return out;
}
