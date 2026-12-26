# @devbie/heartbeat-sdk

[![npm version](https://img.shields.io/npm/v/@devbie/heartbeat-sdk?style=flat-square)](https://www.npmjs.com/package/@devbie/heartbeat-sdk)
[![node](https://img.shields.io/node/v/@devbie/heartbeat-sdk?style=flat-square)](https://www.npmjs.com/package/@devbie/heartbeat-sdk)
[![license](https://img.shields.io/npm/l/@devbie/heartbeat-sdk?style=flat-square)](https://github.com/worldzhy/devbie/blob/dev/LICENSE)

A tiny liveness client for Node.js services. Start it once and it posts a ping
to your heartbeat server immediately, then on a fixed interval.

## Highlights

- **Zero runtime dependencies.** One source file and the global `fetch`.
- **Idempotent.** Calling `startHeartbeat()` twice returns the same handle.
- **Non-intrusive.** The timer is `unref()`-ed, requests time out after 10
  seconds, and network failures are silently ignored.
- **Outbound only.** No listener, no command channel, no environment or file
  reads beyond the options you pass.

## Install

```bash
npm install @devbie/heartbeat-sdk
```

Node.js `>= 20` is required.

## Quick start

```ts
import { startHeartbeat } from "@devbie/heartbeat-sdk";

const heartbeat = startHeartbeat({
  endpoint: "https://heartbeat.example.com/heartbeat/ping",
  token: process.env.HEARTBEAT_TOKEN!,
  appVersion: "1.4.2",
  env: "production",
  instanceId: "ip-172-31-0-1",
});

// On shutdown:
heartbeat.stop();
```

## Configuration

| Option       | Type     | Default | Description                                                             |
| ------------ | -------- | ------- | ----------------------------------------------------------------------- |
| `endpoint`   | `string` | —       | **Required.** Full heartbeat URL; posted verbatim, no path is appended. |
| `token`      | `string` | —       | **Required.** Installation token, sent as `X-Heartbeat-Token`.          |
| `intervalMs` | `number` | `30000` | Interval between pings, in milliseconds.                                |
| `appVersion` | `string` | —       | Application version (git SHA or semver), self-reported.                 |
| `env`        | `string` | —       | Deployment environment, e.g. `production`.                              |
| `instanceId` | `string` | —       | Instance identifier (hostname, EC2 instance ID, ...), self-reported.    |

`startHeartbeat()` returns `{ stop() }`, which stops the loop and releases the
process-wide singleton.

## Server contract

Each tick issues:

```
POST {endpoint}
X-Heartbeat-Token: {token}
Content-Type: application/json
```

The JSON body is omitted entirely when no optional metadata is supplied;
otherwise it contains only the fields you passed:

```json
{
  "appVersion": "1.4.2",
  "env": "production",
  "instanceId": "ip-172-31-0-1"
}
```

The token alone identifies the installation, so the server resolves it from the
header. The response is ignored.

## Security and privacy

This SDK is a liveness probe, not a remote operations channel:

- **No inbound surface.** It opens no port and makes only the outbound `POST`
  above.
- **No command channel.** The response body is never read.
- **No implicit data collection.** It reads no environment variables, files,
  process details or network topology. Payload fields are only the values you
  pass explicitly, and all are optional.
- **Verifiable.** Audit time is a single source file; capture the wire with
  `tcpdump` or `mitmproxy` if you need proof.
- **Clean removal.** Delete the `startHeartbeat()` call and nothing remains: no
  process, no hooks, no local state.
- **Fail-safe.** Network errors are swallowed; pings never crash or delay the
  host.

If your policy disallows external reporting, point `endpoint` at your own
server or simply do not call `startHeartbeat()`.

## Framework integration

Both Devbie project templates start the heartbeat automatically, gated by
environment variables so unenrolled projects stay a no-op:

- **Newbie (NestJS)** — `main.ts` starts it when `HEARTBEAT_ENDPOINT` and
  `HEARTBEAT_TOKEN` are set.
- **Fewbie (Next.js)** — `instrumentation.ts` imports and starts it in the
  Node.js runtime only.

```ts
import { startHeartbeat } from "@devbie/heartbeat-sdk";

const endpoint = process.env.HEARTBEAT_ENDPOINT;
const token = process.env.HEARTBEAT_TOKEN;
if (endpoint && token) {
  startHeartbeat({ endpoint, token });
}
```

## API

| Export                                | Description                           |
| ------------------------------------- | ------------------------------------- |
| `startHeartbeat(options)`             | Start the loop; returns `{ stop() }`. |
| `HeartbeatOptions`, `HeartbeatHandle` | TypeScript types.                     |
| `VERSION`                             | Published package version.            |

## Related packages

- [`@devbie/newbie`](https://www.npmjs.com/package/@devbie/newbie) — Newbie
  backend framework runtime.
- [`@devbie/health-sdk`](https://www.npmjs.com/package/@devbie/health-sdk) —
  dependency health snapshots.
- [`@devbie/frontend-monitor-sdk`](https://www.npmjs.com/package/@devbie/frontend-monitor-sdk)
  — browser-side monitoring.

## License

MIT
