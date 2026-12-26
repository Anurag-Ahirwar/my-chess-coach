# Development Roadmap

| | |
|---|---|
| Status | v0.6 — **Phases 1 to 3 are accepted and merged into `main`** (Phase 3: 26 of 27 items PASS, item 7, the owner's review of the phase-boundary fixtures, still PENDING; merge commit `25abc91`, methodology 1.1.0). **Polish round 3.1** (five small fixes found in testing, and CI on every branch) is merged as `1afcaaf`. **Roadmap changed by the owner on 2026-12-26** (§1.1): Phase 4 is now mistake patterns and practice (no AI), Phase 5 the AI coach, Phase 6 the mistake library, retry drills, backup and dashboard. **Phase 4 is built** on branch `phase-4` (not merged; the owner's precision review, item 13: results recorded 2026-12-27, methodology 1.4.0, **approved by the owner on 2026-12-27; only `late_castling` stays hidden**). **Phase 5 (AI coach) is built** on branch `phase-5` (not merged; the live Gemini golden-set run is PENDING). |
| Date | 2026-11-03 |

---

## 1. Changes to the proposed phase order

| Change | Reason |
|---|---|
| **Chess.com import moves from Phase 5 to Phase 1.** | It is two CORS-enabled GET endpoints and is low risk. It is also the main way the user brings in games, and Phase 2–3 testing needs real games. |
| **IndexedDB starts in Phase 2, not Phase 6.** | Resumable analysis and "don't re-analyse on reload" need persistence as soon as the engine exists. |
| **The template coach comes before the LLM coach in Phase 5.** | It gives a useful coach panel without a key, and it is the fallback for every AI failure. (Phase 4 before 2026-12-26; see §1.1.) |
| **Phase 5 implements Gemini only. Claude and OpenAI move to Phase 5b.** | Prompts, schemas and the validator get tuned against one provider first. The interfaces stay provider-independent. (Phases 4 and 4b before 2026-12-26.) |
| **The mistake library and retry mode get their own phase (6), after the patterns and the coach.** | They give learning value from a single game, and the retry drills with spaced repetition reuse the motif tags and the batch-analysed games. (Phase 5, before statistics, until 2026-12-26.) |
| **Mistake patterns and practice (Phase 4) come before the AI coach (2026-12-26, owner).** | See §1.1. |

### 1.1 Roadmap change of 2026-12-26 (owner decision)

| | Old plan | New plan |
|---|---|---|
| Phase 4 | AI coach (Gemini) | **Mistake patterns and practice**, no AI |
| Phase 5 | History, mistake library, retry, backup | **AI coach (Gemini)**, which then also narrates the patterns |
| Phase 6 | Batch analysis, statistics, dashboard, training plan | **Mistake library with retry drills and spaced repetition, backup, statistics dashboard** |
| Milestones | M2 Coach, M3 Personal trainer | **M2 Patterns and practice, M3 Coach, M4 Personal trainer** |

**Reason.** The motif detectors are needed by both features. Pattern detection plus practice is deterministic, needs no API key, and is the feature the owner wants first. The AI later explains patterns that code has already found. Nothing already accepted changes: Phases 1 to 3 and the methodology (1.1.0) are untouched.

**Where the old content went.** `core/motifs` (P1 set), batch analysis, `core/stats`, evidence-gated pattern claims, the "analyse N more games" messaging and the Lichess themed-puzzle links move into the new Phase 4. The pattern narrative and the phrasing of the training plan (LLM) join the coach in Phase 5. The dashboard joins the old Phase 5 content (game library, mistake library, retry, variation explorer, backup) in Phase 6. Older text that says "M2" meaning the coach now means **M3**; "Phase 4b" is now "Phase 5b". Two milestone references keep "M2" on purpose, because they only mean "after the next release, at a quiet moment": the Node 26 re-evaluation (U12, risk R12, architecture D0). U10 (desktop wrapper, which depends on API-key security) moves to "after M3".

**Phase 4 planning decisions (owner, 2026-12-26; the answers to Q1 to Q7 of the Phase 4 prompt were approved in Stage 0, and the four additional decisions with them).**

| # | Decision |
|---|---|
| Q1 | **Methodology 1.2.0, one version.** Motif tags live in `MoveAnalysis.motifs` and are cached with the review. Changing a motif rule bumps the minor version even though labels do not change; a bug fix in a detector is a patch. Hiding a detector in the UI is display-only and needs no new version or re-derivation (as for Great and Brilliant). |
| Q2 | **Batch preset and size.** Quick by default, N = 50 (maximum 200), the owner can pick Standard. A game that already has a complete Standard or Deep analysis uses that instead of running Quick. |
| Q3 | **`ignored_threat` is detected statically** (SEE and mate in one with chess.js), confirmed by the engine's own line, with no extra engine searches. Revisit only if its precision sample is below 8 of 10. |
| Q4 | **`late_castling` after move 12**, counted after the owner's 12th move; games from a custom start position are excluded. |
| Q5 | **Which games count:** standard chess only; every time class, with a filter; rated and casual; at least 5 moves by the owner (so abandoned games do not inflate the game count). PGN imports have no time class and are filed under "Other". |
| Q6 | **Owner identity:** the existing `chesscomUsername` preference (U11); there is no separate "me" setting. If it is empty, the Patterns page asks for it. Saved games where neither player matches it are excluded and counted on the page. |
| Q7 | **Aggregation runs on the fly** from the cached reviews, in a Worker. Only if reading and validating 200 reviews takes more than 1 s is a compact per-game table added (a Dexie version bump, derived data only). |
| E1 | **Detectors run for both colours** during review derivation, so the cached review does not depend on the username. Only the owner's tags are aggregated and shown. |
| E2 | **AI_COACH_DESIGN §11 clarifications** (no gate changes): see that section. |
| E3 | **Overlapping patterns:** each move carries at most one tactical tag. `time_trouble`, `opening_deviation` and `late_castling` are context tags that can share a move's lost Win% with a tactical tag; the Patterns page says so. |
| E4 | **Deep links:** the review opens at a given move with `?move=N`, so every piece of evidence opens the right position. |

**Rejected as a pattern: "not using pawns enough".** It is a style statistic, not an engine-verified mistake, so no evidence-gated claim can be made from it. It may appear later only as a neutral statistic, never as a weakness.

## 2. Milestones

```mermaid
flowchart LR
    P0["P0 Spec ✅"] --> P1["P1 Board, PGN,<br/>Chess.com import"]
    P1 --> P2["P2 Stockfish workers<br/>+ storage"]
    P2 --> P3["P3 Labels, accuracy,<br/>eval graph"]
    P3 --> M1(["M1 Free Game Review"])
    M1 --> P4["P4 Mistake patterns<br/>and practice (no AI)"]
    P4 --> M2(["M2 Patterns and practice"])
    M2 --> P5["P5 Template<br/>+ Gemini coach"]
    P5 --> M3(["M3 Coach"])
    M3 --> P5b["P5b Claude + OpenAI<br/>adapters"]
    M2 --> P6["P6 Mistake library, retry<br/>drills, backup, dashboard"]
    P6 --> M4(["M4 Personal trainer"])
```

Phase 5b is independent of Phase 6 and can be done whenever the Gemini coach is judged stable. Phase 6 needs only Phase 4 (the motif tags and the batch-analysed games), so it can come before or after the coach. Effort per phase is in §4.

- **M1 — "Free Game Review" (end of Phase 3).** A complete engine-based review with no AI. This is the first release worth using daily.
- **M2 — "Patterns and practice" (end of Phase 4).** Motif tags on every move, batch analysis of the last N games, evidence-gated recurring patterns ranked by Win% lost, and practice built by code. No AI, no key.
- **M3 — "Coach" (end of Phase 5).** Explanations at three levels, from Gemini or the templates, and the narration of the patterns.
- **M4 — "Personal trainer" (end of Phase 6).** The mistake library with retry drills and spaced repetition, backup, and the statistics dashboard.

## 3. Phases

### Phase 0 — Technical specification ✅ (this document set)
Exit: the owner approves the docs. Open decisions are listed in §6.

### Phase 1 — Foundation and import

**Build**
- **Environment:**
  - Node **24 LTS** (`.nvmrc`, `engines`, `engine-strict`) and npm;
  - `git init` with a `.gitignore`;
  - Vite 8 + React 19 + TypeScript 6.0 (strict, pinned; see architecture D0) + Tailwind 4;
  - ESLint with the import-boundary rule, Vitest 5, Playwright;
  - the folder structure from [TECHNICAL_ARCHITECTURE §4](TECHNICAL_ARCHITECTURE.md#4-project-structure-proposed);
  - `docs/DEPENDENCIES.md`.
- **`core/chess` and `core/pgn`:** single or multi-game PGN, custom-FEN starts, `%clk` extraction, SAN↔UCI, terminal-state detection (mate, stalemate, insufficient material, threefold repetition from the move history, the 50-move rule), and plain PGN export.
- **Board** (`react-chessboard`):
  - orientation, automatic from the configured username or flipped manually;
  - last-move highlight;
  - navigation by buttons, arrow and Home/End keys, and clicking the move list;
  - the arrow API wired up (it is first used in Phase 3).
- **Home:**
  - paste or upload a PGN;
  - Chess.com username → months → games → import;
  - a "Recent games" shortcut;
  - a serial request queue, an in-memory cache for past months, and browser revalidation for the current month (architecture §7);
  - non-standard `rules` greyed out.
- **Review layout skeleton:** board / move list / coach columns on desktop, stacked on mobile. Engine, labels and AI areas are placeholders.

**Explicitly not in Phase 1:** the engine, labels, accuracy, AI, and IndexedDB persistence.

**Acceptance criteria (all must pass)**
1. **Toolchain:**
   - `node -v` reports 24.x;
   - `npm ci` succeeds with `engine-strict`;
   - `npm run check` (typecheck + lint + unit + integration) is green;
   - `npm run test:e2e` is green in Chromium and Firefox.
2. **Chess rules:** every fixture in `pgn/rules/` passes. That covers:
   - castling on both sides, castling through check, and castling after the rook has moved;
   - en passant, including that it's only allowed on the next move;
   - all four promotions, and underpromotion with check;
   - checkmate, stalemate, insufficient material, threefold repetition detected from the move history, and the 50-move rule;
   - a custom-FEN start with Black to move.
3. **PGN robustness:**
   - every file in `pgn/malformed/` produces an error naming the game and the move or line, and never crashes or freezes the UI;
   - comments, NAGs, variations, a BOM and CRLF line endings are handled;
   - the parse → export → parse round trip is identical on the whole `pgn/chesscom/` corpus;
   - `%clk` values match by-hand checks on 3 games.
4. **Coverage:** `core/chess` and `core/pgn` have ≥ 90% line coverage and ≥ 85% branch coverage.
5. **Board and navigation:**
   - keyboard and click navigation always show the correct FEN for the selected ply. An E2E test checks this against chess.js for every ply of 3 games;
   - orientation follows the configured username.
6. **Chess.com import** (MSW E2E plus a manual check):
   - username validation;
   - 404, 410, 429 (with backoff) and offline each show the specified message;
   - no two requests are ever in flight at once;
   - a revisited past month is served from the cache without a second request. This criterion was revised in Phase 1: the API's CORS policy doesn't allow scripts to send `If-None-Match` (architecture §7);
   - **live check: the owner's 10 most recent Chess.com games import and step through correctly** (`npm run test:live`, see testing §4.7).
7. **Responsive and accessible:**
   - no horizontal scroll at 375 px width;
   - the board is usable at that width;
   - axe reports no critical violations on Home and Review;
   - every control can be reached with the keyboard.
8. **Licensing:** `docs/DEPENDENCIES.md` lists every runtime dependency with its licence, and a CI-style script fails if a dependency's licence is not on the allow-list.

#### Phase 1 acceptance record (2026-11-03)

**Overall: CONDITIONALLY ACCEPTED by the owner.** Phase 1 is *not* fully passed. Two items stay open and are tracked as follow-ups F1 and F2 (§3.1). *Update 2026-11-13: F1 and F2 are both closed, so every Phase 1 criterion now passes. This record is kept as it was at sign-off.* Status meanings are defined in [TESTING_STRATEGY §7](TESTING_STRATEGY.md#7-acceptance-status).

| # | Criterion | Status | Evidence |
|---|---|---|---|
| 1a | Node 24.x, clean `npm ci` with `engine-strict` | PASS | Node 24.22.1, npm 11.19.1 |
| 1b | `npm run check` green | PASS | typecheck, lint, licence check, **241 unit + integration tests passing**, coverage thresholds met |
| 1c | E2E green in **Chromium** | PASS | **30/30** tests passing against the production build |
| 1d | E2E green in **Firefox** | **BLOCKED — ENVIRONMENT** | See below. Follow-up F1. *Update 2026-11-11: F1 closed; the full Firefox suite (by then including the Phase 1 tests) passes in CI on Ubuntu and Windows. This record is kept as it was at sign-off.* |
| 2 | Chess rules fixtures | PASS | All `pgn/rules/` tests |
| 3 | PGN robustness | PASS | 9/9 malformed fixtures report located errors; round trip identical on all 37 valid fixture files; clocks hand-checked on 3 games |
| 4 | Coverage of `core/` | PASS | Lines 99.72%, branches 95.95% (targets 90% / 85%) |
| 5 | Board and navigation | PASS (Chromium) | FEN text and rendered pieces checked at every ply of 3 games |
| 6a | Chess.com import: validation, 404/410/429/offline, serial requests, past-month cache | PASS (Chromium + integration) | |
| 6b | **The owner's own 10 most recent games** import and step through correctly | **PENDING** | Not yet run: the owner's username hasn't been provided. The same check passed on the public account `hikaru` (10/10 games, every move replayed, final positions match Chess.com's), which shows the import works against real data. **It does not satisfy this criterion.** Follow-up F2. *Update 2026-11-13: F2 closed, criterion PASS. `npm run test:live` with the owner's username, 2026-11-13: **10/10** most recent games imported, every move replayed, and every final position matches Chess.com's `CurrentPosition`. The username isn't recorded here because the repository is public.* |
| 7 | Responsive and accessible | PASS (Chromium) | No horizontal scroll at 375 px; axe: no serious or critical violations (light and dark); every control reachable by Tab |
| 8 | Licensing | PASS | All 18 runtime dependencies on the allow-list |

**Firefox E2E — BLOCKED (ENVIRONMENT), not PASS**
- **Machine:** the owner's PC, Windows 11 Home Single Language, build **10.0.26300** (a pre-release build).
- **Browser:** Playwright 1.64.1 Firefox build `firefox-1555`, installed with `npx playwright install firefox`.
- **Failure:** every Firefox test fails at launch with `browserType.launch: spawn UNKNOWN`. Running `firefox.exe` directly fails with *"The application has failed to start because its side-by-side configuration is incorrect"*. The Windows Application event log (source SideBySide) records: *Activation context generation failed for "…\ms-playwright\firefox-1555\firefox\firefox.exe". Dependent Assembly mozglue … version="1.0.0.0" could not be found.*
- **Checked:** `mozglue.dll` is present in the install folder, and Playwright marked the install `INSTALLATION_COMPLETE`.
- **Reinstall attempted:** `npx playwright install --force firefox` completed, but the launch fails identically.
- **Not a test failure:** no Firefox test ever started. Chromium runs the same suite 30/30 on the same machine.
- **Not substituted:** WebKit is **not** an acceptable replacement for Firefox for this criterion.

### 3.1 Phase 1 follow-ups (both closed)

| ID | Task | Done when | Owner |
|---|---|---|---|
| F1 | **Run the Firefox E2E suite on another machine or in CI.** Use any machine where Playwright's Firefox launches: a different Windows build, Linux, macOS, or a CI runner. Run `npx playwright install firefox`, then `npx playwright test --project=firefox`. | The Firefox project passes in full (30/30, or the full count at that time) and the result is recorded in the acceptance record above, replacing BLOCKED. If it fails, the failures are fixed or recorded. | **Closed 2026-11-11** in GitHub Actions: the full Firefox suite passes on Ubuntu and Windows (CI run [42877982497](https://github.com/Anurag-Ahirwar/my-chess-coach/actions/runs/42877982497); Phase 2 item 14). |
| F2 | **Validate with the owner's own Chess.com account.** Run `LIVE_CHESSCOM_USER=<owner's username> npm run test:live`. | All 10 most recent games import, every move replays, and final positions match Chess.com's. Criterion 6b recorded as PASS. | **Closed 2026-11-13.** `npm run test:live` with the owner's username, 2026-11-13: **10/10** most recent games imported, every move replayed, and every final position matches Chess.com's `CurrentPosition`. The username isn't recorded here because the repository is public. |

### Phase 2 — Stockfish integration

**Build**
- Copy `stockfish` 19.0.1 `bin/stockfish-19-lite-single.{js,wasm}` (and `Copying.txt`) into `public/engine` at build time.
- `UciParser` (pure), the `EngineWorker` state machine, `EnginePool`, a priority `AnalysisQueue`, and cancel/resume.
- Presets (node budgets) and White-perspective normalisation. Terminal positions come from `core/chess` and are never sent to the engine.
- Dexie schema v1: `games`, `rawAnalyses`, `httpCache`. Analyses resume after a reload.
- `navigator.storage.persist()` is requested once, after the first successful write. This was moved here from Phase 5 by decision D7, because Phase 2 is when data is first stored.
- `scripts/record-engine-fixtures.mjs`, the benchmark (`npm run bench`, `npm run bench:builds`; decision D9) and `docs/BENCHMARKS.md`.
- A temporary debug view showing the raw eval per ply.

**Tests:** parser unit tests from transcripts; engine integration (`@engine`) for sign, mate, determinism, lifecycle and pool indexing.

**Exit criteria:**
- Benchmarks are recorded and the preset node budgets adjusted.
- Decision U4 (the full build for Deep) is made.
- A full game analyses without UI jank (no main-thread long tasks over 50 ms during analysis).
- A killed worker is recovered from.

Implemented on branch `phase-2` in four commits (Stages 1–4). The approved Stage 0 decisions D1–D16 are recorded in the docs where they apply.

#### Phase 2 acceptance record (2026-11-11)

**Overall: 16 of 16 items PASS.** CI run [42877982497](https://github.com/Anurag-Ahirwar/my-chess-coach/actions/runs/42877982497) on `614874a` is green in all four jobs. All four stages are approved and committed on `phase-2`. Merging to `main` awaits the owner's approval.

**Repository (D13, changed by the owner on 2026-11-11):** the CI repository `github.com/Anurag-Ahirwar/my-chess-coach` is **public**, not private as planned. The owner accepted that the commit history shows the author's email address and that the code has no licence yet (U1). Status meanings: [TESTING_STRATEGY §7](TESTING_STRATEGY.md#7-acceptance-status).

| # | Definition of Done | Status | Evidence |
|---|---|---|---|
| 1 | Stockfish 19.0.1 lite single-threaded loads in Chromium (dev and production build) and in Node | PASS | `engine-load.spec.ts`: 2/2 on the production build and 2/2 on the dev server (`E2E_TARGET=dev`), with no CSP violations and the files served with correct types and sizes. `@engine` handshake in Node. Load measured at 116–119 ms cold (BENCHMARKS §2.1). |
| 2 | UCI parser passes transcript tests (bounds, MultiPV, mate, WDL, garbled input) | PASS | `uciParser.test.ts` (53) and `transcripts.test.ts` (39): 24 golden transcripts from the npm build, with expected values read by hand. |
| 3 | Cancel, timeout, crash and quit leave no pending promises; a killed worker is recovered | PASS | `engineWorker.test.ts` asserts `hasPendingOperation === false` on every path. `@engine` covers real `stop`, timeout, process kill and `quit`, plus the pool respawning a killed engine and retrying its job once. |
| 4 | White perspective; mate never stored as centipawns; signs checked for both sides to move | PASS | Conversion happens in one place (the parser). `@engine` scenarios cover mate ±1 for each side and side to move, and material advantage with White and with Black to move. The stored schema rejects `mate 0`. |
| 5 | Terminal positions resolved by rules and never sent to the engine | PASS | `@engine`: checkmate (both colours) and stalemate games record every `position` command; the final position's command never appears. Unit tests for `terminalScore` (D6). |
| 6 | Node budgets and depth caps respected; deterministic for a fixed build and settings | PASS | `@engine`: nodes ≤ budget + 2 048 and depth ≤ cap. Determinism: two separate pools gave identical whole-game results, and `record:engine --verify` reproduced 24/24 transcripts. Node and Chromium gave the same result for the same search. |
| 7 | Every stored PV and best move is legal | PASS | `resultFromOutcome` replays the best move and every PV before storing (unit tests include illegal-move cases). `@engine` and transcript tests check legality on real output. |
| 8 | Raw analysis persists, resumes after a reload, is reused when complete; settings never collide | PASS | Repository tests (`fake-indexeddb` plus a reopen); controller resume after a "reload" (only 8 of 13 positions re-searched); E2E with a real browser reload: stop, reload, resume, then reuse. Quick and Standard of one game are stored as separate records. |
| 9 | Storage failure handled without losing data or breaking import and review | PASS | IndexedDB disabled in E2E: banner shown, import, review **and analysis** work in memory. Quota and invalid-record paths are unit-tested; invalid records are never overwritten. |
| 10 | A full game analyses with no main-thread long tasks over 50 ms | PASS | `analysis.spec.ts` (with a positive control) and every benchmark run, 1–4 engines and all presets: 0 long tasks (BENCHMARKS §2.4). |
| 11 | Benchmarks recorded; node budgets and pool size adjusted from them | PASS | `docs/BENCHMARKS.md` plus raw JSON. Budgets and pool formula were **evaluated against explicit targets and kept** (§4, with reasons). The search time cap was **recalibrated** to `10 s + nodes/50 000`. |
| 12 | Decision U4 made with evidence | PASS | **Decided by the owner on 2026-11-11: lite only, no full build.** Evidence in BENCHMARKS §3: the full build is 99 MB, uses about 2.8× the memory, has 1.8× fewer nodes/s, and gives the same best move in 73% of positions. |
| 13 | All Phase 1 tests and all new tests pass; coverage thresholds met | PASS | `npm run check`: **510** unit and integration tests (508 at Stage 4, plus 2 regression tests in `f05827f`); coverage of `core/` and `infra/engine/` 99.23% lines, 94.77% branches. `test:engine` **25/25**. Chromium E2E **43/43**. The only changed Phase 1 test is the approved A10 heading change. |
| 14 | Firefox E2E passes in CI, or is recorded as BLOCKED with evidence | **PASS** | **Green run [42877982497](https://github.com/Anurag-Ahirwar/my-chess-coach/actions/runs/42877982497) on `614874a`: all four jobs succeeded: check + engine tests, Chromium/Ubuntu, Firefox/Ubuntu and Firefox/Windows.** How it got there: CI run [42871893922](https://github.com/Anurag-Ahirwar/my-chess-coach/actions/runs/42871893922) on `7160783`: check + engine tests ✅, Chromium/Ubuntu ✅, **Firefox/Windows ✅**, **Firefox/Ubuntu ❌**, with 41 passed, 1 skipped (the long-task test is Chromium-only by design) and 1 failed. The failure was a **real bug**: imports navigated before the IndexedDB save finished, so a page load right after an import could lose the game. It is fixed in `f05827f` (navigation now waits for the save; regression unit tests added). Re-run [42874613978](https://github.com/Anurag-Ahirwar/my-chess-coach/actions/runs/42874613978) on `f05827f`: that test now **passes** on Firefox/Ubuntu, and the other three jobs pass again. One different test failed: "every review control can be reached with the Tab key". It pressed Tab before the review page appeared (focus only ever reached the Home page's game list), because the test never waited for the page and navigation is no longer instant. The test now waits for the review page; its checks are unchanged. Re-run [42876123384](https://github.com/Anurag-Ahirwar/my-chess-coach/actions/runs/42876123384) on `200715e`: check + engine tests ✅, **Firefox/Ubuntu ✅** and **Firefox/Windows ✅** (all Firefox E2E tests pass on both), **Chromium/Ubuntu ❌**, with 42 passed and 1 failed. The failure was the same kind of test race: "an imported game survives a reload" read the page heading as soon as the URL changed, before the review page was drawn, so it captured the Home page's "Review a game". After the reload the review page correctly showed the saved game. The test now waits for the review page before reading the heading; its checks are unchanged. All other E2E tests were checked for reads that don't wait for the review page; none was found. Fixed in `614874a`, which gave the green run above. |
| 15 | Production build succeeds; licence check passes with stockfish (GPL-3.0) and dexie recorded | PASS | `npm run build` succeeds, with a bundle-size warning only. `npm run licenses`: 20/20 allowed, including `stockfish@19.0.1 GPL-3.0` and `dexie@4.4.7 Apache-2.0`. Both are in DEPENDENCIES.md. |
| 16 | All deviations from the specs documented | PASS | D1–D16 recorded in DATA_MODELS (§4, §5, §9, §10, §11), methodology (§3, §5.1), architecture (D10, §6.1, §7, §11), TESTING_STRATEGY, DEPENDENCIES, BENCHMARKS and this roadmap. |

**Phase 2 follow-ups:**
- **F1** (Firefox E2E): **closed 2026-11-11.** Firefox passes in CI on Ubuntu and Windows (item 14).
- **F3** (**closed 2026-11-25** by `tests/e2e/review-engine.spec.ts`): add an E2E test for an analysis *in progress* across a reload with the real engine, i.e. a reload *during* a run rather than after Stop. Optional: the controller-level test covers the interrupted-save case.
### Phase 3 — Game review system → **M1**

**Build**
- `core/eval` (Win%), `core/classify` (bands, mate rules, Forced, Book, Miss), `core/accuracy` (move, game and phase accuracy, ACPL, in `default` and `lichessCompat` modes), `core/phases`.
- An opening index generated from the Lichess CC0 dataset (`scripts/build-openings.ts`), plus opening names.
- UI:
  - eval bar and eval graph (clickable);
  - label badges on the board square (F2.4), colours with icons, and label counts;
  - accuracy, with the "N moves not included" note;
  - best line, refutation line and best-move arrow.
- The "About this analysis" panel (F8.3): engine identity, preset, methodology version, and the compatibility statement (methodology §0).
- The "About / Licences" screen (architecture §12): every dependency and its licence, with a link to the Stockfish GPL text (`/engine/Copying.txt`, shipped since Phase 2). Placed here by decision D8.
- Optional "Reported by Chess.com" accuracy (F4.7), if U6 = yes.
- The `reviews` cache, keyed by methodology version.
- **Last:** Great and Brilliant behind experimental flags, with the curated fixture positions.

**Tests:**
- methodology tables and the mirror property;
- ported Lichess unit vectors, algorithm edge cases, and the Lichess real-game cross-check (±1 after rounding);
- ACPL;
- regression snapshots;
- Great/Brilliant positive and negative fixtures.

**Exit criteria:**
- All Lichess-compatibility tests pass.
- The owner reviews 10 of their own games and finds the labels sensible.
- Label thresholds (not the accuracy constants) are tuned at most once if needed (decision U2, with a methodology version bump).

**Stage 0 decisions (approved by the owner on 2026-11-13).** Implemented on branch `phase-3`.

| # | Decision |
|---|---|
| Q1 | Dexie v2 adds only `reviews`. Only complete analyses are cached, with a `configHash` check. An unreadable review record is replaced (derived data). |
| Q2 | 50 public Lichess games with computer analysis, chosen by a recorded rule, pseudonymised before commit (TESTING_STRATEGY §3) |
| Q3 | Regression snapshots: `pgn/chesscom` games 06, 19, 10, 12, 14, 23, 07, 02, 16 and 21 at Standard, recorded through the engine test project |
| Q4 | Analysis starts with a button; the preset is remembered (default Standard); the raw debug panel only with `?debug=1` |
| Q5 | Chess.com-reported accuracy: opt-in, labelled, never blended (U6 = yes) |
| Q6 | Blunder threshold implemented at 20; decided in Stage 3 (U2) |
| Q7 | Pinned dataset TSVs committed in `data/openings/`; the index is generated at build and test time and loaded lazily |
| Q8 | Review derivation runs in a dedicated Worker |
| M5–M15, D1–D7 | Methodology clarifications, recorded in the methodology changelog (1.0.0, clarified 2026-11-13). D5: ACPL is an internal validation gate, not a compatibility claim. D7: Lichess phase accuracy is reported first. |
| Modules | `core/{methodology,eval,classify,accuracy,phases,openings,review}`, SEE and material in `core/chess`, `infra/openings`, `app/review`. Scripts: `build-openings.mjs`, `fetch-lichess-evals.mjs`. |

**Stage 2 accepted by the owner on 2026-11-25** at `578969e`, with CI green in all four jobs (run 45476024740). Stage 3 and the merge into `main` each need separate approval. Open items carried into Stage 3:

| # | Open item | Decision (owner, 2026-12-04) |
|---|---|---|
| O1 | Keep the `@perf` gates isolated, or run them in parallel and make the page faster (TESTING_STRATEGY §5) | **Keep them isolated.** The failures came from other tests running Stockfish at the same time. |
| O2 | Review of the five phase-fixture boundaries (Phase 3 DoD 7) | **Owner to review** `tests/fixtures/phases/annotations.json` (so far confirmed only by two scripts). Open. |
| O3 | Target for total derivation time | **95th percentile ≤ 1 s** for the 207-ply game (measured 550 ms; the slowest single run, 959 ms, is not the target). |
| O4 | Browser storage on the Firefox/Windows CI runner sometimes stalls for 12 s or more (runs 45457517299 and 45473095298). Cause unknown; it can fail other tests with short waits. | **No action** unless it happens again. |
| O5 | Opening a stored game and the Home list wait for storage without a limit | **Fixed:** the same 3 s limit as imports, then a message, and they keep waiting (TESTING_STRATEGY §4.8b). |

**Stage 3 decisions (owner, 2026-12-04), after the validation report on the owner's 10 most recent games (kept local, not committed):**

| # | Decision |
|---|---|
| S1 | **Methodology 1.1.0:** in a decided position (the mover already at −10.00 or worse before allowing a mate, or still +10.00 or better after losing one) the mate rules set no minimum and can't make a Miss. Mistake and Blunder levels unchanged. Fixes 02-blitz 36...Qf3. On the owner's games it removes 18 labels (15 Inaccuracies, 3 Misses → Best); accuracy and ACPL unchanged (methodology §5.4, changelog). |
| S2 | **U2: the blunder threshold stays at 20 Win%.** At 15, 9 Mistakes (losses 15.6–20) would become Blunders and nothing else would change. With S1 this keeps label tuning to one change (exit criterion). |
| S3 | **Great and Brilliant stay hidden by default.** 18 Greats in 10 games (almost one per player per game), no Brilliants: too common to mean much. Revisit the Great rules later. |
| S4 | Chess.com accuracy comparison: **not computable** (only 1 of the 10 games has Chess.com's accuracy, so 2 values); report-only. |

#### Phase 3 acceptance record (2026-12-04)

**Overall: 26 of 27 items PASS, 1 PENDING (item 7: the owner's review of the phase-boundary fixtures, O2).** Code at `bd6461d`: CI run [47289800006](https://github.com/Anurag-Ahirwar/my-chess-coach/actions/runs/47289800006) is green in all four jobs. Methodology **1.1.0**. Merged into `main` on 2026-12-07 as `25abc91` (merge commit; the branch `phase-3` was then deleted), with item 7 still PENDING. Status meanings: [TESTING_STRATEGY §7](TESTING_STRATEGY.md#7-acceptance-status).

| # | Definition of Done | Status | Evidence |
|---|---|---|---|
| 1 | Eval tests (both sides to move, mate for each side) | PASS | `tests/unit/core/eval/eval.test.ts`: perspective for both sides (cp and mate, both signs), terminal results for each side, mate and terminal scores mapped to the ceiling, the ±1000 cp clamp, and symmetry and bound properties. |
| 2 | A table test for every row of §5.3/§5.4; Miss, Forced and Book tests | PASS | `tests/unit/core/classify/pipeline.test.ts`: every band boundary; every mate-rule row for White and for Black, including the 1.1.0 decided rows and the cp −999/+999 boundary; Miss, positive and negative cases, plus "a decided Mate lost is not a Miss"; Forced, Book and missing evaluations. |
| 3 | Great and Brilliant fixtures behind flags; "omit when unknown" | PASS | `tests/unit/core/classify/curated.test.ts` on `tests/fixtures/classify/positions`: positive and negative fixtures, every engine line legal; the flags switch both off; Brilliant takes precedence over Great. Hidden in the UI by default (owner decision S3). |
| 4 | Ported Lichess unit vectors and algorithm edge cases | PASS | `tests/unit/core/accuracy/accuracy.test.ts`: layer 1 (lila's AccuracyPercentTest scenarios, re-expressed, with Black-to-move-first mirrors) and layer 2 (algorithm edge cases). |
| 5a | Lichess cross-check, 50 games: accuracy within ±1 (rounded), undefined-ness matching | PASS | `tests/integration/lichess-crosscheck.test.ts`, 50 pseudonymised games with Lichess's own evaluations (window sizes 2–8). Unchanged by 1.1.0: labels never feed accuracy. |
| 5b | ACPL within ±1 on the same games (internal validation, D5) | PASS | Same test and games. Not a compatibility claim (methodology §0). |
| 6 | Mirror and no-mutation properties | PASS | `tests/unit/core/review/review.test.ts`: flipping the board, swapping colours and negating scores gives the same labels and accuracies; deriving twice from deep-frozen inputs gives identical results and leaves the inputs unchanged. |
| 7 | Phase-boundary fixtures | **PENDING** | `tests/unit/core/phases/phases.test.ts` passes on the 5 annotated games in `tests/fixtures/phases/annotations.json`. The annotations were made by a script and confirmed by a second, independent script; **the owner's review (O2) is open**, so this item isn't signed off. |
| 8 | Regression snapshots for 10 games; methodology version and changelog match the code | PASS | `tests/unit/core/review/regression.test.ts`: 10 snapshots at 1.1.0. `config.test.ts` checks that the document quotes every constant, the version and a changelog entry. The 1.1.0 change touched 2 moves of 02-blitz; the other nine snapshots changed only the version and config hash. |
| 9 | No illegal move or line displayed | PASS | Every SAN comes from UCI replayed with chess.js (`review.test.ts`, `regression.test.ts`). Stage 3 validation report: every stored engine line replayed independently in all 20 games (10 regression, 10 of the owner's), 0 illegal. |
| 10 | No wrong-perspective value displayed | PASS | `review-ui.spec.ts`: the bar and graph for a position good for White (+1.11) and one good for Black. Validation report: every graph point equals the Win% of the stored score and is on the correct side of 50, in all 20 games. |
| 11 | No engine top move labelled worse than the approved rule allows | PASS | Rule approved in Stage 3: 1.1.0 (decided positions set no mate minimum). Validation report under 1.1.0: **0** engine top moves graded below Excellent in the 10 regression games and in the owner's 10 games (under 1.0.0: one, 02-blitz 36...Qf3, now a fixed regression test). |
| 12 | A complete imported game analysed and reviewed end to end | PASS | `review-engine.spec.ts` with the real engine; on the owner's game G1 the app's result matched the Node report exactly (accuracy, ACPL and every label count). |
| 13 | Every analysed move labelled, or ungraded with a reason | PASS | `regression.test.ts`; validation report check "every move labelled or explained" in all 20 games; `review-ui.spec.ts` "a failed position leaves its moves ungraded". |
| 14 | Best move, best line, refutation line, arrows and badge follow navigation | PASS | `review-ui.spec.ts` "the bar, graph, badge, arrows and move panel follow navigation by graph click and keyboard"; the validation report checks the shown lines against the stored ones. |
| 15 | Eval bar and graph correct, synchronised, clickable and keyboard-navigable | PASS | `review-ui.spec.ts` (graph click and keyboard), `review-engine.spec.ts` (Tab reaches every review control). |
| 16 | Accuracy (with mode), phase accuracy, ACPL, label counts, opening, "N moves not included" | PASS | `review-ui.spec.ts`, `review-engine.spec.ts`. Validation report re-tallies every summary number, including the 6-move phase rule with §6.5 slicing, in all 20 games. |
| 17 | Partial analyses never show final-looking statistics | PASS | `review-ui.spec.ts` "a partial analysis shows what is known and no final numbers, and is not cached"; `review-engine.spec.ts` (stopped analysis, reload during a run). |
| 18 | "About this analysis" and "About / Licences" present and accurate | PASS | `review-ui.spec.ts` "About / Licences lists every library and links the engine licence"; About this analysis shows the methodology version (now 1.1.0) and engine settings. |
| 19 | Cached reviews reopen without the engine; a version change re-derives | PASS | `review-worker.spec.ts` (reload reads the cache), `review-engine.spec.ts` (no engine work on reload); `reviewService.test.ts` "derives again under a different methodology version". A 1.0.0 cache entry is a different key, so 1.1.0 derives again; raw analyses are never modified. |
| 20 | All Phase 1 and Phase 2 tests pass; coverage thresholds met | PASS | `npm run check`: **873** unit and integration tests; coverage 97.83% statements, 95.25% branches overall (`core/review` 100% lines). `test:engine`: 26 passed, 12 opt-in skipped (recorders, benchmarks, validation). Chromium E2E **62** passed, 4 skipped (screenshots, opt-in). Two Phase 2 E2E tests changed in Stage 2 for decision Q4 (the controls moved to the "Analysis" card; locators and the `@perf` tag only, checks unchanged). |
| 21 | Perf gates: no long task over 50 ms (analysis, cached and uncached open, rapid navigation) | PASS | `chromium-perf` (alone, owner decision O1): 2 of 2, locally on `bd6461d` and in CI. Firefox has no Long Tasks API and runs the functional checks only. |
| 22 | Derivation time within the approved target | PASS | Target (O3): p95 ≤ 1 s for the 207-ply game. Measured 2026-12-04 at 1.1.0 (Node, BENCHMARKS §6.5): **506.2 ms p95** (496.3 median, 518.2 max). A first run that day on a loaded machine gave 612.1 ms p95, also within target. |
| 23 | Accessibility (axe, keyboard) and 375 px | PASS | `accessibility.spec.ts`, `review-ui.spec.ts` (no serious or critical axe violations in light and dark, fits 375 px), `responsive.spec.ts`, keyboard tests in `review-engine.spec.ts`. |
| 24 | CI green in all jobs, including Firefox on Ubuntu and Windows | PASS | Run [47289800006](https://github.com/Anurag-Ahirwar/my-chess-coach/actions/runs/47289800006) on `bd6461d`: check + engine, Chromium/Ubuntu (with perf gates), Firefox/Ubuntu and Firefox/Windows all succeeded. Firefox/Windows had two storage-stall failures in Stage 2 (O4: no action unless it recurs). |
| 25 | Production build and licence check pass | PASS | `npm run build` succeeds (bundle-size warning only). `npm run licenses`: 20/20 allowed, including `stockfish@19.0.1 GPL-3.0` and `dexie@4.4.7 Apache-2.0`. |
| 26 | Automated validation report on the owner's 10 games produced (kept local) | PASS | `npm run validate:games` → `local/validation/report.md` (gitignored; the username, games and report are not committed). All checks pass in all 10 games. A deeper re-search of all 34 mate-rule moves (diagnostic only) is in `local/validation/mate-probe.md`. |
| 27 | The owner reviewed the labels and decided U2; any change versioned and recorded | PASS | Decisions S1–S4 above (2026-12-04). U2 stays at 20. The one label change, 1.1.0, is in the methodology changelog; on the owner's games it changes 18 labels (15 Inaccuracies and 3 Misses → Best), with accuracy and ACPL identical. |

**Phase 3 follow-ups:**
- **O2:** the owner's review of the 5 phase-fixture boundaries (item 7).
- **Great rules:** revisit later (S3); Great and Brilliant stay hidden by default.
- **O4:** Firefox/Windows CI storage stalls, only if they recur.
- **Known limit of 1.1.0:** a mate-rule label from a search-horizon artefact outside a decided position is not fixed (1 of the 9 found: 16-rapid 80. Ka1, Blunder); only a deeper search would fix it, which was ruled out as a fix.


### Phase 4 — Mistake patterns and practice (no AI) → **M2**

Decided by the owner on 2026-12-26 (§1.1). Everything here is deterministic code: no LLM, no API key, no network calls except the existing Chess.com API (puzzle links are plain links). The design is in [AI_COACH_DESIGN](AI_COACH_DESIGN.md) §4 (detectors), §11 (evidence gates) and §12 (practice).

**Build**
- **`core/motifs`**, the Phase 4 set: allowed/missed mate, hanging piece, bad capture, ignored threat, missed capture, fork/missed fork, late castling, opening deviation, time trouble. Each returns a tag with evidence or nothing, never guesses, and emits a tag only if the move cost something (the cost rule, §4 of the coach design). Detectors run for both colours inside the review derivation; the tags are cached with the review (methodology 1.2.0, labels unchanged).
- **Batch analysis:** "analyse my last N games" for the configured username (default 50, maximum 200; Quick by default, Standard selectable). It reuses the engine pool at its `batch` priority, the serial Chess.com request queue and the analysis cache, so analysed games are not run again. Pausable, and resumable after a reload. The board and review stay responsive.
- **`core/stats`:** per motif, the count, distinct games, rate per game and per 100 moves, total Win% lost, and the phase and time-class split. Evidence gates exactly as in the coach design §11 (Insufficient, Emerging, Established; Wilson 90% lower bound). Patterns are ranked by **total Win% lost**, not by count, and every claim carries its evidence list of `(gameId, ply)`.
- **Practice, built by code:** the owner's own positions where a pattern happened (newest first; "find the better move", no spaced repetition), Lichess themed-puzzle links (links only), and opening repair (where the owner leaves theory, and the book moves).
- **UI:** a Patterns page, a Practice section, the batch control, and the motif tags with their evidence in the review's move panel. Plain language (no "SEE", "PV", "ply"). Phone width and dark mode.

**Tests**
- Per detector: positive and negative positions (including the obvious false positives: a deliberate sacrifice, a desperado capture, an even trade, a threat that was already there, a king that is safe uncastled), a mirror test, and a test that it emits nothing when its inputs are missing.
- Regression snapshots change only in `motifs` and the version; labels, accuracy, ACPL and the Lichess cross-check are unchanged.
- The gates at their exact boundaries (9/10 games, 2/3 games, 4/5 occurrences, 24/25 games, the Wilson bound); ranking; evidence opens the right move.
- Batch: cache reuse, pause and resume, a long-task gate (no main-thread task over 50 ms).

**Exit criteria**
- Labels, accuracy, ACPL and the Lichess cross-check are unchanged from 1.1.0.
- No pattern is shown below its evidence gate. Every shown claim has evidence that opens the right move. Ranking is by Win% lost.
- On the owner's last 50 games the owner judges a sample of 10 tags per detector. **A detector below 8 of 10 correct is hidden in the UI (not deleted) until fixed**, and the decision is recorded.
- Derivation stays within the p95 ≤ 1 s target for the 207-ply game, and batch analysis causes no main-thread long task.
- The app is fully functional without a key.

**Phase 4 acceptance record** (built autonomously on 2026-12-26 on branch `phase-4`; **not merged into `main`**, which needs the owner's approval). Statuses are PASS, FAIL, BLOCKED or PENDING; nothing here is marked PASS unless it was run.

| # | Definition of Done | Status | Evidence |
|---|---|---|---|
| 1 | Labels, accuracy, ACPL and the Lichess cross-check unchanged from 1.1.0 | PASS | The 10 regression snapshots regenerated for 1.2.0, 1.3.0 and 1.4.0, differ only in `motifs`, `methodologyVersion` and `configHash` (checked with a diff script; the 1.3.0 change removes three `allowed_mate` tags and swaps one `missed_capture`; the 1.4.0 change alters no tag in these 10 games); `lichess-crosscheck.test.ts` (50 games) passes unchanged; `review.test.ts` proves `motifs` cannot change anything else in a review. |
| 2 | Detectors: positive, negative and mirror positions, and no output when inputs are missing | PASS | `tests/unit/core/motifs`: 119 tests, including the cost boundaries (4.99/5 and 9.99/10) and the obvious false positives. Mutation testing of the detectors (23 mutants): all killed but two **by design** (redundant guards behind the index-level cost gate and the engine confirmation). |
| 3 | Methodology documented; config, version and changelog match the code | PASS | Methodology **1.4.0** (changelog entries of 2026-12-27 for 1.3.0 and 1.4.0). `config.test.ts` (version, the motif constants incl. `allowedMateMaxMoves`, now 1, quoted from the document, the hash includes them). Pre-existing tests changed in the 1.3.0 round, each because the owner changed the rule: `config.test.ts` (version 1.3.0 and the new constant), `context.test.ts` (opening_deviation boundary 5% → 10%: `whiteLeaves` winLoss 8 → 12, and the 4.99/5 boundary test → 9.99/10), `patternsService.test.ts` (the hidden list was empty, now `late_castling` and `allowed_mate`); in the 1.4.0 round the only edits to existing tests are `config.test.ts` (version and constant) and `patternsService.test.ts` (the hidden list); the `precision.test.ts` allowed_mate tests were rewritten first for the new rule (that file is new in this phase). Nothing else was edited or deleted. |
| 4 | Evidence gates at their exact boundaries | PASS | `tests/unit/core/stats/stats.test.ts`: 9/10 games, 2/3 games, 4/5 occurrences, 24/25 games, the Wilson bound at 25, 30, 50 and 100 games (k = 7/8, 7/8, 11/12 and 20/21). |
| 5 | No pattern shown below its gate; ranking by Win% lost; every claim's evidence opens the right move | PASS | `stats.test.ts` (below-gate, ranking, ties, evidence order), `patternsPage.test.tsx` (the page: at most 5 example links, each `/review/<id>?move=<ply>&preset=…`), `patterns.spec.ts` (the link opens the game at that move and the move panel shows the tag). |
| 6 | Batch analysis: cache reuse, pause and resume, queueing, no repeated engine work | PASS | `batchRunner.test.ts` (10 tests), `patterns.spec.ts` "batch analysis" with the real engine: pause, resume, and a second run reports "2 already done, 0 analysed". |
| 7 | Practice built by code: own positions with reveal, themed links, opening repair | PASS | `stats.test.ts` (practice), `patternsPage.test.tsx`. The Lichess theme links all returned HTTP 200 on 2026-12-26; they are plain links and the app calls nothing at Lichess. |
| 8 | Plain language, phone width, dark mode, accessibility | PASS | `patterns.spec.ts`: axe in light and dark (no serious or critical violations), 375 px with a wide font (CI's Linux fonts), keyboard-reachable controls. `patternsPage.test.tsx` checks the motif wording has no "SEE", "PV" or "ply". |
| 9 | Derivation within the p95 ≤ 1 s target (207-ply game) | PASS | Node, 2026-12-26: median 528 ms, **p95 598 ms** (506 ms before motifs). BENCHMARKS §6.6. |
| 10 | Batch and the Patterns page cause no main-thread long task | PASS | `chromium-perf` (alone): 3 of 3, including "reading the patterns and running a batch cause no main-thread long task". |
| 11 | Fully functional without a key | PASS | Phase 4 has no LLM, key or network call other than the Chess.com API. |
| 12 | Validation on the owner's latest 50 games produced (kept local) | PASS | `npm run validate:patterns` → `local/validation/patterns-report.md` (gitignored; the username, games and report are not committed). 50 games at Quick; ten patterns reach the page (hanging pieces Established; the other nine Emerging); every one of the 11 detectors tagged something (the 1.2.0 run). Re-run for 1.3.0 on the same 50 games (games played since are not counted, so the comparison is like for like). |
| 13 | **The owner judged 10 tags per detector; a detector below 8 of 10 is hidden** | **PASS (owner approved 2026-12-27; weak independence for `allowed_mate`, see below)** | The owner marked the first sample on 2026-12-27 (marks kept local). **Pass (8 or more of 10):** hanging_piece 10/10, fork 10/10, missed_fork 10/10, bad_capture 9/9, ignored_threat 9/10, missed_mate 9/10, time_trouble 9/10. **Fail:** allowed_mate 5/10, missed_capture 6/10, opening_deviation 7/10, late_castling 3/6. Decisions, all in methodology **1.3.0**: (1) `late_castling` is **hidden** (3 of 6; half the losses had nothing to do with the king); (2) `allowed_mate` is tagged only if the mate is in 3 moves or fewer, or the move lost at least 10 Win%; (3) `missed_capture` is not tagged when the move played was itself a capture, and says "wins material" instead of "free capture" when the engine's line needs a recapture; (4) `opening_deviation` needs 10 Win% (was 5). (5) **Bug found by the owner** (time_trouble tagged the engine's best move in one game): every detector now needs the move's label (Inaccuracy or worse, or Mistake or worse where the rule says so) and never tags the engine's top move, so a large Win% drop between two separate searches cannot create a tag. Each fix has a failing-first test: `tests/unit/core/motifs/precision.test.ts` (49 tests). **Hidden now** (`HIDDEN_MOTIFS`, `src/core/motifs/hidden.ts`, applied on the Patterns page, the move panel and the coach's facts; display-only, tags still computed): `late_castling` for good, and `allowed_mate`, `missed_capture`, `opening_deviation` **until the owner approves a fresh sample of 10 tags each** under the new rules (kept local, `local/validation/patterns-report.md`, section 3). **Re-sample under 1.3.0 (owner's marks, 2026-12-27, kept local):** `missed_capture` 10/10 and `opening_deviation` 10/10 PASS, so both are **shown again** (removed from `HIDDEN_MOTIFS`). `allowed_mate` 6/10 FAIL: the 4 wrong tags were already-lost positions where a mate in 2 or 3 changed only 2 to 3 Win%. **Methodology 1.4.0** (owner's rule): `allowed_mate` is tagged only if the move lost at least 10 Win%, or walks into a **mate in 1** (`allowedMateMaxMoves` 3 → 1); the "mate in 3 or fewer" condition is dropped. Applied to the 20 examples judged so far, the rule keeps every Right and drops every Wrong (the owner's check; the new tests cover the boundaries: mate in 1, 2 and 3 at 9.99 and 10 Win%). **Hidden now:** `late_castling` (3/6) only. **`allowed_mate` approved and shown (owner, 2026-12-27):** the owner asked Claude to mark the list and then approved it: 12 of 12 Right (11 were the owner's earlier marks, 1 new tag, G19 22. Rxb1, marked Right by Claude as a mate in 1 allowed, the same kind as two the owner marked Right). **Limit of that evidence:** the Quick analysis of the owner's 50 games has only 12 `allowed_mate` tags under the new rule, and 11 of them were already judged Right in the two earlier samples, so a "fresh" sample of 10 holds just 1 tag the owner has not seen (the report lists all 12, earlier verdicts shown). A truly independent check needs more games, so the next batch of the owner's games is the real test of this rule. `HIDDEN_MOTIFS` is now `late_castling` only. |
| 14 | Quick compared with Standard on the same games | PASS (finding) | On 10 games analysed at both: 55 of 72 distinct tags are found by both, 5 only by Quick and 12 only by Standard; Standard finds mates Quick misses (allowed_mate 4 Standard-only vs 0 Quick-only, missed_mate 2 vs 0), as expected from the depth difference; hanging_piece differs by 2 either way. The batch default stays Quick (decision Q2), and the page does not claim more than its data. |
| 15 | All earlier tests pass; coverage thresholds met | PASS | `npm run check` (1.3.0 round): 1232 tests; coverage 96.75% statements, 90.55% branches; `test:engine` 25 passed, 14 skipped by design; Chromium E2E 74 passed, 4 skipped; `chromium-perf` alone 3 of 3; production build OK. 1.4.0 round: `npm run check` 1233 tests, coverage 96.80% statements, 90.70% branches; `test:engine` 25 passed, 14 skipped by design; production build OK; `chromium-perf` alone 3 of 3; Chromium E2E 74 passed, 4 skipped with 3 workers. With the default 6 workers on the owner's PC the keyboard test of `15-rapid.pgn` timed out at its 30 s limit in three full runs (it takes about 16 s alone and passes alone and with 3 workers; it does not touch motifs): a load-dependent timing limit, noted here, not changed. `test:engine` and Chromium E2E pass (see CI below). |
| 16 | CI green in all jobs on the Phase 4 branch | PASS | All four jobs (check, Chromium and Firefox on Ubuntu, Firefox on Windows) green on `00f0ef6`. The 1.3.0 round (`1e92aa0`) is green too (CI run on the branch, all jobs; the merged `phase-5` run `7871df3` is green). Two failures on the way, both mine and fixed: the header overflowed at 375 px with Linux fonts (`9f6d685`), and the Patterns accessibility test measured contrast while a colour transition was half-way (seen once on Ubuntu Chromium and once on Ubuntu Firefox; the other runs of the same code passed). The CI now also writes failures as annotations (`81e51c6`) so they can be read without signing in. |

**Known gaps and limits of Phase 4**
- **Precision of `allowed_mate` under 1.4.0 is only weakly tested** (item 13: 12 tags in the owner's 50 games, 11 of which the rule was tuned on; shown after the owner's approval) and **recall is not measured at all**: the detectors were tested on constructed positions and on 60 real games (the 10 regression games and the owner's 50), and only the owner can say which tags are wrong and which mistakes were not tagged.
- On the 10 regression games six of the eleven detectors produce nothing (only on the owner's 50 games do all 11 produce tags), so their behaviour on other players' games is untested.
- Quick analysis finds fewer mates than Standard (item 14); `allowed_mate` and `missed_mate` are the detectors most sensitive to the preset.
- The Patterns page reads at most the games saved in this browser; a game imported but never analysed is counted as "not analysed", never guessed.

### Phase 5 — AI coach (Gemini) → **M3**

**Build**
- The key-moment selector, the `CoachFacts` builder with its **move catalogue** (it consumes the Phase 4 motif tags), the `CoachText` token renderer (move chips, square highlights), and **template explanations** (no key needed).
- The `LLMProvider` interface, contract tests and error taxonomy, plus the **Gemini adapter only**.
- The validator (catalogue ids, token parsing, untokenised-notation detection, no evaluation numbers), retry-then-fallback, caching, the usage ledger, and settings for the Gemini key, model and level.
- Game summary and per-move explanations at three levels. A "What is sent" preview.
- **Narration of the Phase 4 patterns** (`PatternNarrative`) and **phrasing of the code-built training plan**: the LLM receives only patterns at Emerging or Established and candidate drills the code has already chosen, and cannot add any (coach design §11 and §12).

**Tests:**
- the catalogue builder;
- the validator's reject and accept suites, including the documented-limitation tests;
- the Gemini adapter (MSW);
- the privacy snapshot;
- the golden-set live evaluation (manual).

**Exit criteria:**
- First-try validator pass rate ≥ 95% on the golden set with the chosen Gemini model.
- Every AI move reference shown in the UI comes from the catalogue (enforced by the validator, and covered by tests).
- Every pattern or drill the narrative mentions is in the supplied list (enforced by the validator).
- The by-hand **incorrect-claim rate** has been measured and recorded as the baseline for prompt work.
- The app is fully functional without a key.

**Phase 5 acceptance record** (built autonomously on 2026-12-26 on branch `phase-5`, which contains `phase-4`; **not merged into `main`**).

| # | Definition of Done | Status | Evidence |
|---|---|---|---|
| 1 | The app is fully functional without a key | PASS | `coach.spec.ts` "without a key": built-in explanation, summary and patterns reading, no request to Google (a network listener asserts it); the settings say "No key is set. The app works fully without one." |
| 2 | Every AI move reference comes from the catalogue | PASS | The validator rejects any `[[m:ID]]` not in the supplied catalogue and any move notation written as plain text; 73 validator tests plus the 10-game run (every graded move: facts, catalogue replayed legally, template passes the validator); the UI renders only catalogue ids as chips (an unknown id is shown as "…"). |
| 3 | Every pattern or drill the narrative or plan mentions is in the supplied list | PASS | `validatePatternNarrative` / `validateTrainingPlan`; `coachService.test.ts` and `coachPatterns.test.tsx` (an invented drill id is rejected and the built-in plan stays). Only Emerging or Established patterns and code-built drills are ever supplied. |
| 4 | Retry-then-fallback, cache, usage ledger | PASS | `coachService.test.ts` (18 tests): cache hit makes no call; a cached text the validator would now reject is not served; one corrective retry carrying the validator's errors; two failures give the template with the reason; auth, rate-limit, network, timeout and bad-request errors give the template; cancellation; storage failure never blocks; at most 2 requests at once; tokens recorded per call. |
| 5 | Gemini adapter: request shape, key only in a header, retries, timeouts, error mapping | PASS (against a fake) | `llm.test.ts` (23 tests, fake `fetch`). **Not run against the live API**: no key was available. |
| 6 | Privacy: no names, usernames, headers or comments sent; key never in a prompt, URL, log, export or the preferences; "What is sent" shown before the first call | PASS | `coach.test.ts` privacy snapshot; `coachUi.test.tsx` and `coach.spec.ts` assert the preview shows the exact facts and contains neither the username nor the key, that nothing is sent before the player confirms, and that the key header and body are clean. The key is kept in memory by default; "remember" uses `localStorage` under its own name. |
| 7 | CSP lets the request out and nothing else | PASS | `connect-src` now also has `generativelanguage.googleapis.com`; `coach.spec.ts` runs on the production build under that CSP. |
| 8 | Plain language, phone width, dark mode, accessibility | PASS | `coach.spec.ts`: axe on the review with the coach and on the settings in light and dark (colour transitions turned off while measuring), 375 px with a wide font on the review and the settings. |
| 9 | Earlier tests, coverage, performance gates, CI | PASS | `npm run check`: 1230 tests, coverage 96.85% statements / 91.17% branches (core/coach 92.11%); `test:engine` pass; full Chromium E2E 80 passed, 4 skipped; `chromium-perf` alone 3 of 3; production build. CI: all four jobs green on `8e9b00e`. |
| 10 | **First-try validator pass rate ≥ 95% on the golden set with the chosen Gemini model** | **PENDING** | `npm run golden:coach` needs the owner's key (`local/gemini-key.txt`, gitignored). The harness is built and was dry-run with the built-in text standing in for the AI (35 of 35, which proves only that the harness and the validator agree). **No real AI answer has been produced or measured.** |
| 11 | **By-hand incorrect-claim rate measured as the baseline** | **PENDING** | The golden run writes every answer to `local/validation/coach-golden.md` with ☐ correct / ☐ incorrect claim boxes. Only the owner can mark them. |
| 12 | Phase 3 item 7 (owner's review of the phase-boundary fixtures) and Phase 4 item 13 (precision review) | PENDING | Unchanged. |

**Known gaps and risks of Phase 5**
- **The live Gemini API was not exercised.** Google's documentation now makes the Interactions API the default; the adapter uses `generateContent` (still documented) with a fallback to older field names, and the model id is editable (default `gemini-helium`). If the first real call fails, the app falls back to the built-in text and says why; the fix would be confined to `src/infra/llm/gemini.ts` and the settings.
- The validator cannot judge whether a sentence is *true*: it checks ids, notation, numbers, roles and motifs, not chess reasoning (design §7.3). That is why the UI labels AI text as AI-worded and says it can still be wrong, and why the incorrect-claim rate is measured by hand.
- Token prices are not known to the app; the usage estimate appears only after the player types prices.
- Claude and OpenAI adapters (Phase 5b) are not built; the interface and the error taxonomy are provider-independent.

### Phase 5b — Additional providers (deferred)
- Claude and OpenAI adapters on the same `LLMProvider` contract tests, a provider picker in settings, and golden-set runs per provider.
- **Start condition:** the Phase 5 exit criteria have held over at least 20 real reviewed games, with no prompt or schema changes needed in the last 10.

### Phase 6 — Mistake library, retry drills, backup, dashboard → **M4**

**Build**
- A game library (list, filter, delete) that reopens reviews instantly.
- Mistakes captured automatically. "Retry this mistake" with engine verification of alternative good answers, scheduled with spaced repetition (coach design §12).
- A variation explorer with live evaluation from the interactive worker (F2.5).
- Full JSON backup export/import (secrets excluded). PGN export with `[%eval]` and labels (F1.8).
- A dashboard (Recharts), built on the games analysed in Phase 4:
  - accuracy over time and by time class;
  - an openings table;
  - phase accuracy;
  - blunder rate;
  - time-trouble mistakes.
- The remaining motifs (back rank, pin/skewer, promotion, and the pawn-shield part of king safety), only if Phase 4 data shows they are needed.
- (The `navigator.storage.persist()` request moved to Phase 2, decision D7.)

**Exit criteria:**
- After reviewing 5 games, the owner can drill their own mistakes, and a wrong answer comes back sooner than a right one.
- A backup restores into a fresh browser profile.
- The dashboard shows only what the stored analyses support, and says how many games it is based on.

## 4. Complexity assessment

Sizes assume one experienced TypeScript developer working full days. With AI-assisted development, the coding parts go faster. The slow parts are **fixture curation, validation, and tuning on real games**, and those don't compress much.

| Phase | Size | Estimate | What makes it hard |
|---|---|---|---|
| 1 Foundation + import | M | 3–5 days | PGN edge cases; responsive three-column layout; the acceptance suite |
| 2 Engine | M–L | 4–6 days | Worker lifecycle, cancellation races, determinism, benchmarking |
| 3 Review | L | 5–8 days | Perspective correctness; exact Lichess compatibility; Great/Brilliant rules and their fixtures |
| 4 Mistake patterns and practice | L–XL | 8–12 days | Motif detectors (SEE, forks, static threat detection) and their fixtures; batch analysis; statistics gating; the owner's precision review on real games |
| 5 AI coach (Gemini) | L | 5–7 days | The catalogue and validator; prompt iteration; pattern narration |
| 5b Claude + OpenAI | S | 1–2 days | Vendor structured-output differences |
| 6 Library, retry, backup, dashboard | L | 7–10 days | Retry verification with the engine; spaced repetition; the variation explorer; backup/migrations; the dashboard |
| **Total** | | **≈ 33–50 days** | |

M1 (a usable free reviewer) is about 12–19 days in, and M2 (patterns and practice) about 20–31 days in. The Phase 4 to 6 figures are the author's estimates made on 2026-12-26 and have not been measured.

## 5. Risk register

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | **Perspective or sign bugs** silently mislabel moves | Medium | Critical | Single normalisation point; mirror property tests; Lichess compatibility tests; engine sign tests |
| R2 | **The LLM makes plausible but false claims** about valid catalogue moves (e.g. "Ng5 attacks your queen" when it doesn't). Syntactic validation can't detect this (AI_COACH_DESIGN §7.3). | High | High | Motif evidence in the facts; prompt restricts reasoning to the supplied facts; low temperature; clickable move chips; AI text labelled as an interpretation; template fallback; a by-hand incorrect-claim rate tracked per prompt version |
| R3 | **Brilliant/Great feel wrong** compared with what users expect | High | Medium | Experimental flags; conservative rules; omit when unsure; tune with the owner's feedback |
| R4 | Engine too slow or memory-heavy on weaker machines, especially with the full net | Medium | Medium | Lite build by default; configurable worker count; node budgets from benchmarks |
| R5 | **Motif detection scope creep** (pins, skewers, positional themes) | High | Medium | A fixed Phase 4 motif list (coach design §4); add more only when data shows a need |
| R6 | Users compare our accuracy with Chess.com's and lose trust | High | Low–Medium | The compatibility statement in the About panel; optional side-by-side "Reported by Chess.com"; formulas are never tuned towards Chess.com |
| R7 | Chess.com API changes, rate limits or blocking | Low | Medium | Serial queue + caching; PGN fallback always available |
| R8 | Browser data eviction loses history | Low | High | `storage.persist()`; JSON backup; reminder after N games without a backup |
| R9 | LLM vendor API churn (model IDs, structured-output formats, CORS policy) | Medium | Low | Thin adapter; model IDs in config; the template fallback means nothing breaks hard |
| R10 | **GPL-3.0 obligations** if the app is shared | Low (personal use) | High (if distributed) | Decide the project licence before any distribution (U1) |
| R11 | The patterns (Phase 4) never feel useful because too few games are analysed | Medium | Medium | Batch "analyse my last 50" at the Quick preset; clear progress toward the thresholds |
| R12 | Toolchain drift: the TypeScript 7 / typescript-eslint gap, and Node 24 entering its final maintenance year in 2027 | Medium | Low | Exact lockfile; pinned TS 6.0; Node 26 re-evaluation after M2 (architecture D0) |
| R13 | Lichess changes its accuracy code later | Low | Low | Our compatibility claim is tied to the source revision read on 2026-11-03. The constants are frozen in `LICHESS_ACCURACY_V1`. |
| R14 | **Playwright's Firefox won't start on the owner's machine.** Windows build 26300 reports a side-by-side error: the `mozglue` assembly can't be bound, even after a clean reinstall. Chromium works. | Certain (on this machine) | Medium | Phase 1 E2E is verified in Chromium only, and Firefox is recorded as BLOCKED — ENVIRONMENT. Decided (U13): run the Firefox project on another machine or in CI (follow-up F1). WebKit is not a substitute. Retry locally after Windows or Playwright updates. Phase 2: `.github/workflows/ci.yml` runs Firefox on Ubuntu and Windows in GitHub Actions. On the first run Firefox/Windows passed, and Firefox/Ubuntu found an import-then-reload bug, since fixed. **Mitigated 2026-11-11:** Firefox passes in CI on both systems (F1 closed). The local launch failure itself remains. |
| R15 | **Memory on low-RAM devices**: each engine uses about 145–173 MB (BENCHMARKS §2.5), so the default 4 engines take about 0.6 GB | Medium | Medium | The engine count is user-configurable (1–4). Possible later improvement: cap "auto" by `navigator.deviceMemory` (Chromium only). |
| R16 | **Detector precision.** SEE is static and Quick searches are shallow, so a detector can tag a move that was not really that mistake (a search horizon problem, as in the 1.1.0 mate-rule finding) | Medium | High (a wrong claim about the owner's play) | The cost rule; the engine's own line must confirm each tag; no tag without its inputs; the owner judges 10 tags per detector on their own games, and a detector below 8 of 10 is hidden until fixed |
| R17 | **Batch analysis load**: 50 to 200 games keep 1 to 4 engines busy for minutes (heat, memory) and fill browser storage (roughly 100 to 250 KB per stored analysis or review) | Medium | Medium | Quick by default; the engine count is user-configurable; batch jobs run at the pool's lowest priority so a game the owner opens is served first; sequential games; pausable |
| R18 | **Small-sample statistics** read as facts | High | Medium | The evidence gates (coach design §11) with the clarifications of 2026-12-26; nothing shown below them; ranking by Win% lost; filters re-run the gates on the filtered games |
| R19 | **Double counting** a move's lost Win% across overlapping patterns | Medium | Medium | One tactical tag per move; context tags are shown as overlapping; the uncovered share of lost Win% is shown |

## 6. Unresolved decisions

| ID | Decision | Options | Recommendation | Needed by |
|---|---|---|---|---|
| U1 | Project licence | Private / GPL-3.0 | GPL-3.0 if it is ever shared; stays private otherwise | Before any distribution |
| U2 | Blunder threshold | 20 Win% (our default) / 15 (Lichess) | **Decided 2026-12-04: stays at 20** (Phase 3 Stage 3, S2) | Resolved |
| U3 | Rating-aware Win% curve | No / later | Later (needs calibration data; it would be a separate, clearly non-Lichess mode) | Post-M4 |
| U4 | ~~Engine build for the Deep preset~~ **Decided 2026-11-11: lite only.** The full build is not added (BENCHMARKS §3). Revisit only if Phase 3 classification shows instability that a stronger network would fix. | — | — | Resolved |
| U5 | API key storage | Memory only / remember in IndexedDB / local proxy | Memory by default + opt-in remember | Phase 5 |
| U6 | Show Chess.com-reported accuracy next to ours | Yes / No | Yes, opt-in, clearly labelled | Phase 3 |
| U7 | Default Gemini model | Current Flash-tier / Pro-tier | Flash-tier (free tier), after checking current limits and IDs | Phase 5 |
| U8 | Send player names to the LLM | Off / On | Off by default | Phase 5 |
| U9 | Package manager | npm / pnpm | npm (installed with Node) | Phase 1 |
| U10 | Desktop wrapper | None / Tauri | None for now; revisit if key security matters | Post-M3 |
| U11 | Chess.com username(s) to configure as "me" | — | **Provided by the owner on 2026-11-13** and used for F2 (not recorded here because the repository is public). The owner sets it as "me" in the app's preferences. | Phase 1 follow-up |
| U12 | Move to Node 26 LTS | Now / after M2 | After M2, or Q2 2027 | Post-M2 |
| U13 | ~~Second E2E browser, given R14~~ **Decided 2026-11-03:** run Firefox on another machine or in CI (F1). WebKit is not a replacement. | — | — | Resolved |

## 7. Immediate next step

Phases 1 to 3 are accepted and merged into `main`. Phase 1: F1 (Firefox E2E) closed on 2026-11-11 and F2 (the owner's own games) on 2026-11-13. Phase 2: 16 of 16 items PASS, merged on 2026-11-11. Phase 3: 26 of 27 items PASS, merged on 2026-12-07 (`25abc91`), with **item 7 (the owner's review of the five phase-boundary fixtures, O2) still PENDING**. Polish round 3.1 was merged on 2026-12-26 as `1afcaaf`.

On 2026-12-26 the owner changed the plan (§1.1). **Now: Phase 4, mistake patterns and practice (no AI), on branch `phase-4`.** Stage 2 (these spec updates) is followed by Stage 3, the detectors in `core/motifs` wired into review derivation (methodology 1.2.0, labels unchanged), which ends at a checkpoint for the owner. Batch analysis, statistics and the UI follow (Stages 4 and 5), then the validation on the owner's last 50 games, with the owner's precision review of the detectors (Stage 6). Merging `phase-4` into `main` needs the owner's approval.
