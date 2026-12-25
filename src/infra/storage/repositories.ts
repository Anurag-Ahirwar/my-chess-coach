import { mergeAnalyses, type RawAnalysis } from "@/core/engine/analysis";
import type { GameRecord, StoredGame } from "@/core/game/types";
import type { PastMonthCache } from "@/infra/chesscom";
import type { AppDatabase, ExplanationRecord, ReviewRecord, UsageRecord } from "./db";
import { StorageError, classifyStorageError, type StorageProblemKind } from "./errors";
import { ExplanationRecordSchema, HttpCacheEntrySchema, RawAnalysisSchema, ReviewRecordSchema, StoredGameSchema, UsageRecordSchema } from "./schemas";

export interface GameRepository {
  /** Saves a game by id: a re-import updates it (keeping createdAt), never duplicates it. */
  put(game: GameRecord, now: number): Promise<StoredGame>;
  get(id: string): Promise<StoredGame | undefined>;
  /** Most recently imported first. Records that fail validation are reported and skipped. */
  list(): Promise<StoredGame[]>;
}

export interface AnalysisRepository {
  get(id: string): Promise<RawAnalysis | undefined>;
  /** Merges with any stored version of the same analysis (never losing a result) and returns what was stored. */
  save(analysis: RawAnalysis, now: number): Promise<RawAnalysis>;
  listForGame(gameId: string): Promise<RawAnalysis[]>;
}

/**
 * Cached reviews (Phase 3, docs/DATA_MODELS.md §11). Reviews are derived data and never
 * authoritative (decision B6), so unlike games and analyses an unreadable stored review is
 * reported and then replaced on the next save. Saving a review never touches rawAnalyses.
 */
export interface ReviewRepository {
  get(rawAnalysisId: string, methodologyVersion: string): Promise<ReviewRecord | undefined>;
  put(record: ReviewRecord): Promise<void>;
  listForGame(gameId: string): Promise<ReviewRecord[]>;
}

/** The coach's cached texts (derived data: an unreadable one is reported and asked for again). */
export interface ExplanationRepository {
  get(id: string): Promise<ExplanationRecord | undefined>;
  put(record: ExplanationRecord): Promise<void>;
  listForGame(gameId: string): Promise<ExplanationRecord[]>;
}

/** The usage ledger: tokens per call, kept so the settings can show a running total. */
export interface UsageRepository {
  add(record: UsageRecord): Promise<void>;
  /** Records since the given time, oldest first. */
  since(at: number): Promise<UsageRecord[]>;
}

export interface Repositories {
  games: GameRepository;
  analyses: AnalysisRepository;
  pastMonths: PastMonthCache;
  reviews: ReviewRepository;
  explanations: ExplanationRepository;
  usage: UsageRepository;
}

/** Called for problems found while reading (e.g. an invalid record that is skipped). */
export type ProblemReporter = (kind: StorageProblemKind, detail: string) => void;

function toStored(game: GameRecord, existing: StoredGame | undefined, now: number): StoredGame {
  const { createdAt: _c, updatedAt: _u, schemaVersion: _s, ...record } = game as Partial<StoredGame> & GameRecord;
  return { ...record, schemaVersion: 1, createdAt: existing?.createdAt ?? now, updatedAt: now };
}

const newestFirst = (a: StoredGame, b: StoredGame) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt;

/** Runs a storage operation, converting any failure into a StorageError with a kind. */
async function guard<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof StorageError) throw error;
    throw new StorageError(classifyStorageError(error), error instanceof Error ? error.message : String(error));
  }
}

// ---------------------------------------------------------------- IndexedDB (Dexie)

export function dexieRepositories(db: AppDatabase, report: ProblemReporter): Repositories {
  const readGame = (row: unknown, key: string): StoredGame | undefined => {
    const parsed = StoredGameSchema.safeParse(row);
    if (parsed.success) return parsed.data;
    report("invalid_record", `games/${key}: ${parsed.error.issues[0]?.message ?? "invalid"}`);
    return undefined;
  };
  const readAnalysis = (row: unknown, key: string): RawAnalysis | undefined => {
    const parsed = RawAnalysisSchema.safeParse(row);
    if (parsed.success) return parsed.data;
    report("invalid_record", `rawAnalyses/${key}: ${parsed.error.issues[0]?.message ?? "invalid"}`);
    return undefined;
  };

  const games: GameRepository = {
    put: (game, now) =>
      guard(() =>
        db.transaction("rw", db.games, async () => {
          const row = await db.games.get(game.id);
          const existing = row === undefined ? undefined : readGame(row, game.id);
          if (row !== undefined && existing === undefined) {
            throw new StorageError("invalid_record", `The saved copy of game ${game.id} can't be read, so it was not overwritten.`);
          }
          const stored = toStored(game, existing, now);
          await db.games.put(stored);
          return stored;
        }),
      ),
    get: (id) => guard(async () => {
      const row = await db.games.get(id);
      return row === undefined ? undefined : readGame(row, id);
    }),
    list: () => guard(async () => {
      const rows = await db.games.toArray();
      return rows.flatMap((row) => readGame(row, String((row as { id?: unknown }).id)) ?? []).sort(newestFirst);
    }),
  };

  const analyses: AnalysisRepository = {
    get: (id) => guard(async () => {
      const row = await db.rawAnalyses.get(id);
      return row === undefined ? undefined : readAnalysis(row, id);
    }),
    save: (analysis, now) =>
      guard(() =>
        db.transaction("rw", db.rawAnalyses, async () => {
          const row = await db.rawAnalyses.get(analysis.id);
          let next = analysis;
          if (row !== undefined) {
            const stored = readAnalysis(row, analysis.id);
            if (!stored) {
              throw new StorageError("invalid_record", `The saved analysis ${analysis.id} can't be read, so it was not overwritten.`);
            }
            next = mergeAnalyses(stored, analysis, now);
          }
          await db.rawAnalyses.put(next);
          return next;
        }),
      ),
    listForGame: (gameId) => guard(async () => {
      const rows = await db.rawAnalyses.where("gameId").equals(gameId).toArray();
      return rows.flatMap((row) => readAnalysis(row, row.id) ?? []);
    }),
  };

  const readReview = (row: unknown, key: string): ReviewRecord | undefined => {
    const parsed = ReviewRecordSchema.safeParse(row);
    if (parsed.success) return parsed.data;
    report("invalid_record", `reviews/${key}: ${parsed.error.issues[0]?.message ?? "invalid"}`);
    return undefined;
  };

  const reviews: ReviewRepository = {
    get: (rawAnalysisId, methodologyVersion) =>
      guard(async () => {
        const row = await db.reviews.get([rawAnalysisId, methodologyVersion]);
        return row === undefined ? undefined : readReview(row, `${rawAnalysisId}@${methodologyVersion}`);
      }),
    put: (record) =>
      guard(async () => {
        const parsed = ReviewRecordSchema.safeParse(record);
        if (!parsed.success) throw new StorageError("invalid_record", `Refused to save an invalid review: ${parsed.error.issues[0]?.message ?? "invalid"}`);
        await db.reviews.put(record);
      }),
    listForGame: (gameId) =>
      guard(async () => {
        const rows = await db.reviews.where("gameId").equals(gameId).toArray();
        return rows.flatMap((row) => readReview(row, `${row.rawAnalysisId}@${row.methodologyVersion}`) ?? []);
      }),
  };

  const pastMonths: PastMonthCache = {
    get: async (url) => {
      const row = await db.httpCache.get(url);
      if (row === undefined) return undefined;
      const parsed = HttpCacheEntrySchema.safeParse(row);
      if (!parsed.success) {
        report("invalid_record", `httpCache/${url}: ${parsed.error.issues[0]?.message ?? "invalid"}`);
        return undefined; // refetched; the bad row is left as it is
      }
      return parsed.data.body;
    },
    set: async (url, body) => {
      await db.httpCache.put({ url, fetchedAt: Date.now(), body });
    },
  };

  const readExplanation = (row: unknown, key: string): ExplanationRecord | undefined => {
    const parsed = ExplanationRecordSchema.safeParse(row);
    if (parsed.success) return parsed.data;
    report("invalid_record", `explanations/${key}: ${parsed.error.issues[0]?.message ?? "invalid"}`);
    return undefined;
  };
  const explanations: ExplanationRepository = {
    get: (id) =>
      guard(async () => {
        const row = await db.explanations.get(id);
        return row === undefined ? undefined : readExplanation(row, id);
      }),
    put: (record) =>
      guard(async () => {
        const parsed = ExplanationRecordSchema.safeParse(record);
        if (!parsed.success) throw new StorageError("invalid_record", `Refused to save an invalid explanation: ${parsed.error.issues[0]?.message ?? "invalid"}`);
        await db.explanations.put(record);
      }),
    listForGame: (gameId) =>
      guard(async () => {
        const rows = await db.explanations.where("gameId").equals(gameId).toArray();
        return rows.flatMap((row) => readExplanation(row, row.id) ?? []);
      }),
  };
  const usage: UsageRepository = {
    add: (record) =>
      guard(async () => {
        const parsed = UsageRecordSchema.safeParse(record);
        if (!parsed.success) throw new StorageError("invalid_record", `Refused to save an invalid usage record: ${parsed.error.issues[0]?.message ?? "invalid"}`);
        await db.usage.put(record);
      }),
    since: (at) =>
      guard(async () => {
        const rows = await db.usage.where("at").aboveOrEqual(at).toArray();
        return rows.flatMap((row) => {
          const parsed = UsageRecordSchema.safeParse(row);
          return parsed.success ? [parsed.data] : [];
        });
      }),
  };

  return { games, analyses, pastMonths, reviews, explanations, usage };
}

// ---------------------------------------------------------------- In memory (fallback)

/** Same behaviour as the Dexie repositories, kept for this tab only (used when IndexedDB fails). */
export function memoryRepositories(): Repositories {
  const gameRows = new Map<string, StoredGame>();
  const analysisRows = new Map<string, RawAnalysis>();
  const monthRows = new Map<string, unknown>();
  const reviewRows = new Map<string, ReviewRecord>();
  const explanationRows = new Map<string, ExplanationRecord>();
  const usageRows: UsageRecord[] = [];
  const reviewKey = (rawAnalysisId: string, methodologyVersion: string) => JSON.stringify([rawAnalysisId, methodologyVersion]);
  const copy = <T>(value: T): T => structuredClone(value);

  return {
    games: {
      put: (game, now) => {
        const stored = toStored(game, gameRows.get(game.id), now);
        gameRows.set(game.id, copy(stored));
        return Promise.resolve(stored);
      },
      get: (id) => Promise.resolve(gameRows.has(id) ? copy(gameRows.get(id)!) : undefined),
      list: () => Promise.resolve([...gameRows.values()].map(copy).sort(newestFirst)),
    },
    analyses: {
      get: (id) => Promise.resolve(analysisRows.has(id) ? copy(analysisRows.get(id)!) : undefined),
      save: (analysis, now) => {
        const stored = analysisRows.get(analysis.id);
        const next = stored ? mergeAnalyses(stored, analysis, now) : analysis;
        analysisRows.set(analysis.id, copy(next));
        return Promise.resolve(next);
      },
      listForGame: (gameId) => Promise.resolve([...analysisRows.values()].filter((a) => a.gameId === gameId).map(copy)),
    },
    reviews: {
      get: (rawAnalysisId, methodologyVersion) => {
        const row = reviewRows.get(reviewKey(rawAnalysisId, methodologyVersion));
        return Promise.resolve(row ? copy(row) : undefined);
      },
      put: (record) => {
        const parsed = ReviewRecordSchema.safeParse(record);
        if (!parsed.success) return Promise.reject(new StorageError("invalid_record", `Refused to save an invalid review: ${parsed.error.issues[0]?.message ?? "invalid"}`));
        reviewRows.set(reviewKey(record.rawAnalysisId, record.methodologyVersion), copy(record));
        return Promise.resolve();
      },
      listForGame: (gameId) => Promise.resolve([...reviewRows.values()].filter((r) => r.gameId === gameId).map(copy)),
    },
    explanations: {
      get: (id) => Promise.resolve(explanationRows.has(id) ? copy(explanationRows.get(id)!) : undefined),
      put: (record) => {
        const parsed = ExplanationRecordSchema.safeParse(record);
        if (!parsed.success) return Promise.reject(new StorageError("invalid_record", `Refused to save an invalid explanation: ${parsed.error.issues[0]?.message ?? "invalid"}`));
        explanationRows.set(record.id, copy(record));
        return Promise.resolve();
      },
      listForGame: (gameId) => Promise.resolve([...explanationRows.values()].filter((r) => r.gameId === gameId).map(copy)),
    },
    usage: {
      add: (record) => {
        const parsed = UsageRecordSchema.safeParse(record);
        if (!parsed.success) return Promise.reject(new StorageError("invalid_record", `Refused to save an invalid usage record: ${parsed.error.issues[0]?.message ?? "invalid"}`));
        usageRows.push(copy(record));
        return Promise.resolve();
      },
      since: (at) => Promise.resolve(usageRows.filter((r) => r.at >= at).map(copy).sort((a, b) => a.at - b.at)),
    },
    pastMonths: {
      get: (url) => Promise.resolve(monthRows.get(url)),
      set: (url, body) => {
        monthRows.set(url, body);
        return Promise.resolve();
      },
    },
  };
}
