# Benchmarks

| | |
|---|---|
| Status | Phase 2, Stage 4 — first measurement |
| Measured | 2026-11-10 (UTC) |
| Raw data | [`benchmarks/2026-11-10-browser.json`](benchmarks/2026-11-10-browser.json), [`benchmarks/2026-11-10-builds.json`](benchmarks/2026-11-10-builds.json) |
| Re-run | `npm run bench` (browser, ≈ 5 min) and `npm run bench:builds` (Node, lite vs full, ≈ 5 min) |

These are the **only** source for engine timings in the docs or the UI (testing strategy §5). The numbers are from one machine and must not be presented to users as promises.

## 1. Machine and method

| | |
|---|---|
| CPU | 11th Gen Intel Core i5-11400H @ 2.70 GHz, 6 cores / 12 threads (`hardwareConcurrency` 12 → default pool `clamp(12 − 1, 1, 4)` = **4**) |
| RAM | 15.8 GB |
| OS | Windows 11 Home, build 10.0.26300 |
| Browser | Chromium 156.0.8078.4 (Playwright, headless), production build (`vite build` + `vite preview`, with the production CSP) |
| Engine | npm `stockfish` 19.0.1, lite single-threaded WASM (`nn-61e7af4bb97d.nnue`) |
| Node (build comparison) | v24.22.1, engine as a child process |

- **Browser benchmark** (`tests/benchmark/benchmark.spec.ts`).
  - Each run uses a **fresh browser context**: an empty IndexedDB, so nothing is reused. It imports the game through the UI, picks the preset and engine count in the debug view, and presses **Analyse game**.
  - Per-position times (`timeMs`: from the search's `readyok` to `bestmove`) and nodes are read from the stored `RawAnalysis`.
  - Wall time runs from the click to "Completed".
  - Long tasks over 50 ms are recorded by a `PerformanceObserver` on the page. The E2E test proves the observer works with a deliberate 120 ms task.
- **Fixture games:** `02-blitz` (77 positions, master blitz), `21-daily` (87, amateur daily), `23-daily` (21), `07-bullet` (39).

## 2. Results (Chromium)

### 2.1 Engine start
| | `uci` → `uciok` | → `readyok` |
|---|---|---|
| Cold (fresh context) | 116 ms | 119 ms |
| Warm (5 runs) | 104–107 ms | 105–110 ms |

### 2.2 Cost per position, one engine (no contention)
| Preset (nodes, depth cap, MultiPV) | Game | Positions | p50 | p95 | Max | Depth p50 (min) | Nodes/s p50 |
|---|---|---|---|---|---|---|---|
| Quick (150 000, 18, 1) | 02-blitz | 77 | 236 ms | 368 ms | 466 ms | 17 (13) | 574 728 |
| Quick | 21-daily (amateur) | 87 | 225 ms | 279 ms | 362 ms | 16 (12) | 581 465 |
| Standard (600 000, 22, 2) | 02-blitz | 77 | 1 051 ms | 1 191 ms | 1 253 ms | 18 (15) | 564 461 |
| Deep (2 500 000, 30, 2) | 23-daily | 21 | 4 343 ms | 4 681 ms | 4 765 ms | 22 (19) | 563 192 |

The node budget ends almost every search. The depth cap applies only in simple positions, such as forced mates.

### 2.3 Whole game by engine count (02-blitz, 77 positions)
| Preset | 1 engine | 2 engines | 3 engines | 4 engines | Speed-up at 4 |
|---|---|---|---|---|---|
| Quick | 20.6 s | 9.3 s | 6.7 s | 5.9 s | 3.5× |
| Standard | 79.1 s | — | — | 19.6 s | 4.0× |

At the default pool (4), a Deep game of about 80 positions is estimated at 80 × 4.34 s / 4 ≈ **87 s**. That figure is derived from §2.2, not measured as a whole game.

### 2.4 Main-thread responsiveness
**0 long tasks over 50 ms in every run**, including 1–4 engines, all three presets, and the throttled run in §2.6. This meets the roadmap's Phase 2 exit criterion. The E2E test `analysis.spec.ts` asserts it on every run, with a control task proving the observer works.

### 2.5 Memory
| Engines | Renderer private bytes before → peak | Per engine (approx.) |
|---|---|---|
| 1 | 50.2 → 223.5 MB | ≈ 173 MB |
| 4 | 50.8 → 631.9 MB | ≈ 145 MB |

**Method:**
- The private bytes of all Chromium renderer processes are summed (`SystemInfo.getProcessInfo` + Windows `Get-Process`); dedicated workers run inside the renderer.
- The peak during the run minus the value before Start, divided by the engine count.

**Caveats:** this is approximate, because it includes the app's own allocations during the run. Per-worker heap APIs (`measureUserAgentSpecificMemory`) require cross-origin isolation, which this app deliberately avoids (D7).

### 2.6 Simulated slower hardware
- **Setup:** CDP `Emulation.setCPUThrottlingRate` at 4×, Quick, one engine, 07-bullet. Result: per-position p50 **234 ms**, against 222 ms unthrottled.
- **What it shows:** CDP throttling slows the page's main thread, **not dedicated workers**. So this run measures a slow UI thread (still 0 long tasks), **not** a slower engine.
- **Engine speed on weaker machines** isn't simulated here. Engine time per position scales with nodes ÷ nodes-per-second, so a machine with half the speed takes twice the per-position times in §2.2. Running fewer engines is the other lever, and the setting is user-configurable.

### 2.7 IndexedDB
Standard analysis record for a 77-position game: 41 963 bytes of JSON.

| | p50 | p95 |
|---|---|---|
| Read (`get`) | 0.50 ms | 0.60 ms |
| Write (`put`) | 1.00 ms | 1.20 ms |

Saving at most once per 250 ms (decision D12) costs well under 1% of the main thread.

## 3. Lite vs full build (decision U4)

Node child processes, same 33 positions (every 8th position of 02-blitz and 21-daily, plus the 12 engine fixture positions), at the Deep preset (2 500 000 nodes, depth 30, MultiPV 2).

| | Lite single (`stockfish-19-lite-single`) | Full single (`stockfish-19-single`) |
|---|---|---|
| Download | 1.8 MB | 99.2 MB |
| Start to `readyok` | 158 ms | 526 ms |
| Process private memory (idle / peak) | 154 / 156 MB | 438 / 440 MB |
| Nodes/s p50 | 569 686 | 318 455 (1.8× slower) |
| Time per position p50 / p95 | 4.37 s / 4.86 s | 7.64 s / 9.68 s |
| Same best move as the other build | 24 of 33 (73%) | |
| Top-line difference where both are centipawns (23 positions) | p50 19 cp, p95 103 cp, max 165 cp | |

## 4. Conclusions and decisions

| Item | Decision | Evidence |
|---|---|---|
| **Preset node budgets** | **Kept as in spec D8** (Quick 150k/18/1, Standard 600k/22/2, Deep 2.5M/30/2). | Targets set here for a typical 80-position game at the default pool: Quick ≤ 10 s, Standard ≤ 30 s, Deep ≤ 2 min. Measured: 5.9 s, 19.6 s, ≈ 87 s. Even with one engine (a proxy for a small machine), Quick takes 21 s and Standard 79 s. Search depth (p50 17 / 18 / 22) rises usefully between presets. A change would also change the settings hash (new analyses), so there's no reason to change values that meet the targets. |
| **Default pool size** | **Kept: `clamp(hardwareConcurrency − 1, 1, 4)`** (4 here). User-configurable (1–4) in the debug view. | Speed-up of 3.5× (Quick) and 4.0× (Standard) at 4 engines, with diminishing returns from 3 to 4 at Quick. About 145–173 MB per engine. |
| **Search time cap** | **Changed: `10 s + nodes / 50 000`** (was `15 s + nodes / 20 000`): Quick 13 s, Standard 22 s, Deep 60 s. | It assumes at least 50k nodes/s, about 11× below the measured median. That is 13–28× the slowest measured search per preset (asserted in `timeouts.test.ts`), so a hung engine is detected within a minute instead of 2.4 min at Deep. |
| **Other watchdogs** | Kept: init 10 s (measured 0.12 s), inactivity 30 s, stop 2 s (measured 20–53 ms). | §2.1; Stage 1 spike |
| **U4: full build for Deep** | **Decided 2026-11-11 (owner): don't add it. Lite only.** | The full build costs a 99 MB download, about 2.8× the memory per engine (the pool would need to shrink to 1–2), and 1.8× fewer nodes per second. Its evaluations differ (same best move in 73% of positions, median 19 cp apart), so mixing builds would make results incomparable. That is why the engine identity is part of the key. Lite at Deep already reaches depth 22 (p50) in about 4.3 s per position. Revisit if Phase 3 classification shows instability that a stronger network would fix. |

## 5. Limitations and follow-ups
- One machine (a 6-core laptop). Slower or lower-memory machines weren't measured: §2.6 explains why CPU throttling can't stand in for them.
- **Memory on low-RAM devices:** 4 engines ≈ 0.6 GB. A future improvement could cap the "auto" engine count by `navigator.deviceMemory` (Chromium only). This is not in Phase 2 scope; it's recorded as a risk in the roadmap.
- Firefox was not benchmarked: Playwright's Firefox can't start on this machine (R14).
- Re-run `npm run bench` after any engine, preset or pool change, and update this file.

## 6. Review derivation and the review page (Phase 3, 2026-11-25)

Machine: 11th Gen Intel(R) Core(TM) i5-11400H @ 2.70GHz, 12 logical cores, Node v24.22.1, Chromium 156.0.8078.4. Target (owner decision O3, 2026-12-04): **95th percentile ≤ 1 s** for the 207-ply game (14-blitz); the single slowest run is not the target. Raw data: `docs/benchmarks/2026-11-25-review-node.json` and `2026-11-25-review-browser.json`.

### 6.1 Derivation in Node (`BENCH_REVIEW=<file> npm run bench:review`)
5 warm-up and 30 measured runs, milliseconds. The last four columns are medians of separate measurements of each part, so they don't add up to the total: "SAN" converts one line per position only, and "classify" uses Standard settings with a fixed legal-move count.

| Game | Plies | Median | p95 | Max | SAN | Classify | Accuracy | Phases |
|---|---|---|---|---|---|---|---|---|
| 23-daily | 20 | 36.5 | 39.4 | 40.1 | 28.8 | 1.3 | 0 | 0.1 |
| 07-bullet | 38 | 70.3 | 76 | 81.3 | 55.8 | 3.4 | 0.1 | 0.1 |
| 06-blitz | 68 | 118.2 | 128.2 | 140.9 | 91.2 | 4.6 | 0.1 | 0.2 |
| 02-blitz | 76 | 204.1 | 225 | 225.6 | 165.9 | 5.7 | 0.1 | 0.3 |
| 21-daily | 86 | 192.1 | 208.3 | 217.4 | 154.4 | 7.1 | 0.1 | 0.3 |
| 10-bullet | 133 | 304.4 | 320.6 | 325.5 | 239.9 | 12 | 0.2 | 0.3 |
| 19-rapid | 134 | 297 | 307 | 315.8 | 236.1 | 15.4 | 0.2 | 0.3 |
| 12-blitz | 139 | 348.2 | 360.4 | 366.4 | 269.4 | 18.7 | 0.2 | 0.4 |
| 16-rapid | 160 | 458 | 472.6 | 509.5 | 365.3 | 15.5 | 0.2 | 0.4 |
| 14-blitz | 207 | 497.8 | 550.3 | 958.5 | 366.5 | 27.5 | 0.3 | 0.5 |
| synthetic-300 | 300 | 814.7 | 832.8 | 852.3 | 591.7 | 101.2 | 0.4 | 0.8 |

Converting engine lines to SAN with chess.js dominates (73–81% of the total); classification is next, and accuracy and phases are negligible. `synthetic-300` is 300 seeded random legal moves with random scores, so it is not representative of a real game.

### 6.2 In the browser (`npm run bench -- review`)
10 runs per row, each in a fresh context, medians in milliseconds unless noted. "Other" is the Worker round trip minus derivation and index (Worker start and message copying; not measured separately). "Shown" is from the start of a page reload to the first frame after the final summary appears, so it includes loading the app. CPU throttling slows only the main thread (§2.6).

| Plies | CPU | Derived: total (median / p95) | Derive | Index | Other | Shown | Cached: total | Shown | Key press (median / p95 / max) | Long tasks per 40 key presses |
|---|---|---|---|---|---|---|---|---|---|---|
| 20 | 1× | 114.9 / 153.7 | 51 | 31.1 | 22.1 | 241.1 | 4.7 | 102.6 | 24 / 32 / 32 | 0–0 (max 0) |
| 20 | 4× | 141.5 / 171.8 | 50.6 | 31.8 | 25.5 | 847.5 | 18.4 | 605.2 | 64 / 96 / 112 | 5–9 (max 96) |
| 76 | 1× | 218.8 / 239 | 156.3 | 31.7 | 22.6 | 357.6 | 5.7 | 108 | 16 / 24 / 32 | 0–0 (max 0) |
| 76 | 4× | 261.9 / 273.5 | 159.4 | 32.1 | 28.5 | 1084.6 | 24.5 | 753.3 | 80 / 88 / 120 | 6–16 (max 87) |
| 207 | 1× | 466 / 506.4 | 393.3 | 32 | 23.3 | 651.2 | 9.2 | 136.7 | 24 / 32 / 40 | 0–0 (max 0) |
| 207 | 4× | 524.1 / 570.8 | 409.7 | 31.7 | 34 | 1605.9 | 43.7 | 1053.5 | 96 / 120 / 152 | 17–25 (max 103) |

- The key-press durations come from the Event Timing API, which rounds to 8 ms and reports only events of at least 16 ms.
- **Unthrottled: no long task in any run. At 4× throttle every run had long tasks**, so on a much slower machine stepping through a reviewed game would not meet the 50 ms target.

### 6.3 Reliability of the long-task gates
- Run alone (`chromium-perf`, one worker): **10 of 10 passed** (both gates, five times).
- **That was on a quiet machine.** Later the same day, with other programs running (41% CPU load when sampled), isolated runs failed too: 1 of 2 tests on the import change (53 ms), then, alternating, 2 of 6 on the previous commit (54 and 52 ms) and 0 of 12 on the import change. The margin below 50 ms is thin on this laptop.
- Run in parallel with the rest of the Chromium suite, as Phase 2 did: **2 of 3 full runs failed** (76 and 77 ms).

### 6.4 Not done as planned
- The Node benchmark is a gated test in the `engine` project rather than `vitest bench`, which can't report the split and the 95th percentile together.
- The app has no `performance.mark` calls; the timings the review store already keeps are read instead, so Worker start isn't separated from message copying, and Event Timing was measured in Chromium only.

### 6.5 Re-measured at methodology 1.1.0 (2026-12-04, Node, same machine)

Raw data: `docs/benchmarks/2026-12-04-review-node.json`. Target (O3): p95 ≤ 1 s for the 207-ply game.

| Game | Plies | Median | p95 | Max |
|---|---|---|---|---|
| 23-daily | 20 | 37.7 | 42.3 | 42.9 |
| 07-bullet | 38 | 73.9 | 86 | 86 |
| 06-blitz | 68 | 123.6 | 131.6 | 142.4 |
| 02-blitz | 76 | 214.1 | 230.6 | 235.9 |
| 21-daily | 86 | 208.1 | 227.4 | 231.7 |
| 10-bullet | 133 | 350.9 | 391.2 | 401.8 |
| 19-rapid | 134 | 323.2 | 352.4 | 360.8 |
| 12-blitz | 139 | 364.8 | 388.7 | 389.5 |
| 16-rapid | 160 | 470.1 | 489.7 | 498.7 |
| **14-blitz** | **207** | **496.3** | **506.2** | **518.2** |
| synthetic-300 | 300 | 848.1 | 870.6 | 876.4 |

**Within target.** A first run the same day, with other work on the machine, was noisier: 14-blitz 589.6 / 612.1 / 691.9 ms (still within target), 16-rapid 515.8 / 980.1 / 1196.5 ms. The second run, kept here, matches the 2026-11-25 numbers. The 1.1.0 rule change doesn't affect derivation cost.

### 6.6 With motif tags (Phase 4 Stage 3, 2026-12-26, Node, same machine and harness)

Raw data: `docs/benchmarks/2026-12-26-review-node-motifs.json`. Methodology 1.2.0 adds the motif detectors to `deriveReview`. Target (O3): p95 ≤ 1 s for the 207-ply game.

| Game | Plies | Median | p95 | Max |
|---|---|---|---|---|
| 23-daily | 20 | 34.9 | 38.1 | 38.8 |
| 07-bullet | 38 | 80.9 | 95.9 | 118.3 |
| 06-blitz | 68 | 157 | 194.2 | 208.8 |
| 02-blitz | 76 | 382.1 | 457.1 | 463.7 |
| 21-daily | 86 | 234.5 | 298.3 | 302.4 |
| 10-bullet | 133 | 549.7 | 631.6 | 651.6 |
| 19-rapid | 134 | 311 | 363.6 | 391.9 |
| 12-blitz | 139 | 366.3 | 427.2 | 437.4 |
| 16-rapid | 160 | 517.2 | 603.5 | 662.4 |
| **14-blitz** | **207** | **528.1** | **598.2** | **614.8** |
| synthetic-300 | 300 | 1436.2 | 1901.7 | 2164.9 |

**Within target:** the 207-ply game is 598 ms at p95 (506 ms before the detectors, §6.5), so they add about 90 ms. Single-run medians with the detectors on and off, on the same machine: 14-blitz 526 and 493 ms; the largest increase among the real games is 10-bullet, 592 and 314 ms.

- **Why it is cheap:** a detector runs only on moves that lost at least 5 Win% (about one move in five or fewer), looks at the cheap facts first (does the engine's line capture, give check?) and only then runs SEE, and only on the squares the line touches. The first version, which scanned every piece with SEE and replayed lines with a full mate test at every step, took 1.8 s for the 207-ply game, and the benchmark did not finish in 10 minutes.
- **`synthetic-300` is a stress test, not a game:** its scores are random, so nearly every move is a large loss and every detector runs on every move. It is not what the target measures.
