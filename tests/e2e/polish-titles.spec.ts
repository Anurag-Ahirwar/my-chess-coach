import { expect, test, type Page } from "@playwright/test";
import { parsePgn } from "../../src/core/pgn";
import { fixtureText, pastePgn } from "./helpers";

/** Polish round 3.1 (owner, 2026-12-26), fixes 2 and 4. These tests failed before their fixes. */

const moves = (page: Page) => page.getByRole("navigation", { name: "Moves" });

// ------------------------------------------------------------------------------------------------
// 2. "? vs ?" for games without player names

const NAMELESS = (event: string | undefined) =>
  `${event ? `[Event "${event}"]\n` : ""}[White "?"]\n[Black "?"]\n[Result "*"]\n\n1. e4 e5 2. Nf3 *\n`;

test("a game without player names is titled by its Event tag, in the review and the list, and downloads under that name", async ({ page }) => {
  await pastePgn(page, NAMELESS("Club night, board 3"));
  await expect(moves(page)).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Club night, board 3");
  await expect(page.getByRole("heading", { level: 1 })).not.toContainText("?");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download PGN" }).click()]);
  expect(download.suggestedFilename()).toBe("Club_night_board_3.pgn");
  await page.getByRole("link", { name: "Chess Coach" }).click();
  const row = page.getByRole("list", { name: "Your games" }).getByRole("link").first();
  await expect(row).toContainText("Club night, board 3");
  await expect(row).not.toContainText("?");
});

test("a game with no names and no Event says 'Game from PGN', and downloads as Game_from_PGN.pgn, never _-vs-_.pgn", async ({ page }) => {
  await pastePgn(page, NAMELESS(undefined));
  await expect(moves(page)).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Game from PGN");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download PGN" }).click()]);
  expect(download.suggestedFilename()).toBe("Game_from_PGN.pgn");
  await page.getByRole("link", { name: "Chess Coach" }).click();
  await expect(page.getByRole("list", { name: "Your games" }).getByRole("link").first()).toContainText("Game from PGN");
});

// ------------------------------------------------------------------------------------------------
// 4. "1 plies"

test("the game list counts moves, not plies", async ({ page }) => {
  await pastePgn(page, "[Event \"One\"]\n[White \"A\"]\n[Black \"B\"]\n[Result \"*\"]\n\n1. e4 *\n");
  await expect(moves(page)).toBeVisible();
  await page.getByRole("link", { name: "Chess Coach" }).click();
  const list = page.getByRole("list", { name: "Your games" });
  await expect(list).toContainText("1 move ·");
  await expect(list).not.toContainText("plies");
  await expect(list).not.toContainText("1 moves");

  const pgn = fixtureText("pgn", "chesscom", "01-blitz.pgn");
  const plies = parsePgn(pgn).games[0]!.plies.length;
  await page.getByLabel("PGN text (one or more games)").fill(pgn);
  await page.getByRole("button", { name: "Load PGN" }).click();
  await expect(moves(page)).toBeVisible();
  await page.getByRole("link", { name: "Chess Coach" }).click();
  await expect(page.getByRole("list", { name: "Your games" })).toContainText(`${Math.ceil(plies / 2)} moves ·`);
  await expect(page.getByRole("list", { name: "Your games" })).not.toContainText("plies");
});
