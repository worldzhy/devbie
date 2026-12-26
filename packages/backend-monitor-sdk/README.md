# @devbie/backend-monitor-sdk

[![npm version](https://img.shields.io/npm/v/@devbie/backend-monitor-sdk?style=flat-square)](https://www.npmjs.com/package/@devbie/backend-monitor-sdk)
[![node](https://img.shields.io/node/v/@devbie/backend-monitor-sdk?style=flat-square)](https://www.npmjs.com/package/@devbie/backend-monitor-sdk)
[![license](https://img.shields.io/npm/l/@devbie/backend-monitor-sdk?style=flat-square)](https://github.com/worldzhy/devbie/blob/dev/LICENSE)

Request and error monitoring for Node.js services. The SDK captures HTTP
metrics, unhandled exceptions and business events in memory, batches them, and
posts them to your monitor endpoint — without blocking requests or crashing the
host process.

## Highlights

- **Zero runtime dependencies.** Uses the global `fetch`; runs on Node.js 20+.
- **Safe by construction.** A bounded queue drops new events under overflow,
  failed batches are counted and discarded, and SDK calls never throw into
  application code.
- **Requests, errors and business events.** Request metrics, handler exceptions,
  process-level `uncaughtException`, `Error.cause` chains and
  `reportConcern()` / `resolveConcern()` lifecycle events.
- **Framework adapters included.** Express middleware in the root entry; a
  NestJS module and interceptor at `@devbie/backend-monitor-sdk/nest`.
- **Graceful shutdown.** `stop()` detaches listeners and drains the queue within
  a hard bound, so the last batch survives a normal exit.

## Install

```bash
npm install @devbie/backend-monitor-sdk
```

Node.js `>= 20` is required. `@nestjs/*`, `express` and `rxjs` are optional
peer dependencies, needed only when you use the `/nest` adapter.

## Quick start

### NestJS

```ts
import { BackendMonitorModule } from "@devbie/backend-monitor-sdk/nest";

@Module({
  imports: [
    BackendMonitorModule.forRoot({
      endpoint: process.env.BACKEND_MONITOR_ENDPOINT ?? "",
      token: process.env.BACKEND_MONITOR_TOKEN ?? "",
      appVersion: "1.4.2",
      env: "production",
    }),
  ],
})
export class AppModule {}
```

`forRoot()` registers one global module that records every request, captures
handler exceptions with the same request correlation id, and starts/stops the
reporter with the Nest lifecycle. When `endpoint` or `token` is empty, nothing
is installed — no middleware, no interceptor, no timer.

If you bootstrap without a Nest module, wire it manually before `app.listen()`:

```ts
import { startBackendMonitoring } from "@devbie/backend-monitor-sdk/nest";

const handle = startBackendMonitoring(app, { endpoint, token });
// On shutdown: await handle?.stop();
```

Do not combine `startBackendMonitoring()` and `BackendMonitorModule.forRoot()` in
the same process — requests would be reported twice.

### Express

```ts
import { MonitorEventReporter, createExpressMonitorMiddleware } from "@devbie/backend-monitor-sdk";

const reporter = new MonitorEventReporter({
  endpoint: "https://monitor.example.com/backend-monitor/ingest",
  token: process.env.MONITOR_TOKEN!,
  appVersion: "1.4.2",
  env: "production",
});

reporter.start();
app.use(createExpressMonitorMiddleware(reporter));

// On graceful shutdown:
await reporter.stop();
```

`start()` begins the flush timer and process-level error capture; without it,
events only leave when the queue reaches `maxBatchSize`.

## Configuration

All options are shared by `MonitorEventReporter` and
`BackendMonitorModule.forRoot()`:

| Option            | Type     | Default         | Description                                                                              |
| ----------------- | -------- | --------------- | ---------------------------------------------------------------------------------------- |
| `endpoint`        | `string` | —               | **Required.** Full ingest URL; posted verbatim.                                          |
| `token`           | `string` | —               | **Required.** Installation report token, sent as `X-Backend-Monitor-Token`.              |
| `env`             | `string` | `ENVIRONMENT`   | Deployment environment label (`production`, `staging`, ...).                             |
| `appVersion`      | `string` | —               | Application version label.                                                               |
| `instanceId`      | `string` | `os.hostname()` | Reporting instance identifier.                                                           |
| `runtime`         | `string` | —               | Reporter family label (for example `newbie`); omitted when empty.                        |
| `flushIntervalMs` | `number` | `5000`          | Flush interval in milliseconds.                                                          |
| `maxBatchSize`    | `number` | `500`           | Events of each kind sent in one ingest request; reaching it triggers an immediate flush. |
| `maxQueueSize`    | `number` | `2000`          | Hard cap on the in-memory queue; when exceeded, new events are dropped and counted.      |

## What is captured

- **Requests** — one metric per inbound request: route template, path, method,
  status code, timestamps, IP and user agent. Unmatched routes (404s) normalize
  numeric and UUID path segments to `:id` in `route`; the raw `path` is kept.
- **Errors** — exceptions thrown in handlers carry the `requestId`, serialized
  `Error.cause` chain and stack. Process-level `uncaughtException` (including
  unhandled rejections in Node's default mode) is captured with the request
  context when one is active.
- **Business concerns** — `reportConcern()` and `resolveConcern()` let business
  code publish its own lifecycle events through the same queue.
- **Self-observability** — every batch carries the reporter's cumulative
  `droppedEvents`, `failedBatches` and `runtime`.

Monitoring never loops on itself: ingest calls are excluded, and ingest requests
time out after 10 seconds. When the SDK is the only `uncaughtException`
listener, it reproduces Node's default crash after a bounded best-effort flush;
if the application already has its own listener, it only records the error.

## Guides

### Report errors caught by exception filters

The interceptor sees exceptions thrown inside route handlers. Exceptions raised
in guards or handled by a custom filter can be reported from the filter —
duplicates are deduplicated by object identity:

```ts
import { observeBackendMonitorException } from "@devbie/backend-monitor-sdk";

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    if (status >= 500) observeBackendMonitorException(exception, status);
    // ...normal response handling
  }
}
```

### Report business concerns

```ts
import { reportConcern, resolveConcern } from "@devbie/backend-monitor-sdk";

reportConcern({
  key: "order.payment.failed", // <domain>.<event>: lowercase, . _ -
  severity: "high", // info | low | medium | high | critical (default: medium)
  message: "Payment gateway timed out",
  data: { orderId: "o-1", link: "https://app.example.com/orders/o-1" },
});

resolveConcern({ key: "order.payment.failed" });
```

Both helpers are fire-and-forget: they no-op when monitoring is not started and
never throw. `data` is a shallow object of string / number / boolean / null
values serialized under 8192 bytes (over-limit data is omitted). Its keys become
notification template variables; `data.link` is the conventional click URL.

## API

Root entry, `@devbie/backend-monitor-sdk`:

| Export                                                                       | Description                                                   |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `MonitorEventReporter`                                                       | Reporter with `start()`, `stop()`, and event enqueue methods. |
| `createExpressMonitorMiddleware`                                             | Express middleware bound to a reporter.                       |
| `reportConcern`, `resolveConcern`                                            | Report / resolve a business concern.                          |
| `observeBackendMonitorException`                                             | Report an exception seen by an exception filter.              |
| `CONCERN_SEVERITIES`, `isConcernSeverity`                                    | Concern severity vocabulary and guard.                        |
| `BackendMonitorOptions`, `MonitoredRequestEvent`, `MonitoredErrorEvent`, ... | TypeScript types.                                             |
| `VERSION`                                                                    | Published package version.                                    |

Nest adapter, `@devbie/backend-monitor-sdk/nest`:

| Export                      | Description                                             |
| --------------------------- | ------------------------------------------------------- |
| `BackendMonitorModule`      | `forRoot(options)` dynamic module; global when enabled. |
| `startBackendMonitoring`    | Function-style wiring for manual bootstraps.            |
| `BackendMonitorMiddleware`  | Nest middleware wrapper around the Express middleware.  |
| `BackendMonitorInterceptor` | Global interceptor capturing handler exceptions.        |

## License

MIT
