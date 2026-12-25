import { fenMoveInfo } from "@/core/chess/notation";
import type { Fen, GameResult } from "@/core/chess/types";
import type { Score } from "@/core/engine/types";
import type { GameRecord, PlayerInfo } from "@/core/game/types";

/**
 * A raw engine score from White's perspective, for display only (docs/DATA_MODELS.md §12):
 * "+1.24", "−0.30", "0.00", "M3" (White mates), "−M2" (Black mates), or a game result.
 */
export function formatScore(score: Score): string {
  switch (score.kind) {
    case "cp": {
      const pawns = (Math.abs(score.value) / 100).toFixed(2);
      return score.value > 0 ? `+${pawns}` : score.value < 0 ? `−${pawns}` : pawns;
    }
    case "mate":
      return score.moves > 0 ? `M${score.moves}` : `−M${-score.moves}`;
    case "terminal":
      return score.result === "1/2-1/2" ? "½–½" : score.result.replace("-", "–");
  }
}

/** A PGN without a name tag, or with the placeholder "?", has no known name. */
export function isUnknownName(name: string): boolean {
  const trimmed = name.trim();
  return trimmed === "" || trimmed === "?";
}

export function formatPlayer(player: PlayerInfo): string {
  const name = isUnknownName(player.name) ? "Unknown player" : player.name;
  return player.rating && !isUnknownName(player.name) ? `${name} (${player.rating})` : name;
}

/** What the title helpers need; a stored game also has `createdAt` (its first import). */
export type TitledGame = Pick<GameRecord, "white" | "black" | "headers" | "playedAt"> & { createdAt?: number };

/** True when at least one player's name is known. */
export function hasPlayerNames(game: Pick<TitledGame, "white" | "black">): boolean {
  return !isUnknownName(game.white.name) || !isUnknownName(game.black.name);
}

function fallbackTitle(game: TitledGame): string {
  const event = game.headers["Event"]?.trim();
  if (event && event !== "?") return event;
  const when = game.playedAt ?? game.createdAt;
  return when === undefined ? "Game from PGN" : `Game from PGN, ${formatDate(when)}`;
}

/**
 * The title of a game: "White vs Black" when a name is known; with no names at all, the Event tag, or
 * "Game from PGN" and its date (the game's own date, else its first import; never an invented one).
 */
export function gameTitle(game: TitledGame): string {
  return hasPlayerNames(game) ? `${formatPlayer(game.white)} vs ${formatPlayer(game.black)}` : fallbackTitle(game);
}

/** File name for the downloaded PGN: the players' names, or the fallback title when there are none. */
export function gameFileName(game: TitledGame): string {
  const base = hasPlayerNames(game)
    ? `${isUnknownName(game.white.name) ? "Unknown player" : game.white.name}-vs-${isUnknownName(game.black.name) ? "Unknown player" : game.black.name}`
    : fallbackTitle(game);
  const safe = base.replace(/[^\w.-]+/g, "_").replace(/^_+|_+$/g, "");
  return `${safe || "game"}.pgn`;
}

/** "1 move", "27 moves": the move numbers a game spans (not plies, which readers don't count). */
export function formatMoveCount(startFen: Fen, plies: number): string {
  const { turn } = fenMoveInfo(startFen);
  const moves = turn === "w" ? Math.ceil(plies / 2) : plies === 0 ? 0 : Math.ceil((plies + 1) / 2);
  return `${moves} ${moves === 1 ? "move" : "moves"}`;
}

export function formatResult(result: GameResult): string {
  return result === "1/2-1/2" ? "½–½" : result === "*" ? "Unfinished" : result.replace("-", "–");
}

export function formatDate(epochMs: number | undefined): string {
  if (epochMs === undefined) return "Unknown date";
  return new Date(epochMs).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function formatDateTime(epochMs: number | undefined): string {
  if (epochMs === undefined) return "Unknown date";
  return new Date(epochMs).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function capitalise(text: string): string {
  return text ? text[0]!.toUpperCase() + text.slice(1) : text;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatMonth(year: number, month: number): string {
  return `${MONTHS[month - 1] ?? month} ${year}`;
}

/** The move a review link asks for (?move=N): a whole number from 0 to the last move, else the start position. */
export function startPly(param: string | null, lastPly: number): number {
  if (param === null || !/^\d+$/.test(param)) return 0;
  return Math.min(lastPly, Number(param));
}
