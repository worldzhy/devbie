import {
  MONITOR_FIELD_LIMITS,
  type IngestPayload,
  type MonitoredErrorEvent,
  type MonitoredRequestEvent,
  type ResolvedBackendMonitorOptions,
} from "./backend-monitor.types";
import { describeErrorCause } from "./error-cause.util";
import { currentMonitorContext } from "./request-context";

type QueueItem = { kind: "request"; payload: MonitoredRequestEvent } | { kind: "error"; payload: MonitoredErrorEvent };

/** Timeout for one ingest HTTP call, so a hung platform cannot hold the flush lock. */
const TRANSPORT_TIMEOUT_MS = 10_000;

/** Hard cap for the last-ditch flush before a fatal uncaught exception exits. */
const FATAL_FLUSH_TIMEOUT_MS = 1_000;

/** Hard cap for draining the queue on stop() during a graceful shutdown. */
const STOP_FLUSH_TIMEOUT_MS = 3_000;

/** Clamp one string to the server-side DTO maximum. */
function cap(value: string, limit: number): string {
  return value.length > limit ? value.slice(0, limit) : value;
}

/** Clamp an optional string to the server-side DTO maximum. */
function capOptional(value: string | undefined, limit: number): string | undefined {
  return value === undefined ? undefined : cap(value, limit);
}

function capRequestEvent(event: MonitoredRequestEvent): MonitoredRequestEvent {
  return {
    ...event,
    requestId: cap(event.requestId, MONITOR_FIELD_LIMITS.requestId),
    route: cap(event.route, MONITOR_FIELD_LIMITS.route),
    path: cap(event.path, MONITOR_FIELD_LIMITS.path),
    method: cap(event.method, MONITOR_FIELD_LIMITS.method),
    ip: capOptional(event.ip, MONITOR_FIELD_LIMITS.ip),
    userAgent: capOptional(event.userAgent, MONITOR_FIELD_LIMITS.userAgent),
  };
}

function capErrorEvent(event: MonitoredErrorEvent): MonitoredErrorEvent {
  return {
    ...event,
    requestId: capOptional(event.requestId, MONITOR_FIELD_LIMITS.requestId),
    type: cap(event.type, MONITOR_FIELD_LIMITS.type),
    message: cap(event.message, MONITOR_FIELD_LIMITS.message),
    cause: capOptional(event.cause, MONITOR_FIELD_LIMITS.cause),
    stack: capOptional(event.stack, MONITOR_FIELD_LIMITS.stack),
    route: cap(event.route, MONITOR_FIELD_LIMITS.route),
    path: cap(event.path, MONITOR_FIELD_LIMITS.path),
    method: cap(event.method, MONITOR_FIELD_LIMITS.method),
    ip: capOptional(event.ip, MONITOR_FIELD_LIMITS.ip),
    userAgent: capOptional(event.userAgent, MONITOR_FIELD_LIMITS.userAgent),
  };
}

/**
 * Transport abstraction; the default posts to `endpoint` (the full ingest
 * URL) verbatim. Injected in tests with a fake function.
 */
export type MonitorTransport = (payload: IngestPayload) => Promise<void>;

/** Reporter currently bound to the process (`start()` / `stop()` lifecycle). */
let activeReporter: MonitorEventReporter | null = null;

/** Binds the process-wide observer target (called from reporter start/stop). */
function bindActiveReporter(reporter: MonitorEventReporter): void {
  activeReporter = reporter;
}

/** Clears the observer target when the bound reporter stops. */
function unbindActiveReporter(reporter: MonitorEventReporter): void {
  if (activeReporter === reporter) activeReporter = null;
}

/** Objects (or functions) can be keys of the capture-dedupe WeakSet. */
function isWeakKey(value: unknown): value is object {
  return value !== null && (typeof value === "object" || typeof value === "function");
}

/**
 * Observes an exception handled outside the Nest interceptor chain (e.g. a
 * guard-phase failure surfaced by an application exception filter). No-op when
 * no reporter is active; never throws, never changes the caller's response.
 */
export function observeBackendMonitorException(error: unknown, statusCode = 500): void {
  activeReporter?.observeException(error, statusCode);
}

/**
 * In-memory batching buffer for monitor events.
 *
 * Events are collected into one bounded queue and shipped as a single ingest
 * payload per flush (both kinds share one HTTP call). The queue is bounded:
 * under overflow NEW events are dropped (counted) so monitoring can never
 * exhaust host memory. Delivery is fire-and-forget — failed batches are
 * dropped (warned) and never block or crash the host application.
 *
 * The class is dependency-free (no framework imports): drive it manually with
 * start()/stop(), or use the @devbie/backend-monitor-sdk/nest adapter, which
 * wires those calls to the Nest module lifecycle.
 */
export class MonitorEventReporter {
  private queue: QueueItem[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private flushing = false;
  /** Guards against duplicate beforeExit listeners across start/stop cycles. */
  private beforeExitHandler: (() => void) | null = null;
  /** Guards against duplicate process-level error listeners across start/stop cycles. */
  private uncaughtExceptionHandler: ((error: Error, origin: string) => void) | null = null;
  /** Promise of the flush currently draining the queue, if any. */
  private activeFlush: Promise<void> | null = null;
  /** Exception objects already reported (interceptor vs observer dedupe). */
  private readonly capturedExceptions = new WeakSet<object>();

  /** Total events discarded because the queue was full. */
  droppedCount = 0;
  /** Total batches abandoned after a transport failure. */
  failedBatchCount = 0;

  /** Per-kind counters so enqueue never scans the queue (O(1) instead of O(n)). */
  private requestCount = 0;
  private errorCount = 0;

  constructor(
    private readonly options: ResolvedBackendMonitorOptions,
    private readonly transport?: MonitorTransport,
  ) {}

  /** Starts the periodic flush timer and process-level error capture. */
  start(): void {
    if (this.timer) return;
    bindActiveReporter(this);
    this.timer = setInterval(() => {
      void this.flush();
    }, this.options.flushIntervalMs);
    // Do not keep the process alive just for monitoring flushes.
    this.timer.unref?.();
    // Best-effort drain when the event loop empties. May not complete (e.g. on
    // a hard kill); it must never throw and never block exit.
    if (!this.beforeExitHandler) {
      this.beforeExitHandler = () => {
        void this.flush();
      };
      process.once("beforeExit", this.beforeExitHandler);
    }
    if (!this.uncaughtExceptionHandler) {
      // uncaughtException (not uncaughtExceptionMonitor) because the default
      // Node crash must be reproduced after the last-ditch flush; see
      // captureUncaughtException for the host-listener guard.
      this.uncaughtExceptionHandler = (error, origin) => {
        this.captureUncaughtException(error, origin);
      };
      process.on("uncaughtException", this.uncaughtExceptionHandler);
    }
  }

  /**
   * Stops timers and process listeners synchronously, then drains the queue
   * best-effort within a hard bound. Never throws; safe to await during a
   * graceful shutdown.
   */
  async stop(): Promise<void> {
    unbindActiveReporter(this);
    if (this.uncaughtExceptionHandler) {
      process.removeListener("uncaughtException", this.uncaughtExceptionHandler);
      this.uncaughtExceptionHandler = null;
    }
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.beforeExitHandler) {
      process.removeListener("beforeExit", this.beforeExitHandler);
      this.beforeExitHandler = null;
    }
    await this.drainWithTimeout(STOP_FLUSH_TIMEOUT_MS);
  }

  /** Enqueues a request event; drops it when the queue is full. */
  enqueueRequest(event: MonitoredRequestEvent): void {
    this.enqueue({ kind: "request", payload: capRequestEvent(event) });
  }

  /** Enqueues an error event; drops it when the queue is full. */
  enqueueError(event: MonitoredErrorEvent): void {
    this.enqueue({ kind: "error", payload: capErrorEvent(event) });
  }

  /** Marks an exception object as captured so observer hooks do not duplicate it. */
  markExceptionCaptured(error: unknown): void {
    if (isWeakKey(error)) this.capturedExceptions.add(error);
  }

  /**
   * Captures an exception observed outside the interceptor chain (guard-phase
   * failures surfaced by an exception filter). Exceptions the interceptor
   * already reported are skipped; the event carries the filter's status code
   * and the AsyncLocalStorage request context when one is bound.
   */
  observeException(error: unknown, statusCode = 500): void {
    try {
      if (isWeakKey(error)) {
        if (this.capturedExceptions.has(error)) return;
        this.capturedExceptions.add(error);
      }
      this.enqueueError(this.buildErrorEvent(error, "UnknownError", statusCode));
    } catch {
      // Monitoring must never interfere with the host's error path.
    }
  }

  /**
   * Captures a process-level uncaught exception (or an unhandled rejection
   * raised as one by Node's default `--unhandled-rejections=throw`).
   *
   * Behaviour-preserving contract: when the host has its own uncaughtException
   * listener, only capture and let the host decide the process fate. When this
   * SDK is the sole listener, reproduce Node's default crash — print the
   * error, flush best-effort within a hard bound, then exit(1).
   *
   * @internal Exposed for tests and advanced embedding; not part of the app API.
   */
  captureUncaughtException(error: unknown, origin = "uncaughtException"): void {
    try {
      this.enqueueError(this.buildProcessErrorEvent(error, origin));
    } catch {
      // Monitoring must never interfere with the host's crash path.
    }

    // Another listener (installed by the host) owns the process fate.
    if (process.listenerCount("uncaughtException") > 1) return;

    try {
      console.error(error);
    } catch {
      // Ignore exotic objects whose inspection throws.
    }
    const forceExit = setTimeout(() => process.exit(1), FATAL_FLUSH_TIMEOUT_MS);
    void this.drainAll()
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(forceExit);
        process.exit(1);
      });
  }

  /** Current queue length (observability/test helper). */
  get pendingCount(): number {
    return this.queue.length;
  }

  private enqueue(item: QueueItem): void {
    if (this.queue.length >= this.options.maxQueueSize) {
      this.droppedCount += 1;
      return;
    }
    this.queue.push(item);
    if (item.kind === "request") {
      this.requestCount += 1;
    } else {
      this.errorCount += 1;
    }
    // Ship immediately once either kind reaches the batch cap.
    if (this.requestCount >= this.options.maxBatchSize || this.errorCount >= this.options.maxBatchSize) {
      void this.flush();
    }
  }

  /** Builds an error event correlated via the ALS request context when possible. */
  private buildErrorEvent(error: unknown, typeFallback: string, statusCode: number): MonitoredErrorEvent {
    const context = currentMonitorContext();
    const err = error instanceof Error ? error : undefined;
    return {
      // Process-level errors have no enclosing HTTP request unless an async
      // continuation carried one; requestId stays absent otherwise.
      requestId: context?.requestId,
      type: err?.constructor?.name ?? typeFallback,
      message: err ? err.message : String(error),
      cause: describeErrorCause(error),
      stack: err?.stack,
      route: context?.route ?? "",
      path: context?.path ?? "",
      method: context?.method ?? "",
      statusCode,
      ip: context?.ip,
      userAgent: context?.userAgent,
      occurredAt: new Date().toISOString(),
    };
  }

  /** Builds the error event for a process-level failure (statusCode is always 0). */
  private buildProcessErrorEvent(error: unknown, origin: string): MonitoredErrorEvent {
    const typeFallback = origin === "unhandledRejection" ? "UnhandledRejection" : "UnknownError";
    return this.buildErrorEvent(error, typeFallback, 0);
  }

  /**
   * Splits at most maxBatchSize events of each kind off the queue, preserving
   * arrival order. Overflow events stay queued for the next flush.
   */
  takeBatch(): IngestPayload | null {
    if (this.queue.length === 0) return null;
    const requests: MonitoredRequestEvent[] = [];
    const errors: MonitoredErrorEvent[] = [];
    const remainder: QueueItem[] = [];

    for (const item of this.queue) {
      const target = item.kind === "request" ? requests : errors;
      if (target.length < this.options.maxBatchSize) {
        target.push(item.payload as MonitoredRequestEvent & MonitoredErrorEvent);
      } else {
        remainder.push(item);
      }
    }
    this.queue = remainder;
    this.requestCount -= requests.length;
    this.errorCount -= errors.length;

    if (requests.length === 0 && errors.length === 0) return null;
    return {
      env: this.options.env,
      instanceId: this.options.instanceId,
      appVersion: this.options.appVersion,
      runtime: this.options.runtime,
      // Collector self-observability: cumulative counters of this reporter
      // process, so the platform can tell when monitoring itself dropped data.
      droppedEvents: this.droppedCount,
      failedBatches: this.failedBatchCount,
      requests,
      errors,
    };
  }

  /**
   * Ships the queue. Overlapping calls are skipped (the running drain picks up
   * newly enqueued events). A failed transport drops the batch silently after
   * a warning; events must never be retried back into the queue (a hard-down
   * platform would make it grow unbounded).
   */
  async flush(): Promise<void> {
    if (this.flushing) return;
    await this.drainInternal();
  }

  private async drainInternal(): Promise<void> {
    const run = this.runBatchLoop();
    this.activeFlush = run;
    try {
      await run;
    } finally {
      if (this.activeFlush === run) this.activeFlush = null;
    }
  }

  private async runBatchLoop(): Promise<void> {
    this.flushing = true;
    try {
      for (;;) {
        const batch = this.takeBatch();
        if (!batch) return;
        try {
          const send = this.transport ?? this.defaultTransport;
          await send(batch);
        } catch (error) {
          this.failedBatchCount += 1;
          // Console (not a framework logger): the core reporter stays dependency-free.
          console.warn(
            `[BackendMonitor] Dropped backend monitor batch (requests=${batch.requests.length}, errors=${batch.errors.length}): ${
              (error as Error)?.message ?? error
            }`,
          );
        }
      }
    } finally {
      this.flushing = false;
    }
  }

  /** Waits for an in-flight flush, then drains whatever is still queued. */
  private async drainAll(): Promise<void> {
    if (this.activeFlush) await this.activeFlush.catch(() => undefined);
    await this.flush();
    if (this.activeFlush) await this.activeFlush.catch(() => undefined);
  }

  /** Runs drainAll with a hard time bound; resolves either way, never rejects. */
  private async drainWithTimeout(timeoutMs: number): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, timeoutMs);
      timer.unref?.();
    });
    try {
      await Promise.race([this.drainAll().catch(() => undefined), timeout]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /** Real network transport used outside tests. */
  private defaultTransport: MonitorTransport = async (payload) => {
    const response = await fetch(this.options.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        // MonitorInstallation report token (module-hub design §9.2): the
        // module-owned token returned once at enrollment, not an application
        // agent token.
        "X-Backend-Monitor-Token": this.options.token,
        // Loop guard: the server-side probe skips inbound requests tagged with
        // this header so the ingest call is never reported about itself.
        "X-Backend-Monitor": "1",
      },
      body: JSON.stringify(payload),
      // Bounded wait: otherwise a hanging platform would pin the flush lock.
      signal: AbortSignal.timeout(TRANSPORT_TIMEOUT_MS),
    });
    // fetch only rejects on network/timeout errors; non-2xx must count as a
    // failed (dropped) batch so the platform rejection is observable.
    if (!response.ok) {
      throw new Error(`ingest responded with ${response.status}`);
    }
  };
}
