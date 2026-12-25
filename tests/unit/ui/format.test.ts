import { describe, expect, it } from "vitest";
import { STANDARD_START_FEN } from "@/core/chess/position";
import { formatMoveCount, formatPlayer, formatScore, gameFileName, gameTitle, hasPlayerNames } from "@/ui/format";

describe("formatScore (display only, White's perspective)", () => {
  it.each([
    [{ kind: "cp", value: 124 }, "+1.24"],
    [{ kind: "cp", value: -30 }, "−0.30"],
    [{ kind: "cp", value: 0 }, "0.00"],
    [{ kind: "cp", value: 5 }, "+0.05"],
    [{ kind: "cp", value: -1068 }, "−10.68"],
    [{ kind: "mate", moves: 3 }, "M3"],
    [{ kind: "mate", moves: -2 }, "−M2"],
    [{ kind: "terminal", result: "1-0" }, "1–0"],
    [{ kind: "terminal", result: "0-1" }, "0–1"],
    [{ kind: "terminal", result: "1/2-1/2" }, "½–½"],
  ] as const)("%o -> %s", (score, text) => {
    expect(formatScore(score)).toBe(text);
  });
});


describe("formatMoveCount (full moves, not plies)", () => {
  it.each([
    [0, "0 moves"],
    [1, "1 move"],
    [2, "1 move"],
    [3, "2 moves"],
    [27, "14 moves"],
    [28, "14 moves"],
  ])("%i plies from the start position -> %s", (plies, text) => {
    expect(formatMoveCount(STANDARD_START_FEN, plies)).toBe(text);
  });

  it("counts a game that starts with Black to move by the move numbers it spans", () => {
    const blackFirst = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
    expect(formatMoveCount(blackFirst, 1)).toBe("1 move");
    expect(formatMoveCount(blackFirst, 2)).toBe("2 moves"); // Black's move 1, then White's move 2
    expect(formatMoveCount(blackFirst, 3)).toBe("2 moves");
  });
});

describe("games without player names", () => {
  const base = { headers: {} as Record<string, string>, playedAt: undefined as number | undefined };
  const named = (name: string) => ({ name });

  it("shows both names when both are known", () => {
    const game = { ...base, white: named("Alice"), black: named("Bob") };
    expect(hasPlayerNames(game)).toBe(true);
    expect(gameTitle(game)).toBe("Alice vs Bob");
  });

  it("treats an empty name and the PGN placeholder ? as unknown", () => {
    expect(hasPlayerNames({ ...base, white: named("?"), black: named("") })).toBe(false);
    expect(hasPlayerNames({ ...base, white: named("?"), black: named("Bob") })).toBe(true);
  });

  it("never prints ? for a single unknown player", () => {
    const game = { ...base, white: named("?"), black: named("Bob") };
    expect(formatPlayer(game.white)).toBe("Unknown player");
    expect(gameTitle(game)).toBe("Unknown player vs Bob");
  });

  it("uses the Event tag when both names are unknown", () => {
    const game = { ...base, headers: { Event: "Club championship, round 3" }, white: named("?"), black: named("?") };
    expect(gameTitle(game)).toBe("Club championship, round 3");
  });

  it("ignores an Event tag that is empty or ?", () => {
    for (const Event of ["?", "  ", ""]) {
      expect(gameTitle({ ...base, headers: { Event }, white: named("?"), black: named("?") })).toBe("Game from PGN");
    }
  });

  it("falls back to 'Game from PGN' with the date when it has one, and never invents a date", () => {
    const played = Date.UTC(2026, 11, 7, 12);
    expect(gameTitle({ ...base, playedAt: played, white: named("?"), black: named("?") })).toMatch(/^Game from PGN, .*2026/);
    expect(gameTitle({ ...base, white: named("?"), black: named("?") })).toBe("Game from PGN");
    // The first-import time, when the game has no date of its own.
    expect(gameTitle({ ...base, createdAt: played, white: named("?"), black: named("?") })).toMatch(/^Game from PGN, .*2026/);
  });
});

describe("gameFileName (the downloaded PGN)", () => {
  const base = { headers: {} as Record<string, string>, playedAt: undefined as number | undefined };
  it("keeps the player names when known", () => {
    expect(gameFileName({ ...base, white: { name: "Alice" }, black: { name: "Bob Smith" } })).toBe("Alice-vs-Bob_Smith.pgn");
  });
  it("is never _-vs-_.pgn", () => {
    const unknown = { ...base, white: { name: "?" }, black: { name: "?" } };
    expect(gameFileName(unknown)).toBe("Game_from_PGN.pgn");
    expect(gameFileName({ ...unknown, headers: { Event: "Club / round 3" } })).toBe("Club_round_3.pgn");
    expect(gameFileName({ ...unknown, white: { name: "?" }, black: { name: "Bob" } })).toBe("Unknown_player-vs-Bob.pgn");
  });
});
