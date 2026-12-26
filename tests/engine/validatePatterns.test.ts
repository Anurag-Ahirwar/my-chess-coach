// Phase 4 Stage 6: the patterns validation on the owner's latest 50 Chess.com games.
// Writes ONLY to local/validation/ (gitignored: the repository is public, and the owner's games,
// username and report are never committed).
//
//   put the username in local/chesscom-user.txt (or set LIVE_CHESSCOM_USER) and run:  npm run validate:patterns
//
// Each game is analysed once at the Quick preset with the real engine (as the batch analysis does by
// default); raw analyses are kept in local/validation/quick/, so running again only re-derives.
// The report has: the ranked patterns, the tags per detector, a random sample of 10 tags per detector
// for the owner to mark as right or wrong (precision), and how Quick compares with Standard on the
// games that were also analysed at Standard.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { analyzeGame } from "@/app/analysis/analyzeGame";
import { importChessComGame, isAnalysable } from "@/app/importService";
import { numberedLine } from "@/ui/review/presentation";
import { motifName, motifText } from "@/ui/review/motifs";
import { PRESETS, type RawAnalysis } from "@/core/engine/analysis";
import { HIDDEN_MOTIFS } from "@/core/motifs";
import { resolveUserColor } from "@/core/game/record";
import { METHODOLOGY_V1 } from "@/core/methodology/v1";
import { TACTICAL_MOTIFS, CONTEXT_MOTIFS, type MotifId } from "@/core/motifs";
import { deriveReview, type GameReview } from "@/core/review";
import { buildPatternReport, buildPractice, type StatsGame } from "@/core/stats";
import { EnginePool } from "@/infra/engine/enginePool";
import { ChessComClient, type ChessComGame } from "@/infra/chesscom";
import { realOpeningIndex } from "../helpers/openings";
import { nodeEngineFleet } from "./nodeTransport";

const ROOT = join(import.meta.dirname, "..", "..");
const OUT = join(ROOT, "local", "validation");
const USER_FILE = join(ROOT, "local", "chesscom-user.txt");
const COUNT = 50;
const SAMPLE = 10;
// Re-runs after a methodology change (1.3.0): VALIDATE_SAMPLE=allowed_mate,missed_capture,opening_deviation draws a
// new sample for those detectors only; VALIDATE_SEED changes the draw; the games stay the ones already analysed
// (cached in local/validation/quick) unless VALIDATE_FRESH=1 asks for the newest games.
const ONLY = new Set((process.env["VALIDATE_SAMPLE"] ?? "").split(",").map((s) => s.trim()).filter(Boolean));
const SEED = Number(process.env["VALIDATE_SEED"] ?? 20261227);
const PIN = process.env["VALIDATE_FRESH"] === undefined;
// The owner's marks of the earlier samples, oldest first (a later mark of the same tag wins).
const PREMARKED = ["patterns-premarked.md", "patterns-premarked-1.3.0.md"].map((f) => join(OUT, f));
/** The section titles of the first review's file (the names the app used in 1.2.0), by detector. */
const FIRST_REVIEW_TITLE: Partial<Record<MotifId, string>> = {
  allowed_mate: "Allowing a forced checkmate",
  missed_capture: "Missed free captures",
  opening_deviation: "Leaving the opening book early",
};

const ASKED = process.env["npm_lifecycle_event"] === "validate:patterns" || process.env["VALIDATE_PATTERNS"] !== undefined;
const user = process.env["LIVE_CHESSCOM_USER"]?.trim() || (existsSync(USER_FILE) ? readFileSync(USER_FILE, "utf8").trim() : "");

const client = new ChessComClient({
  fetch: (input, init) => fetch(input, { ...init, headers: { ...init?.headers, "User-Agent": "chess-coach-validation/0.1 (local)" } }),
});

let pool: EnginePool | undefined;
afterAll(async () => {
  await pool?.shutdown();
});

/** A small deterministic generator, so the precision sample is the same on every run. */
function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Found {
  id: MotifId;
  owner: boolean;
  game: StatsGame;
  gameNumber: number;
  url: string;
  ply: number;
}

const moveNo = (ply: number) => `${Math.ceil(ply / 2)}${ply % 2 === 0 ? "…" : "."}`;

describe.runIf(ASKED && user !== "")("patterns validation: the latest 50 games", () => {
  it("analyses (once, Quick), then writes local/validation/patterns-report.md", { timeout: 6 * 3_600_000 }, async () => {
    const found: ChessComGame[] = [];
    for (const month of await client.getArchives(user)) {
      const { games } = await client.getMonthGames(user, month.year, month.month);
      found.push(...games.filter(isAnalysable));
      if (found.length >= COUNT * 2) break;
    }
    const sources = found.sort((a, b) => (b.end_time ?? 0) - (a.end_time ?? 0));
    mkdirSync(join(OUT, "quick"), { recursive: true });
    const index = realOpeningIndex().index;
    const standardRaw = new Map<string, RawAnalysis>();
    for (const file of existsSync(join(OUT, "raw")) ? readdirSync(join(OUT, "raw")) : []) {
      const raw = JSON.parse(readFileSync(join(OUT, "raw", file), "utf8")) as RawAnalysis;
      standardRaw.set(raw.gameId, raw);
    }

    const stats: StatsGame[] = [];
    const urls = new Map<string, string>();
    const standardReviews = new Map<string, GameReview>();
    let skipped = 0;
    let notPinned = 0;
    for (const source of sources) {
      if (stats.length >= COUNT) break;
      const game = await importChessComGame(source);
      const owner = resolveUserColor(game, user);
      if (!owner || game.plies.length < 9) {
        skipped++;
        continue;
      }
      urls.set(game.id, source.url);
      const file = join(OUT, "quick", `${game.id.replace(/[^a-z0-9-]/gi, "_")}.quick.json`);
      // Pinned to the games analysed before: a game played since then has no cached analysis and is not counted.
      if (PIN && !existsSync(file)) {
        notPinned++;
        continue;
      }
      let raw: RawAnalysis;
      if (existsSync(file)) raw = JSON.parse(readFileSync(file, "utf8")) as RawAnalysis;
      else {
        pool ??= new EnginePool(nodeEngineFleet().factory, { size: 4 });
        const started = Date.now();
        const run = await analyzeGame(game, PRESETS.quick, { searcher: pool });
        raw = run.analysis;
        writeFileSync(file, `${JSON.stringify(raw)}\n`);
        console.log(`analysed ${stats.length + 1}/${COUNT}: ${game.plies.length} plies in ${((Date.now() - started) / 1000).toFixed(1)} s (${run.status})`);
      }
      const review = deriveReview({ game, raw, index, config: METHODOLOGY_V1 });
      stats.push({ game, review, owner, timeClass: source.time_class ?? "other" });
      const standard = standardRaw.get(game.id);
      if (standard) standardReviews.set(game.id, deriveReview({ game, raw: standard, index, config: METHODOLOGY_V1 }));
    }
    expect(stats.length).toBeGreaterThan(0);

    // The games analysed earlier at Standard that are not among the latest 50: analyse them at Quick too, for section 4.
    const compare: { quick: StatsGame; standard: GameReview }[] = [];
    for (const g of stats) {
      const s = standardReviews.get(g.game.id);
      if (s) compare.push({ quick: g, standard: s });
    }
    const missing = new Set([...standardRaw.keys()].filter((id) => !compare.some((c) => c.quick.game.id === id)));
    for (const month of missing.size > 0 ? await client.getArchives(user) : []) {
      if (missing.size === 0) break;
      const { games } = await client.getMonthGames(user, month.year, month.month);
      for (const source of games.filter(isAnalysable)) {
        const game = await importChessComGame(source);
        const standard = standardRaw.get(game.id);
        const owner = resolveUserColor(game, user);
        if (!standard || !missing.has(game.id) || !owner) continue;
        const file = join(OUT, "quick", `${game.id.replace(/[^a-z0-9-]/gi, "_")}.quick.json`);
        let raw: RawAnalysis;
        if (existsSync(file)) raw = JSON.parse(readFileSync(file, "utf8")) as RawAnalysis;
        else {
          pool ??= new EnginePool(nodeEngineFleet().factory, { size: 4 });
          raw = (await analyzeGame(game, PRESETS.quick, { searcher: pool })).analysis;
          writeFileSync(file, `${JSON.stringify(raw)}\n`);
        }
        compare.push({ quick: { game, review: deriveReview({ game, raw, index, config: METHODOLOGY_V1 }), owner, timeClass: source.time_class ?? "other" }, standard: deriveReview({ game, raw: standard, index, config: METHODOLOGY_V1 }) });
        missing.delete(game.id);
      }
    }

    const report = buildPatternReport(stats, { config: METHODOLOGY_V1, generatedAt: Date.now(), hidden: HIDDEN_MOTIFS });
    const practice = buildPractice(report.claims, stats);

    // Every tag, for both players.
    const all: Found[] = [];
    stats.forEach((g, k) => {
      g.review.moves.forEach((move) => {
        for (const tag of move.motifs) all.push({ id: tag.id, owner: move.color === g.owner, game: g, gameNumber: k + 1, url: urls.get(g.game.id) ?? "", ply: move.plyIndex });
      });
    });
    const detectors = [...TACTICAL_MOTIFS, ...CONTEXT_MOTIFS];
    const lines: string[] = [];
    const push = (...text: string[]) => lines.push(...text);

    push(`# Patterns validation: your ${stats.length} latest games`, "");
    push(`Methodology ${METHODOLOGY_V1.version}, Quick preset (150k nodes), Stockfish 19.0.1 lite (single-threaded, Node). Generated ${new Date().toISOString()}.`);
    push("Kept local: this file, the games and the raw analyses are in local/ (gitignored) and never committed.", "");
    push(`Games counted: ${report.gamesAnalysed}. Left out: ${skipped} (not yours by username, or fewer than 5 of your moves).${PIN ? ` Games played since the first analysis are not counted, so the games are the same as in the first review (${notPinned} newer or older games skipped).` : ""}`, "");
    push(`Hidden detectors (not in the ranking below): ${HIDDEN_MOTIFS.join(", ") || "none"}.`, "");

    push("## 1. Ranked patterns (what the Patterns page would show)", "");
    if (report.claims.length === 0) push(report.moreGamesNeeded !== undefined ? `Fewer than 10 games: ${report.moreGamesNeeded} more needed.` : `No repeated pattern found in these ${report.gamesAnalysed} games.`);
    report.claims.forEach((c, i) => {
      push(
        `${i + 1}. **${motifName(c.motif)}** (${c.level}): ${c.occurrences} times in ${c.games} of ${c.totalGamesConsidered} games, ${c.ratePer100Moves.toFixed(1)} per 100 moves, ${Math.round(c.totalWinPctLost)} Win% lost; Wilson lower bound ${(c.wilsonLower90 * 100).toFixed(0)}%.`,
      );
    });
    push("", `Win% lost on the marked moves: ${Math.round(report.totalWinPctLost)}; not covered by any pattern: ${Math.round(report.uncoveredWinPctLost)}.`, "");
    for (const plan of practice) {
      push(`- Practice for ${motifName(plan.motif)}: ${plan.positions.length} own positions, ${plan.puzzles.map((p) => p.url).join(", ") || "no puzzle theme"}${plan.openings.length ? `, ${plan.openings.length} opening(s) to repair` : ""}.`);
    }

    push("", "## 2. Tags per detector", "", "| Detector | Your moves | Opponent's moves | Games with it (yours) |", "|---|---:|---:|---:|");
    for (const id of detectors) {
      const mine = all.filter((t) => t.id === id && t.owner);
      const theirs = all.filter((t) => t.id === id && !t.owner);
      push(`| ${id} | ${mine.length} | ${theirs.length} | ${new Set(mine.map((t) => t.game.game.id)).size} |`);
    }
    push("", `Detectors with no tag at all in these games: ${detectors.filter((id) => !all.some((t) => t.id === id)).join(", ") || "none"}.`, "");

    push("## 3. Precision sample (for you to mark)", "");
    push(
      ONLY.size > 0
        ? `A NEW sample of up to ${SAMPLE} tags for ${[...ONLY].join(", ")} only (methodology ${METHODOLOGY_V1.version}); the other detectors keep the verdict of the first review. Tags you already judged in the first sample are used last, and are marked with what you said then.`
        : `For each detector, ${SAMPLE} tags chosen at random (fixed seed) from ALL tags, yours and your opponents', since the detectors are the same for both.`,
      "Open the game on Chess.com or in the app (Review, go to the move), look at the position before the move, and mark **Right** if the tag describes a real mistake of that kind, **Wrong** if not. The rule: at least 8 of 10 right, else the detector is hidden. With fewer than 10 tags all of them are listed.",
      "",
    );
    // What the owner already judged in the first review, by game number and move, from the pre-marked file.
    const judged = new Map<string, string>();
    for (const file of ONLY.size > 0 ? PREMARKED.filter((f) => existsSync(f)) : []) {
      let section = "";
      for (const row of readFileSync(file, "utf8").split("\n")) {
        const heading = /^### (.+)$/.exec(row);
        if (heading) section = heading[1]!.trim();
        const cells = row.split("|").map((c) => c.trim());
        const game = /^\[(G\d+)\]/.exec(cells[2] ?? "");
        const mark = /\*\*(Right|Wrong)\*\*/.exec(cells[7] ?? "");
        if (section && game && mark && cells[3]) judged.set(`${section}|${game[1]}|${cells[3]}`, mark[1]!);
      }
    }
    const random = mulberry32(SEED);
    for (const id of detectors) {
      const pool = all.filter((t) => t.id === id);
      push(`### ${id} — ${motifName(id)} (${pool.length} tags)`, "");
      if (ONLY.size > 0 && !ONLY.has(id)) {
        push("Not sampled again: this detector's rule did not change, or it was judged in the first review.", "");
        continue;
      }
      if (pool.length === 0) {
        push("No tags in these games, so there is nothing to mark. (Recall can't be judged from this; see section 5.)", "");
        continue;
      }
      const seen = (t: Found) => judged.get(`${FIRST_REVIEW_TITLE[id] ?? motifName(id)}|G${t.gameNumber}|${moveNo(t.ply)} ${t.game.review.moves[t.ply - 1]!.san}`);
      const shuffled = [...pool];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
      }
      // Unseen tags first, so the sample is as fresh as the data allows.
      const sample = [...shuffled.filter((t) => seen(t) === undefined), ...shuffled.filter((t) => seen(t) !== undefined)];
      // A re-sample of a rare detector lists every tag when there are fewer than twice the sample size.
      const size = ONLY.size > 0 && pool.length < 2 * SAMPLE ? pool.length : SAMPLE;
      const fresh = sample.slice(0, size).filter((t) => seen(t) === undefined).length;
      if (ONLY.size > 0) push(`${pool.length} tags in all; ${Math.min(size, sample.length)} listed, ${fresh} of them not judged before.`, "");
      push("| # | Game | Move | Whose | Played | Best | What the app says | Mark |", "|---|---|---|---|---|---|---|---|");
      sample.slice(0, size).forEach((t, n) => {
        const move = t.game.review.moves[t.ply - 1]!;
        const tag = move.motifs.find((m) => m.id === id)!;
        const before = t.ply === 1 ? t.game.game.startFen : t.game.game.plies[t.ply - 2]!.fenAfter;
        const line = tag.evidence.line?.length ? ` Line: ${numberedLine(tag.evidence.lineStart === "before" ? before : t.game.game.plies[t.ply - 1]!.fenAfter, tag.evidence.line)}.` : "";
        const earlier = seen(t);
        push(
          `| ${n + 1} | [G${t.gameNumber}](${t.url}) | ${moveNo(t.ply)} ${move.san} | ${t.owner ? "you" : "opponent"} | ${move.san} | ${move.bestMove?.san ?? "?"} | ${motifText(tag)}${line} Win% lost ${(move.winLoss ?? 0).toFixed(0)}. | ☐ Right ☐ Wrong${earlier ? ` (earlier sample: ${earlier})` : ""} |`,
        );
      });
      push("");
    }

    push("## 4. Quick compared with Standard", "");
    if (compare.length === 0) push("No game was analysed at both Quick and Standard.");
    else {
      push(`${compare.length} games were analysed at both Quick and Standard (the earlier validation games). Tags by (game, move, detector) on those games, both players:`, "", "| Detector | Quick only | Standard only | Both |", "|---|---:|---:|---:|");
      const key = (gameId: string, review: GameReview) => new Set(review.moves.flatMap((m) => m.motifs.map((t) => `${gameId}|${m.plyIndex}|${t.id}`)));
      const quick = new Set<string>();
      const standard = new Set<string>();
      for (const c of compare) {
        key(c.quick.game.id, c.quick.review).forEach((k) => quick.add(k));
        key(c.quick.game.id, c.standard).forEach((k) => standard.add(k));
      }
      for (const id of detectors) {
        const has = (set: Set<string>) => [...set].filter((k) => k.endsWith(`|${id}`));
        const q = has(quick);
        const s = has(standard);
        push(`| ${id} | ${q.filter((k) => !standard.has(k)).length} | ${s.filter((k) => !quick.has(k)).length} | ${q.filter((k) => standard.has(k)).length} |`);
      }
    }

    push("", "## 5. What this cannot tell you", "", "Precision (are the tags right?) is measured by your marks above. Recall (what did the detectors miss?) is not measured here: it would need you to point out mistakes that were not tagged. Detectors with no tags in these games are untested on real games beyond the unit tests, which is a gap to keep in mind.");

    mkdirSync(OUT, { recursive: true });
    writeFileSync(join(OUT, "patterns-report.md"), `${lines.join("\n")}\n`);
    writeFileSync(
      join(OUT, "patterns-report.json"),
      `${JSON.stringify({ games: stats.length, claims: report.claims.map((c) => ({ ...c, evidence: c.evidence.length })), tags: Object.fromEntries(detectors.map((id) => [id, { yours: all.filter((t) => t.id === id && t.owner).length, opponent: all.filter((t) => t.id === id && !t.owner).length }])) }, null, 1)}\n`,
    );
    // The page's own claims must obey the gates, whatever the data is.
    for (const c of report.claims) {
      expect(c.games).toBeGreaterThanOrEqual(3);
      expect(c.occurrences).toBeGreaterThanOrEqual(5);
    }
  });
});
