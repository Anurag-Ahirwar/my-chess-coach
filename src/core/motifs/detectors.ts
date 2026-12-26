import { Chess, type Square } from "chess.js";
import type { Phase } from "../accuracy";
import { materialBalance, type MaterialValues, type PieceType } from "../chess/material";
import { toEpd } from "../chess/notation";
import { STANDARD_START_FEN } from "../chess/position";
import { nullMoveFen, pieceSquares, see } from "../chess/see";
import { opposite, type Color, type Fen, type Ply } from "../chess/types";
import type { Label, PositionEval } from "../classify";
import type { TimeControl } from "../game/types";
import type { MethodologyConfig } from "../methodology/v1";
import { openingOf, type OpeningIndex } from "../openings";
import { balanceAfter, checkpoint, sanOf, walkLine, type Step } from "./lines";
import { hasMateInOne, ownerPieceAt, threatenedAt } from "./threats";
import type { MotifTag } from "./types";

/** The labels that count as "an Inaccuracy or worse" and "a Mistake or worse" (a Miss is a failed chance of Mistake severity or worse). */
const INACCURACY_OR_WORSE: ReadonlySet<Label> = new Set<Label>(["inaccuracy", "mistake", "blunder", "miss"]);
const MISTAKE_OR_WORSE: ReadonlySet<Label> = new Set<Label>(["mistake", "blunder", "miss"]);

/** The engine verdict facts of one move that the detectors need (from the classification). */
export interface MotifMove {
  label?: Label;
  /** The mover's Win% loss; undefined when either evaluation is missing. */
  winLoss?: number;
  /** Machine-readable label reasons, e.g. "mate:allowed", "mate:decided". */
  reasons: readonly string[];
  /** The phase of the position before the move (methodology §7). */
  phase: Phase;
}

export interface MotifsInput {
  startFen: Fen;
  /** Positions 0..n: position k is after ply k. */
  fens: readonly Fen[];
  plies: readonly Ply[];
  /** The engine's view of each position 0..n (undefined where it is missing). */
  evals: readonly (PositionEval | undefined)[];
  moves: readonly MotifMove[];
  /** The book chain (methodology §5.8): moves 1..bookChain are in the opening index. */
  bookChain: number;
  index: OpeningIndex;
  timeControl?: TimeControl | undefined;
  config: MethodologyConfig;
}

/** The longest window any detector uses (missed_capture, fork): no need to replay more of an engine line. */
const ENGINE_LINE_PLIES = 6;
/** A mate tag shows the whole mating line, up to this many plies (a mate in 7 is 13 plies). */
const MATE_LINE_PLIES = 13;

const value = (type: PieceType, v: MaterialValues): number => v[type === "k" ? "p" : type] * (type === "k" ? 0 : 1);

/**
 * Is the move at `i` the engine's own top choice? Its label says "engine:best", or it is the move the stored
 * line before it starts with. Such a move is never a mistake to tag, however big a Win% drop two separate
 * searches show (1.3.0: the owner's review found a time-trouble tag on the engine's best move).
 */
function playedEngineBest(input: MotifsInput, i: number): boolean {
  const best = input.evals[i]?.bestMove;
  return input.moves[i]?.reasons.includes("engine:best") === true || (best !== undefined && best === input.plies[i]?.uci);
}

/**
 * The label gate of every detector (1.3.0): the move must carry a label of at least this severity, and not be
 * the engine's best move; "inaccuracy" and "mistake" also need the Win% loss of their bands (minLoss, minLossStrict).
 */
export function severityGate(input: MotifsInput, i: number, level: "inaccuracy" | "mistake", costRule = true): boolean {
  const move = input.moves[i];
  if (!move?.label || playedEngineBest(input, i)) return false;
  if (!(level === "inaccuracy" ? INACCURACY_OR_WORSE : MISTAKE_OR_WORSE).has(move.label)) return false;
  if (!costRule) return true;
  const cfg = input.config.motifs;
  return (move.winLoss ?? 0) >= (level === "inaccuracy" ? cfg.minLoss : cfg.minLossStrict);
}

/** Everything the detectors know about one move, computed lazily and once. */
export class MoveContext {
  readonly owner: Color;
  readonly opponent: Color;
  readonly fenBefore: Fen;
  readonly fenAfter: Fen;
  readonly before: PositionEval | undefined;
  readonly after: PositionEval | undefined;
  readonly loss: number;
  readonly reasons: readonly string[];
  readonly values: MaterialValues;
  readonly cfg: MethodologyConfig["motifs"];
  private cachedRefutation: Step[] | undefined;
  private cachedBestLine: Step[] | undefined;
  private cachedPlayed: Step | null | undefined;
  private cachedMate: boolean | null | undefined;
  private readonly createdSquares = new Map<string, boolean | null>();

  constructor(
    readonly input: MotifsInput,
    readonly i: number,
  ) {
    const ply = input.plies[i]!;
    this.owner = ply.color;
    this.opponent = opposite(ply.color);
    this.fenBefore = input.fens[i]!;
    this.fenAfter = input.fens[i + 1]!;
    this.before = input.evals[i];
    this.after = input.evals[i + 1];
    this.loss = input.moves[i]!.winLoss ?? 0;
    this.reasons = input.moves[i]!.reasons;
    this.values = input.config.material;
    this.cfg = input.config.motifs;
  }

  get ply(): Ply {
    return this.input.plies[this.i]!;
  }

  /** The label gate (see severityGate): label of at least this severity, not the engine's best move, and the band's cost. */
  meets(level: "inaccuracy" | "mistake"): boolean {
    return severityGate(this.input, this.i, level);
  }

  /** The label gate without the cost rule, for the mate detectors, whose labels come from the mate rules. */
  labelAtLeastMistake(): boolean {
    return severityGate(this.input, this.i, "mistake", false);
  }

  /** The played move replayed from the position before it. */
  get played(): Step | undefined {
    if (this.cachedPlayed === undefined) this.cachedPlayed = walkLine(this.fenBefore, [this.ply.uci], 1)[0] ?? null;
    return this.cachedPlayed ?? undefined;
  }

  /** The engine's line after the played move (the opponent moves first), replayed; empty when missing. */
  get refutation(): Step[] {
    this.cachedRefutation ??= walkLine(this.fenAfter, this.after?.lines[0]?.pv ?? [], ENGINE_LINE_PLIES);
    return this.cachedRefutation;
  }

  /** The stored line before the move that starts with the engine's best move (methodology §5.3, M9). */
  get bestLine(): Step[] {
    if (this.cachedBestLine === undefined) {
      const best = this.before?.bestMove;
      const line = best === undefined ? undefined : this.before?.lines.find((l) => l.pv[0] === best);
      this.cachedBestLine = walkLine(this.fenBefore, line?.pv ?? [], ENGINE_LINE_PLIES);
    }
    return this.cachedBestLine;
  }

  /**
   * Did the opponent's last move create a threat on `square`? The owner's piece there is threatened with the
   * opponent to move after a null move (methodology §5.11), and it was not threatened two plies earlier.
   * null when it cannot be told (the owner's first move, or the owner is in check so there is no null move).
   */
  createdOn(square: string): boolean | null {
    let known = this.createdSquares.get(square);
    if (known === undefined) {
      const previous = this.i >= 1 ? this.input.fens[this.i - 1] : undefined;
      const nullMove = nullMoveFen(this.fenBefore);
      known = previous === undefined || nullMove === undefined ? null : threatenedAt(nullMove, square, this.owner, this.values, this.cfg.minSee) && !threatenedAt(previous, square, this.owner, this.values, this.cfg.minSee);
      this.createdSquares.set(square, known);
    }
    return known;
  }

  /** Did the opponent's last move create a mate-in-one threat? null as for `createdOn`. */
  createdMate(): boolean | null {
    if (this.cachedMate === undefined) {
      const previous = this.i >= 1 ? this.input.fens[this.i - 1] : undefined;
      const nullMove = nullMoveFen(this.fenBefore);
      this.cachedMate = previous === undefined || nullMove === undefined ? null : hasMateInOne(nullMove) && !hasMateInOne(previous);
    }
    return this.cachedMate;
  }

  balance(fen: Fen): number {
    return materialBalance(fen, this.owner, this.values);
  }

  tag(id: MotifTag["id"], evidence: MotifTag["evidence"]): MotifTag {
    return { id, side: this.owner, confidence: "high", evidence };
  }
}

type Detector = (c: MoveContext) => MotifTag | undefined;

// ------------------------------------------------------------------------------------------------
// Mate rules (methodology §5.4, 1.1.0: decided positions are excluded)

const decided = (c: MoveContext) => c.reasons.includes("mate:decided");

export const allowedMate: Detector = (c) => {
  if (!c.reasons.includes("mate:allowed") || decided(c) || !c.labelAtLeastMistake()) return undefined;
  const score = c.after?.score;
  if (score?.kind !== "mate") return undefined;
  const mateIn = Math.abs(score.moves);
  // 1.3.0/1.4.0: a mate in 2 or more in a position that was already bad is engine depth, not something a player can
  // see, unless the move also cost a lot; only walking into a mate in 1 is tagged whatever it cost.
  if (mateIn > c.cfg.allowedMateMaxMoves && c.loss < c.cfg.minLossStrict) return undefined;
  const line = walkLine(c.fenAfter, c.after?.lines[0]?.pv ?? [], Math.min(2 * mateIn - 1, MATE_LINE_PLIES));
  return c.tag("allowed_mate", { mateIn, ...(line.length ? { line: sanOf(line, line.length), lineStart: "after" as const } : {}) });
};

export const missedMate: Detector = (c) => {
  if (!c.reasons.includes("mate:lost") || decided(c) || !c.labelAtLeastMistake()) return undefined;
  const score = c.before?.score;
  if (score?.kind !== "mate") return undefined;
  const mateIn = Math.abs(score.moves);
  const best = c.before?.bestMove;
  const pv = c.before?.lines.find((l) => l.pv[0] === best)?.pv ?? [];
  const line = walkLine(c.fenBefore, pv, Math.min(2 * mateIn - 1, MATE_LINE_PLIES));
  return c.tag("missed_mate", { mateIn, ...(line.length ? { line: sanOf(line, line.length), lineStart: "before" as const } : {}) });
};

// ------------------------------------------------------------------------------------------------
// Captures and pieces left en prise

export const badCapture: Detector = (c) => {
  if (!c.meets("inaccuracy")) return undefined;
  const played = c.played;
  if (!played?.captured) return undefined;
  const gain = value(played.captured, c.values) + (played.promotion ? c.values.q - c.values.p : 0);
  const net = gain - see(c.fenAfter, played.to, c.values).value;
  if (net > -c.cfg.minSwing) return undefined;
  const line = c.refutation;
  const n = checkpoint(line.length, c.cfg.refutationWindow);
  if (n === 0) return undefined;
  const swing = balanceAfter(c.fenAfter, line, n, c.owner, c.values) - c.balance(c.fenBefore);
  if (swing > -c.cfg.minSwing) return undefined;
  return c.tag("bad_capture", { squares: [played.to], moveSan: played.san, line: sanOf(line, n), lineStart: "after", pvPly: n, note: `The capture loses ${-net} points in the exchange.` });
};

export const ignoredThreat: Detector = (c) => {
  if (!c.meets("mistake")) return undefined;
  const first = c.refutation[0];
  const previous = c.i >= 1 ? c.input.plies[c.i - 1] : undefined;
  if (!first || !previous) return undefined;
  // A capture the engine's line makes on a square where the owner is still threatened after the move...
  const square = first.captured ? first.to : undefined;
  if (square !== undefined && threatenedAt(c.fenAfter, square, c.owner, c.values, c.cfg.minSee) && c.createdOn(square) === true) {
    return c.tag("ignored_threat", { squares: [square], moveSan: previous.san, line: sanOf(c.refutation, 2), lineStart: "after", pvPly: 1 });
  }
  // ...or a checkmate in one that the opponent's last move threatened and the move did not stop.
  if (first.mate && c.createdMate() === true && hasMateInOne(c.fenAfter)) {
    return c.tag("ignored_threat", { moveSan: previous.san, line: sanOf(c.refutation, 1), lineStart: "after", pvPly: 1, note: "Checkmate in one was threatened." });
  }
  return undefined;
};

export const hangingPiece: Detector = (c) => {
  if (!c.meets("inaccuracy")) return undefined;
  const line = c.refutation;
  const n = checkpoint(line.length, c.cfg.refutationWindow);
  if (n === 0) return undefined;
  const played = c.played;
  const skip = played?.captured ? played.to : undefined; // the capturing piece is bad_capture's
  const balanceNow = c.balance(c.fenAfter);
  let best: { square: string; see: number; capture: Step; ply: number } | undefined;
  // Only squares the engine's line captures on (its first two opponent moves) can be the tagged piece.
  for (const at of [0, 2]) {
    const capture = line[at];
    if (!capture?.captured || capture.color !== c.opponent) continue;
    const square = capture.to;
    if (square === skip || !ownerPieceAt(c.fenAfter, square, c.owner)) continue;
    if (c.createdOn(square) === true) continue; // a threat the opponent's last move created is ignored_threat's
    const exchange = see(c.fenAfter, square, c.values).value;
    if (exchange < c.cfg.minSee) continue;
    if (balanceAfter(c.fenAfter, line, n, c.owner, c.values) - balanceNow > -c.cfg.minSwing) continue;
    if (!best || exchange > best.see) best = { square, see: exchange, capture, ply: at + 1 };
  }
  if (!best) return undefined;
  return c.tag("hanging_piece", { squares: [best.square], moveSan: best.capture.san, line: sanOf(line, n), lineStart: "after", pvPly: best.ply });
};

export const missedCapture: Detector = (c) => {
  if (!c.meets("inaccuracy")) return undefined;
  const line = c.bestLine;
  const first = line[0];
  if (!first?.captured || first.uci === c.ply.uci) return undefined;
  // 1.3.0: a move that was itself a capture (of the same piece with another piece, or of something else) is a
  // different choice between captures, not a missed one: the owner's review found these wrong 4 times in 10.
  if (c.played?.captured !== undefined) return undefined;
  const n = checkpoint(line.length, c.cfg.missedCaptureWindow);
  if (n === 0) return undefined;
  if (balanceAfter(c.fenBefore, line, n, c.owner, c.values) - c.balance(c.fenBefore) < c.cfg.minSwing) return undefined;
  // "Free" only if nobody takes the capturing piece back and the capture alone wins the points; otherwise the
  // line needs a recapture and the words say "wins material" (1.3.0).
  const immediate = balanceAfter(c.fenBefore, line, 1, c.owner, c.values) - c.balance(c.fenBefore);
  const recapture = (line[1]?.captured !== undefined && line[1].to === first.to) || immediate < c.cfg.minSwing;
  return c.tag("missed_capture", { squares: [first.to], moveSan: first.san, line: sanOf(line, n), lineStart: "before", pvPly: 1, ...(recapture ? { recapture: true } : {}) });
};

// ------------------------------------------------------------------------------------------------
// Forks

/**
 * A fork by `attacker` among the first two moves it makes in `line` (plies 1 and 3, as the line starts
 * with the attacker to move): the forking piece attacks at least two enemy pieces that are each worth more
 * than it, or gives check while attacking another enemy piece of any value (king + piece); and the
 * material the forking side wins AFTER the forking move, within the window (the forking move and the
 * next 3 plies), is at least `minSwing`: a capture that also happens to give check is not a fork
 * for what it captured. `startFen` is where the line starts.
 */
function findFork(c: MoveContext, startFen: Fen, line: readonly Step[], attacker: Color): { step: Step; ply: number; squares: string[]; end: number } | undefined {
  for (const k of [0, 2]) {
    const step = line[k];
    if (!step || step.color !== attacker) continue;
    const forkerValue = value(step.promotion ?? step.piece, c.values);
    const chess = new Chess(step.fenAfter);
    const victim = opposite(attacker);
    const attacked: string[] = [];
    const valuable: string[] = [];
    for (const square of pieceSquares(step.fenAfter, victim)) {
      const piece = chess.get(square as Square);
      if (!piece || !chess.attackers(square as Square, attacker).includes(step.to as Square)) continue;
      attacked.push(square);
      if (value(piece.type, c.values) > forkerValue) valuable.push(square);
    }
    const kingSquare = chess.board().flat().find((cell) => cell?.type === "k" && cell.color === victim)?.square;
    const checks = kingSquare !== undefined && chess.attackers(kingSquare, attacker).includes(step.to as Square);
    if (valuable.length < 2 && !(checks && attacked.length >= 1)) continue;
    const end = checkpoint(line.length, k + c.cfg.forkWindow);
    if (end <= k + 1) continue;
    const startBalance = balanceAfter(startFen, line, k + 1, attacker, c.values);
    const swing = balanceAfter(startFen, line, end, attacker, c.values) - startBalance;
    if (swing < c.cfg.minSwing) continue;
    return { step, ply: k + 1, squares: [step.to, ...(checks && kingSquare ? [kingSquare] : []), ...attacked], end };
  }
  return undefined;
}

export const fork: Detector = (c) => {
  if (!c.meets("inaccuracy")) return undefined;
  const found = findFork(c, c.fenAfter, c.refutation, c.opponent);
  if (!found) return undefined;
  return c.tag("fork", { squares: found.squares, moveSan: found.step.san, line: sanOf(c.refutation, found.end), lineStart: "after", pvPly: found.ply });
};

export const missedFork: Detector = (c) => {
  if (!c.meets("inaccuracy")) return undefined;
  const line = c.bestLine;
  if (line[0]?.uci === c.ply.uci) return undefined;
  const found = findFork(c, c.fenBefore, line, c.owner);
  if (!found) return undefined;
  return c.tag("missed_fork", { squares: found.squares, moveSan: found.step.san, line: sanOf(line, found.end), lineStart: "before", pvPly: found.ply });
};

/** The tactical detectors in their order of precedence (AI_COACH_DESIGN §4.3). */
export const TACTICAL_DETECTORS: readonly Detector[] = [allowedMate, missedMate, badCapture, ignoredThreat, hangingPiece, fork, missedFork, missedCapture];

// ------------------------------------------------------------------------------------------------
// Context tags

export const timeTrouble: Detector = (c) => {
  const control = c.input.timeControl;
  if (control?.kind !== "live" || !c.meets("mistake")) return undefined;
  const clockAfter = c.ply.clockSeconds;
  const before = c.i >= 2 ? c.input.plies[c.i - 2]!.clockSeconds : control.initialSeconds;
  if (clockAfter === undefined || before === undefined || control.initialSeconds <= 0) return undefined;
  const share = before / control.initialSeconds;
  if (!(share < c.cfg.timeTroubleShare || before < c.cfg.timeTroubleSeconds)) return undefined;
  return c.tag("time_trouble", { secondsLeft: before, clockShare: share });
};

/** The owner's first move out of the book, if the opponent had not already left it. */
export function openingDeviation(input: MotifsInput): { index: number; tag: MotifTag } | undefined {
  const i = input.bookChain;
  const move = input.moves[i];
  const ply = input.plies[i];
  if (!ply || !move || move.winLoss === undefined || move.label === undefined || move.label === "forced") return undefined;
  // 1.3.0: from a Mistake (10% lost), not 5%: at the Quick setting 5 to 9% in the opening is mostly search noise.
  if (move.phase !== "opening" || !severityGate(input, i, "mistake")) return undefined;
  const chess = new Chess(input.fens[i]);
  const bookMoves = chess
    .moves({ verbose: true })
    .filter((m) => input.index.has(toEpd(m.after)))
    .map((m) => m.san)
    .sort();
  const opening = openingOf(input.fens.slice(0, i + 1), input.index);
  return {
    index: i,
    tag: {
      id: "opening_deviation",
      side: ply.color,
      confidence: "high",
      evidence: { moveSan: ply.san, ...(opening ? { opening: { eco: opening.eco, name: opening.name } } : {}), bookMoves },
    },
  };
}

/** The first costly move that follows an owner's king left uncastled after move 12 (once per colour). */
export function lateCastling(input: MotifsInput, contextOf: (i: number) => MoveContext | undefined): { index: number; tag: MotifTag }[] {
  const out: { index: number; tag: MotifTag }[] = [];
  const cfg = input.config.motifs;
  if (input.startFen !== STANDARD_START_FEN) return out;
  for (const owner of ["w", "b"] as const) {
    const ownerMoves = input.plies.flatMap((p, i) => (p.color === owner ? [i] : []));
    const last = ownerMoves[cfg.lateCastlingAfterMove - 1];
    if (last === undefined) continue;
    const kingSquare = owner === "w" ? "e1" : "e8";
    const board = new Chess(input.fens[last + 1]);
    const king = board.get(kingSquare);
    if (king?.type !== "k" || king.color !== owner) continue;
    const pawnOnFile = (file: "d" | "e") => [1, 2, 3, 4, 5, 6, 7, 8].some((rank) => {
      const piece = board.get(`${file}${rank}` as Square);
      return piece?.type === "p" && piece.color === owner;
    });
    if (pawnOnFile("d") && pawnOnFile("e")) continue;
    for (let i = last + 1; i <= last + cfg.lateCastlingWindowPlies && i < input.plies.length; i++) {
      if (input.plies[i]!.color !== owner) continue;
      const stillHome = new Chess(input.fens[i]).get(kingSquare);
      if (stillHome?.type !== "k" || stillHome.color !== owner) break; // castled or moved in time
      const c = contextOf(i);
      if (!c || !c.meets("mistake")) continue;
      const checked = [0, 2].some((k) => c.refutation[k]?.check);
      const mateAgainst = c.after?.score.kind === "mate" && (owner === "w" ? c.after.score.moves < 0 : c.after.score.moves > 0);
      if (!checked && !mateAgainst) continue;
      out.push({
        index: i,
        tag: c.tag("late_castling", {
          squares: [kingSquare],
          moveSan: c.ply.san,
          line: sanOf(c.refutation, 4),
          lineStart: "after",
          note: pawnOnFile("d") ? "No pawn of its own on the e-file." : "No pawn of its own on the d-file.",
        }),
      });
      break;
    }
  }
  return out;
}
