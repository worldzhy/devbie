import type { Request } from "express";

/** Per-request probe metadata attached to the Express request object. */
export interface MonitorRequestMeta {
  requestId: string;
  startDate: Date;
}

const META_KEY = Symbol.for("@devbie/backend-monitor-sdk:meta");

/**
 * Ingest path; traffic on it is the probe's own and must never be recorded.
 *
 * Known limitation: the probe is protocol-agnostic and does not know the
 * host's Nest `globalPrefix`. If a host mounts all routes under a prefix
 * (e.g. `/api`), the literal path check below misses the self-loop; the
 * `X-Backend-Monitor` loop-guard header remains the authoritative guard.
 */
export const INGEST_PATH = "/backend-monitor/ingest";

/** Loop-guard header set by the reporter on every outgoing ingest call. */
export const LOOP_GUARD_HEADER = "x-backend-monitor";

/** Attaches probe metadata to the request. */
export function setMonitorMeta(request: Request, meta: MonitorRequestMeta): void {
  Object.defineProperty(request, META_KEY, {
    value: meta,
    enumerable: false,
    writable: false,
    configurable: false,
  });
}

/** Reads probe metadata; undefined for skipped (loop) requests. */
export function getMonitorMeta(request: Request): MonitorRequestMeta | undefined {
  return (request as unknown as Record<symbol, unknown>)[META_KEY] as MonitorRequestMeta | undefined;
}

/**
 * Whether the inbound request is part of the monitoring pipeline itself:
 * either explicitly tagged by an outgoing reporter call, or hitting the
 * ingest path directly. Recording either would self-amplify traffic.
 */
export function isMonitoringTraffic(request: Request): boolean {
  if (request.headers[LOOP_GUARD_HEADER]) return true;
  // originalUrl is stable across nested router mounts, unlike req.path.
  const pathname = safePathname(request);
  return pathname === INGEST_PATH || pathname.startsWith(`${INGEST_PATH}/`);
}

/**
 * Pathname without query string. Uses originalUrl rather than Express's
 * req.path: Nest mounts consumer middleware on an inner router, where req.path
 * is temporarily rewritten relative to the mount point when the middleware
 * runs. originalUrl stays equal to the full, unrewritten request URL for the
 * whole lifetime of the request. Query strings may carry tokens or phone
 * numbers and must never leave the process.
 */
export function safePathname(request: Request): string {
  return (request.originalUrl ?? request.url ?? "").split("?")[0];
}

/**
 * Express route template, e.g. /users/:id. Empty string for unmatched routes
 * (404s). Combines the mount base with the matched route pattern.
 */
export function routeTemplate(request: Request): string {
  const pattern = (request.route?.path as string | undefined) ?? "";
  return `${request.baseUrl ?? ""}${pattern}`;
}

/** Path segments that look like identifiers (UUID or pure digits). */
const ID_SEGMENT_RE = /^(?:\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/**
 * Route template fallback for unmatched requests (404s): masks numeric and
 * UUID path segments as `:id` so aggregation does not split on ids. The `path`
 * column keeps the original pathname; matched routes are not touched.
 */
export function normalizeUnmatchedRoute(pathname: string): string {
  if (!pathname) return "";
  return pathname
    .split("/")
    .map((segment) => (ID_SEGMENT_RE.test(segment) ? ":id" : segment))
    .join("/");
}
