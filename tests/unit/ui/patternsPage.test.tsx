// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePatterns } from "@/app/patterns/patternsStore";
import { usePreferences } from "@/app/prefs";
import { MOTIF_INFO, levelName, motifText, percent } from "@/ui/review/motifs";
import { startPly } from "@/ui/format";
import { PatternsPage } from "@/ui/pages/PatternsPage";
import type { LoadedStats } from "@/app/patterns/patternsService";
import type { MotifTag } from "@/core/motifs";
import { ALL_MOTIF_IDS } from "@/core/motifs";
import { fakeGame } from "../../helpers/stats";

/** The Patterns page, rendered from synthetic stored games (no engine, no storage). */
function loaded(games: number, withHanging: number): LoadedStats {
  const list = Array.from({ length: games }, (_, k) =>
    fakeGame({
      id: `g${k}`,
      playedAt: 100 + k,
      timeClass: k % 2 ? "bullet" : "blitz",
      moves: k < withHanging ? [{ ply: 11, loss: 25, tags: ["hanging_piece"], label: "blunder" }] : [],
    }),
  );
  return { games: list, notMatched: 2, notAnalysed: 1, presets: Object.fromEntries(list.map((g) => [g.game.id, "quick"])) };
}

function show(stats: LoadedStats, username: string | undefined = "me") {
  usePreferences.setState({ chesscomUsername: username ?? "" });
  usePatterns.setState({ status: "ready", loaded: stats, username, error: undefined, load: vi.fn(() => Promise.resolve()) });
  return render(
    <MemoryRouter>
      <PatternsPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("PatternsPage", () => {
  it("asks who the player is when no username is set, and says nothing else", () => {
    show(loaded(0, 0), "");
    expect(screen.getByRole("heading", { name: "Who are you on Chess.com?" })).toBeInTheDocument();
    expect(screen.queryByText("Analyse my latest games")).not.toBeInTheDocument();
  });

  it("with fewer than 10 games shows only how many more are needed", () => {
    show(loaded(7, 7));
    expect(screen.getByTestId("no-patterns")).toHaveTextContent("Analyse 3 more games");
    expect(screen.getByTestId("games-counted")).toHaveTextContent("7 analysed games of yours");
    expect(screen.getByTestId("games-counted")).toHaveTextContent("1 saved game isn't analysed yet");
    expect(screen.getByTestId("games-counted")).toHaveTextContent("2 saved games don't include your username");
    expect(screen.queryByTestId("claims")).not.toBeInTheDocument();
  });

  it("with enough games and no repeats says so, without inventing a pattern", () => {
    show(loaded(12, 1));
    expect(screen.getByTestId("no-patterns")).toHaveTextContent("No repeated pattern found in your 12 games yet");
  });

  it("shows a ranked claim with rate, cost, examples that open the game at the move, and practice", async () => {
    show(loaded(12, 12));
    const heading = screen.getByTestId("claim-hanging_piece");
    expect(heading).toHaveTextContent("1. Hanging pieces");
    expect(heading).toHaveTextContent("Possible pattern");
    const card = heading.closest("section")!;
    expect(card).toHaveTextContent("Happened 12 times in 12 of 12 games (100%)");
    expect(card).toHaveTextContent("cost about 300 points of winning chance");
    const links = within(card).getAllByRole("link").filter((l) => l.getAttribute("href")?.startsWith("/review/"));
    expect(links).toHaveLength(5); // at most five examples
    expect(links[0]).toHaveAttribute("href", "/review/g11?move=11&preset=quick"); // newest first, at the move, with its analysis
    expect(screen.getByRole("heading", { name: "About these numbers" })).toBeInTheDocument();

    await userEvent.click(within(card).getByText("Practise this"));
    const practice = screen.getByTestId("practice-hanging_piece");
    expect(within(practice).getByRole("link", { name: "Hanging pieces puzzles" })).toHaveAttribute("href", "https://lichess.org/training/hangingPiece");
    expect(within(practice).getAllByRole("button", { name: "Show the better move" })).toHaveLength(5);
  });

  it("filters by time control and re-runs the gates on what is left", async () => {
    show(loaded(12, 12));
    expect(screen.getByTestId("claim-hanging_piece")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: "Bullet" })); // leaves blitz only: 6 games
    expect(screen.getByTestId("games-counted")).toHaveTextContent("6 analysed games");
    expect(screen.queryByTestId("claim-hanging_piece")).not.toBeInTheDocument();
    expect(screen.getByTestId("no-patterns")).toHaveTextContent("Analyse 4 more games");
  });
});

describe("motif wording", () => {
  it("has plain-language text for every detector that exists, with no engine jargon", () => {
    const built = ALL_MOTIF_IDS.filter((id) => MOTIF_INFO[id]);
    expect(built).toHaveLength(11);
    for (const id of built) {
      const info = MOTIF_INFO[id]!;
      const tag: MotifTag = { id, side: "w", confidence: "high", evidence: {} };
      const text = `${info.name} ${info.meaning} ${motifText(tag)}`;
      expect(text).not.toMatch(/\b(SEE|PV|ply|plies|centipawn|cp)\b/i);
      expect(motifText(tag).length).toBeGreaterThan(10);
    }
  });

  it("includes the evidence it has", () => {
    const tag = (id: MotifTag["id"], evidence: MotifTag["evidence"]): MotifTag => ({ id, side: "w", confidence: "high", evidence });
    expect(motifText(tag("allowed_mate", { mateIn: 2 }))).toContain("in 2");
    expect(motifText(tag("fork", { moveSan: "Nf7+", squares: ["d8", "h8"] }))).toContain("Nf7+");
    expect(motifText(tag("time_trouble", { secondsLeft: 12.4 }))).toContain("12 seconds");
    expect(motifText(tag("opening_deviation", { opening: { eco: "C50", name: "Italian Game" }, bookMoves: ["Bc5", "Nf6"] }))).toContain("Bc5, Nf6");
  });

  it("names levels and percentages", () => {
    expect(levelName("emerging")).toBe("Possible pattern");
    expect(levelName("established")).toBe("Recurring weakness");
    expect(percent(0.256)).toBe("26%");
  });
});

describe("startPly (?move=N)", () => {
  it.each([
    [null, 40, 0],
    ["12", 40, 12],
    ["0", 40, 0],
    ["99", 40, 40],
    ["-3", 40, 0],
    ["abc", 40, 0],
    ["1.5", 40, 0],
    ["", 40, 0],
  ])("%s with %i plies -> %i", (param, last, expected) => {
    expect(startPly(param, last)).toBe(expected);
  });
});
