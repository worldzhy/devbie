# @devbie/backend-monitor-sdk

[![npm version](https://img.shields.io/npm/v/@devbie/backend-monitor-sdk?style=flat-square)](https://www.npmjs.com/package/@devbie/backend-monitor-sdk)
[![license](https://img.shields.io/npm/l/@devbie/backend-monitor-sdk?style=flat-square)](https://github.com/worldzhy/devbie/blob/dev/LICENSE)
[![node](https://img.shields.io/node/v/@devbie/backend-monitor-sdk?style=flat-square)](https://www.npmjs.com/package/@devbie/backend-monitor-sdk)

Server-side monitoring SDK for Node.js backends: batches request metrics and
error events in memory and POSTs them to a monitor ingest endpoint.
Fire-and-forget with a bounded queue — monitoring never blocks or crashes the
host application.

- **Zero runtime dependencies** — plain `fetch`, works on any Node.js >= 20.
- **Bounded batching** — queue caps with drop counters, single in-flight
  flush, automatic flush on batch size and on `beforeExit`.
- **Loop-safe** — requests to the ingest endpoint itself are never monitored,
  so the reporter cannot amplify its own traffic.
- **Process-level errors** — `uncaughtException` (including default-mode
  unhandled rejections) is captured with an `AsyncLocalStorage` request
  correlation; when the SDK is the only listener it reproduces Node's default
  crash after a bounded best-effort flush.
- **Graceful drain** — `stop()` is async and flushes the remaining queue within
  a hard bound, so a graceful shutdown does not lose the last batch.
- **Self-observability** — every batch carries the reporter's cumulative
  `droppedEvents` / `failedBatches` counters (`runtime` labels the reporter family).
- **Error causes** — `Error.cause` chains are serialized into the error event's
  `cause` field (bounded depth and length).
- **Unmatched routes** — 404s without a route template get numeric/UUID path
  segments masked as `:id` in `route` (the raw `path` stays untouched).
- **Filter-phase observer** — `observeBackendMonitorException(error, status)`
  lets exception filters report failures the Nest interceptor never saw (e.g.
  guard-phase 5xx), deduped against interceptor-captured exceptions.
- **Business concerns** — `reportConcern({ key, message?, severity?, data? })`
  and `resolveConcern({ key })` let business code declare its own lifecycle
  events; they ride the same bounded queue and ingest batch.
- **Framework adapters** — native Express middleware in the main entry; the
  NestJS module/interceptor lives at `@devbie/backend-monitor-sdk/nest`.

## Requirements

- Node.js `>= 20`
- `@nestjs/*` peer dependencies only when using the `/nest` adapter

## Installation

```bash
npm install @devbie/backend-monitor-sdk
```

## Usage

### Express

```ts
import { MonitorEventReporter, createExpressMonitorMiddleware } from "@devbie/backend-monitor-sdk";

const reporter = new MonitorEventReporter({
  endpoint: "https://monitor.example.com/ingest",
  token: process.env.MONITOR_TOKEN!,
  appVersion: "1.4.2",
  env: "prod",
});

app.use(createExpressMonitorMiddleware(reporter));
```

### NestJS

```ts
import { BackendMonitorModule } from "@devbie/backend-monitor-sdk/nest";

@Module({
  imports: [
    BackendMonitorModule.forRoot({
      endpoint: "https://monitor.example.com/ingest",
      token: process.env.MONITOR_TOKEN!,
      appVersion: "1.4.2",
      env: "prod",
    }),
  ],
})
export class AppModule {}
```

### Business concerns

```ts
import { reportConcern, resolveConcern, type ConcernSeverity } from "@devbie/backend-monitor-sdk";

const severity: ConcernSeverity = "high";
reportConcern({
  key: "order.payment.failed", // <domain>.<event>, lowercase, . _ -
  severity, // info | low | medium | high | critical, defaults to medium
  message: "Payment gateway timed out",
  data: { orderId: "o-1", link: "https://app.example.com/orders/o-1" },
});

resolveConcern({ key: "order.payment.failed" });
```

Both functions are fire-and-forget: they no-op when monitoring is not started
and never throw. `data` is a shallow object (string / number / boolean / null)
serialized under 8192 bytes (over-limit data is omitted); its keys become
notification template variables and `data.link` is the conventional click URL.

## License

MIT
