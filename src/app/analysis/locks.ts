import type { LockManagerLike } from "./analysisController";

/** The browser's Web Locks, shaped for the analysis controller; undefined where they don't exist (Node, old browsers). */
export const browserLocks = (): LockManagerLike | undefined => {
  const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
  if (!locks) return undefined;
  return { request: (name, options, callback) => locks.request(name, options, callback) };
};
