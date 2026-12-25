// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useCoach } from "@/app/coach/coachStore";
import { maskKey, useCoachKey } from "@/app/coach/keyStore";
import { usePreferences } from "@/app/prefs";
import { resetRepositoriesForTests } from "@/app/storage";
import { buildMoveFacts } from "@/core/coach/facts";
import { explainMoveTemplate } from "@/core/coach/templates";
import type { CatalogueView } from "@/core/coach/types";
import type { RawAnalysis } from "@/core/engine/analysis";
import type { GameRecord } from "@/core/game/types";
import { METHODOLOGY_V1 } from "@/core/methodology/v1";
import { deriveReview, type GameReview } from "@/core/review";
import { memoryRepositories } from "@/infra/storage/repositories";
import { CoachPanel } from "@/ui/components/coach/CoachPanel";
import { CoachPage } from "@/ui/pages/CoachPage";
import { readFixture } from "../../helpers/fixtures";
import { gameFromPgn } from "../../helpers/games";
import { realOpeningIndex } from "../../helpers/openings";

vi.setConfig({ testTimeout: 60_000 });
const USER = "Hikaru";
const KEY = "AIza-test-key-123456";

let game: GameRecord;
let review: GameReview;
let ply = 0;

beforeAll(async () => {
  game = await gameFromPgn(readFixture("pgn", "chesscom", "02-blitz.pgn"));
  const raw = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "fixtures", "review", "raw", "02-blitz.standard.json"), "utf8")) as RawAnalysis;
  review = deriveReview({ game, raw, index: realOpeningIndex().index, config: METHODOLOGY_V1 });
  // A move the coach can explain with a refutation line, played by the user.
  const found = review.moves.find((m) => (m.label === "blunder" || m.label === "mistake") && buildMoveFacts(game, review, m.plyIndex, "intermediate", { username: USER }));
  ply = found!.plyIndex;
}, 120_000);

function geminiReply(text: unknown): Response {
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(text) }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 321, candidatesTokenCount: 45 } }), { status: 200, headers: { "content-type": "application/json" } });
}

beforeEach(() => {
  localStorage.clear();
  resetRepositoriesForTests(Promise.resolve(memoryRepositories()));
  usePreferences.setState({ coachLevel: "intermediate", coachConsent: false, geminiModel: "gemini-helium", chesscomUsername: USER, priceInPerMillion: 0, priceOutPerMillion: 0 });
  useCoachKey.setState({ apiKey: "", remembered: false });
  useCoach.getState().reset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function panel(onShow: (view: CatalogueView) => void = () => undefined) {
  return render(
    <MemoryRouter>
      <CoachPanel game={game} review={review} ply={ply} username={USER} onShow={onShow} />
    </MemoryRouter>,
  );
}

describe("CoachPanel without a key", () => {
  it("shows the built-in explanation, says there is no AI, and offers the settings link, not an AI button", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    panel();
    const region = screen.getByTestId("coach-panel");
    expect(region).toHaveAttribute("data-source", "template");
    expect(screen.getByTestId("coach-source")).toHaveTextContent("Built-in explanation");
    expect(screen.queryByTestId("explain-with-ai")).not.toBeInTheDocument();
    expect(within(region).getByRole("link", { name: "Coach settings" })).toHaveAttribute("href", "/coach");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows moves as chips that put the engine's move on the board", async () => {
    const shown: CatalogueView[] = [];
    panel((view) => shown.push(view));
    const chips = within(screen.getByTestId("coach-panel")).getAllByTitle("Show this move on the board");
    expect(chips.length).toBeGreaterThan(0);
    await userEvent.click(chips[0]!);
    expect(shown).toHaveLength(1);
    expect(shown[0]!.fenAfter).toMatch(/ [wb] /);
  });
});

describe("CoachPanel with a key", () => {
  const facts = () => buildMoveFacts(game, review, ply, "intermediate", { username: USER })!.facts;

  it("shows exactly what is sent first, sends nothing until confirmed, then shows the AI wording", async () => {
    useCoachKey.getState().setKey(KEY, false);
    const answer = { ...explainMoveTemplate(facts()), keyIdea: "Look at what every capture leaves undefended." };
    const fetchMock = vi.fn(() => Promise.resolve(geminiReply(answer)));
    vi.stubGlobal("fetch", fetchMock);
    panel();
    await userEvent.click(screen.getByTestId("explain-with-ai"));
    const preview = screen.getByTestId("sent-preview");
    expect(preview).toHaveTextContent("Google Gemini");
    expect(preview).toHaveTextContent("generativelanguage.googleapis.com");
    expect(fetchMock).not.toHaveBeenCalled();
    // Privacy: the facts never contain the username or the key.
    const sent = screen.getByTestId("sent-facts").textContent ?? "";
    expect(sent).not.toContain(USER);
    expect(sent).not.toContain(KEY);
    expect(sent).toContain('"movesSan"');

    await userEvent.click(screen.getByTestId("confirm-send"));
    await waitFor(() => expect(screen.getByTestId("coach-panel")).toHaveAttribute("data-source", "llm"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const [url, init] = call;
    expect(url).toContain("generativelanguage.googleapis.com");
    expect(url).not.toContain(KEY);
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe(KEY);
    expect((init.body as string)).not.toContain(KEY);
    expect((init.body as string)).not.toContain(USER);
    expect(screen.getByTestId("coach-source")).toHaveTextContent("AI wording (gemini-helium)");
    expect(screen.getByText("Look at what every capture leaves undefended.")).toBeInTheDocument();
    expect(usePreferences.getState().coachConsent).toBe(true);
  });

  it("asks again without the confirmation once the player has agreed", async () => {
    useCoachKey.getState().setKey(KEY, false);
    usePreferences.setState({ coachConsent: true });
    const fetchMock = vi.fn(() => Promise.resolve(geminiReply(explainMoveTemplate(facts()))));
    vi.stubGlobal("fetch", fetchMock);
    panel();
    await userEvent.click(screen.getByTestId("explain-with-ai"));
    await waitFor(() => expect(screen.getByTestId("coach-panel")).toHaveAttribute("data-source", "llm"));
    expect(screen.queryByTestId("sent-preview")).not.toBeInTheDocument();
  });

  it("an answer that fails the checks is replaced by the built-in explanation, with the reason", async () => {
    useCoachKey.getState().setKey(KEY, false);
    usePreferences.setState({ coachConsent: true });
    const wrong = { ...explainMoveTemplate(facts()), whatHappened: "You should play Nf3 here." };
    const fetchMock = vi.fn(() => Promise.resolve(geminiReply(wrong)));
    vi.stubGlobal("fetch", fetchMock);
    panel();
    await userEvent.click(screen.getByTestId("explain-with-ai"));
    await waitFor(() => expect(screen.getByTestId("coach-fallback")).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledTimes(2); // the one corrective retry
    expect(screen.getByTestId("coach-panel")).toHaveAttribute("data-source", "template");
    expect(screen.getByTestId("coach-fallback")).toHaveTextContent("did not pass the checks");
    expect(screen.queryByText(/You should play Nf3/)).not.toBeInTheDocument();
  });

  it("a rejected key is reported in plain words and the built-in explanation stays", async () => {
    useCoachKey.getState().setKey(KEY, false);
    usePreferences.setState({ coachConsent: true });
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify({ error: { message: "API key not valid" } }), { status: 403 }))));
    panel();
    await userEvent.click(screen.getByTestId("explain-with-ai"));
    await waitFor(() => expect(screen.getByTestId("coach-fallback")).toBeInTheDocument());
    expect(screen.getByTestId("coach-fallback")).toHaveTextContent("could not be reached");
    expect(screen.getByTestId("coach-panel")).toHaveAttribute("data-source", "template");
    expect(document.body.textContent).not.toContain(KEY);
  });
});

describe("CoachPage", () => {
  const page = () =>
    render(
      <MemoryRouter>
        <CoachPage />
      </MemoryRouter>,
    );

  it("keeps the key in memory only by default and shows it masked", async () => {
    page();
    expect(screen.getByTestId("key-status")).toHaveTextContent("No key is set");
    await userEvent.type(screen.getByTestId("key-input"), KEY);
    await userEvent.click(screen.getByTestId("save-key"));
    expect(screen.getByTestId("key-status")).toHaveTextContent(maskKey(KEY));
    expect(screen.getByTestId("key-status")).toHaveTextContent("memory only");
    expect(document.body.textContent).not.toContain(KEY);
    expect(localStorage.length).toBe(0);
    expect(useCoachKey.getState().apiKey).toBe(KEY);
  });

  it("remembers the key only when asked, and removing it clears it everywhere", async () => {
    page();
    await userEvent.click(screen.getByTestId("remember-key"));
    await userEvent.type(screen.getByTestId("key-input"), KEY);
    await userEvent.click(screen.getByTestId("save-key"));
    expect(screen.getByTestId("key-status")).toHaveTextContent("kept in this browser");
    expect(Object.values({ ...localStorage })).toContain(KEY);
    // The key is never in the preferences.
    expect(localStorage.getItem("prefs.v1") ?? "").not.toContain(KEY);
    await userEvent.click(screen.getByTestId("remove-key"));
    expect(Object.values({ ...localStorage })).not.toContain(KEY);
    expect(useCoachKey.getState().apiKey).toBe("");
  });

  it("saves the level and the model, and an empty model returns to the default", async () => {
    page();
    await userEvent.click(screen.getByRole("radio", { name: /Beginner/ }));
    expect(usePreferences.getState().coachLevel).toBe("beginner");
    const model = screen.getByTestId("model-input");
    await userEvent.clear(model);
    await userEvent.tab();
    expect(usePreferences.getState().geminiModel).toBe("gemini-helium");
    await userEvent.type(model, "x");
    expect(usePreferences.getState().geminiModel).toContain("x");
  });

  it("shows this month's usage and an estimate only when the player entered prices", async () => {
    const repos = memoryRepositories();
    resetRepositoriesForTests(Promise.resolve(repos));
    await repos.usage.add({ id: "u1", at: Date.now(), provider: "gemini", model: "m", task: "explain_move", inputTokens: 2_000_000, outputTokens: 1_000_000, ok: true, schemaVersion: 1 });
    await repos.usage.add({ id: "u2", at: Date.now(), provider: "gemini", model: "m", task: "explain_move", inputTokens: 0, outputTokens: 0, ok: false, schemaVersion: 1 });
    usePreferences.setState({ priceInPerMillion: 0.5, priceOutPerMillion: 2 });
    page();
    await waitFor(() => expect(screen.getByTestId("usage")).toHaveTextContent("2 requests (1 failed)"));
    expect(screen.getByTestId("usage")).toHaveTextContent("2,000,000 tokens in");
    expect(screen.getByTestId("usage")).toHaveTextContent("about $3.0000");
  });
});
