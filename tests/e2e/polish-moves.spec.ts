import { Chess } from "chess.js";
import { expect, test, type Page } from "@playwright/test";
import { LITE_SINGLE_ENGINE, PRESETS, applyPositionResult, createRawAnalysis } from "../../src/core/engine/analysis";
import { pastePgn, seedAnalysis } from "./helpers";

/** Polish round 3.1 (owner, 2026-12-26), fix 1. This test failed before the fix. */

const moves = (page: Page) => page.getByRole("navigation", { name: "Moves" });

// ------------------------------------------------------------------------------------------------
// 1. Move text hidden under its label

/** A short game from a custom position with long SAN (exd8=Q+, Nbxd7), and a recorded-style analysis of it. */
const LONG_SAN_START = "3q1k2/3pP3/1N3N2/8/8/8/8/4K3 w - - 0 1";
const LONG_SAN_MOVES = ["exd8=Q+", "Kg7", "Nbxd7", "Kh6", "Qh8+", "Kg6", "Qg8+", "Kh6", "Qh8+", "Kg6"];
const LONG_SAN_PGN = `[Event "Long SAN"]\n[White "Anna"]\n[Black "Ben"]\n[Result "*"]\n[SetUp "1"]\n[FEN "${LONG_SAN_START}"]\n\n1. ${LONG_SAN_MOVES[0]} ${LONG_SAN_MOVES[1]} 2. ${LONG_SAN_MOVES[2]} ${LONG_SAN_MOVES[3]} 3. ${LONG_SAN_MOVES[4]} ${LONG_SAN_MOVES[5]} 4. ${LONG_SAN_MOVES[6]} ${LONG_SAN_MOVES[7]} 5. ${LONG_SAN_MOVES[8]} ${LONG_SAN_MOVES[9]} *\n`;
/** White-POV centipawns per position: Black inaccuracy (Kg7), White inaccuracy (Nbxd7), White mistake, Black blunder, and best moves between. */
const LONG_SAN_SCORES = [300, 300, 430, 300, 300, 110, 110, 110, 400, 400, 150];

async function longSanAnalysis(gameId: string) {
  const settings = PRESETS.standard;
  const chess = new Chess(LONG_SAN_START);
  let analysis = await createRawAnalysis({ gameId, positionCount: LONG_SAN_MOVES.length + 1, engine: { ...LITE_SINGLE_ENGINE }, settings, now: 0 });
  for (let k = 0; k <= LONG_SAN_MOVES.length; k++) {
    const best = chess.moves({ verbose: true })[0]!;
    const uci = `${best.from}${best.to}${best.promotion ?? ""}`;
    analysis = applyPositionResult(
      analysis,
      { positionIndex: k, status: "done", lines: [{ rank: 1, score: { kind: "cp", value: LONG_SAN_SCORES[k]! }, depth: 20, nodes: 1, pv: [uci] }], bestMove: uci, timeMs: 0 },
      0,
    );
    if (k < LONG_SAN_MOVES.length) chess.move(LONG_SAN_MOVES[k]!);
  }
  return analysis;
}

/** For every move button: does its text run past the button, or overlap the label chip beside it? */
async function clippedMoves(page: Page) {
  return moves(page).evaluate((nav) => {
    const problems: { san: string; overlaps: boolean; overflows: boolean }[] = [];
    for (const button of nav.querySelectorAll("ol button")) {
      const range = document.createRange();
      range.selectNodeContents(button);
      const text = range.getBoundingClientRect();
      const box = button.getBoundingClientRect();
      const chip = button.parentElement?.querySelector(".label-chip")?.getBoundingClientRect();
      const overlaps = chip ? !(text.right <= chip.left + 0.5 || text.left >= chip.right - 0.5 || text.bottom <= chip.top + 0.5 || text.top >= chip.bottom - 0.5) : false;
      const overflows = text.right > box.right + 1;
      if (overlaps || overflows) problems.push({ san: button.textContent ?? "", overlaps, overflows });
    }
    return problems;
  });
}

for (const viewport of [
  { name: "desktop 1440 px", width: 1440, height: 900 },
  { name: "phone 375 px", width: 375, height: 812 },
]) {
  test(`long moves stay fully readable next to their label (${viewport.name})`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await pastePgn(page, LONG_SAN_PGN);
    await expect(moves(page)).toBeVisible();
    const gameId = decodeURIComponent(new URL(page.url()).pathname.split("/").pop()!);
    await seedAnalysis(page, await longSanAnalysis(gameId));
    await page.reload();
    await expect(moves(page).locator(".label-chip").first()).toBeVisible({ timeout: 30_000 });
    // A label on most moves, including the long ones.
    expect(await moves(page).locator(".label-chip").count()).toBeGreaterThanOrEqual(8);
    await expect(moves(page).getByRole("button", { name: "White: exd8=Q+" })).toBeVisible();
    expect(await clippedMoves(page)).toEqual([]);
  });
}
