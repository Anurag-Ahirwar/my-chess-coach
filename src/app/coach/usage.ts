import type { UsageRecord } from "@/infra/storage/db";

export interface UsageTotals {
  calls: number;
  failed: number;
  inputTokens: number;
  outputTokens: number;
}

export function totalUsage(records: readonly UsageRecord[]): UsageTotals {
  return records.reduce<UsageTotals>(
    (sum, r) => ({
      calls: sum.calls + 1,
      failed: sum.failed + (r.ok ? 0 : 1),
      inputTokens: sum.inputTokens + r.inputTokens,
      outputTokens: sum.outputTokens + r.outputTokens,
    }),
    { calls: 0, failed: 0, inputTokens: 0, outputTokens: 0 },
  );
}

/** The estimated cost in dollars from the player's own prices per million tokens, or undefined if none is set. */
export function estimateCost(totals: UsageTotals, priceInPerMillion: number, priceOutPerMillion: number): number | undefined {
  if (priceInPerMillion <= 0 && priceOutPerMillion <= 0) return undefined;
  return (totals.inputTokens * priceInPerMillion + totals.outputTokens * priceOutPerMillion) / 1_000_000;
}

/** The start of the calendar month (local time) containing `now`. */
export function startOfMonth(now: number): number {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
}
