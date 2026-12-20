# @devbie/deploy-stack

[![npm version](https://img.shields.io/npm/v/@devbie/deploy-stack?style=flat-square)](https://www.npmjs.com/package/@devbie/deploy-stack)
[![license](https://img.shields.io/npm/l/@devbie/deploy-stack?style=flat-square)](https://github.com/worldzhy/devbie/blob/dev/LICENSE)
[![node](https://img.shields.io/node/v/@devbie/deploy-stack?style=flat-square)](https://www.npmjs.com/package/@devbie/deploy-stack)

Validate a `deploy/stack.yml` declaration, render one environment's release
artifacts and compute the release plan (devbie ADR-096, ADR-097).

> **Contract transition (devbie ADR-098, adopted 2026-12-21).** The released 1.x
> API still computes a release plan. ADR-098 replaces that contract: a release
> is identified by `releaseId` over an immutable bundle, and the host exposes
> only `--observe` / `--apply <releaseId>`. `planRelease` will be reduced to
> bundle assembly plus preview in a later minor; do not build new integrations
> on the plan surface.

The declaration is the single hand-written description of what runs on a host:
one row per service under `services:`, one entry per dependency edge under
`relations:`, columns restricted to a whitelist carried by
`deploy/stack.schema.json`.

- **No hidden I/O** — every export takes values and returns values. File reads,
  network calls and `docker` invocations belong to the caller (ADR-097 D2), so
  rendering the same input twice produces identical bytes.
- **One order, enforced by types** — `renderEnvironment` and `planRelease` only
  accept a `ValidatedDeclaration`, which only `validateDeclaration` produces.
  Skipping validation is not a mistake to avoid in review; it does not compile.
- **Consumed through the CLI** — `newbie deploy-stack render|plan` is the only
  entry point (ADR-097 D4). Hosts never import this package.

## Requirements

- Node.js `>= 20`

## Installation

```bash
npm install @devbie/deploy-stack
```

## Usage

```ts
import { validateDeclaration } from "@devbie/deploy-stack";

const result = validateDeclaration(declarationText, schemaText);
if (!result.ok) {
  for (const issue of result.issues) console.error(`${issue.path || "<document>"}: ${issue.message}`);
}
```

## API

### `validateDeclaration(declarationText, schemaText)`

Column shape is decided by the schema text the caller passes in (unknown
columns, disallowed values, per-environment cells missing an environment); rules
that span rows live here:

| Rule                 | Rejected when                                                                        |
| -------------------- | ------------------------------------------------------------------------------------ |
| one-shot shape       | a row with `restart: "no"` declares a `healthcheck`, or a long-running row omits one |
| row references       | a relation's `from` or `to` is not a row under `services`                            |
| completion condition | `when: "completed"` points at a row that is not one-shot                             |

Duplicate row names and broken YAML are reported with the parser's line and
column. The result is total: a rejected declaration carries every issue found,
each addressed by a dotted path (`services.backend.healthcheck`).

Accepted declarations are defaults-filled: `migration` becomes `none` when
omitted, `relations` becomes `[]`.

### `renderEnvironment(declaration, environment, release)`

Produces the artifacts a release carries for one environment, as
`{ path, content }` values:

| Path            | Content                                                                  |
| --------------- | ------------------------------------------------------------------------ |
| `compose.yml`   | the whole stack: one service per active row, `depends_on` from relations |
| `Caddyfile`     | the edge config, only when the declaration has a `caddy` row             |
| `env.keys.json` | `{ services: { <service>: [<KEY>] } }`, sorted                           |

Determinism is a contract, not an outcome: services and keys are sorted, env
values stay `${KEY}` placeholders, and nothing here reads a file, calls
`docker` or stamps a time, so two runs produce identical bytes.

- **Activation** — a row ships when it belongs to no `activationGroup`, or to one
  the environment's `activeGroups` lists. Rows that do not ship are absent from
  the compose file and from the edge config; no `profiles:` are emitted, because
  the instance would then have to know the group names.
- **Images** — a `build:` or `pull:` cell is resolved through `release`, which
  carries one digest-pinned reference per cell. A cell the release does not pin
  fails the render with `services.<row>.image`; there is no tag fallback.
- **Edge routes** — `/healthz` answers locally, `/api/*` strips its prefix and
  reaches `backend:3000`, everything else is `frontend:3001` when that row ships
  and `404` otherwise (ADR-012, ADR-034). A `caddy` row without a `backend` row
  fails the render.

`EnvironmentIdentity` carries what differs per environment (`name`, `appName`,
`domain`, `acmeEmail`, `activeGroups`, `approvalRequired`); `ReleaseFacts`
carries `images.built` and `images.pulled`.

### `planRelease(declaration, environment, release, observed, options)`

States what a release would change, sealed under its own content:
`planId` is the SHA-256 of the plan's canonical JSON (sorted keys, no
whitespace), so the plan that was approved and the plan that is applied cannot
be two different documents.

| Field              | Content                                                                                                                       |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `images[]`         | `{service, from, to}` for every row whose pinned digest changes                                                               |
| `services[]`       | `create` / `recreate` / `run` / `remove` — one-shot rows always `run`, observed services the declaration dropped are `remove` |
| `migrations`       | pending names per engine, taken from `observed`                                                                               |
| `env[]`            | `{key, services}` and a failure when the secret's keys are not exactly the declared surface                                   |
| `artifacts`        | per-file SHA-256 plus a digest over the file list                                                                             |
| `approvalRequired` | the identity's flag, or a migration-bearing row being created or recreated                                                    |

`observed` carries what only the instance can know: running image references,
`com.docker.compose.config-hash` labels, `docker compose config --hash` of the
shipped artifacts, pending migrations and the secret's keys. `options.issuedAt`
is an ISO-8601 instant passed in, never read from a clock, and `expiresAt` is
that instant plus `ttlSeconds` (default one hour). The plan fails rather than
degrade: an unrenderable release, a secret that disagrees with the rows, or an
unparseable `issuedAt` yields issues, not an empty plan.

Deciding whether a plan may execute (`apply`) is not in this package (ADR-097 D3).

### Types

`StackRow`, `Relation`, `ImageSource`, `Migration`, `RestartPolicy`,
`Healthcheck`, `RenderedFile`, `ValidatedDeclaration`,
`EnvironmentIdentity`, `ReleaseFacts` — the declaration columns, the render
inputs and the `{ path, content }` artifact shape. `isOneShot(row)` answers the
`restart: "no"` question in one place; `isActiveRow(row, environment)` answers
whether a row ships; `ARTIFACT_PATHS` names the three artifact files.

## License

MIT
