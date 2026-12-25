import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Per-request probe context carried across async continuations through
 * AsyncLocalStorage, so process-level errors (fire-and-forget rejections,
 * detached timers) can still be correlated to the request that spawned them.
 */
export interface MonitorRequestContext {
  requestId: string;
  route: string;
  path: string;
  method: string;
  ip?: string;
  userAgent?: string;
}

const storage = new AsyncLocalStorage<MonitorRequestContext>();

/** Runs `fn` with the given monitor context bound to its async chain. */
export function runWithMonitorContext<T>(context: MonitorRequestContext, fn: () => T): T {
  return storage.run(context, fn);
}

/** Returns the monitor context of the current async chain, if any. */
export function currentMonitorContext(): MonitorRequestContext | undefined {
  return storage.getStore();
}
