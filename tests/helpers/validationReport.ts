import { Chess } from "chess.js";
import type { PositionResult, RawAnalysis } from "@/core/engine/analysis";
import type { EngineLine, Score } from "@/core/engine/types";
import { winPercent } from "@/core/eval";
import type { GameRecord } from "@/core/game/types";
import { withConfig, type MethodologyConfig } from "@/core/methodology/v1";
import type { OpeningIndex } from "@/core/openings";
import { deriveReview, type GameReview, type MoveAnalysis } from "@/core/review";
import type { Label } from "@/core/classify";

/**
 * Phase 3 Stage 3: the automated validation report on real games (TEST TOOLING, not app code).
 * It checks a derived review against its raw analysis independently of the review code where it
 * can (lines are replayed with chess.js directly, counts are re-tallied), and lists moves for the
 * owner to look at. It judges nothing: it flags, the owner decides.
 */

export interface ValidationInput {
  name: string;
  game: GameRecord;
  raw: RawAnalysis;
  index: OpeningIndex;
  config: MethodologyConfig;
  /** Chess.com's reported accuracy, when the game has one (information only). */
  chesscom?: { white: number; black: number } | undefined;
  url?: string | undefined;
}

export interface Check {
  id: "lines-legal" | "graph" | "summary" | "graded-or-reason" | "complete";
  ok: boolean;
  failures: string[];
}

/** One searched position as stored: the facts needed to judge a label by hand. */
export interface SearchFacts {
  score: string;
  depth?: number;
  nodes?: number;
  pv: string[];
}

export type FlagKind = "blunder" | "mistake" | "miss" | "mate-rule" | "best-downgraded" | "great" | "brilliant";

export interface Flag {
  move: string;
  kinds: FlagKind[];
  label: Label | "ungraded";
  reasons: string[];
  winBefore?: number;
  winAfter?: number;
  winLoss?: number;
  bestMove?: string;
  /** For a best move graded below Excellent: the rule that caused it. */
  cause?: "mate:lost" | "mate:allowed" | "miss" | "band";
  before?: SearchFacts;
  after?: SearchFacts;
}

export interface LabelChange {
  move: string;
  from: Label | "ungraded";
  to: Label | "ungraded";
}

export interface GameValidation {
  name: string;
  url?: string;
  white: string;
  black: string;
  result: string;
  plies: number;
  checks: Check[];
  labels: { white: Record<Label, number>; black: Record<Label, number> };
  accuracy: { white?: number; black?: number; acplWhite?: number; acplBlack?: number };
  chesscom?: { white: number; black: number };
  flags: Flag[];
  /** U2 dry run: the same raw analysis with the blunder threshold at 15 Win% instead of 20. */
  u2: { changes: LabelChange[]; accuracyUnchanged: boolean; labels: { white: Record<Label, number>; black: Record<Label, number> } };
}

const SPECIAL: readonly Label[] = ["great", "brilliant"];
const AT_LEAST_EXCELLENT = new Set(["best", "excellent"]);

/** "12. e4" or "36...Qf3", from the FEN before the move (independent of ply numbering). */
export function moveName(fenBefore: string, san: string): string {
  const [, side, , , , full] = fenBefore.split(" ");
  return side === "b" ? `${full}...${san}` : `${full}. ${san}`;
}

function scoreText(score: Score): string {
  if (score.kind === "cp") return `${score.value >= 0 ? "+" : ""}${(score.value / 100).toFixed(2)}`;
  if (score.kind === "mate") return `mate ${score.moves > 0 ? "+" : ""}${score.moves} (White POV)`;
  return `terminal ${score.result}`;
}

/** Replays a UCI line with chess.js directly (not the app's replay), stopping at the first illegal move. */
function replay(fen: string, pv: readonly string[]): { san: string[]; illegalAt?: number } {
  const chess = new Chess(fen);
  const san: string[] = [];
  for (let i = 0; i < pv.length; i++) {
    const uci = pv[i]!;
    try {
      san.push(chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), ...(uci.length > 4 ? { promotion: uci[4] } : {}) }).san);
    } catch {
      return { san, illegalAt: i };
    }
  }
  return { san };
}

function facts(result: PositionResult | null, fen: string): SearchFacts | undefined {
  if (result?.status === "terminal") return { score: scoreText(result.terminal), pv: [] };
  if (result?.status !== "done") return undefined;
  const line: EngineLine = result.lines[0]!;
  return { score: scoreText(line.score), depth: line.depth, nodes: line.nodes, pv: replay(fen, line.pv).san.slice(0, 8) };
}

function scoreOf(result: PositionResult | null): Score | undefined {
  if (result?.status === "done") return result.lines[0]!.score;
  if (result?.status === "terminal") return result.terminal;
  return undefined;
}

/** Independent Lichess Win% for a centipawn score (methodology §4.2), to check the graph's wiring. */
function lichessWin(cp: number): number {
  const c = Math.max(-1000, Math.min(1000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
}

export function checkLines(raw: RawAnalysis, fens: readonly string[], review: GameReview): Check {
  const failures: string[] = [];
  raw.positions.forEach((result, k) => {
    if (result?.status !== "done") return;
    const fen = fens[k]!;
    for (const line of result.lines) {
      const r = replay(fen, line.pv);
      if (r.illegalAt !== undefined) failures.push(`position ${k}: line ${line.rank} has an illegal move at ${r.illegalAt} (${line.pv[r.illegalAt]})`);
      if (line.pv.length === 0) failures.push(`position ${k}: line ${line.rank} is empty`);
    }
    if (result.bestMove && replay(fen, [result.bestMove]).illegalAt !== undefined) failures.push(`position ${k}: bestmove ${result.bestMove} is illegal`);
  });
  review.moves.forEach((m, i) => {
    const before = raw.positions[i];
    const after = raw.positions[i + 1];
    if (before?.status === "done" && before.bestMove) {
      const line = before.lines.find((l) => l.pv[0] === before.bestMove);
      if (line && m.bestLineSan.join(" ") !== replay(fens[i]!, line.pv).san.join(" ")) failures.push(`move ${i}: best line shown differs from the stored line`);
      if (m.bestMove?.san !== replay(fens[i]!, [before.bestMove]).san[0]) failures.push(`move ${i}: best move shown as ${m.bestMove?.san}`);
    }
    if (after?.status === "done") {
      if (m.refutationSan.join(" ") !== replay(fens[i + 1]!, after.lines[0]!.pv).san.join(" ")) failures.push(`move ${i}: refutation shown differs from the stored line`);
    } else if (m.refutationSan.length > 0) failures.push(`move ${i}: a refutation is shown without engine data`);
  });
  return { id: "lines-legal", ok: failures.length === 0, failures };
}

export function checkGraph(raw: RawAnalysis, review: GameReview): Check {
  const failures: string[] = [];
  if (review.winSeries.length !== raw.positions.length) failures.push(`graph has ${review.winSeries.length} points for ${raw.positions.length} positions`);
  raw.positions.forEach((result, k) => {
    const shown = review.winSeries[k];
    const score = scoreOf(result);
    if (score === undefined) {
      if (shown !== null) failures.push(`position ${k}: graph shows ${shown} but there is no score (a gap is expected)`);
      return;
    }
    if (shown === null || shown === undefined) return void failures.push(`position ${k}: graph has a gap but a score is stored`);
    if (Math.abs(shown - winPercent(score, "w")) > 1e-9) failures.push(`position ${k}: graph ${shown} ≠ Win% of the stored score`);
    if (score.kind === "cp" && Math.abs(shown - lichessWin(score.value)) > 1e-9) failures.push(`position ${k}: graph ${shown} ≠ Lichess Win% of ${score.value} cp`);
    const whiteBetter = score.kind === "cp" ? score.value > 0 : score.kind === "mate" ? score.moves > 0 : score.result === "1-0";
    const blackBetter = score.kind === "cp" ? score.value < 0 : score.kind === "mate" ? score.moves < 0 : score.result === "0-1";
    if ((whiteBetter && !(shown > 50)) || (blackBetter && !(shown < 50))) failures.push(`position ${k}: graph ${shown.toFixed(1)} is on the wrong side for ${scoreText(score)}`);
  });
  return { id: "graph", ok: failures.length === 0, failures };
}

function tally(moves: readonly MoveAnalysis[]): Record<Label, number> {
  const counts = { brilliant: 0, great: 0, best: 0, excellent: 0, good: 0, book: 0, forced: 0, inaccuracy: 0, mistake: 0, miss: 0, blunder: 0 };
  for (const m of moves) if (m.label) counts[m.label]++;
  return counts;
}

export function checkSummary(review: GameReview, config: MethodologyConfig): Check {
  const failures: string[] = [];
  const final = review.coverage.pending === 0;
  for (const [color, s] of [["w", review.white], ["b", review.black]] as const) {
    const who = color === "w" ? "White" : "Black";
    const own = review.moves.filter((m) => m.color === color);
    const counts = tally(own);
    for (const [label, n] of Object.entries(counts)) if (s.labelCounts[label as Label] !== n) failures.push(`${who}: ${label} count ${s.labelCounts[label as Label]} ≠ ${n} labelled moves`);
    if (s.gradedMoves !== own.filter((m) => m.label !== undefined).length) failures.push(`${who}: graded moves ${s.gradedMoves} don't match the moves`);
    if (s.gradedMoves + s.ungradedMoves !== own.length) failures.push(`${who}: graded + ungraded ≠ ${own.length} moves`);
    const counted = own.filter((m) => m.countsTowardAccuracy).length;
    if (s.countedMoves !== counted) failures.push(`${who}: counted moves ${s.countedMoves} ≠ ${counted}`);
    if (s.countedMoves + s.excludedForced + s.excludedMissingWeight !== own.length) failures.push(`${who}: counted + forced + "not included" ≠ ${own.length} moves`);
    const missing = own.filter((m) => m.accuracy === undefined || m.volatilityWeight === undefined).length;
    if (s.excludedMissingWeight !== missing) failures.push(`${who}: "not included" ${s.excludedMissingWeight} ≠ ${missing} moves without accuracy or weight`);
    if (!final && (s.accuracy !== undefined || s.acpl !== undefined || Object.keys(s.accuracyByPhase).length > 0)) failures.push(`${who}: final numbers shown for an incomplete analysis`);
    if (final && (counted > 0) !== (s.accuracy !== undefined)) failures.push(`${who}: accuracy ${s.accuracy === undefined ? "missing" : "shown"} with ${counted} counted moves`);
    // §6.5: a phase's slice is every move whose start or end position is in the phase (lila's
    // slicing, so the move entering a phase counts for it too). With scores missing, the slice's
    // own volatility windows can change which moves count, so this is checked on complete analyses.
    if (!review.coverage.complete) continue;
    const phaseAt = phaseOfPosition(review);
    for (const phase of ["opening", "middlegame", "endgame"] as const) {
      const inPhase = review.moves.filter((m, i) => m.color === color && m.countsTowardAccuracy && (phaseAt[i] === phase || phaseAt[i + 1] === phase)).length;
      const shown = s.accuracyByPhase[phase] !== undefined;
      if (shown && inPhase < config.phases.minMovesForPhaseAccuracy) failures.push(`${who}: ${phase} accuracy shown with only ${inPhase} counted moves`);
      if (!shown && inPhase >= config.phases.minMovesForPhaseAccuracy) failures.push(`${who}: ${phase} accuracy missing with ${inPhase} counted moves`);
    }
  }
  const phaseAt = phaseOfPosition(review);
  review.moves.forEach((m, i) => {
    if (m.phase !== phaseAt[i]) failures.push(`move ${i}: phase ${m.phase} doesn't match the phase boundaries (${phaseAt[i]})`);
  });
  return { id: "summary", ok: failures.length === 0, failures };
}

/** The phase of every position 0..n from the review's boundaries (positions, §7). */
function phaseOfPosition(review: GameReview): ("opening" | "middlegame" | "endgame")[] {
  const { middlegameStartPly: middle, endgameStartPly: end } = review.phaseBoundaries;
  return Array.from({ length: review.moves.length + 1 }, (_, k) =>
    end !== undefined && k >= end ? "endgame" : middle !== undefined && k >= middle ? "middlegame" : "opening",
  );
}

function bestDowngradeCause(m: MoveAnalysis): Flag["cause"] {
  if (m.labelReasons.includes("miss")) return "miss";
  if (m.labelReasons.includes("mate:lost")) return "mate:lost";
  if (m.labelReasons.includes("mate:allowed")) return "mate:allowed";
  return "band";
}

function flagsOf(review: GameReview, raw: RawAnalysis, fens: readonly string[]): Flag[] {
  const flags: Flag[] = [];
  review.moves.forEach((m, i) => {
    const kinds: FlagKind[] = [];
    if (m.label === "blunder" || m.label === "mistake" || m.label === "miss") kinds.push(m.label);
    // A decided position (1.1.0) sets no minimum, so it is not flagged.
    if (!m.labelReasons.includes("mate:decided") && m.labelReasons.some((r) => r === "mate:lost" || r === "mate:allowed" || r === "mate:delayed")) kinds.push("mate-rule");
    const downgraded = m.labelReasons.includes("engine:best") && m.severity !== undefined && !AT_LEAST_EXCELLENT.has(m.severity);
    if (downgraded) kinds.push("best-downgraded");
    if (m.label && SPECIAL.includes(m.label)) kinds.push(m.label as "great" | "brilliant");
    if (kinds.length === 0) return;
    const flag: Flag = { move: moveName(fens[i]!, m.san), kinds, label: m.label ?? "ungraded", reasons: m.labelReasons };
    if (m.winBefore !== undefined) flag.winBefore = m.winBefore;
    if (m.winAfter !== undefined) flag.winAfter = m.winAfter;
    if (m.winLoss !== undefined) flag.winLoss = m.winLoss;
    if (m.bestMove) flag.bestMove = m.bestMove.san;
    if (downgraded) flag.cause = bestDowngradeCause(m);
    const before = facts(raw.positions[i] ?? null, fens[i]!);
    const after = facts(raw.positions[i + 1] ?? null, fens[i + 1]!);
    if (before) flag.before = before;
    if (after) flag.after = after;
    flags.push(flag);
  });
  return flags;
}

/** The U2 option: blunder at a Win% loss of 15 instead of 20 (methodology §5.3 `bands.mistake`). */
export const U2_CONFIG = (base: MethodologyConfig) => withConfig(base, { bands: { mistake: 15 } });

export function validateGame(input: ValidationInput): GameValidation {
  const { game, raw, index, config } = input;
  const fens = [game.startFen, ...game.plies.map((p) => p.fenAfter)];
  const review = deriveReview({ game, raw, index, config });
  const u2 = deriveReview({ game, raw, index, config: U2_CONFIG(config) });

  const graded: Check = {
    id: "graded-or-reason",
    ok: review.moves.every((m) => m.graded || m.labelReasons.length > 0),
    failures: review.moves.flatMap((m, i) => (m.graded || m.labelReasons.length > 0 ? [] : [`move ${i}: no label and no reason`])),
  };
  const complete: Check = {
    id: "complete",
    ok: review.coverage.complete,
    failures: review.coverage.complete ? [] : [`${review.coverage.failed} failed, ${review.coverage.pending} not analysed`],
  };
  const checks = [checkLines(raw, fens, review), checkGraph(raw, review), checkSummary(review, config), graded, complete];

  const changes: LabelChange[] = [];
  review.moves.forEach((m, i) => {
    const to = u2.moves[i]!.label ?? "ungraded";
    const from = m.label ?? "ungraded";
    if (from !== to) changes.push({ move: moveName(fens[i]!, m.san), from, to });
  });
  const same = (a: number | undefined, b: number | undefined) => a === b;
  const accuracyUnchanged =
    same(review.white.accuracy, u2.white.accuracy) &&
    same(review.black.accuracy, u2.black.accuracy) &&
    same(review.white.acpl, u2.white.acpl) &&
    same(review.black.acpl, u2.black.acpl) &&
    review.moves.every((m, i) => m.accuracy === u2.moves[i]!.accuracy);

  const result: GameValidation = {
    name: input.name,
    white: game.white.name,
    black: game.black.name,
    result: game.result,
    plies: game.plies.length,
    checks,
    labels: { white: review.white.labelCounts, black: review.black.labelCounts },
    accuracy: {
      ...(review.white.accuracy !== undefined ? { white: review.white.accuracy } : {}),
      ...(review.black.accuracy !== undefined ? { black: review.black.accuracy } : {}),
      ...(review.white.acpl !== undefined ? { acplWhite: review.white.acpl } : {}),
      ...(review.black.acpl !== undefined ? { acplBlack: review.black.acpl } : {}),
    },
    flags: flagsOf(review, raw, fens),
    u2: { changes, accuracyUnchanged, labels: { white: u2.white.labelCounts, black: u2.black.labelCounts } },
  };
  if (input.url) result.url = input.url;
  if (input.chesscom) result.chesscom = input.chesscom;
  return result;
}

/** Pearson correlation of paired values; undefined with fewer than 3 pairs or no spread. */
export function pearson(pairs: readonly (readonly [number, number])[]): number | undefined {
  if (pairs.length < 3) return undefined;
  const mean = (k: 0 | 1) => pairs.reduce((s, p) => s + p[k], 0) / pairs.length;
  const mx = mean(0);
  const my = mean(1);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (const [x, y] of pairs) {
    sxy += (x - mx) * (y - my);
    sxx += (x - mx) ** 2;
    syy += (y - my) ** 2;
  }
  return sxx === 0 || syy === 0 ? undefined : sxy / Math.sqrt(sxx * syy);
}

const SHORT: Record<Label, string> = { brilliant: "!!", great: "!", best: "Best", excellent: "Exc", good: "Good", book: "Book", forced: "Forced", inaccuracy: "?!", mistake: "?", miss: "Miss", blunder: "??" };
const ORDER: readonly Label[] = ["book", "forced", "best", "excellent", "good", "inaccuracy", "mistake", "miss", "blunder", "great", "brilliant"];
const fmt = (n: number | undefined, digits = 1) => (n === undefined ? "—" : n.toFixed(digits));

/** The report as Markdown, for the owner to read. */
export function renderReport(title: string, games: readonly GameValidation[], notes: readonly string[] = []): string {
  const out: string[] = [`# ${title}`, "", ...notes, ""];
  const allOk = games.every((g) => g.checks.every((c) => c.ok));
  out.push(`## 1. Automated checks: ${allOk ? "all pass" : "**FAILURES**"}`, "");
  out.push("| Game | Plies | Lines legal | Graph = scores | Summaries | Every move labelled or explained | Complete |", "|---|---|---|---|---|---|---|");
  for (const g of games) out.push(`| ${g.name} | ${g.plies} | ${g.checks.map((c) => (c.ok ? "pass" : `**FAIL** (${c.failures.length})`)).join(" | ")} |`);
  for (const g of games) for (const c of g.checks) if (!c.ok) out.push("", `- ${g.name} / ${c.id}:`, ...c.failures.slice(0, 20).map((f) => `  - ${f}`));

  out.push("", "## 2. Labels per game and player", "", `| Game | Player | ${ORDER.map((l) => SHORT[l]).join(" | ")} |`, `|---|---|${ORDER.map(() => "---").join("|")}|`);
  for (const g of games) for (const [who, counts] of [["White", g.labels.white], ["Black", g.labels.black]] as const) out.push(`| ${g.name} | ${who} | ${ORDER.map((l) => counts[l]).join(" | ")} |`);
  out.push("", "Great (!) and Brilliant (!!) are hidden in the app by default (decision option A); they are counted here as they would be shown.");

  out.push("", "## 3. Our accuracy and Chess.com's (information only; nothing is tuned toward it)", "", "| Game | White: ours | White: Chess.com | Black: ours | Black: Chess.com | ACPL W / B |", "|---|---|---|---|---|---|");
  const pairs: [number, number][] = [];
  for (const g of games) {
    out.push(`| ${g.name} | ${fmt(g.accuracy.white)} | ${fmt(g.chesscom?.white)} | ${fmt(g.accuracy.black)} | ${fmt(g.chesscom?.black)} | ${g.accuracy.acplWhite ?? "—"} / ${g.accuracy.acplBlack ?? "—"} |`);
    if (g.chesscom && g.accuracy.white !== undefined) pairs.push([g.accuracy.white, g.chesscom.white]);
    if (g.chesscom && g.accuracy.black !== undefined) pairs.push([g.accuracy.black, g.chesscom.black]);
  }
  const r = pearson(pairs);
  out.push("", `Pearson r over ${pairs.length} player-games with both values: ${r === undefined ? "not computable (fewer than 3 pairs)" : r.toFixed(3)}.`);

  const downgraded = games.flatMap((g) => g.flags.filter((f) => f.kinds.includes("best-downgraded")).map((f) => ({ g, f })));
  const byCause = (cause: string) => downgraded.filter((d) => d.f.cause === cause).length;
  out.push("", "## 4. The engine's top move graded below Excellent", "", `${downgraded.length} move(s). By cause: band ${byCause("band")}, Mate lost ${byCause("mate:lost")}, Mate allowed ${byCause("mate:allowed")}, Miss ${byCause("miss")}.`);
  out.push("A move equal to the engine's bestmove always gets the Best band (methodology §5.3), so only a mate rule (directly or through Miss) can grade it lower.");
  for (const { g, f } of downgraded) out.push("", ...flagDetail(g.name, f));

  out.push("", "## 5. Please check (owner review)", "");
  for (const g of games) {
    const list = g.flags.filter((f) => !(f.kinds.length === 1 && f.kinds[0] === "best-downgraded"));
    out.push(`### ${g.name}: ${g.white} vs ${g.black}, ${g.result}${g.url ? ` (${g.url})` : ""}`, "");
    if (list.length === 0) out.push("Nothing flagged.", "");
    else {
      out.push("| Move | Label | Flags | Win% before → after (mover) | Loss | Engine's best | Rules |", "|---|---|---|---|---|---|---|");
      for (const f of list) out.push(`| ${f.move} | ${f.label} | ${f.kinds.join(", ")} | ${fmt(f.winBefore)} → ${fmt(f.winAfter)} | ${fmt(f.winLoss)} | ${f.bestMove ?? "—"} | ${f.reasons.join(" ")} |`);
      out.push("");
    }
  }

  out.push("## 6. U2 dry run: blunder threshold 15 instead of 20 Win% loss", "");
  const totalChanges = games.reduce((s, g) => s + g.u2.changes.length, 0);
  out.push(`${totalChanges} label(s) would change. Accuracy and ACPL unchanged in every game: ${games.every((g) => g.u2.accuracyUnchanged) ? "yes" : "**NO**"} (labels never feed accuracy).`, "");
  out.push("| Game | Move | 20 (now) | 15 |", "|---|---|---|---|");
  for (const g of games) for (const c of g.u2.changes) out.push(`| ${g.name} | ${c.move} | ${c.from} | ${c.to} |`);
  out.push("", "| Game | Player | Blunders at 20 → 15 | Mistakes at 20 → 15 | Misses at 20 → 15 |", "|---|---|---|---|---|");
  for (const g of games)
    for (const [who, now, alt] of [["White", g.labels.white, g.u2.labels.white], ["Black", g.labels.black, g.u2.labels.black]] as const)
      out.push(`| ${g.name} | ${who} | ${now.blunder} → ${alt.blunder} | ${now.mistake} → ${alt.mistake} | ${now.miss} → ${alt.miss} |`);
  return `${out.join("\n")}\n`;
}

function flagDetail(game: string, f: Flag): string[] {
  const search = (s?: SearchFacts) => (s ? `${s.score}${s.depth !== undefined ? `, depth ${s.depth}` : ""}${s.nodes !== undefined ? `, ${s.nodes.toLocaleString("en")} nodes` : ""}${s.pv.length ? `; line ${s.pv.join(" ")}` : ""}` : "no data");
  return [
    `**${game}, ${f.move}**: labelled ${f.label} (cause: ${f.cause}); rules: ${f.reasons.join(" ")}`,
    `- Before the move (P): ${search(f.before)}`,
    `- After the move (P′): ${search(f.after)}`,
  ];
}
