# @devbie/newbie-redis

[![npm version](https://img.shields.io/npm/v/@devbie/newbie-redis?style=flat-square)](https://www.npmjs.com/package/@devbie/newbie-redis)
[![node](https://img.shields.io/node/v/@devbie/newbie-redis?style=flat-square)](https://www.npmjs.com/package/@devbie/newbie-redis)
[![license](https://img.shields.io/npm/l/@devbie/newbie-redis?style=flat-square)](https://github.com/worldzhy/devbie/blob/dev/LICENSE)

Shared Redis adapter for [Newbie](https://www.npmjs.com/package/@devbie/newbie)
(NestJS) applications. One module owns the single `ioredis` connection for the
whole app and treats Redis as an optional dependency.

## Highlights

- **One shared connection.** Created lazily from configuration, closed on
  shutdown.
- **Optional by design.** Without a configured host, no connection is opened and
  `isConfigured()` returns `false` so callers can fall back to memory.
- **No hung commands.** A 5-second command timeout and disabled offline queueing
  make commands fail fast during an outage.
- **Health probe included.** `health()` is picked up automatically by
  `@devbie/health-sdk`.

## Install

```bash
npm install @devbie/newbie-redis
```

Node.js `>= 20` is required. Peer dependencies provided by your app:
`@devbie/newbie`, `@nestjs/common`, `@nestjs/config`.

## Configuration

| Config key               | Standard env variable | Default |
| ------------------------ | --------------------- | ------- |
| `modules.redis.host`     | `REDIS_HOST`          | —       |
| `modules.redis.password` | `REDIS_PASSWORD`      | —       |

Port and database index are fixed in code (`6379`, database `0`); only host and
password are configurable.

## Quick start

### 1. Import the module once

`RedisModule` is global; register it in your root module or generated
`ModulesModule`:

```ts
import { Module } from "@nestjs/common";
import { RedisModule } from "@devbie/newbie-redis";

@Module({
  imports: [RedisModule],
})
export class ModulesModule {}
```

### 2. Use the shared connection

Check `isConfigured()` before using Redis, and namespace your own keys (for
example `rate-limit:<scope>:<id>`):

```ts
import { Injectable } from "@nestjs/common";
import { RedisService } from "@devbie/newbie-redis";

@Injectable()
export class CacheService {
  constructor(private readonly redis: RedisService) {}

  async getValue(key: string): Promise<string | null> {
    if (!this.redis.isConfigured()) return null;
    return this.redis.getClient().get(key);
  }
}
```

`getClient()` throws when Redis is not configured — guard with
`isConfigured()` or handle the error. The client uses:

- a 5-second command timeout,
- `maxRetriesPerRequest: 1`,
- offline queueing disabled: commands issued while disconnected reject
  immediately.

## Health check

```ts
const health = await redisService.health();
// { ok: true } | { ok: false, detail: "..." }
```

An unconfigured resource reports
`{ ok: false, detail: "REDIS_HOST is not configured" }`. `@devbie/health-sdk`
detects `RedisService` automatically. Redis holds live state only, so
`migrate()` returns `{ applied: [] }`.

## API

| Export            | Description                                               |
| ----------------- | --------------------------------------------------------- |
| `RedisModule`     | Global Nest module owning the connection.                 |
| `RedisService`    | `isConfigured()`, `getClient()`, `health()`, `migrate()`. |
| `DATASTORE_REDIS` | Injection token for the service.                          |

## Related packages

- [`@devbie/newbie`](https://www.npmjs.com/package/@devbie/newbie) — Newbie
  backend framework runtime.
- [`@devbie/health-sdk`](https://www.npmjs.com/package/@devbie/health-sdk) —
  dependency health reporting.

## License

[MIT](https://github.com/worldzhy/devbie/blob/dev/LICENSE)
