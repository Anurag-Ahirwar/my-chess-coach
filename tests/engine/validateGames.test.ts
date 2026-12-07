// Phase 3 Stage 3: the validation report on the owner's 10 most recent Chess.com games.
// Writes ONLY to local/validation/ (gitignored: the repository is public, and the owner's games,
// username and report are never committed).
//
//   PowerShell:  $env:LIVE_CHESSCOM_USER="name"; npm run validate:games
//   or put the username in local/chesscom-user.txt and run:  npm run validate:games
//   Regression games only (no username, no network, no engine):  $env:VALIDATE_GAMES="regression"; npm run validate:games
//
// Each game is analysed once at the Standard preset with the real engine (the same Node engine
// project that recorded the regression analyses) and the raw analysis is kept in
// local/validation/raw/, so running again re-derives without engine work.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { analyzeGame } from "@/app/analysis/analyzeGame";
import { importChessComGame, isAnalysable } from "@/app/importService";
import { PRESETS, type RawAnalysis } from "@/core/engine/analysis";
import type { GameRecord } from "@/core/game/types";
import { METHODOLOGY_V1 } from "@/core/methodology/v1";
import { EnginePool } from "@/infra/engine/enginePool";
import { ChessComClient, type ChessComGame } from "@/infra/chesscom";
import { readFixture } from "../helpers/fixtures";
import { gameFromPgn } from "../helpers/games";
import { realOpeningIndex } from "../helpers/openings";
import { renderReport, validateGame, type GameValidation } from "../helpers/validationReport";
import { nodeEngineFleet } from "./nodeTransport";

const ROOT = join(import.meta.dirname, "..", "..");
const OUT = join(ROOT, "local", "validation");
const USER_FILE = join(ROOT, "local", "chesscom-user.txt");
const COUNT = 10;
// The regression games (decision Q3), as in recordReviews.test.ts and the snapshot test.
const REGRESSION_GAMES = ["06-blitz", "19-rapid", "10-bullet", "12-blitz", "14-blitz", "23-daily", "07-bullet", "02-blitz", "16-rapid", "21-daily"];

// Runs only when asked for: `npm run validate:games` (npm sets npm_lifecycle_event to the script
// name) or VALIDATE_GAMES. Never as part of `npm run test:engine`, which must not call Chess.com
// or rewrite the local report just because a username file exists.
const ASKED = process.env["npm_lifecycle_event"] === "validate:games" || process.env["VALIDATE_GAMES"] !== undefined;
const user = process.env["LIVE_CHESSCOM_USER"]?.trim() || (existsSync(USER_FILE) ? readFileSync(USER_FILE, "utf8").trim() : "");
const MODE = !ASKED ? undefined : process.env["VALIDATE_GAMES"] === "regression" ? "regression" : user ? "live" : undefined;

const client = new ChessComClient({
  fetch: (input, init) => fetch(input, { ...init, headers: { ...init?.headers, "User-Agent": "chess-coach-validation/0.1 (local)" } }),
});

let pool: EnginePool | undefined;
afterAll(async () => {
  await pool?.shutdown();
});

const index = () => realOpeningIndex().index;
const write = (file: string, text: string) => {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, file), text);
};

describe.runIf(MODE === "regression")("validation report: the 10 regression games (stored analyses)", () => {
  it("writes local/validation/regression-report.md", async () => {
    const results: GameValidation[] = [];
    for (const name of REGRESSION_GAMES) {
      const game = await gameFromPgn(readFixture("pgn", "chesscom", `${name}.pgn`));
      const raw = JSON.parse(readFileSync(join(ROOT, "tests", "fixtures", "review", "raw", `${name}.standard.json`), "utf8")) as RawAnalysis;
      results.push(validateGame({ name, game, raw, index: index(), config: METHODOLOGY_V1 }));
    }
    write("regression-report.md", renderReport(`Validation report: regression games, methodology ${METHODOLOGY_V1.version}`, results));
    expect(results.every((r) => r.checks.every((c) => c.ok))).toBe(true);
  });
});

describe.runIf(MODE === "live")(`validation report: the ${COUNT} most recent Chess.com games`, () => {
  it("analyses (once), validates and writes local/validation/report.md", { timeout: 6 * 3_600_000 }, async () => {
    const recent: ChessComGame[] = [];
    for (const month of await client.getArchives(user)) {
      const { games } = await client.getMonthGames(user, month.year, month.month);
      recent.push(...games.filter(isAnalysable));
      if (recent.length >= COUNT) break;
    }
    // Most recent first.
    const games = recent.sort((a, b) => (b.end_time ?? 0) - (a.end_time ?? 0)).slice(0, COUNT);
    expect(games.length).toBeGreaterThan(0);
    mkdirSync(join(OUT, "raw"), { recursive: true });

    const results: GameValidation[] = [];
    const listing: string[] = [];
    for (const [n, source] of games.entries()) {
      const game: GameRecord = await importChessComGame(source);
      const file = join(OUT, "raw", `${game.id.replace(/[^a-z0-9-]/gi, "_")}.standard.json`);
      let raw: RawAnalysis;
      if (existsSync(file)) raw = JSON.parse(readFileSync(file, "utf8")) as RawAnalysis;
      else {
        pool ??= new EnginePool(nodeEngineFleet().factory, { size: 4 });
        const started = Date.now();
        const run = await analyzeGame(game, PRESETS.standard, { searcher: pool });
        raw = run.analysis;
        writeFileSync(file, `${JSON.stringify(raw)}\n`);
        console.log(`analysed ${n + 1}/${games.length}: ${game.plies.length} plies in ${((Date.now() - started) / 1000).toFixed(0)} s (${run.status})`);
      }
      const name = `G${n + 1}`;
      const played = game.playedAt ? new Date(game.playedAt).toISOString().slice(0, 16).replace("T", " ") : "?";
      listing.push(`| ${name} | ${played} UTC | ${game.white.name} vs ${game.black.name} | ${game.result} | ${source.time_class} | ${game.plies.length} | ${source.url} |`);
      results.push(validateGame({ name, game, raw, index: index(), config: METHODOLOGY_V1, chesscom: source.accuracies, url: source.url }));
    }

    const notes = [
      `Methodology ${METHODOLOGY_V1.version}, Standard preset, Stockfish 19.0.1 lite (single-threaded, Node). Generated ${new Date().toISOString()}.`,
      "Kept local: this file, the games and the raw analyses are in local/ (gitignored) and are never committed.",
      "",
      "| Game | Played | Players | Result | Type | Plies | Chess.com |",
      "|---|---|---|---|---|---|---|",
      ...listing,
      "",
      "**To review a game in the app:** run `npm run dev`, open http://localhost:5173, enter your username under Chess.com and choose Find games. Games are listed one month at a time, newest first; pick an older month with the Month selector. Choose Review on the game, check the preset is Standard, then Analyse game. The browser uses the same engine build, settings and fixed node budget, so it should give the same labels and accuracy as this report (checked on one game: identical accuracy, ACPL and label counts).",
      "Great (!) and Brilliant (!!) are hidden by default; turn on experimental labels in the review to see them.",
    ];
    write("report.md", renderReport(`Validation report: your ${games.length} most recent Chess.com games`, results, notes));
    write("report.json", `${JSON.stringify(results, null, 1)}\n`);
    const failed = results.flatMap((r) => r.checks.filter((c) => !c.ok).map((c) => `${r.name} ${c.id}: ${c.failures.slice(0, 3).join("; ")}`));
    expect(failed).toEqual([]);
  });
});
