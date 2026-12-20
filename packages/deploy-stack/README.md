# @devbie/deploy-stack

[![npm version](https://img.shields.io/npm/v/@devbie/deploy-stack?style=flat-square)](https://www.npmjs.com/package/@devbie/deploy-stack)
[![license](https://img.shields.io/npm/l/@devbie/deploy-stack?style=flat-square)](https://github.com/worldzhy/devbie/blob/dev/LICENSE)
[![node](https://img.shields.io/node/v/@devbie/deploy-stack?style=flat-square)](https://www.npmjs.com/package/@devbie/deploy-stack)

Validate a `deploy/stack.yml` declaration, render one environment's release
artifacts and compute the release plan (devbie ADR-096, ADR-097).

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

### Types

`StackRow`, `Relation`, `ImageSource`, `Migration`, `RestartPolicy`,
`Healthcheck`, `RenderedFile`, `ValidatedDeclaration` — the declaration columns
and the `{ path, content }` artifact shape. `isOneShot(row)` answers the
`restart: "no"` question in one place.

## License

MIT
