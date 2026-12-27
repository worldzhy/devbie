import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { MonitorEventReporter, reportException } from "../src/backend-monitor.reporter";
import { runWithMonitorContext } from "../src/request-context";
import type {
  IngestPayload,
  MonitoredErrorEvent,
  MonitoredRequestEvent,
  ResolvedBackendMonitorOptions,
} from "../src/backend-monitor.types";

function makeOptions(overrides: Partial<ResolvedBackendMonitorOptions> = {}): ResolvedBackendMonitorOptions {
  return {
    endpoint: "https://monitor.example.com/ingest",
    token: "token_test",
    env: "test",
    appVersion: "1.0.0",
    instanceId: "test-instance",
    runtime: "node",
    // Long interval: tests drive flush() explicitly unless stated otherwise.
    flushIntervalMs: 60_000,
    maxBatchSize: 2,
    maxQueueSize: 3,
    ...overrides,
  };
}

function makeRequestEvent(id: string): MonitoredRequestEvent {
  return {
    requestId: id,
    route: "/users/:id",
    path: "/users/1",
    method: "GET",
    statusCode: 200,
    requestAt: new Date().toISOString(),
    responseAt: new Date().toISOString(),
  };
}

function makeErrorEvent(id: string): MonitoredErrorEvent {
  return {
    requestId: id,
    type: "Error",
    message: "boom",
    route: "/users/:id",
    path: "/users/1",
    method: "GET",
    statusCode: 500,
    occurredAt: new Date().toISOString(),
  };
}

/** Collects every payload the reporter ships. */
function recordingTransport(sent: IngestPayload[]) {
  return async (payload: IngestPayload) => {
    sent.push(payload);
  };
}

/** Lets the reporter's internal `void this.flush()` chains settle. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
}

describe("MonitorEventReporter batching", () => {
  it("ships both kinds in one ingest payload per flush", async () => {
    const sent: IngestPayload[] = [];
    const reporter = new MonitorEventReporter(makeOptions(), recordingTransport(sent));

    reporter.enqueueRequest(makeRequestEvent("r1"));
    reporter.enqueueError(makeErrorEvent("e1"));
    await reporter.flush();

    assert.equal(sent.length, 1);
    assert.equal(sent[0].env, "test");
    assert.equal(sent[0].instanceId, "test-instance");
    assert.equal(sent[0].runtime, "node");
    assert.deepEqual(
      sent[0].requests.map((r) => r.requestId),
      ["r1"],
    );
    assert.deepEqual(
      sent[0].errors.map((e) => e.requestId),
      ["e1"],
    );
    assert.equal(reporter.pendingCount, 0);
  });

  it("ships cumulative collector self-observability counters in each batch", async () => {
    const sent: IngestPayload[] = [];
    const reporter = new MonitorEventReporter(
      makeOptions({ maxQueueSize: 1, maxBatchSize: 10 }),
      recordingTransport(sent),
    );

    reporter.enqueueRequest(makeRequestEvent("r1")); // fills the queue
    reporter.enqueueRequest(makeRequestEvent("r2")); // dropped — queue full
    await reporter.flush();

    assert.equal(sent[0].droppedEvents, 1);
    assert.equal(sent[0].failedBatches, 0);
  });

  it("clamps event fields to the ingest DTO limits before shipping", async () => {
    const sent: IngestPayload[] = [];
    const reporter = new MonitorEventReporter(
      makeOptions({ maxBatchSize: 1, maxQueueSize: 4 }),
      recordingTransport(sent),
    );

    reporter.enqueueError({
      ...makeErrorEvent("e1"),
      type: "T".repeat(300),
      message: "m".repeat(5000),
      cause: "c".repeat(5000),
      stack: "s".repeat(20000),
      route: "/".repeat(600),
      path: "/".repeat(2100),
      userAgent: "u".repeat(1000),
    });
    reporter.enqueueRequest({
      ...makeRequestEvent("r1"),
      path: "/".repeat(2100),
      method: "M".repeat(20),
      userAgent: "u".repeat(1000),
    });
    await settle();

    const error = sent[0].errors[0];
    assert.equal(error.type.length, 200);
    assert.equal(error.message.length, 4096);
    assert.equal(error.cause?.length, 4096);
    assert.equal(error.stack?.length, 16000);
    assert.equal(error.route.length, 512);
    assert.equal(error.path.length, 2048);
    assert.equal(error.userAgent?.length, 512);

    const request = sent[1].requests[0];
    assert.equal(request.path.length, 2048);
    assert.equal(request.method.length, 10);
    assert.equal(request.userAgent?.length, 512);
  });

  it("flushes automatically once a kind reaches the batch cap", async () => {
    const sent: IngestPayload[] = [];
    const reporter = new MonitorEventReporter(makeOptions(), recordingTransport(sent));

    reporter.enqueueRequest(makeRequestEvent("r1"));
    assert.equal(sent.length, 0);
    reporter.enqueueRequest(makeRequestEvent("r2"));
    await settle();

    assert.equal(sent.length, 1);
    assert.deepEqual(
      sent[0].requests.map((r) => r.requestId),
      ["r1", "r2"],
    );
    assert.equal(reporter.pendingCount, 0);
  });

  it("caps each kind at maxBatchSize and flushes the remainder in a follow-up batch", async () => {
    const sent: IngestPayload[] = [];
    const reporter = new MonitorEventReporter(makeOptions(), recordingTransport(sent));

    reporter.enqueueRequest(makeRequestEvent("r1"));
    reporter.enqueueError(makeErrorEvent("e1"));
    // Reaching the cap auto-flushes synchronously: the first batch takes
    // r1+r2 (requests at cap) plus e1 (errors below cap, shipped along).
    reporter.enqueueRequest(makeRequestEvent("r2"));
    reporter.enqueueRequest(makeRequestEvent("r3"));
    await settle();

    assert.equal(sent.length, 2);
    assert.deepEqual(
      sent[0].requests.map((r) => r.requestId),
      ["r1", "r2"],
    );
    assert.deepEqual(
      sent[0].errors.map((e) => e.requestId),
      ["e1"],
    );
    assert.deepEqual(
      sent[1].requests.map((r) => r.requestId),
      ["r3"],
    );
    assert.equal(reporter.pendingCount, 0);
  });

  it("preserves arrival order within each kind across the split", async () => {
    // Caps above the event count so enqueue never triggers an auto-flush.
    const sent: IngestPayload[] = [];
    const reporter = new MonitorEventReporter(
      makeOptions({ maxBatchSize: 10, maxQueueSize: 10 }),
      recordingTransport(sent),
    );

    reporter.enqueueRequest(makeRequestEvent("r1"));
    reporter.enqueueError(makeErrorEvent("e1"));
    reporter.enqueueRequest(makeRequestEvent("r2"));
    reporter.enqueueError(makeErrorEvent("e2"));

    const batch = reporter.takeBatch();
    assert.deepEqual(
      batch?.requests.map((r) => r.requestId),
      ["r1", "r2"],
    );
    assert.deepEqual(
      batch?.errors.map((e) => e.requestId),
      ["e1", "e2"],
    );
    await settle();
  });

  it("is a no-op when the queue is empty", async () => {
    const sent: IngestPayload[] = [];
    const reporter = new MonitorEventReporter(makeOptions(), recordingTransport(sent));

    await reporter.flush();

    assert.equal(sent.length, 0);
    assert.equal(reporter.takeBatch(), null);
  });
});

describe("MonitorEventReporter backpressure", () => {
  it("drops NEW events once the queue is full, never blocking the host", () => {
    const reporter = new MonitorEventReporter(makeOptions({ maxQueueSize: 3, maxBatchSize: 10 }));

    for (let i = 0; i < 5; i += 1) reporter.enqueueRequest(makeRequestEvent(`r${i}`));

    assert.equal(reporter.pendingCount, 3);
    assert.equal(reporter.droppedCount, 2);
  });

  it("drops a failed batch instead of retrying it, and counts the failure", async () => {
    const reporter = new MonitorEventReporter(makeOptions(), async () => {
      throw new Error("platform down");
    });

    reporter.enqueueRequest(makeRequestEvent("r1"));
    await reporter.flush();

    assert.equal(reporter.failedBatchCount, 1);
    assert.equal(reporter.pendingCount, 0);
  });

  it("skips a flush that overlaps one already in flight", async () => {
    let release: () => void = () => {};
    let sendCount = 0;
    const reporter = new MonitorEventReporter(makeOptions(), async () => {
      sendCount += 1;
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    });

    reporter.enqueueRequest(makeRequestEvent("r1"));
    const first = reporter.flush();
    // Second call while the first holds the lock must return immediately.
    await reporter.flush();
    assert.equal(sendCount, 1);

    release();
    await first;
    assert.equal(reporter.pendingCount, 0);
  });
});

describe("MonitorEventReporter lifecycle", () => {
  it("flushes on the interval timer while started", async () => {
    const sent: IngestPayload[] = [];
    const reporter = new MonitorEventReporter(makeOptions({ flushIntervalMs: 20 }), recordingTransport(sent));

    reporter.start();
    reporter.enqueueRequest(makeRequestEvent("r1"));
    await new Promise((resolve) => setTimeout(resolve, 80));
    reporter.stop();

    assert.equal(sent.length, 1);
    assert.equal(reporter.pendingCount, 0);
  });

  it("attaches at most one beforeExit drain across start/stop cycles", () => {
    const reporter = new MonitorEventReporter(makeOptions());
    const baseline = process.listenerCount("beforeExit");

    reporter.start();
    reporter.start();
    assert.equal(process.listenerCount("beforeExit"), baseline + 1);

    reporter.stop();
    assert.equal(process.listenerCount("beforeExit"), baseline);
  });

  it("reports filter-handled exceptions with their status code and ALS context", async () => {
    const sent: IngestPayload[] = [];
    const reporter = new MonitorEventReporter(
      makeOptions({ maxBatchSize: 10, maxQueueSize: 10 }),
      recordingTransport(sent),
    );
    reporter.start();
    try {
      const error = new Error("guard blew up");
      await runWithMonitorContext(
        {
          requestId: "req-99",
          route: "/orders/:id",
          path: "/orders/123",
          method: "GET",
          ip: "10.0.0.9",
          userAgent: "agent/2.0",
        },
        async () => {
          reportException(error, 503);
        },
      );
      await reporter.flush();
    } finally {
      await reporter.stop();
    }

    assert.equal(sent.length, 1);
    const reported = sent[0].errors[0];
    assert.equal(reported.requestId, "req-99");
    assert.equal(reported.route, "/orders/:id");
    assert.equal(reported.path, "/orders/123");
    assert.equal(reported.method, "GET");
    assert.equal(reported.statusCode, 503);
    assert.equal(reported.type, "Error");
    assert.equal(reported.message, "guard blew up");
  });

  it("skips duplicates for exceptions the interceptor already captured", async () => {
    const sent: IngestPayload[] = [];
    const reporter = new MonitorEventReporter(
      makeOptions({ maxBatchSize: 10, maxQueueSize: 10 }),
      recordingTransport(sent),
    );
    reporter.start();
    try {
      const error = new Error("handled by interceptor");
      reporter.markExceptionCaptured(error);
      reportException(error, 500);

      const second = new Error("guard-only failure");
      reportException(second, 500);
      reportException(second, 500);
      await reporter.flush();
    } finally {
      await reporter.stop();
    }

    assert.equal(sent.length, 1);
    assert.deepEqual(
      sent[0].errors.map((e) => e.message),
      ["guard-only failure"],
    );
  });

  it("flushes the pending queue on stop and detaches its process listener", async () => {
    const sent: IngestPayload[] = [];
    const reporter = new MonitorEventReporter(makeOptions({ maxBatchSize: 10 }), recordingTransport(sent));
    const baseline = process.listenerCount("uncaughtException");

    reporter.start();
    assert.equal(process.listenerCount("uncaughtException"), baseline + 1);
    reporter.enqueueRequest(makeRequestEvent("r1"));

    await reporter.stop();

    assert.equal(process.listenerCount("uncaughtException"), baseline);
    assert.equal(sent.length, 1);
    assert.equal(reporter.pendingCount, 0);
  });
});

describe("MonitorEventReporter process-level errors", () => {
  it("correlates a captured uncaught exception with the async request context and cause chain", async () => {
    const sent: IngestPayload[] = [];
    const reporter = new MonitorEventReporter(
      makeOptions({ maxBatchSize: 10, maxQueueSize: 10 }),
      recordingTransport(sent),
    );
    reporter.start();
    // A host-owned listener keeps capture() on the observe-only path (no exit).
    const hostListener = (): void => undefined;
    process.on("uncaughtException", hostListener);
    try {
      const root = new Error("db write failed");
      (root as Error & { cause?: unknown }).cause = new Error("connection refused");
      await runWithMonitorContext(
        {
          requestId: "req-42",
          route: "/users/:id",
          path: "/users/1",
          method: "POST",
          ip: "10.0.0.1",
          userAgent: "agent/1.0",
        },
        async () => {
          await Promise.resolve();
          reporter.captureUncaughtException(root, "uncaughtException");
        },
      );
      await reporter.flush();
    } finally {
      process.removeListener("uncaughtException", hostListener);
      await reporter.stop();
    }

    assert.equal(sent.length, 1);
    const error = sent[0].errors[0];
    assert.equal(error.requestId, "req-42");
    assert.equal(error.route, "/users/:id");
    assert.equal(error.path, "/users/1");
    assert.equal(error.method, "POST");
    assert.equal(error.statusCode, 0);
    assert.equal(error.ip, "10.0.0.1");
    assert.equal(error.userAgent, "agent/1.0");
    assert.equal(error.type, "Error");
    assert.equal(error.message, "db write failed");
    assert.equal(error.cause, "Error: connection refused");
  });

  it("labels a non-Error rejection reason via the origin and omits the request id", async () => {
    const sent: IngestPayload[] = [];
    const reporter = new MonitorEventReporter(
      makeOptions({ maxBatchSize: 10, maxQueueSize: 10 }),
      recordingTransport(sent),
    );
    reporter.start();
    const hostListener = (): void => undefined;
    process.on("uncaughtException", hostListener);
    try {
      reporter.captureUncaughtException("boom", "unhandledRejection");
      await reporter.flush();
    } finally {
      process.removeListener("uncaughtException", hostListener);
      await reporter.stop();
    }

    assert.equal(sent.length, 1);
    const error = sent[0].errors[0];
    assert.equal(error.requestId, undefined);
    assert.equal(error.type, "UnhandledRejection");
    assert.equal(error.message, "boom");
    assert.equal(error.statusCode, 0);
    assert.equal(error.route, "");
    assert.equal(error.path, "");
    assert.equal(error.method, "");
    assert.equal(error.cause, undefined);
  });
});

describe("MonitorEventReporter default transport", () => {
  it("posts the batch to the configured endpoint with the auth and loop-guard headers", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return { ok: true, status: 200, body: null } as unknown as Response;
    }) as unknown as typeof fetch;
    try {
      const reporter = new MonitorEventReporter(makeOptions({ maxBatchSize: 10 }));
      reporter.enqueueRequest(makeRequestEvent("r1"));
      await reporter.flush();

      assert.equal(calls.length, 1);
      assert.equal(calls[0].url, "https://monitor.example.com/ingest");
      const headers = calls[0].init.headers as Record<string, string>;
      assert.equal(headers["Content-Type"], "application/json");
      assert.equal(headers["X-Backend-Monitor-Token"], "token_test");
      assert.equal(headers["X-Backend-Monitor"], "1");
      assert.equal(reporter.failedBatchCount, 0);
      assert.equal(reporter.pendingCount, 0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("releases the response body and counts a non-2xx response as a failed batch", async () => {
    const originalFetch = globalThis.fetch;
    let cancelled = false;
    globalThis.fetch = (async () => ({
      ok: false,
      status: 503,
      body: {
        cancel: async () => {
          cancelled = true;
        },
      },
    })) as unknown as typeof fetch;
    try {
      const reporter = new MonitorEventReporter(makeOptions({ maxBatchSize: 10 }));
      reporter.enqueueRequest(makeRequestEvent("r1"));
      await reporter.flush();

      assert.equal(cancelled, true);
      assert.equal(reporter.failedBatchCount, 1);
      assert.equal(reporter.pendingCount, 0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
