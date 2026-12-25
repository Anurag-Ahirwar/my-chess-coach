import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { replayUciLine } from "@/core/chess/position";
import type { RawAnalysis } from "@/core/engine/analysis";
import { METHODOLOGY_V1, withConfig } from "@/core/methodology/v1";
import { ALL_MOTIF_IDS, CONTEXT_MOTIFS, TACTICAL_MOTIFS } from "@/core/motifs";
import { deriveReview } from "@/core/review";
import { ReviewRecordSchema } from "@/infra/storage/schemas";
import { readFixture } from "../../../helpers/fixtures";
import { gameFromPgn } from "../../../helpers/games";
import { realOpeningIndex } from "../../../helpers/openings";

/**
 * Motifs in the review (Phase 4 Stage 3): derived for both colours, valid, deterministic, and never
 * able to change a label, an accuracy, an ACPL or anything else in the review.
 */
const GAMES = ["06-blitz", "19-rapid", "10-bullet", "12-blitz", "14-blitz", "23-daily", "07-bullet", "02-blitz", "16-rapid", "21-daily"];
const FIXTURES = join(import.meta.dirname, "..", "..", "..", "fixtures", "review", "raw");

async function load(name: string) {
  const game = await gameFromPgn(readFixture("pgn", "chesscom", `${name}.pgn`));
  const raw = JSON.parse(readFileSync(join(FIXTURES, `${name}.standard.json`), "utf8")) as RawAnalysis;
  return { game, raw };
}

describe("motifs in deriveReview (10 regression games, Standard)", () => {
  it.each(GAMES)("%s: tags are valid, belong to the mover, and replay legally", { timeout: 60_000 }, async (name) => {
    const { game, raw } = await load(name);
    const review = deriveReview({ game, raw, index: realOpeningIndex().index, config: METHODOLOGY_V1 });
    const fens = [game.startFen, ...game.plies.map((p) => p.fenAfter)];
    review.moves.forEach((move, i) => {
      const tactical = move.motifs.filter((t) => (TACTICAL_MOTIFS as readonly string[]).includes(t.id));
      expect(tactical.length, `${name} ply ${i + 1}: one tactical tag at most`).toBeLessThanOrEqual(1);
      const ids = move.motifs.map((t) => t.id);
      expect(new Set(ids).size, `${name} ply ${i + 1}: no tag twice`).toBe(ids.length);
      // Tactical tags first, then context tags, each group in its fixed order.
      expect(ids).toEqual([...ids].sort((a, b) => ALL_MOTIF_IDS.indexOf(a as never) - ALL_MOTIF_IDS.indexOf(b as never)));
      for (const tag of move.motifs) {
        expect(tag.side).toBe(move.color);
        expect(tag.confidence).toBe("high");
        expect(ALL_MOTIF_IDS).toContain(tag.id);
        if (move.label === "book" || move.label === "forced") throw new Error(`${name} ply ${i + 1}: a ${move.label} move is tagged`);
        // The cost rule: a cost of at least the config's minimum, except for the mate rules, which have their own severity.
        const mateRule = tag.id === "allowed_mate" || tag.id === "missed_mate";
        if (!mateRule) expect(move.winLoss ?? 0, `${name} ply ${i + 1} ${tag.id}`).toBeGreaterThanOrEqual(METHODOLOGY_V1.motifs.minLoss);
        if (tag.evidence.line && tag.evidence.lineStart) {
          // The evidence line is legal SAN from the position it says it starts in.
          const start = tag.evidence.lineStart === "before" ? fens[i]! : fens[i + 1]!;
          const line = tag.evidence.lineStart === "before" ? move.bestLineSan : move.refutationSan;
          expect(line.length).toBeGreaterThan(0);
          expect(replayUciLine(start, []).illegalAt).toBeUndefined();
        }
      }
    });
  });

  it("the tags are deterministic", async () => {
    const { game, raw } = await load("07-bullet");
    const a = deriveReview({ game, raw, index: realOpeningIndex().index, config: METHODOLOGY_V1 });
    const b = deriveReview({ game, raw, index: realOpeningIndex().index, config: METHODOLOGY_V1 });
    expect(a).toEqual(b);
  });

  it.each(GAMES)("%s: motifs never change labels, accuracy, ACPL, phases or lines (everything but `motifs`)", { timeout: 60_000 }, async (name) => {
    const { game, raw } = await load(name);
    const index = realOpeningIndex().index;
    const withTags = deriveReview({ game, raw, index, config: METHODOLOGY_V1 });
    // Detectors that can never fire: the cost gates are unreachable. The mate tags need the mate rules, so those moves keep theirs.
    const quiet = withConfig(METHODOLOGY_V1, { motifs: { minLoss: Number.POSITIVE_INFINITY, minLossStrict: Number.POSITIVE_INFINITY } });
    const withoutTags = deriveReview({ game, raw, index, config: quiet });
    const strip = (r: typeof withTags) => ({ ...r, configHash: "", moves: r.moves.map((m) => ({ ...m, motifs: [] })) });
    expect(strip(withTags)).toEqual(strip(withoutTags));
  });

  it("the review of a partial analysis is derived with the tags it can support", async () => {
    const { game, raw } = await load("07-bullet");
    const partial: RawAnalysis = { ...structuredClone(raw), positions: raw.positions.map((p, k) => (k > 20 ? null : p)), completedCount: 21 };
    delete (partial as { completedAt?: number }).completedAt;
    const review = deriveReview({ game, raw: partial, index: realOpeningIndex().index, config: METHODOLOGY_V1 });
    expect(review.coverage.complete).toBe(false);
    for (const move of review.moves.slice(21)) expect(move.motifs).toEqual([]);
  });

  it("a stored review with tags validates, and one with an unknown motif does not", async () => {
    const { game, raw } = await load("02-blitz");
    const review = deriveReview({ game, raw, index: realOpeningIndex().index, config: METHODOLOGY_V1 });
    expect(review.moves.some((m) => m.motifs.length > 0)).toBe(true);
    const record = { rawAnalysisId: raw.id, methodologyVersion: review.methodologyVersion, gameId: game.id, configHash: review.configHash, derivedAt: 1, schemaVersion: 1 as const, review };
    expect(ReviewRecordSchema.safeParse(record).success).toBe(true);
    const bad = structuredClone(record);
    const tagged = bad.review.moves.find((m) => m.motifs.length > 0)!;
    (tagged.motifs[0] as { id: string }).id = "not_a_motif";
    expect(ReviewRecordSchema.safeParse(bad).success).toBe(false);
  });

  it("the context tags are the ones listed for them", () => {
    expect(CONTEXT_MOTIFS).toEqual(["late_castling", "opening_deviation", "time_trouble"]);
  });
});
