# Data Models

| | |
|---|---|
| Status | Draft v0.3 — revised 2026-12-26 (motif tags, pattern report, Phase 4 to 6 renumbering) |
| Date | 2026-11-03 (revised 2026-12-26) |
| Storage | IndexedDB through Dexie (schema v1) and localStorage for preferences |

---

## 1. Design principles

1. **Store raw, derive the rest.** Engine output is expensive to produce, so it is stored. Labels, accuracy, phases and motifs are cheap to derive, so they are recomputed with the current `methodologyVersion`, and cached only with that version tag.
2. **Every analysis is tagged with what produced it**: engine build, network, preset. Results from different builds are never mixed.
3. **White-perspective scores everywhere** in storage (see methodology §2).
4. **Moves are stored in UCI** (unambiguous), with SAN cached for display.
5. **Plies are indexed from 0.** Position *k* is the position after *k* half-moves. Move *k* (1-based) leads from position *k−1* to position *k*.
6. Every stored record carries `schemaVersion`. Dexie migrations upgrade old records.

## 2. Entity relationships

```mermaid
erDiagram
    GAME ||--o{ RAW_ANALYSIS : "analysed with"
    RAW_ANALYSIS ||--|{ POSITION_RESULT : contains
    GAME ||--o{ DERIVED_REVIEW : "cached derivation"
    GAME ||--o{ EXPLANATION : "AI/template text"
    GAME ||--o{ MISTAKE : "produces"
    MISTAKE ||--o{ DRILL_ATTEMPT : "retried in"
    CHESSCOM_CACHE }o--|| GAME : "imports"
    PLAYER_PROFILE ||--o{ GAME : "owns (by username)"
```

## 3. Core chess types (`core/`)

```ts
export type Color = "w" | "b";
export type Uci = string;     // "e2e4", "e7e8q", "e1g1"
export type San = string;     // "e4", "exd8=Q+", "O-O"
export type Fen = string;
export type Epd = string;     // first four FEN fields

export type Score =
  | { kind: "cp"; value: number }                       // White POV
  | { kind: "mate"; moves: number }                     // ≠ 0, White POV sign
  | { kind: "terminal"; result: "1-0" | "0-1" | "1/2-1/2" };

export interface Ply {
  index: number;              // 1..n (move index); position index = this
  uci: Uci;
  san: San;
  color: Color;               // mover
  fenAfter: Fen;
  clockSeconds?: number;      // from [%clk], if present
}
```

## 4. Games

Reconciled with the Phase 1 code in Phase 2 (decision D2). Code: `src/core/game/types.ts`.

```ts
export type GameSource =
  | { kind: "chesscom"; url: string; uuid?: string; timeClass?: string; rules: string;
      endTime?: number; reportedAccuracy?: { white: number; black: number } }
  | { kind: "pgn"; fileName?: string };

export type TimeControl =
  | { kind: "live"; initialSeconds: number; incrementSeconds: number }
  | { kind: "daily"; secondsPerMove: number }
  | { kind: "unknown"; raw: string };

export interface GameRecord {
  id: string;                 // chesscom: "cc:" + uuid (or url hash); pgn: "pgn:" + sha256(start FEN + UCI moves)
  source: GameSource;
  pgn: string;                // original text for Chess.com games; a normalised export for file imports
  headers: Record<string, string>;
  startFen: Fen;              // standard start or [FEN] header
  plies: Ply[];
  white: { name: string; rating?: number };
  black: { name: string; rating?: number };
  result: "1-0" | "0-1" | "1/2-1/2" | "*";
  termination?: string;
  playedAt?: number;          // epoch ms, from UTCDate/UTCTime (or Date)
  timeControl?: TimeControl;
  terminal: TerminalState | null; // rules-based state of the final position
  warnings: string[];         // PGN parser warnings (duplicate tags, result mismatch)
}

/** What is stored in IndexedDB `games`. */
export interface StoredGame extends GameRecord {
  schemaVersion: 1;
  createdAt: number;          // first import; kept on re-import
  updatedAt: number;          // latest import
}
```

`id` makes imports idempotent: importing the same game twice updates the existing record instead of duplicating it. Its analyses stay linked through `gameId`.

**Removed from the Phase 0 draft (D2):**
- `userColor`: derived from the username preference at render time, because a stored copy would go stale when the preference changes.
- `opening`: derived in Phase 3 from the opening dataset.
- `tags`: added when a phase needs it.
- `GameSource.pgn.importedAt`: covered by `createdAt`.

## 5. Engine analysis (raw, expensive)

Implemented in Phase 2 (`src/core/engine/types.ts`, `src/core/engine/analysis.ts`), with decisions D3, D4 and D16 applied.

```ts
export interface EngineIdentity {
  name: "stockfish";
  version: string;            // "19.0.1" — the pinned npm package
  flavour: "lite-single" | "full-single";
  nnue?: string;              // the engine's EvalFile default, e.g. "nn-61e7af4bb97d.nnue"
}

export interface AnalysisSettings {
  preset: "quick" | "standard" | "deep" | "custom";
  nodes: number;
  maxDepth: number;
  multiPv: 1 | 2 | 3;
  hashMb: number;
  freshHashPerPosition: true; // always: ucinewgame before every position (spec D9)
}

export interface EngineLine {
  rank: number;               // multipv index, 1-based
  score: Score;               // White POV; mate is never stored as centipawns
  wdl?: [number, number, number]; // per-mille, White POV (converted from side to move), if reported
  depth: number;              // depth of the iteration this line comes from; lines may differ
  selDepth?: number;
  nodes: number;
  pv: Uci[];                  // capped at 24 plies (D4)
}

export type PositionResult =
  | { positionIndex: number; status: "done"; lines: EngineLine[]; bestMove: Uci; timeMs: number }
  | { positionIndex: number; status: "terminal"; terminal: Score & { kind: "terminal" }; lines: [] }
  | { positionIndex: number; status: "failed"; error: string; lines: [] };

export interface RawAnalysis {
  id: string;                 // `${gameId}|${engineKey}|${settingsHash}`
  schemaVersion: 1;
  gameId: string;
  engine: EngineIdentity;
  settings: AnalysisSettings;
  settingsHash: string;       // SHA-256 (first 16 hex) of the canonical settings JSON — settings only
  positions: (PositionResult | null)[]; // length totalCount; null = not analysed yet
  completedCount: number;     // positions that are done or terminal
  totalCount: number;         // n + 1
  startedAt: number;
  completedAt?: number;       // set when completedCount === totalCount
}
```

- **Key (D3).** `engineKey` = `${name}-${version}-${flavour}`, e.g. `stockfish-19.0.1-lite-single`. The network is implied by version and flavour. The settings hash covers the settings only, so the engine no longer appears in the key twice. Different engines or settings for the same game get different ids and never overwrite each other.
- **Positions (D3).** A dense array, with `null` for positions not analysed yet, never a sparse array with holes.
- **Failed positions.** `failed` positions don't count as complete, so an analysis with a failure is never `completedAt`. The next run retries those positions.
- **Stopped searches.** A search stopped before its budget is never stored: that position stays `null` and is resumed later. So no `cancelled` status is needed.
- **`bestMove` (D16).** The engine's reported `bestmove`. It may differ from `lines[0].pv[0]` when a node-limited search is cut short (architecture §6.1 notes).
- **Validation.** A position is `done` only if the best move and every PV replay legally from the analysed position, and the engine reported no anomaly (e.g. `mate 0`). Otherwise it is `failed`, with the reason in `error`.
- **Terminal positions (D6).** Only the game's final position can be `terminal` (methodology §3).

Size estimate: 81 positions × 2 lines × a PV of about 20 moves ≈ 40–80 KB per game in JSON. 1,000 games ≈ 40–80 MB, which is well within IndexedDB limits. PV length is capped at 24 plies.

## 6. Derived review (cheap, versioned)

```ts
export type Label =
  | "book" | "forced" | "best" | "excellent" | "good"
  | "inaccuracy" | "mistake" | "blunder" | "miss"
  | "great" | "brilliant";

export type Severity = "best" | "excellent" | "good" | "inaccuracy" | "mistake" | "blunder";

export interface MoveAnalysis {
  plyIndex: number;
  color: Color;
  san: San; uci: Uci;
  scoreBefore?: Score;         // White POV; undefined if that position's analysis failed
  scoreAfter?: Score;          // White POV; undefined if that position's analysis failed
  winBefore?: number;          // mover POV, 0..100
  winAfter?: number;           // mover POV
  winLoss?: number;            // ≥ 0
  cpLoss?: number;             // mover POV, ceiled (methodology §6.6)
  bestMove?: { uci: Uci; san: San; winAfter: number };
  secondBest?: { uci: Uci; san: San; winAfter: number };
  bestLineSan: San[];          // PV from the position before
  refutationSan: San[];        // PV from the position after (opponent to move)
  severity?: Severity;         // undefined if ungraded
  label?: Label;               // undefined if ungraded
  labelReasons: string[];      // machine-readable rule ids, e.g. ["band:blunder","mate:allowed"]
  accuracy?: number;           // move accuracy 0..100; undefined if scoreBefore/After missing
  volatilityWeight?: number;   // undefined if any position in its window is missing (methodology §6.2)
  countsTowardAccuracy: boolean; // accuracy && weight defined && !(forced && mode === "default")
  phase: "opening" | "middlegame" | "endgame";
  motifs: MotifTag[];
  clockSeconds?: number;
  graded: boolean;             // has a label (false when either eval is missing)
}

export interface PlayerSummary {
  accuracy?: number;           // game accuracy, full precision; undefined if no counted moves
  accuracyMode: "default" | "lichessCompat";
  accuracyByPhase: Partial<Record<"opening" | "middlegame" | "endgame", number>>;
  acpl?: number;
  labelCounts: Record<Label, number>;
  gradedMoves: number;
  ungradedMoves: number;       // missing evals
  countedMoves: number;        // contributed to game accuracy
  excludedForced: number;      // default mode only
  excludedMissingWeight: number; // shown as "N moves not included in accuracy"
}

export interface GameReview {
  gameId: string;
  rawAnalysisId: string;
  methodologyVersion: string;
  configHash: string;          // hash of the full methodology config (flags, dataset commit); Phase 3
  accuracyMode: "default" | "lichessCompat"; // Phase 3
  moves: MoveAnalysis[];
  white: PlayerSummary;
  black: PlayerSummary;
  winSeries: (number | null)[]; // White-POV Win% per position, null where analysis failed or is pending (graph shows a gap)
  phaseBoundaries: { middlegameStartPly?: number; endgameStartPly?: number };
  opening?: { eco: string; name: string; ply: number }; // Phase 3: deepest named position (methodology §5.8)
  turningPoint?: number;       // Phase 3: ply index (AI_COACH_DESIGN §10, decision M13)
  coverage: { total: number; analysed: number; failed: number; pending: number; complete: boolean }; // Phase 3
  keyMoments: number[];        // ply indices; empty until Phase 5 (the coach; it was Phase 4 before 2026-12-26)
}

export type MotifId =
  // Phase 4 (AI_COACH_DESIGN §4.2). The first eight are tactical (at most one per move, in this order of
  // precedence); the last three are context tags that can share a move with a tactical tag.
  | "allowed_mate" | "missed_mate" | "bad_capture" | "ignored_threat" | "hanging_piece"
  | "fork" | "missed_fork" | "missed_capture"
  | "late_castling" | "opening_deviation" | "time_trouble"
  // Later (roadmap Phase 6, only if Phase 4 data shows a need)
  | "back_rank" | "pin" | "skewer" | "promotion" | "king_safety";

export interface MotifTag {
  id: MotifId;
  side: Color;                 // the colour of the player who made the move (the player the tag is about)
  confidence: "high" | "medium"; // Phase 4 detectors emit "high" only: a detector never guesses
  evidence: {
    squares?: string[];        // squares involved: attacked, threatened, the king, the target of a capture
    moveSan?: San;             // the move that matters: the forking or capturing move, or the move that created the threat
    line?: San[];              // the confirming engine line, replayed with chess.js
    lineStart?: "before" | "after"; // where `line` starts: the position before the played move (missed_* tags) or after it (the others)
    pvPly?: number;            // 1-based ply in that line where the cost shows
    recapture?: boolean;       // missed_capture (1.3.0): the engine's line has the opponent taking back, so the capture wins material but is not free
    mateIn?: number;           // allowed_mate / missed_mate: the mate distance
    opening?: { eco: string; name: string }; // opening_deviation: the deepest named position before the move
    bookMoves?: San[];         // opening_deviation: the book moves at that position (legal moves whose result is in the index)
    secondsLeft?: number;      // time_trouble: the clock before the move, and its share of the initial time
    clockShare?: number;
    note?: string;             // a short fact in plain words, never a judgement
  };
}
```

**Motif tags (Phase 4, decisions Q1 and E1).** `MoveAnalysis.motifs` holds the tags of that move, for both players' moves, so the cached review does not depend on the username. The Phase 3 code declares it `never[]` and the stored-review schema `z.array(z.never())`; Stage 3 of Phase 4 replaces both with the types above. Introducing them is methodology 1.2.0 (labels unchanged), so reviews cached at 1.1.0 are derived again.

`GameReview` is cached in the `reviews` table keyed by `[rawAnalysisId, methodologyVersion]`. On load: if the methodology version matches, the cached review is used. Otherwise it is re-derived from `RawAnalysis` in the review Worker, which takes about 50 ms to 0.5 s depending on the game's length (BENCHMARKS §6; the Phase 0 draft said "a few milliseconds").

**Phase 3 decisions (Stage 0, approved 2026-11-13):**
- `derivedAt` was dropped from `GameReview` so that the same raw analysis and config always give an identical object (determinism, regression snapshots). The cache record carries the time instead (§11).
- **Fields added:** `configHash`, `accuracyMode`, `opening`, `turningPoint`, `coverage` (decision M14). `keyMoments` stays empty until Phase 5 (the coach; Phase 4 became patterns and practice on 2026-12-26).
- **Move fields:** `plyIndex` is the 1-based ply (the move from position `plyIndex − 1` to `plyIndex`). `phase` is the phase of the position before the move (methodology §7). Book and Forced moves have a `label` but no `severity`; `graded` is true when the move has a label. `labelReasons` always explains an ungraded move too (e.g. `missing:eval`, `pending:eval`).
- **Best line (decision M9):** `bestLineSan` is the stored line at the position before whose first move is `bestMove`; if none starts with it, `bestLineSan` is empty and only `bestMove` is shown. Every SAN is converted from UCI that has been replayed legally with chess.js.
- **Partial analyses:** positions not analysed yet count as `pending`, failed ones as `failed`. A review with `coverage.complete === false` is never cached and its summaries are not shown as final.

## 7. Coach outputs

```ts
export type CoachLevel = "beginner" | "intermediate" | "advanced";

export interface ExplanationRecord {
  id: string;                  // hash(promptVersion, provider, model, level, task, factsHash)
  gameId: string;
  plyIndex?: number;           // undefined for game summary
  task: "explain_move" | "summarize_game" | "describe_patterns" | "training_plan";
  level: CoachLevel;
  source: "llm" | "template";
  provider?: "gemini" | "claude" | "openai";
  model?: string;
  promptVersion: string;
  methodologyVersion: string;
  content: unknown;            // validated MoveExplanation | GameSummary | ...
  usage?: { inputTokens: number; outputTokens: number };
  createdAt: number;
}

export interface UsageLedgerEntry {
  id?: number;
  at: number;
  provider: string; model: string; task: string;
  inputTokens: number; outputTokens: number;
  ok: boolean; errorCode?: string;
}
```

## 8. Learning features

```ts
export interface MistakeRecord {
  id: string;                  // `${gameId}:${plyIndex}`
  gameId: string;
  plyIndex: number;
  color: Color;
  fenBefore: Fen;
  playedUci: Uci;
  bestUci: Uci;
  acceptableUci: Uci[];        // moves within 'good' band of best (from MultiPV), for retry checking
  label: Label;
  winLoss: number;
  motifs: MotifId[];
  phase: "opening" | "middlegame" | "endgame";
  playedAt?: number;
  // spaced repetition
  srs: { dueAt: number; intervalDays: number; streak: number; lapses: number };
  archived: boolean;
}

export interface DrillAttempt {
  id?: number;
  mistakeId: string;
  at: number;
  answerUci: Uci;
  correct: boolean;            // answer ∈ acceptableUci, or engine confirms it within the 'good' band
  verifiedByEngine: boolean;
}

export interface PlayerProfile {
  id: string;                  // `${platform}:${lowercased username}`, e.g. "chesscom:exampleuser"
  username: string;
  platform: "chesscom";
  ratings?: Record<string, number>;
  lastSyncedArchive?: string;  // "2026/11"
}

export interface PatternClaim {
  motif: MotifId;
  level: "emerging" | "established";   // shown as "Possible pattern" / "Recurring weakness"
  occurrences: number;
  games: number;                       // games with the motif at least once (k)
  totalGamesConsidered: number;        // games that pass the filter (n)
  ratePerGame: number;                 // occurrences / n
  ratePer100Moves: number;             // occurrences per 100 of the owner's moves in those games
  shareOfGames: number;                // k / n; the input of the Wilson bound
  wilsonLower90: number;               // Wilson 90% lower bound of shareOfGames (AI_COACH_DESIGN §11)
  totalWinPctLost: number;             // the sum of the Win% loss of the tagged moves: the ranking key
  evidence: { gameId: string; plyIndex: number }[]; // newest game first; each opens the review at that move
  byPhase: Partial<Record<"opening" | "middlegame" | "endgame", number>>;
  byTimeClass: Partial<Record<string, number>>;
}

/** Computed on the fly from the cached reviews (decision Q7), not stored. */
export interface PatternReport {
  generatedAt: number;
  gamesAnalysed: number;               // n, after the filter
  gamesNotMatched: number;             // saved games where neither player matches the username
  filter: { timeClasses?: string[] };
  methodologyVersion: string;
  claims: PatternClaim[];              // only Emerging or Established, ranked by totalWinPctLost (ties: count, then motif id)
  uncoveredWinPctLost: number;         // lost Win% on the owner's moves that no tactical pattern covers
  moreGamesNeeded?: number;            // set only when n < 10: 10 − n. Nothing per motif is reported below the gates.
}

export interface TrainingPlan {
  items: { drillId: string; title: string; why: string; frequency: string }[];
  basedOnReportAt: number;
}
```

## 9. Chess.com cache

Changed in Phase 2 (decision D5): only past months are stored, because they never change. The archive list and the current month are always rechecked through the browser's HTTP cache. Scripts can't read `ETag` or send `If-None-Match` under Chess.com's CORS policy (architecture §7), so those fields are gone.

```ts
export interface HttpCacheEntry {
  url: string;                 // primary key: the month's API URL
  fetchedAt: number;
  body: unknown;               // the raw response; validated by the Chess.com client on every read
}
```

## 10. Settings

```ts
// localStorage key "prefs.v1": small and non-sensitive
export interface Preferences {
  theme: "system" | "light" | "dark";
  boardOrientation: "auto" | "white" | "black";
  chesscomUsername?: string;
  analysisPreset: "quick" | "standard" | "deep"; // implemented in Phase 2; default "standard"
  engineFlavour: "lite-single" | "full-single";  // not implemented: only lite-single ships (U4 decided: lite only)
  workerCount: "auto" | 1 | 2 | 3 | 4;            // implemented in Phase 2; "auto" = spec D7 default
  coachLevel: CoachLevel | "auto";
  aiProvider?: "gemini" | "claude" | "openai"; // type is provider-independent; only "gemini" is selectable until Phase 5b
  batchSize: number;           // Phase 4: "analyse my last N games", default 50, maximum 200
  batchPreset: "quick" | "standard"; // Phase 4: default "quick" (decision Q2)
  patternsTimeClasses?: string[]; // Phase 4: the Patterns page filter; all time classes when absent
  aiModel?: string;
  sendPlayerNames: boolean;    // default false
  showChesscomAccuracy: boolean;  // implemented in Phase 3; default false (U6: opt-in)
  showExperimentalLabels: boolean; // Phase 3: default false. Display only: Great and Brilliant are shown as Best
                                   // and counted as Best; stored reviews, labels and accuracy never change.
}

// IndexedDB table "secrets": ONLY when the user opts in to "remember key"
export interface StoredSecret {
  id: "gemini" | "claude" | "openai";
  apiKey: string;              // never logged, never exported
  savedAt: number;
}
```

## 11. Dexie schema

**Version 1 (Phase 2)** declares only the tables in use (decision D1). Code: `src/infra/storage/db.ts`, database name `chess-coach`.

```ts
db.version(1).stores({
  games:       "id, playedAt, createdAt",
  rawAnalyses: "id, gameId, completedAt",
  httpCache:   "url, fetchedAt",
});
```

**Planned later versions.** Each phase adds its tables with a version bump. Adding a table needs no data migration, and the index design is settled by the phase that uses it.

**Version 2 (Phase 3, decision Q1)** adds only `reviews`. The v1 tables are declared unchanged, so no data migration is needed and no v1 record is touched:

```ts
db.version(2).stores({ reviews: "[rawAnalysisId+methodologyVersion], gameId" });

interface ReviewRecord {
  rawAnalysisId: string;
  methodologyVersion: string;
  gameId: string;
  configHash: string;         // a mismatch re-derives
  derivedAt: number;
  schemaVersion: 1;
  review: GameReview;
}
```

- Only reviews of **complete** analyses are cached. Partial reviews are derived again each time.
- Reviews are derived data and never authoritative (B6), so an unreadable review record is reported and then **replaced**. This is the one exception to the "never overwrite" rule below; raw analyses and games keep it.

| Version | Phase | Adds (draft) |
|---|---|---|
| 2 | 3 | `reviews: "[rawAnalysisId+methodologyVersion], gameId"` (specified above; built in Phase 3 Stage 2) |
| 3 | 5 | **Built in Phase 5:** `explanations: "id, gameId, createdAt"` (the validated texts, `id` = SHA-256 of prompt version, provider, model, level, task and facts; derived data like reviews, so an unreadable row is reported and asked for again) and `usage: "id, at"` (one row per provider call: provider, model, task, token counts, ok; never text and never the key). **There is no `secrets` table**: the key is kept in memory, or, if the player opts in, in `localStorage` under its own name (decision for Phase 5: simpler than IndexedDB and equally exposed to the page; never in the preferences, a table or an export). **Phase 4 adds no table**: motif tags are part of the cached review and the patterns are computed on the fly (decision Q7). Only if reading and validating the reviews of 200 games takes more than 1 s is a compact derived per-game table added, with a version bump. |
| 4 | 6 | `mistakes: "id, gameId, srs.dueAt, label, *motifs, archived"`, `drillAttempts: "++id, mistakeId, at"` |
| later | 6 | `profiles: "id"` |

**Reading and writing (Phase 2):**
- Every record is validated with Zod when read (`src/infra/storage/schemas.ts`). A record that fails is reported in the storage banner, skipped, and **never deleted or overwritten**. A write to its id is refused.
- Analysis writes run read-modify-write inside one Dexie transaction and merge with the stored copy (`mergeAnalyses`): a `done` or `terminal` result is never replaced by `failed` or empty. This makes concurrent writers, such as two tabs, safe.
- If IndexedDB can't be opened, in-memory repositories with the same behaviour are used, and the banner says so. If a write fails (e.g. quota), the data stays in memory for the tab.

Migration rules:
- Never drop user data in a migration. A schema version bump has an `upgrade()` that converts records.
- Backup export (`.json`) includes every table **except** `secrets`. Import validates with Zod and merges by primary key.

## 12. Notation conversions (boundaries)

| From → To | Where | Tool |
|---|---|---|
| PGN SAN → `Ply` (UCI + SAN + FEN) | Import | chess.js |
| UCI PV → SAN PV | Derivation (for display and the AI) | chess.js replay from the position's FEN |
| `Score` (White POV) → display string | UI only | `formatScore`: `+1.24`, `−0.30`, `M3`, `−M2`, `1-0` |
| `Score` → Win% | core/eval | methodology §4 |
