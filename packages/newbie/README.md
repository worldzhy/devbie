# @devbie/newbie

[![npm version](https://img.shields.io/npm/v/@devbie/newbie?style=flat-square)](https://www.npmjs.com/package/@devbie/newbie)
[![node](https://img.shields.io/node/v/@devbie/newbie?style=flat-square)](https://www.npmjs.com/package/@devbie/newbie)
[![license](https://img.shields.io/npm/l/@devbie/newbie?style=flat-square)](https://github.com/worldzhy/devbie/blob/dev/LICENSE)

A batteries-included backend runtime built on [NestJS 11](https://nestjs.com/),
[Prisma 7](https://www.prisma.io/) and [Express 5](https://expressjs.com/).
Newbie gives you a production-ready bootstrap in one call — security middleware,
validation, cursor pagination pipes, a layered exception-filter chain, extended
Prisma access and optional self-reporting — without wiring it together yourself.

## Highlights

- **One-call bootstrap.** `NewbieFactory.create()` configures CORS, cookie and
  body parsing, a global `ValidationPipe`, Helmet (production) and Swagger
  (development), then starts the server.
- **Global framework module.** `FrameworkModule.forRoot()` installs config
  loading, rate limiting, `HttpModule`, a response-shaping interceptor and a
  five-layer exception-filter chain.
- **Extended Prisma.** Supply your generated `PrismaClient` and get a global
  `PrismaService` that supports extensions registered after module init.
- **Query pipes.** Cursor pagination, ordering and `select` / `include` /
  `where` parsing for Prisma-backed list endpoints.
- **Observability built in.** Graceful shutdown, watch-mode port-race recovery,
  and env-gated heartbeat, health, backend-monitor and module-hub reporting.

## Requirements

`@devbie/newbie` is a runtime library; NestJS, Prisma and Express are peer
dependencies so your project controls their versions:

| Peer dependency            | Version   |
| -------------------------- | --------- |
| `@nestjs/common`           | `^11.0.0` |
| `@nestjs/core`             | `^11.0.0` |
| `@nestjs/platform-express` | `^11.0.0` |
| `@nestjs/config`           | `^4.0.0`  |
| `@nestjs/swagger`          | `^11.0.0` |
| `@nestjs/throttler`        | `^6.0.0`  |
| `@nestjs/axios`            | `^4.0.0`  |
| `@prisma/client`           | `^7.0.0`  |
| `@prisma/adapter-pg`       | `^7.0.0`  |
| `express`                  | `^5.0.0`  |

## Install

```bash
npm install @devbie/newbie
```

The fastest way to get a working project is the companion CLI:

```bash
npx @devbie/newbie-cli create my-app
```

## Quick start

Register `FrameworkModule.forRoot()` in your root module and pass your generated
`PrismaClient` constructor:

```ts
// src/application/application.module.ts
import { Module } from "@nestjs/common";
import { FrameworkModule } from "@devbie/newbie";
import { PrismaClient } from "@generated/prisma/client";
import { ApplicationController } from "./application.controller";

@Module({
  imports: [FrameworkModule.forRoot({ prisma: { PrismaClient } })],
  controllers: [ApplicationController],
})
export class ApplicationModule {}
```

Bootstrap with `NewbieFactory`:

```ts
// src/main.ts
import { NewbieFactory } from "@devbie/newbie";
import { ApplicationModule } from "./application/application.module";

async function bootstrap(): Promise<void> {
  await NewbieFactory.create(ApplicationModule, {
    swagger: { title: "My API" },
  });
}

void bootstrap();
```

## Configuration

`NewbieFactory.create(rootModule, options)` — every field is optional:

| Option               | Type              | Default                                 | Description                                                                                                                                   |
| -------------------- | ----------------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `environment`        | `string`          | `ENVIRONMENT` or `development`          | `development` enables Swagger; `production` enables Helmet; `staging` behaves like production for proxy trust and shutdown but keeps Swagger. |
| `port`               | `number`          | `PORT` or `3000`                        | HTTP listen port.                                                                                                                             |
| `corsAllowedOrigins` | `string[]`        | `ALLOWED_ORIGINS`                       | Allowed CORS origins (credentials enabled).                                                                                                   |
| `bodyLimit`          | `string`          | `10mb`                                  | Maximum request body size.                                                                                                                    |
| `requestTimeout`     | `number`          | `60000`                                 | Request timeout in milliseconds.                                                                                                              |
| `keepAliveTimeout`   | `number`          | —                                       | Keep-alive timeout in milliseconds.                                                                                                           |
| `logger`             | `string[]`        | `LOG_LEVEL` or `['log','warn','error']` | NestJS log levels.                                                                                                                            |
| `swagger`            | `object \| false` | enabled in development                  | Swagger config (`title`, `description`, `version`, `path`, default path `/api`).                                                              |
| `portRaceRecovery`   | `boolean`         | `environment === "development"`         | Survive port races during `nest start --watch` under bind mounts.                                                                             |
| `shutdownTimeoutMs`  | `number`          | `10000`                                 | Grace period for in-flight requests on SIGTERM/SIGINT.                                                                                        |
| `cluster`            | `boolean`         | `false`                                 | Run one worker per available CPU core.                                                                                                        |

## What the framework wires

- `cookie-parser`, JSON and URL-encoded body parsers, and always-on `text/plain`
  parsing (monitor SDKs report via `navigator.sendBeacon`).
- CORS with credentials and the extended Express query parser. Routes decorated
  with `@AllowAnyOrigin()` answer `Access-Control-Allow-Origin: *` (preflight
  included); every other route keeps the origin whitelist.
- A global `ValidationPipe` with `transform` and `whitelist` enabled.
- Helmet in production; Swagger UI (cookie and bearer auth) elsewhere, including
  staging.
- A global throttler guard (10000 requests per second per endpoint by default).
- A response-shaping `HttpResponseInterceptor`.
- Exception filters in priority order: throttler → Prisma → newbie → HTTP →
  catch-all, so every failure gets a consistent error envelope.
- Env-gated reporters after listen: heartbeat (`HEARTBEAT_*`), module-hub
  (`MODULE_HUB_*`), backend monitor (`BACKEND_MONITOR_*`) and dependency health
  (`HEALTH_*`; checks always run, the POST is skipped when the endpoint is unset).
  Namespaced `NW_`-prefixed env keys win over the bare names.

## List endpoints and query pipes

Newbie ships pipes that translate query parameters into Prisma arguments:

| Pipe                           | Purpose                                        |
| ------------------------------ | ---------------------------------------------- |
| `WherePipe`                    | Parse a `where` query parameter into a filter. |
| `OrderByPipe`                  | Parse ordering parameters.                     |
| `SelectIncludePipe`            | Parse `select` and `include` parameters.       |
| `CursorPipe`, `CursorSlugPipe` | Keyset (cursor) pagination parameters.         |

Shared DTOs — `CommonListRequestDto`, `CommonListResponseDto`,
`CommonGetByStringIdRequestDto`, `CommonGetByNumberIdRequestDto` — keep list
endpoints consistent across modules. `@Cookies()` provides typed access to
request cookies.

## Environment variables

| Variable              | Used for                                                                             |
| --------------------- | ------------------------------------------------------------------------------------ |
| `ENVIRONMENT`         | `development`, `staging` or `production`.                                            |
| `PORT`                | HTTP listen port.                                                                    |
| `ALLOWED_ORIGINS`     | Comma-separated CORS origin list.                                                    |
| `LOG_LEVEL`           | Comma-separated NestJS log levels (e.g. `log,warn,error`).                           |
| `HEARTBEAT_*`         | Installation liveness reporting (`HEARTBEAT_ENDPOINT` + `HEARTBEAT_TOKEN`).          |
| `HEALTH_*`            | Dependency health snapshots (`HEALTH_ENDPOINT` + `HEALTH_TOKEN`).                    |
| `BACKEND_MONITOR_*`   | Request and error monitoring (`BACKEND_MONITOR_ENDPOINT` + `BACKEND_MONITOR_TOKEN`). |
| `MODULE_HUB_ENDPOINT` | Complete report URL, e.g. `https://api.example.com/module-hub/reports`.              |
| `MODULE_HUB_TOKEN`    | Token sent to the module hub.                                                        |

When both `MODULE_HUB_ENDPOINT` and `MODULE_HUB_TOKEN` are present, the
framework sends a full snapshot on boot and a ping every 60 seconds, posting to
`MODULE_HUB_ENDPOINT` verbatim. The public route is decided by the deployment
(prefix, gateway rewrite, own domain), so the reporter never appends or derives
a path. Reporting is fire-and-forget and never blocks startup.

## Related packages

- [`@devbie/newbie-cli`](https://www.npmjs.com/package/@devbie/newbie-cli) —
  scaffold projects and install modules from the newbie-modules registry.
- [`@devbie/newbie-clickhouse`](https://www.npmjs.com/package/@devbie/newbie-clickhouse),
  [`@devbie/newbie-mongo`](https://www.npmjs.com/package/@devbie/newbie-mongo),
  [`@devbie/newbie-redis`](https://www.npmjs.com/package/@devbie/newbie-redis) —
  shared datastore adapters.
- [`@devbie/heartbeat-sdk`](https://www.npmjs.com/package/@devbie/heartbeat-sdk),
  [`@devbie/health-sdk`](https://www.npmjs.com/package/@devbie/health-sdk) —
  liveness and health reporting.
- [`@devbie/backend-monitor-sdk`](https://www.npmjs.com/package/@devbie/backend-monitor-sdk)
  — request and error monitoring for Node.js services.

## License

[MIT](https://github.com/worldzhy/devbie/blob/dev/LICENSE)
