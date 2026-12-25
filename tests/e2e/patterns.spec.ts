import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { archiveUrl, fixtureJson, fixtureText, mockChessCom, pastePgn, seedAnalysis } from "./helpers";

/**
 * Phase 4 Stage 5: the Patterns page, batch analysis, practice, and the move links. Games and
 * analyses are the recorded regression fixtures (Hikaru plays in every one), so no engine is
 * needed except in the batch test.
 */
const SEEDED = ["02-blitz", "06-blitz", "07-bullet", "10-bullet", "12-blitz", "14-blitz", "16-rapid", "19-rapid", "21-daily", "23-daily"] as const;

async function setUsername(page: Page, username: string) {
  await page.addInitScript((name) => localStorage.setItem("prefs.v1", JSON.stringify({ chesscomUsername: name })), username);
}

/** Saves the ten regression games with their recorded Standard analyses. */
async function seedTen(page: Page) {
  for (const name of SEEDED) {
    await pastePgn(page, fixtureText("pgn", "chesscom", `${name}.pgn`));
    await expect(page.getByRole("navigation", { name: "Moves" })).toBeVisible();
    await seedAnalysis(page, fixtureJson("review", "raw", `${name}.standard.json`));
  }
}

test("asks for the username when there is none", async ({ page }) => {
  await page.goto("/patterns");
  await expect(page.getByRole("heading", { name: "Who are you on Chess.com?" })).toBeVisible();
  await page.getByLabel("Chess.com username").fill("Hikaru");
  await page.getByRole("button", { name: "Use this name" }).click();
  await expect(page.getByRole("heading", { name: "Analyse my latest games" })).toBeVisible();
});

test("counts only the games that are the player's and analysed, says how many it left out, and has no serious accessibility violations", async ({ page }) => {
  test.setTimeout(180_000);
  await setUsername(page, "Hikaru");
  await seedTen(page);
  await page.goto("/patterns");
  // Two of the ten recorded games (the daily ones) are not Hikaru's: left out, and counted as such.
  const counted = page.getByTestId("games-counted");
  await expect(counted).toContainText("8 analysed games of yours", { timeout: 60_000 });
  await expect(counted).toContainText("2 saved games don't include your username");
  // Below ten games it shows no pattern, only how many more games are needed.
  await expect(page.getByTestId("no-patterns")).toContainText("Analyse 2 more games");
  await expect(page.getByTestId("claims")).toHaveCount(0);
  // A colour transition caught half-way after switching the scheme is measured as low contrast (seen on CI).
  await page.addStyleTag({ content: "*, *::before, *::after { transition: none !important; animation: none !important; }" });
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(results.violations.filter((v) => v.impact === "critical" || v.impact === "serious").map((v) => `${v.id}: ${v.help} ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
  }
});

test("a link with ?move=N opens the game at that move, and the move shows its pattern in plain words", async ({ page }) => {
  test.setTimeout(120_000);
  await setUsername(page, "Hikaru");
  await pastePgn(page, fixtureText("pgn", "chesscom", "07-bullet.pgn"));
  await expect(page.getByRole("navigation", { name: "Moves" })).toBeVisible();
  await seedAnalysis(page, fixtureJson("review", "raw", "07-bullet.standard.json"));
  const url = new URL(page.url());
  // Move 37 of the recorded game carries a "hanging piece" tag (the regression snapshot of the review).
  await page.goto(`${url.pathname}?move=37&preset=standard`);
  await expect(page.getByTestId("move-panel")).toBeVisible({ timeout: 30_000 });
  const motifs = page.getByTestId("move-motifs");
  await expect(motifs).toContainText("Hanging pieces", { timeout: 30_000 });
  await expect(motifs).toContainText("left where it could be captured for free");
  await expect(page.getByTestId("move-panel")).not.toContainText(/\b(SEE|PV|ply)\b/);
  // Moves outside the game are clamped to its end; nonsense means the start.
  await page.goto(`${url.pathname}?move=9999`);
  await expect(page.getByRole("button", { name: "Next move" })).toBeDisabled();
  await page.goto(`${url.pathname}?move=abc`);
  await expect(page.getByRole("button", { name: "Previous move" })).toBeDisabled();
});

test("batch analysis: shows progress, pauses, resumes without repeating work, and reports what it did", async ({ page }) => {
  test.setTimeout(240_000);
  const games = fixtureJson<{ games: unknown[] }>("chesscom", "api", "month-hikaru.json").games;
  await mockChessCom(page, { archives: { hikaru: [archiveUrl("hikaru", 2026, 9)] }, months: { "hikaru/2026/09": games } });
  await setUsername(page, "hikaru");
  await page.goto("/patterns");
  await page.getByRole("spinbutton", { name: "Games" }).fill("2");
  await page.getByRole("button", { name: "Analyse 2 games" }).click();
  await expect(page.getByTestId("batch-status")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Pause" }).click();
  await expect(page.getByTestId("batch-status")).toContainText(/Paused at \d of 2 games/, { timeout: 30_000 });
  await page.getByRole("button", { name: /^Resume 2 games$/ }).click();
  await expect(page.getByTestId("batch-status")).toContainText("Done: 2 of 2 games are up to date", { timeout: 180_000 });
  await expect(page.getByTestId("games-counted")).toContainText("2 analysed games of yours", { timeout: 30_000 });
  await expect(page.getByTestId("no-patterns")).toContainText("Analyse 8 more games");
  // Running it again reuses everything: no engine work.
  await page.getByRole("button", { name: "Analyse 2 games" }).click();
  await expect(page.getByTestId("batch-status")).toContainText("2 already done", { timeout: 60_000 });
  await expect(page.getByTestId("batch-status")).toContainText("0 analysed");
});

test("the patterns page fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await setUsername(page, "Hikaru");
  await page.goto("/patterns");
  await expect(page.getByRole("heading", { name: "Your patterns" })).toBeVisible();
  // A wide font stands in for the fonts of other systems (CI's Linux fonts are wider than Windows ones): no horizontal scrolling either way.
  await page.addStyleTag({ content: "* { font-family: Verdana, 'DejaVu Sans', sans-serif !important; }" });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("reading the patterns and running a batch cause no main-thread long task", { tag: "@perf" }, async ({ page, browserName }) => {
  test.setTimeout(300_000);
  await page.addInitScript(() => {
    const w = window as unknown as { __longTasks: number[]; __recording: boolean };
    w.__longTasks = [];
    w.__recording = false;
    try {
      new PerformanceObserver((list) => {
        if (!w.__recording) return;
        for (const entry of list.getEntries()) w.__longTasks.push(Math.round(entry.duration));
      }).observe({ type: "longtask", buffered: false });
    } catch {
      // Firefox: no Long Tasks API.
    }
  });
  await setUsername(page, "Hikaru");
  await seedTen(page);
  const games = fixtureJson<{ games: unknown[] }>("chesscom", "api", "month-hikaru.json").games;
  await mockChessCom(page, { archives: { hikaru: [archiveUrl("hikaru", 2026, 9)] }, months: { "hikaru/2026/09": games } });
  const record = (on: boolean) => page.evaluate((value) => ((window as unknown as { __recording: boolean }).__recording = value), on);

  // 1. Opening the page: the stored reviews are derived in a Worker, the statistics computed on the page.
  await page.goto("/patterns");
  await record(true);
  await expect(page.getByTestId("games-counted")).toContainText("8 analysed games of yours", { timeout: 90_000 });
  // 2. A batch of 2 games at Quick: the engines run in their Workers, the page only shows progress.
  await page.getByRole("spinbutton", { name: "Games" }).fill("2");
  await page.getByRole("button", { name: "Analyse 2 games" }).click();
  await expect(page.getByTestId("batch-status")).toContainText("Done: 2 of 2 games are up to date", { timeout: 240_000 });
  await record(false);

  if (browserName === "chromium") {
    const longTasks = await page.evaluate(() => (window as unknown as { __longTasks: number[] }).__longTasks);
    expect(longTasks, `long tasks (ms): ${longTasks.join(", ")}`).toEqual([]);
  }
});
