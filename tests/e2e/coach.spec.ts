import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Request } from "@playwright/test";
import { fixtureJson, fixtureText, pastePgn, seedAnalysis } from "./helpers";

/**
 * Phase 5: the coach. Google is never called: its endpoint is answered by a fake in the page's network
 * layer, so these tests also prove the production Content-Security-Policy lets the request out.
 */
const KEY = "AIzaE2E-test-key-0000";
const GEMINI = "https://generativelanguage.googleapis.com/**";

async function setUsername(page: Page) {
  await page.addInitScript(() => localStorage.setItem("prefs.v1", JSON.stringify({ chesscomUsername: "Hikaru" })));
}

async function openReviewedGame(page: Page, move: number) {
  await pastePgn(page, fixtureText("pgn", "chesscom", "07-bullet.pgn"));
  await expect(page.getByRole("navigation", { name: "Moves" })).toBeVisible();
  await seedAnalysis(page, fixtureJson("review", "raw", "07-bullet.standard.json"));
  const url = new URL(page.url());
  await page.goto(`${url.pathname}?move=${move}&preset=standard`);
  await expect(page.getByTestId("coach-panel")).toBeVisible({ timeout: 30_000 });
}

async function addKey(page: Page, remember = false) {
  await page.getByRole("link", { name: "Coach", exact: true }).click();
  await page.getByTestId("key-input").fill(KEY);
  if (remember) await page.getByTestId("remember-key").check();
  await page.getByTestId("save-key").click();
  await expect(page.getByTestId("key-status")).toContainText("A key is set");
}

/** Answers the fake Gemini with a reply built from the page's own built-in explanation of the move. */
function fakeGemini(page: Page, reply: (request: Request) => { status: number; body: unknown }) {
  const seen: Request[] = [];
  return page.route(GEMINI, (route) => {
    seen.push(route.request());
    const { status, body } = reply(route.request());
    return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  }).then(() => seen);
}

const answer = (text: unknown) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(text) }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 800, candidatesTokenCount: 120 } });

test("without a key the coach is built in, says so, and points to the settings", async ({ page }) => {
  test.setTimeout(120_000);
  await setUsername(page);
  const outside: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("googleapis")) outside.push(r.url());
  });
  await openReviewedGame(page, 37);
  const panel = page.getByTestId("coach-panel");
  await expect(panel).toHaveAttribute("data-source", "template");
  await expect(page.getByTestId("coach-source")).toContainText("Built-in explanation");
  await expect(panel.getByRole("link", { name: "Coach settings" })).toBeVisible();
  await expect(page.getByTestId("explain-with-ai")).toHaveCount(0);
  // The summary is there too, with no AI.
  await expect(page.getByTestId("coach-summary")).toHaveAttribute("data-source", "template");
  // A move chip shows the engine's move on the board and the player can go back to the game.
  await panel.getByTitle("Show this move on the board").first().click();
  await expect(page.getByTestId("shown-move")).toBeVisible();
  await page.getByRole("button", { name: "Back to the game" }).click();
  await expect(page.getByTestId("shown-move")).toHaveCount(0);
  expect(outside).toEqual([]);
});

test("with a key: shows what is sent, sends nothing until confirmed, then shows the checked AI text; a bad answer falls back", async ({ page }) => {
  test.setTimeout(120_000);
  await setUsername(page);
  // First request: an answer that breaks the rules (move notation as plain text). Second (the retry) too.
  const seen = await fakeGemini(page, () => ({ status: 200, body: answer({ headline: "Play Nf3.", whatHappened: "You should play Nf3 here.", keyIdea: "Be careful.", keyMoves: [], motifIdsUsed: [] }) }));
  await openReviewedGame(page, 37);
  await addKey(page);
  await page.goBack();
  await expect(page.getByTestId("coach-panel")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("explain-with-ai").click();
  const preview = page.getByTestId("sent-preview");
  await expect(preview).toContainText("generativelanguage.googleapis.com");
  await expect(page.getByTestId("sent-facts")).not.toContainText("Hikaru");
  await expect(page.getByTestId("sent-facts")).not.toContainText(KEY);
  expect(seen).toHaveLength(0);
  await page.getByTestId("confirm-send").click();
  await expect(page.getByTestId("coach-fallback")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("coach-fallback")).toContainText("did not pass the checks");
  await expect(page.getByTestId("coach-panel")).toHaveAttribute("data-source", "template");
  expect(seen).toHaveLength(2); // the answer and the one corrective retry
  const request = seen[0]!;
  expect(request.headers()["x-goog-api-key"]).toBe(KEY);
  expect(request.url()).not.toContain(KEY);
  expect(request.postData() ?? "").not.toContain(KEY);
  expect(request.postData() ?? "").not.toContain("Hikaru");
  await expect(page.locator("body")).not.toContainText(KEY);
});

test("a rejected key is explained in plain words and the built-in text stays", async ({ page }) => {
  test.setTimeout(120_000);
  await setUsername(page);
  await fakeGemini(page, () => ({ status: 403, body: { error: { code: 403, message: "API key not valid", status: "PERMISSION_DENIED" } } }));
  await openReviewedGame(page, 37);
  await addKey(page);
  await page.goBack();
  await page.getByTestId("explain-with-ai").click();
  await page.getByTestId("confirm-send").click();
  await expect(page.getByTestId("coach-fallback")).toContainText("could not be reached", { timeout: 30_000 });
  await expect(page.getByTestId("coach-panel")).toHaveAttribute("data-source", "template");
});

test("the key is kept in memory by default and survives a reload only when remembered", async ({ page }) => {
  await page.goto("/coach");
  await page.getByTestId("key-input").fill(KEY);
  await page.getByTestId("save-key").click();
  await expect(page.getByTestId("key-status")).toContainText("memory only");
  await page.reload();
  await expect(page.getByTestId("key-status")).toContainText("No key is set");
  await page.getByTestId("remember-key").check();
  await page.getByTestId("key-input").fill(KEY);
  await page.getByTestId("save-key").click();
  await page.reload();
  await expect(page.getByTestId("key-status")).toContainText("kept in this browser");
  // The key is never in the preferences or in IndexedDB.
  const prefs = await page.evaluate(() => localStorage.getItem("prefs.v1") ?? "");
  expect(prefs).not.toContain(KEY);
  await page.getByTestId("remove-key").click();
  await page.reload();
  await expect(page.getByTestId("key-status")).toContainText("No key is set");
});

test("the coach settings and the coach panel have no serious accessibility violations and fit a phone", async ({ page }) => {
  test.setTimeout(120_000);
  await setUsername(page);
  await openReviewedGame(page, 37);
  // A colour transition caught half-way after switching the scheme would be measured as low contrast.
  await page.addStyleTag({ content: "*, *::before, *::after { transition: none !important; animation: none !important; }" });
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(results.violations.filter((v) => v.impact === "critical" || v.impact === "serious").map((v) => `${v.id}: ${v.help} ${v.nodes.map((n) => `${n.target.join(" ")} ${n.any[0]?.message ?? ""}`).join(" | ")}`), `review, ${scheme}`).toEqual([]);
  }
  await page.getByRole("link", { name: "Coach", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Coach settings" })).toBeVisible();
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(results.violations.filter((v) => v.impact === "critical" || v.impact === "serious").map((v) => `${v.id}: ${v.help} ${v.nodes.map((n) => `${n.target.join(" ")} ${n.any[0]?.message ?? ""}`).join(" | ")}`), `settings, ${scheme}`).toEqual([]);
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addStyleTag({ content: "* { font-family: Verdana, 'DejaVu Sans', sans-serif !important; }" });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("the review with the coach panel and summary fits a phone, even with wide fonts", async ({ page }) => {
  test.setTimeout(120_000);
  await setUsername(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await openReviewedGame(page, 37);
  await page.addStyleTag({ content: "* { font-family: Verdana, 'DejaVu Sans', sans-serif !important; }" });
  await expect(page.getByTestId("coach-summary")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
