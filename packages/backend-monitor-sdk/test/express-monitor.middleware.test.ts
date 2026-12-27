import assert from "node:assert/strict";
import type { NextFunction, Request, Response } from "express";
import { describe, it } from "node:test";

import type { MonitorEventReporter } from "../src/backend-monitor.reporter";
import type { MonitoredRequestEvent } from "../src/backend-monitor.types";
import { createExpressMonitorMiddleware } from "../src/express-monitor.middleware";
import { currentMonitorContext, type MonitorRequestContext } from "../src/request-context";
import { INGEST_PATH, LOOP_GUARD_HEADER } from "../src/request-meta.util";

interface MockResponse extends Partial<Response> {
  statusCode: number;
  emitFinish: () => void;
}

function mockRequest(shape: Record<string, unknown>): Request {
  return {
    method: "get",
    headers: {},
    originalUrl: "/users/1",
    ip: "127.0.0.1",
    baseUrl: "",
    route: { path: "/users/:id" },
    ...shape,
  } as unknown as Request;
}

function mockResponse(statusCode = 200): MockResponse {
  const handlers: Record<string, () => void> = {};
  const response: MockResponse = {
    statusCode,
    on(event: string, listener: () => void) {
      handlers[event] = listener;
      return response as Response;
    },
    once(event: string, listener: () => void) {
      handlers[event] = listener;
      return response as Response;
    },
    emitFinish() {
      handlers["finish"]?.();
    },
  };
  return response;
}

function mockNext(): { next: NextFunction; called: () => boolean } {
  let called = false;
  return {
    next: (() => {
      called = true;
    }) as NextFunction,
    called: () => called,
  };
}

describe("createExpressMonitorMiddleware", () => {
  it("captures one request event when the response finishes", () => {
    const captured: MonitoredRequestEvent[] = [];
    const reporter = {
      enqueueRequest: (event: MonitoredRequestEvent) => captured.push(event),
    } as unknown as MonitorEventReporter;
    const middleware = createExpressMonitorMiddleware(reporter);
    const request = mockRequest({ headers: { "user-agent": "agent/1.0" } });
    const response = mockResponse(201);
    const { next, called } = mockNext();

    middleware(request, response as Response, next);
    assert.equal(called(), true);

    response.emitFinish();

    assert.equal(captured.length, 1);
    assert.equal(captured[0].method, "GET");
    assert.equal(captured[0].route, "/users/:id");
    assert.equal(captured[0].path, "/users/1");
    assert.equal(captured[0].statusCode, 201);
    assert.equal(captured[0].ip, "127.0.0.1");
    assert.equal(captured[0].userAgent, "agent/1.0");
    assert.ok(captured[0].requestId.length > 0);
  });

  it("binds the request context to the async chain for process-level correlation", async () => {
    const captured: MonitoredRequestEvent[] = [];
    const reporter = {
      enqueueRequest: (event: MonitoredRequestEvent) => captured.push(event),
    } as unknown as MonitorEventReporter;
    const middleware = createExpressMonitorMiddleware(reporter);
    const request = mockRequest({ ip: "10.0.0.7", method: "post" });
    const response = mockResponse();

    const observed = await new Promise<MonitorRequestContext | undefined>((resolve) => {
      middleware(
        request,
        response as Response,
        (() => {
          setImmediate(() => resolve(currentMonitorContext()));
        }) as NextFunction,
      );
    });

    assert.ok(observed);
    assert.equal(observed?.path, "/users/1");
    assert.equal(observed?.method, "POST");
    assert.equal(observed?.ip, "10.0.0.7");

    response.emitFinish();
    assert.equal(captured.length, 1);
    assert.equal(observed?.requestId, captured[0].requestId);
    // The route template is backfilled once routing resolved.
    assert.equal(observed?.route, "/users/:id");
  });

  it("normalizes the route of an unmatched request while keeping the raw path", () => {
    const captured: MonitoredRequestEvent[] = [];
    const reporter = {
      enqueueRequest: (event: MonitoredRequestEvent) => captured.push(event),
    } as unknown as MonitorEventReporter;
    const middleware = createExpressMonitorMiddleware(reporter);
    const request = mockRequest({
      originalUrl: "/orders/123/items/550e8400-e29b-41d4-a716-446655440000",
      route: undefined,
    });
    const response = mockResponse(404);

    middleware(request, response as Response, mockNext().next);
    response.emitFinish();

    assert.equal(captured.length, 1);
    assert.equal(captured[0].route, "/orders/:id/items/:id");
    assert.equal(captured[0].path, "/orders/123/items/550e8400-e29b-41d4-a716-446655440000");
    assert.equal(captured[0].statusCode, 404);
  });

  it("skips ingest-path traffic entirely so the probe never records itself", () => {
    const captured: MonitoredRequestEvent[] = [];
    const reporter = {
      enqueueRequest: (event: MonitoredRequestEvent) => captured.push(event),
    } as unknown as MonitorEventReporter;
    const middleware = createExpressMonitorMiddleware(reporter);
    const { next, called } = mockNext();

    middleware(mockRequest({ originalUrl: INGEST_PATH }), mockResponse() as Response, next);
    assert.equal(called(), true);
    assert.equal(captured.length, 0);
  });

  it("skips traffic tagged with the loop-guard header", () => {
    const captured: MonitoredRequestEvent[] = [];
    const reporter = {
      enqueueRequest: (event: MonitoredRequestEvent) => captured.push(event),
    } as unknown as MonitorEventReporter;
    const middleware = createExpressMonitorMiddleware(reporter);

    middleware(mockRequest({ headers: { [LOOP_GUARD_HEADER]: "1" } }), mockResponse() as Response, mockNext().next);

    assert.equal(captured.length, 0);
  });

  it("skips a request another middleware instance already owns (double registration)", () => {
    const captured: MonitoredRequestEvent[] = [];
    const reporter = {
      enqueueRequest: (event: MonitoredRequestEvent) => captured.push(event),
    } as unknown as MonitorEventReporter;
    const middleware = createExpressMonitorMiddleware(reporter);
    const request = mockRequest({});
    const response = mockResponse();
    const first = mockNext();
    const second = mockNext();

    middleware(request, response as Response, first.next);
    assert.doesNotThrow(() => middleware(request, response as Response, second.next));

    assert.equal(first.called(), true);
    assert.equal(second.called(), true);
    response.emitFinish();
    assert.equal(captured.length, 1);
  });

  it("passes the request through when capture setup fails", () => {
    const reporter = {
      enqueueRequest: () => {
        throw new Error("must not be reached");
      },
    } as unknown as MonitorEventReporter;
    const middleware = createExpressMonitorMiddleware(reporter);
    const request = mockRequest({});
    Object.defineProperty(request, "originalUrl", {
      get() {
        throw new Error("broken request");
      },
    });
    const { next, called } = mockNext();

    assert.doesNotThrow(() => middleware(request, mockResponse() as Response, next));
    assert.equal(called(), true);
  });

  it("swallows reporter failures on finish so the response path stays unaffected", () => {
    const reporter = {
      enqueueRequest: () => {
        throw new Error("boom");
      },
    } as unknown as MonitorEventReporter;
    const middleware = createExpressMonitorMiddleware(reporter);
    const response = mockResponse();

    middleware(mockRequest({}), response as Response, mockNext().next);

    assert.doesNotThrow(() => response.emitFinish());
  });
});
