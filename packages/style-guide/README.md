# @devbie/style-guide

[![npm version](https://img.shields.io/npm/v/@devbie/style-guide?style=flat-square)](https://www.npmjs.com/package/@devbie/style-guide)
[![node](https://img.shields.io/node/v/@devbie/style-guide?style=flat-square)](https://www.npmjs.com/package/@devbie/style-guide)
[![license](https://img.shields.io/npm/l/@devbie/style-guide?style=flat-square)](https://github.com/worldzhy/devbie/blob/dev/LICENSE)

One code style for the Devbie ecosystem: a shared Prettier config and composable
ESLint flat-config layers for Node TypeScript, NestJS and Next.js projects.

## Exports

| Entry                             | Contents                                         |
| --------------------------------- | ------------------------------------------------ |
| `@devbie/style-guide/prettier`    | Canonical Prettier config (all repos).           |
| `@devbie/style-guide/eslint/base` | Baseline ESLint flat config for Node TypeScript. |
| `@devbie/style-guide/eslint/nest` | Nest layer: Nest-specific rules, type-aware.     |
| `@devbie/style-guide/eslint/next` | Next.js layer: canonical Next.js rules.          |

`nest` and `next` are **layers, not standalone standards**: compose them on top
of `base`:

```js
// Nest
import base from "@devbie/style-guide/eslint/base";
import nest from "@devbie/style-guide/eslint/nest";
export default [...base, ...nest];
```

`base` alone covers CLIs, code generators, registries and SDKs.

## Requirements

- Node.js `>= 20`
- `eslint` (^9 or ^10), `prettier` (^3.9.9) and `typescript` installed as dev
  dependencies in the consuming repo

## Setup

### Prettier

Delete any local `.prettierrc` and point `package.json` at the shared config:

```json
{
  "prettier": "@devbie/style-guide/prettier"
}
```

`.prettierignore` stays repo-local: it lists repo-specific build artifacts,
not style decisions.

### ESLint

```js
// eslint.config.mjs
import base from "@devbie/style-guide/eslint/base";
// Nest apps:    import nest from "@devbie/style-guide/eslint/nest";
// Next.js apps: import next from "@devbie/style-guide/eslint/next";

export default [
  ...base,
  // ...nest or ...next, then repo-specific rules and ignores.
];
```

Load `nest` or `next` where the framework's packages are installed:
`eslint-config-next` requires `next` at load time (declared as an optional
peer, so base/nest consumers never install Next.js), and the Nest layer needs a
TypeScript project for its four type-aware rules.

## Layer details

### `nest`

Backed by `@darraghor/eslint-plugin-nestjs-typed` (recommended flat config, four
type-aware rules). Only framework code composed with Nest should enable it;
do not spread it over CLIs or plain Node packages.

### `next`

Extends the canonical Next.js rule set (`eslint-config-next`, which already
bundles React, hooks and jsx-a11y). `next` is an optional peer dependency.

### Where each layer is used

| Repo                 | Composition                                 |
| -------------------- | ------------------------------------------- |
| devbie monorepo root | `base` + `nest` scoped to `packages/newbie` |
| newbie-starter       | `base` + `nest`                             |
| fewbie-starter       | `base` + `next`                             |
| newbie-modules       | `base` + `nest`                             |

`newbie-modules` scopes off `injectable-should-be-provided` because it is a
pure source registry with no host module graph to resolve providers against.
The devbie monorepo lints heterogeneous packages in one flat config, so
per-package differentiation is expressed with `files` scoping in the root
config — never with nested config files or `package.json` fields.

## Version policy

All Devbie packages stay on the 1.x line until the ecosystem launches; breaking
style changes bump minor, not major. Major upgrades of Prettier or ESLint follow
the ecosystem-wide major-freeze policy: not by default, only as a deliberate
milestone.

## Release notes

- 1.4.1 — the optional `next` peer widens to `^16.0.0`. 1.4.0 declared
  `^16.4.2`, but npm enforces optional-peer ranges against installed copies, so
  consumers on Next.js 16.2 failed to install with ERESOLVE. The peer now states
  the actual contract: any Next.js 16.
- 1.4.0 — the three ESLint entries ship type declarations (exports map `types`
  alongside `default`), and the `next` layer switches off
  `import/no-anonymous-default-export` for `eslint.config.*` files. `next` is
  declared as an optional peer.
- 1.3.1 — the internal `core` entry is inlined into `base` and removed.
- 1.3.0 — new `nest` layer backed by `@darraghor/eslint-plugin-nestjs-typed`;
  `next` reshaped into a layer. Consumers now compose `[...base, ...nest]` /
  `[...base, ...next]`, letting the monorepo scope the Nest layer via `files`.
- 1.2.0 — `backend` renamed to `base` and `frontend` removed; the React layers
  come from `eslint-config-next`.
- 1.1.3 — `frontend` pins React 19 for rule evaluation instead of detecting it.
- 1.1.2 — fix: `next` extends `core` plus the canonical Next rule set.
- 1.1.1 — fix: `frontend` uses the flat variant of `eslint-plugin-react-hooks`.
- 1.1.0 — entries renamed to `backend` / `frontend` and layered.
- 1.0.0 — initial release (`prettier`, `eslint/nest`, `eslint/next`).

## License

[MIT](https://github.com/worldzhy/devbie/blob/dev/LICENSE)
