import type { NextFunction, Request, Response } from "express";
import { randomUUID } from "node:crypto";
import type { MonitorEventReporter } from "./backend-monitor.reporter";
import { runWithMonitorContext, type MonitorRequestContext } from "./request-context";
import {
  getMonitorMeta,
  isMonitoringTraffic,
  normalizeUnmatchedRoute,
  routeTemplate,
  safePathname,
  setMonitorMeta,
} from "./request-meta.util";

/** Signature of the created handler; directly compatible with app.use(). */
export type ExpressMonitorMiddleware = (request: Request, response: Response, next: NextFunction) => void;

/**
 * Creates a native Express middleware that collects one request metric per
 * inbound HTTP request.
 *
 * Runs on every route but is registered only when endpoint+token are
 * configured.
 * All capture work happens on response 'finish' and consists of object
 * allocation plus a bounded queue push — it never performs I/O and never
 * throws into the application's response path.
 *
 * Requests that already carry monitor meta (the middleware applied twice by
 * misconfiguration) are skipped, so one request yields at most one metric.
 * Framework-less hosts register it directly (app.use(...)); the Nest adapter
 * wraps it in BackendMonitorMiddleware for the Nest middleware pipeline.
 */
export function createExpressMonitorMiddleware(reporter: MonitorEventReporter): ExpressMonitorMiddleware {
  return (request, response, next) => {
    let context: MonitorRequestContext | null = null;
    try {
      // Break the self-reporting loop: ingest calls (tagged or on the ingest
      // path) are not themselves monitored, and requests another middleware
      // instance already owns are left to that instance.
      if (!isMonitoringTraffic(request) && !getMonitorMeta(request)) {
        const startDate = new Date();
        const path = safePathname(request);
        const method = request.method.toUpperCase();
        context = {
          requestId: randomUUID(),
          route: "",
          path,
          method,
          ip: request.ip,
          userAgent: request.headers["user-agent"],
        };
        // Request-scoped metadata stays on the request object for the Nest
        // error interceptor, which correlates exceptions thrown in handlers.
        setMonitorMeta(request, { requestId: context.requestId, startDate });

        const monitorContext = context;
        response.once("finish", () => {
          try {
            // The route template is only resolvable after routing, so backfill
            // it into the shared async context before shipping the request row.
            // Unmatched routes (404s) have no template; mask ids in the pathname
            // so aggregation still groups equivalent requests.
            monitorContext.route = routeTemplate(request) || normalizeUnmatchedRoute(path);
            reporter.enqueueRequest({
              requestId: monitorContext.requestId,
              route: monitorContext.route,
              path,
              method,
              statusCode: response.statusCode,
              requestAt: startDate.toISOString(),
              responseAt: new Date().toISOString(),
              ip: monitorContext.ip,
              userAgent: monitorContext.userAgent,
            });
          } catch {
            // Monitoring must never interfere with the host's response path.
          }
        });
      }
    } catch {
      // Setup failures fall back to a plain pass-through.
      context = null;
    }

    if (!context) {
      next();
      return;
    }
    // Bind the context to the async chain so process-level errors originating
    // from this request (fire-and-forget promises, detached timers) keep the
    // correlation id when they are captured later.
    runWithMonitorContext(context, () => next());
  };
}
