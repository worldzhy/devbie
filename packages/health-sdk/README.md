# @devbie/health-sdk

[![npm version](https://img.shields.io/npm/v/@devbie/health-sdk?style=flat-square)](https://www.npmjs.com/package/@devbie/health-sdk)
[![node](https://img.shields.io/node/v/@devbie/health-sdk?style=flat-square)](https://www.npmjs.com/package/@devbie/health-sdk)
[![license](https://img.shields.io/npm/l/@devbie/health-sdk?style=flat-square)](https://github.com/worldzhy/devbie/blob/dev/LICENSE)

Dependency health reporting for NestJS services. The SDK inspects your DI
container for the foundation services you actually wired up, checks them on a
fixed interval, and posts one aggregate snapshot to your health endpoint.

## Highlights

- **Zero configuration.** Known foundation services are detected automatically;
  nothing to register per dependency.
- **Fast and bounded.** Every check runs in parallel under a 1.5-second timeout,
  so a hung dependency reports `down` instead of stalling the report.
- **Zero runtime dependencies.** Uses the global `fetch`; runs on Node.js 20+.
- **Safe to leave running.** A duplicated call returns the existing handle,
  timers are `unref()`-ed, and network failures never crash or delay the app.

## Install

```bash
npm install @devbie/health-sdk
```

Node.js `>= 20` is required.

## Quick start

Pass the running Nest application instance after it is created:

```ts
import { startHealthReporting } from "@devbie/health-sdk";

const health = startHealthReporting(app, {
  endpoint: "https://monitor.example.com/health/report",
  token: process.env.HEALTH_TOKEN!,
  appVersion: "1.4.2",
  env: "production",
});

// On shutdown:
health.stop();
```

If your app runs on `@devbie/newbie`, `NewbieFactory` already starts this SDK
from `HEALTH_ENDPOINT` and `HEALTH_TOKEN` — do not call it a second time.

## Configuration

| Option           | Type     | Default | Description                                                                                   |
| ---------------- | -------- | ------- | --------------------------------------------------------------------------------------------- |
| `endpoint`       | `string` | —       | Full snapshot URL. When empty, checks still run but nothing is posted (useful for debugging). |
| `token`          | `string` | —       | Installation token, sent as `X-Health-Token`. Required with `endpoint` to enable posting.     |
| `intervalMs`     | `number` | `30000` | Time between reports, in milliseconds.                                                        |
| `initialDelayMs` | `number` | `10000` | Delay before the first check, giving dependencies time to connect.                            |
| `appVersion`     | `string` | —       | Deployed application version (git SHA or semver), self-reported.                              |
| `env`            | `string` | —       | Self-reported deployment environment, e.g. `production`.                                      |
| `instanceId`     | `string` | —       | Self-reported instance identifier (hostname, EC2 instance ID, ...).                           |

## Detected services

The SDK scans the Nest DI container by constructor name and creates an indicator
only for services present in the running app:

| Service                 | Check                               | Indicator name |
| ----------------------- | ----------------------------------- | -------------- |
| `PrismaService`         | `$queryRaw` connectivity query      | `prisma`       |
| `MongoModelRegistry`    | MongoDB admin `ping`                | `mongo`        |
| `ClickHouseService`     | ClickHouse `ping`                   | `clickhouse`   |
| `RedisService`          | Redis `PING`                        | `redis`        |
| `AwsCredentialsService` | AWS default credential availability | `aws-identity` |

## Report format

Each tick issues:

```
POST {endpoint}
X-Health-Token: {token}
Content-Type: application/json
```

```json
{
  "appVersion": "1.4.2",
  "env": "production",
  "status": "ok",
  "info": {
    "prisma": { "status": "up" },
    "redis": { "status": "up" }
  }
}
```

`status` is `"ok"` when every indicator is up and `"error"` when at least one is
down. A failing indicator includes a `message`. Runtime fields (`appVersion`,
`env`, `instanceId`) are included only when supplied. Requests time out after
10 seconds; failures are swallowed silently.

## Custom indicators

Run your own named checks with `runCheck()`. Each check gets the shared
timeout, and a throw or timeout becomes `{ status: "down", message }`:

```ts
import { runCheck, type NamedHealthIndicator } from "@devbie/health-sdk";

const custom: NamedHealthIndicator = {
  name: "queue",
  async check() {
    return { status: "up" };
  },
};

const result = await runCheck([custom]);
// { status: "ok", info: { queue: { status: "up" } } }
```

Indicator factories (`createPrismaIndicator`, `createMongoIndicator`,
`createClickHouseIndicator`, `createRedisIndicator`,
`createAwsIdentityIndicator`) are also exported if you need to build a custom
registry against already-resolved service instances.

## API

| Export                               | Description                                                |
| ------------------------------------ | ---------------------------------------------------------- |
| `startHealthReporting(app, options)` | Start the reporting loop; returns `{ stop() }`.            |
| `runCheck(indicators, timeoutMs?)`   | Run named indicators in parallel; default timeout 1500 ms. |
| `KNOWN_INDICATORS`                   | Built-in constructor-name → indicator-factory registry.    |
| `scanKnownServices(app, names)`      | Scan the DI container for matching service instances.      |
| `create*Indicator`                   | Individual indicator factories.                            |
| `VERSION`                            | Published package version.                                 |

TypeScript types: `HealthReportingOptions`, `HealthReportingHandle`,
`HealthCheckResult`, `NamedHealthIndicator`, `KnownIndicator`,
`HealthIndicatorEntry`, `NestAppLike`.

## Related packages

- [`@devbie/newbie`](https://www.npmjs.com/package/@devbie/newbie) — wires this
  SDK automatically in `NewbieFactory`.
- [`@devbie/newbie-clickhouse`](https://www.npmjs.com/package/@devbie/newbie-clickhouse),
  [`@devbie/newbie-mongo`](https://www.npmjs.com/package/@devbie/newbie-mongo),
  [`@devbie/newbie-redis`](https://www.npmjs.com/package/@devbie/newbie-redis) —
  datastore adapters whose health probes are detected.

## License

MIT
