// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCoach } from "@/app/coach/coachStore";
import { useCoachKey } from "@/app/coach/keyStore";
import { usePatterns } from "@/app/patterns/patternsStore";
import type { LoadedStats } from "@/app/patterns/patternsService";
import { usePreferences } from "@/app/prefs";
import { resetRepositoriesForTests } from "@/app/storage";
import { memoryRepositories } from "@/infra/storage/repositories";
import { PatternsPage } from "@/ui/pages/PatternsPage";
import { fakeGame } from "../../helpers/stats";

function loaded(games: number, withHanging: number): LoadedStats {
  const list = Array.from({ length: games }, (_, k) =>
    fakeGame({ id: `g${k}`, playedAt: 100 + k, timeClass: "blitz", moves: k < withHanging ? [{ ply: 11, loss: 25, tags: ["hanging_piece"], label: "blunder" }] : [] }),
  );
  return { games: list, notMatched: 0, notAnalysed: 0, presets: Object.fromEntries(list.map((g) => [g.game.id, "quick"])) };
}

function show(stats: LoadedStats) {
  usePreferences.setState({ chesscomUsername: "me", coachConsent: true, coachLevel: "beginner" });
  usePatterns.setState({ status: "ready", loaded: stats, username: "me", error: undefined, load: vi.fn(() => Promise.resolve()) });
  return render(
    <MemoryRouter>
      <PatternsPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  localStorage.clear();
  resetRepositoriesForTests(Promise.resolve(memoryRepositories()));
  useCoachKey.setState({ apiKey: "", remembered: false });
  useCoach.getState().reset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const reply = (value: unknown) =>
  new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } }), { status: 200 });

describe("the coach's reading on the Patterns page", () => {
  it("is built in and needs no key; it mentions only patterns that passed the gate", () => {
    show(loaded(30, 10));
    const card = screen.getByTestId("coach-patterns");
    expect(card).toHaveAttribute("data-source", "template");
    expect(card).toHaveTextContent("Hanging pieces");
    expect(screen.queryByTestId("patterns-with-ai")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Coach settings" })).toBeInTheDocument();
  });

  it("is absent when no pattern passed the gate", () => {
    show(loaded(30, 0));
    expect(screen.queryByTestId("coach-patterns")).not.toBeInTheDocument();
  });

  it("with a key, an AI wording is shown only if it passes; the plan can use only the app's drills", async () => {
    useCoachKey.getState().setKey("k-123456", false);
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(() => Promise.resolve(reply({ overview: "Pieces are left hanging.", patterns: [{ motif: "hanging_piece", text: "Check each piece before you move." }], focus: "Count your pieces before every move." })))
      // A plan with an invented drill, rejected twice (the retry): the built-in plan stays.
      .mockImplementation(() => Promise.resolve(reply({ items: [{ drillId: "invented:drill", text: "Do something." }] })));
    vi.stubGlobal("fetch", fetchMock);
    show(loaded(30, 10));
    await userEvent.click(screen.getByTestId("patterns-with-ai"));
    await waitFor(() => expect(screen.getByTestId("coach-patterns")).toHaveAttribute("data-source", "llm"));
    expect(screen.getByText("Count your pieces before every move.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("coach-patterns-fallback")).toBeInTheDocument());
    const plan = screen.getByTestId("training-plan");
    expect(plan).not.toHaveTextContent("Do something.");
    expect(plan.querySelector("a")?.getAttribute("href")).toBe("#claim-hanging_piece");
    // What was sent has counts and pattern names only: no game ids, no username.
    const bodies = fetchMock.mock.calls.map((c) => (c as unknown as [string, RequestInit])[1].body as string).join("\n");
    expect(bodies).not.toContain("g1");
    expect(bodies).not.toContain('"me"');
  });
});
