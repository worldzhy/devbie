# @devbie/cli-kit

[![npm version](https://img.shields.io/npm/v/@devbie/cli-kit?style=flat-square)](https://www.npmjs.com/package/@devbie/cli-kit)
[![node](https://img.shields.io/node/v/@devbie/cli-kit?style=flat-square)](https://www.npmjs.com/package/@devbie/cli-kit)
[![license](https://img.shields.io/npm/l/@devbie/cli-kit?style=flat-square)](https://github.com/worldzhy/devbie/blob/dev/LICENSE)

Shared building blocks for `@devbie` command-line tools (`@devbie/newbie-cli`,
`@devbie/fewbie-cli` and module CLI plugins). One place for the error type,
argument-based process execution and non-throwing filesystem probes.

## Highlights

- **One tiny runtime dependency (`colorette`).** Error output keeps its colour
  and honours `NO_COLOR` across CLIs.
- **No shell interpolation.** Commands and arguments go to `execFile` / `spawn`
  as arrays, so user input can never become shell syntax.
- **Deterministic error protocol.** `run()` maps cancellation, expected errors
  and unexpected errors to consistent exit behaviour.

## Requirements

- Node.js `>= 20`

## Install

```bash
npm install @devbie/cli-kit
```

## Usage

```ts
import { CliError, execCapture, pathExists, trim } from "@devbie/cli-kit";

if (!(await pathExists("/srv/app/package.json"))) {
  throw new CliError("Not a project directory: package.json is missing.");
}

const headCommit = trim(await execCapture("git", ["rev-parse", "HEAD"], { cwd: "/srv/app" }));
```

Wrap a CLI entry point with `run()` to get the shared error protocol:

```ts
import { run } from "@devbie/cli-kit";

run(async () => {
  // your CLI logic; throw CliError for expected failures
});
```

## API

### Errors

| Export                      | Description                                                                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `CliError`                  | Expected CLI failure (bad input, missing file, unmet precondition). Carries an optional `details` payload and sets `name` to `"CliError"`. |
| `isUserCancellation(error)` | `true` when the error is Inquirer's `ExitPromptError` (Esc / Ctrl-C), so callers can exit quietly instead of reporting a failure.          |

### Runner

| Export        | Description                                                                                                                                                                          |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `run(action)` | Wrap a CLI entry point with the shared error protocol: cancellation exits 0 quietly, `CliError` prints its message, other errors print message and stack when `DEBBIE_DEBUG` is set. |
| `DEBUG_ENV`   | Name of that environment variable (`"DEBBIE_DEBUG"`).                                                                                                                                |

### Process execution

| Export                                  | Description                                                                                                                                                                     |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `execCapture(command, args?, options?)` | Run a command and collect stdout/stderr. Rejects with the process error, whose `stderr` holds captured stderr and whose message includes it. `options` accepts `cwd` and `env`. |
| `execLive(command, args?, options?)`    | Run with inherited stdio so long operations (`npm install`, `git clone`) stay visible. Resolves on exit code 0.                                                                 |
| `trim(result)`                          | Trimmed stdout of an `ExecResult`, for single-value commands.                                                                                                                   |

### Filesystem

| Export                          | Description                                                          |
| ------------------------------- | -------------------------------------------------------------------- |
| `pathExists(target)`            | Non-throwing existence check for a path.                             |
| `fileExists(cwd, relativePath)` | Non-throwing existence check resolved against `cwd`.                 |
| `readTextIfExists(path)`        | Read a UTF-8 file, returning `null` when it is absent or unreadable. |

### Types

- `ExecResult` — `{ stdout, stderr }`.
- `ExecOptions` — `{ cwd?, env? }`.

## License

[MIT](https://github.com/worldzhy/devbie/blob/dev/LICENSE)
