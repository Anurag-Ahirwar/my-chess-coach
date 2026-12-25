import { expect, test } from "@playwright/test";
import { fixtureText, pastePgn } from "./helpers";

/**
 * Polish round 3.1 (owner, 2026-12-26), fix 5. This test failed before the fix: the review page showed a
 * "Coach" card saying explanations would appear "in a later phase". Nothing is shown for a feature that
 * doesn't exist yet.
 */
test("the review page has no placeholder for a feature that doesn't exist yet", async ({ page }) => {
  await pastePgn(page, fixtureText("pgn", "chesscom", "23-daily.pgn"));
  await expect(page.getByRole("navigation", { name: "Moves" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Analysis", exact: true })).toBeVisible(); // the page has rendered
  await expect(page.getByRole("heading", { name: "Coach" })).toHaveCount(0);
  await expect(page.getByText(/later phase|coming soon/i)).toHaveCount(0);
});
