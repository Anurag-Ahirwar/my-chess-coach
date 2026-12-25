import { expect, test, type Page } from "@playwright/test";
import { fixtureText, pastePgn } from "./helpers";

/**
 * Polish round 3.1 (owner, 2026-12-26), fix 3. This test failed before the fix: the second tab showed
 * "Failed" and stayed that way. Two pages of one browser context share IndexedDB and Web Locks, as two tabs do.
 */

const moves = (page: Page) => page.getByRole("navigation", { name: "Moves" });
const status = (page: Page) => page.getByTestId("analysis-status");
const analyse = (page: Page) => page.getByRole("button", { name: /^(Analyse game|Resume analysis)$/ });

test("a second tab analysing the same game says so, and shows the finished analysis without a reload", async ({ context }) => {
  test.setTimeout(120_000);
  const first = await context.newPage();
  await pastePgn(first, fixtureText("pgn", "chesscom", "23-daily.pgn"));
  await expect(moves(first)).toBeVisible();
  await first.getByRole("region", { name: "Analysis", exact: true }).getByLabel("Preset").selectOption({ label: "Quick" });
  await analyse(first).click();
  await expect(status(first)).toHaveText("Running", { timeout: 20_000 });

  // The same game in a second tab, while the first is still analysing it.
  const second = await context.newPage();
  await second.goto(first.url());
  await expect(moves(second)).toBeVisible();
  await analyse(second).click();
  await expect(status(second)).toHaveText("Being analysed in another tab");
  await expect(second.getByTestId("analysis-elsewhere")).toContainText("another tab");
  await expect(second.getByText("Failed")).toHaveCount(0);

  // When the first tab finishes, the second shows the saved analysis, by itself.
  await expect(status(first)).toHaveText("Completed", { timeout: 60_000 });
  await expect(status(second)).toHaveText("Saved", { timeout: 30_000 });
  await expect(second.getByTestId("analysis-progress")).toContainText("21 / 21 positions");
  await expect(second.getByText("Failed")).toHaveCount(0);
  await expect(second.getByTestId("game-summary")).toHaveAttribute("data-final", "true", { timeout: 30_000 });
});
