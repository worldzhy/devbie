import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CONCERN_SEVERITIES, isConcernSeverity } from "../src/backend-monitor.types";
import { MonitorEventReporter, reportConcern, resolveConcern } from "../src/backend-monitor.reporter";
import type {
  IngestPayload,
  MonitoredConcernEvent,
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
    flushIntervalMs: 60_000,
    maxBatchSize: 10,
    maxQueueSize: 20,
    ...overrides,
  };
}

function recordingTransport(sent: IngestPayload[]) {
  return async (payload: IngestPayload) => {
    sent.push(payload);
  };
}

/** Starts a reporting reporter, runs the callback, and always stops it. */
async function withStartedReporter(
  options: ResolvedBackendMonitorOptions,
  sent: IngestPayload[],
  run: (reporter: MonitorEventReporter) => Promise<void> | void,
): Promise<void> {
  const reporter = new MonitorEventReporter(options, recordingTransport(sent));
  reporter.start();
  try {
    await run(reporter);
  } finally {
    await reporter.stop();
  }
}

describe("concern severity vocabulary", () => {
  it("exports the five alert-domain levels in ascending order", () => {
    assert.deepEqual([...CONCERN_SEVERITIES], ["info", "low", "medium", "high", "critical"]);
    assert.equal(isConcernSeverity("medium"), true);
    assert.equal(isConcernSeverity("warning"), false);
    assert.equal(isConcernSeverity(undefined), false);
  });
});

describe("reportConcern / resolveConcern", () => {
  it("is a silent no-op when no reporter is started", () => {
    assert.doesNotThrow(() => reportConcern({ key: "order.payment.failed" }));
    assert.doesNotThrow(() => resolveConcern({ key: "order.payment.failed" }));
  });

  it("never throws even when reading the input throws", () => {
    const hostile = {
      get key(): string {
        throw new Error("boom");
      },
    };
    const sent: IngestPayload[] = [];
    return withStartedReporter(makeOptions(), sent, () => {
      assert.doesNotThrow(() => reportConcern(hostile as never));
      assert.doesNotThrow(() => resolveConcern(null as never));
    });
  });

  it("ships firing and resolved concerns with defaults in one payload next to requests and errors", async () => {
    const sent: IngestPayload[] = [];
    await withStartedReporter(makeOptions(), sent, async (reporter) => {
      const request: MonitoredRequestEvent = {
        requestId: "r1",
        route: "/orders",
        path: "/orders",
        method: "POST",
        statusCode: 500,
        requestAt: new Date().toISOString(),
        responseAt: new Date().toISOString(),
      };
      const error: MonitoredErrorEvent = {
        requestId: "r1",
        type: "Error",
        message: "boom",
        route: "/orders",
        path: "/orders",
        method: "POST",
        statusCode: 500,
        occurredAt: new Date().toISOString(),
      };
      reporter.enqueueRequest(request);
      reporter.enqueueError(error);
      reportConcern({ key: "order.payment.failed", message: "gateway timeout" });
      resolveConcern({ key: "order.payment.failed" });
      await reporter.flush();
    });

    assert.equal(sent.length, 1);
    assert.equal(sent[0].requests.length, 1);
    assert.equal(sent[0].errors.length, 1);
    assert.deepEqual(sent[0].concerns, [
      { key: "order.payment.failed", state: "firing", severity: "medium", message: "gateway timeout" },
      { key: "order.payment.failed", state: "resolved", severity: "medium" },
    ]);
  });

  it("preserves an explicit severity and falls back to medium on an unknown one", async () => {
    const sent: IngestPayload[] = [];
    await withStartedReporter(makeOptions(), sent, async (reporter) => {
      reportConcern({ key: "order.payment.failed", severity: "critical" });
      reportConcern({ key: "order.payment.failed", severity: "warning" as never });
      await reporter.flush();
    });

    assert.deepEqual(
      sent[0].concerns.map((c) => c.severity),
      ["critical", "medium"],
    );
  });

  it("drops events whose key violates the ingest grammar", async () => {
    const sent: IngestPayload[] = [];
    await withStartedReporter(makeOptions(), sent, async (reporter) => {
      reportConcern({ key: "" });
      reportConcern({ key: "Order.Payment.Failed" });
      reportConcern({ key: ".order" });
      reportConcern({ key: "order payment" });
      reportConcern({ key: "a".repeat(201) });
      reportConcern({ key: "a".repeat(200) });
      await reporter.flush();
    });

    assert.equal(sent.length, 1);
    assert.deepEqual(
      sent[0].concerns.map((c) => c.key),
      ["a".repeat(200)],
    );
  });

  it("caps message at 4096 characters and resolveConcern carries no message or data", async () => {
    const sent: IngestPayload[] = [];
    await withStartedReporter(makeOptions(), sent, async (reporter) => {
      reportConcern({ key: "order.payment.failed", message: "m".repeat(5000), data: { orderId: "o1" } });
      resolveConcern({ key: "order.payment.failed", message: "ignored", data: { orderId: "o1" } } as never);
      await reporter.flush();
    });

    const [firing, resolved] = sent[0].concerns;
    assert.equal(firing.message?.length, 4096);
    assert.deepEqual(firing.data, { orderId: "o1" });
    assert.equal(resolved.message, undefined);
    assert.equal(resolved.data, undefined);
  });

  it("keeps scalar data values, drops non-scalar ones, and omits empty or over-budget data", async () => {
    const sent: IngestPayload[] = [];
    await withStartedReporter(makeOptions(), sent, async (reporter) => {
      reportConcern({
        key: "order.payment.failed",
        data: {
          orderId: "o-1",
          amount: 12.5,
          retry: true,
          reason: null,
          nested: { bad: true } as never,
          list: [1, 2] as never,
          missing: undefined as never,
          infinite: Number.POSITIVE_INFINITY,
        },
      });
      reportConcern({ key: "order.payment.failed", data: { nested: { bad: true } as never } });
      reportConcern({ key: "order.payment.failed", data: { blob: "x".repeat(9000) } });
      await reporter.flush();
    });

    const [scalars, empty, oversized] = sent[0].concerns;
    assert.deepEqual(scalars.data, { orderId: "o-1", amount: 12.5, retry: true, reason: null });
    assert.equal(empty.data, undefined);
    assert.equal(oversized.data, undefined);
  });

  it("keeps an own data key named __proto__ as plain JSON data", async () => {
    const sent: IngestPayload[] = [];
    await withStartedReporter(makeOptions(), sent, async (reporter) => {
      const data = JSON.parse('{"__proto__":"x","orderId":"o1"}') as Record<string, string>;
      reportConcern({ key: "order.payment.failed", data });
      await reporter.flush();
    });

    const concern = sent[0].concerns[0];
    assert.equal(JSON.stringify(concern.data), '{"__proto__":"x","orderId":"o1"}');
    assert.equal(concern.data?.orderId, "o1");
  });
});

describe("MonitorEventReporter concern batching", () => {
  const concern = (key: string): MonitoredConcernEvent => ({ key, state: "firing", severity: "medium" });

  it("caps concerns at maxBatchSize and ships the remainder in a follow-up batch", async () => {
    const sent: IngestPayload[] = [];
    const reporter = new MonitorEventReporter(
      makeOptions({ maxBatchSize: 2, maxQueueSize: 10 }),
      recordingTransport(sent),
    );

    reporter.enqueueConcern(concern("a.one"));
    reporter.enqueueConcern(concern("a.two"));
    // Reaching the cap auto-flushes synchronously; the third stays queued.
    reporter.enqueueConcern(concern("a.three"));
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(sent.length, 2);
    assert.deepEqual(
      sent[0].concerns.map((c) => c.key),
      ["a.one", "a.two"],
    );
    assert.deepEqual(
      sent[1].concerns.map((c) => c.key),
      ["a.three"],
    );
    assert.equal(reporter.pendingCount, 0);
  });

  it("counts concern events dropped by a full queue in droppedEvents", async () => {
    const sent: IngestPayload[] = [];
    const reporter = new MonitorEventReporter(
      makeOptions({ maxQueueSize: 1, maxBatchSize: 10 }),
      recordingTransport(sent),
    );

    reporter.enqueueConcern(concern("a.one"));
    reporter.enqueueConcern(concern("a.two"));
    await reporter.flush();

    assert.equal(sent[0].droppedEvents, 1);
    assert.deepEqual(
      sent[0].concerns.map((c) => c.key),
      ["a.one"],
    );
  });

  it("caps concern message length on the reporter enqueue path", async () => {
    const sent: IngestPayload[] = [];
    const reporter = new MonitorEventReporter(makeOptions(), recordingTransport(sent));
    reporter.enqueueConcern({ key: "a.one", state: "firing", severity: "low", message: "m".repeat(5000) });
    await reporter.flush();

    assert.equal(sent[0].concerns[0].message?.length, 4096);
  });
});
