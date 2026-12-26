# @devbie/modules-state

[![npm version](https://img.shields.io/npm/v/@devbie/modules-state?style=flat-square)](https://www.npmjs.com/package/@devbie/modules-state)
[![node](https://img.shields.io/node/v/@devbie/modules-state?style=flat-square)](https://www.npmjs.com/package/@devbie/modules-state)
[![license](https://img.shields.io/npm/l/@devbie/modules-state?style=flat-square)](https://github.com/worldzhy/devbie/blob/dev/LICENSE)

Shared reader and types for the project-root `newbie-modules.json` install
manifest. `@devbie/newbie-cli` writes and validates the file; `@devbie/newbie`
reads it at runtime. Both import this package so the on-disk contract lives in
one place.

## Highlights

- **Zero runtime dependencies.**
- **Pure/dirty split.** Normalization is pure and testable; file IO is isolated
  in `readModulesState`.
- **Tolerant reader.** Malformed records are dropped and duplicate module keys
  de-duplicated.

## Requirements

- Node.js `>= 20`

## Install

```bash
npm install @devbie/modules-state
```

## Usage

```ts
import { readModulesState, moduleKeys, MODULES_DIR } from "@devbie/modules-state";

const state = await readModulesState(process.cwd());
console.log(moduleKeys(state)); // ["account", "heartbeat", ...]
```

## API

### Constants

| Export                 | Value                 |
| ---------------------- | --------------------- |
| `MODULES_JSON`         | `newbie-modules.json` |
| `MODULES_DIR`          | `src/modules`         |
| `MODULE_MANIFEST_FILE` | `newbie.module.json`  |

### Functions

| Function                     | Description                                                                                                                               |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `readModulesState(cwd)`      | Read and normalize `<cwd>/newbie-modules.json`. Returns an empty state when the file is absent; propagates `SyntaxError` on invalid JSON. |
| `normalizeModulesState(raw)` | Coerce unknown input into a valid `ModulesState`, dropping malformed records and de-duplicating module keys.                              |
| `createEmptyModulesState()`  | `{ registry: null, modules: [] }`.                                                                                                        |
| `moduleKeys(state)`          | List of installed module keys.                                                                                                            |

### Types

- `ModuleRecord` — one installed module (`key`). Per-module provenance lives in
  `newbie-modules.lock.json`.
- `ModulesState` — the whole manifest (`registry`, `modules`).

## License

[MIT](https://github.com/worldzhy/devbie/blob/dev/LICENSE)
