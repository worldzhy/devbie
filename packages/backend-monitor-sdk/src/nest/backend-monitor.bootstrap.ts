import { resolveBackendMonitorOptions } from "../backend-monitor.options";
import { MonitorEventReporter } from "../backend-monitor.reporter";
import type { BackendMonitorOptions } from "../backend-monitor.types";
import { createExpressMonitorMiddleware } from "../express-monitor.middleware";
import { BackendMonitorInterceptor } from "./backend-monitor.interceptor";

/** Handle returned by startBackendMonitoring for lifecycle control. */
export interface BackendMonitoringHandle {
  /**
   * Releases the global singleton, detaches timers/process listeners and
   * flushes the remaining queue best-effort within a hard bound.
   */
  stop(): Promise<void>;
}

const GLOBAL_KEY = Symbol.for("@devbie/backend-monitor-sdk:bootstrap");

/**
 * Minimal app contract required by startBackendMonitoring. NestJS 12
 * narrowed INestApplication with platform-specific methods
 * (enableCsrfProtection, useSecurityHeaders) that NestExpressApplication
 * does not implement, so we accept a structural subset instead.
 */
export interface BackendMonitorApp {
  use(...args: unknown[]): unknown;
  useGlobalInterceptors(...args: unknown[]): unknown;
}

/**
 * Function-style wiring for hosts that bootstrap without registering a
 * monitoring Nest module (e.g. @devbie/newbie's NewbieFactory): creates one
 * reporter, starts its flush timer, and registers the request middleware plus
 * the error interceptor directly on the given app instance.
 *
 * MUST be called before app.listen(): global interceptors registered after
 * listen do not take effect.
 *
 * Idempotent via a global singleton, so watch-mode/HMR re-bootstrap does not
 * double-register. Returns null when `endpoint` or `token` is absent. Do not
 * combine with BackendMonitorModule.forRoot() in the same process —
 * registering both paths emits duplicate events.
 */
export function startBackendMonitoring(
  app: BackendMonitorApp,
  options: BackendMonitorOptions,
): BackendMonitoringHandle | null {
  if (!options.endpoint || !options.token) {
    return null;
  }

  const existing = (globalThis as Record<symbol, unknown>)[GLOBAL_KEY];
  if (existing) {
    return existing as BackendMonitoringHandle;
  }

  const reporter = new MonitorEventReporter(resolveBackendMonitorOptions(options));
  reporter.start();

  app.use(createExpressMonitorMiddleware(reporter));
  app.useGlobalInterceptors(new BackendMonitorInterceptor(reporter));

  const handle: BackendMonitoringHandle = {
    stop: () => {
      // Release the singleton synchronously so a re-bootstrap can wire a new
      // reporter while this one is still draining.
      delete (globalThis as Record<symbol, unknown>)[GLOBAL_KEY];
      return reporter.stop();
    },
  };

  (globalThis as Record<symbol, unknown>)[GLOBAL_KEY] = handle;
  return handle;
}
