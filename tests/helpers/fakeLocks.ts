import type { LockManagerLike } from "@/app/analysis/analysisController";

/**
 * TEST DOUBLE for navigator.locks with one lock that another tab holds until `release()`.
 * `ifAvailable` requests get null while it is held; waiting requests are granted on release, and
 * a waiting request ends with an AbortError when its signal aborts, like the real thing.
 */
export class FakeLocks implements LockManagerLike {
  held = true;
  /** Requests that are waiting for the lock. */
  waiting = 0;
  private readonly waiters = new Set<() => void>();

  release(): void {
    this.held = false;
    for (const grant of [...this.waiters]) grant();
  }

  request<T>(_name: string, options: { ifAvailable: true } | { signal?: AbortSignal }, callback: (lock: unknown) => Promise<T>): Promise<T> {
    if ("ifAvailable" in options) return callback(this.held ? null : {});
    return new Promise<T>((resolve, reject) => {
      const grant = () => {
        this.waiters.delete(grant);
        this.waiting--;
        resolve(callback({}));
      };
      if (!this.held) return grant();
      this.waiters.add(grant);
      this.waiting++;
      options.signal?.addEventListener(
        "abort",
        () => {
          if (!this.waiters.delete(grant)) return;
          this.waiting--;
          reject(new DOMException("The lock request was aborted.", "AbortError"));
        },
        { once: true },
      );
    });
  }
}
