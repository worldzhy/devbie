# @devbie/apits

[![npm version](https://img.shields.io/npm/v/@devbie/apits?style=flat-square)](https://www.npmjs.com/package/@devbie/apits)
[![node](https://img.shields.io/node/v/@devbie/apits?style=flat-square)](https://www.npmjs.com/package/@devbie/apits)
[![license](https://img.shields.io/npm/l/@devbie/apits?style=flat-square)](https://github.com/worldzhy/devbie/blob/dev/LICENSE)

Generate TypeScript request functions and response types from an OpenAPI
document. Point `apits` at a URL or local JSON/YAML file and get a typed API
layer you can call directly.

## Highlights

- **Zero config to start.** Works with just an OpenAPI URL or file.
- **Typed end to end.** Every endpoint becomes a typed request function with
  typed request and response shapes.
- **Config when you need it.** Multiple sources, JSON config files and
  function-based customization are available through `apits.config.ts`.

## Requirements

- Node.js `>= 20`

## Quick start

Run it with `npx`:

```bash
npx @devbie/apits gen http://localhost:3041/api-json
npx @devbie/apits gen ./openapi.yaml -o src/api
```

The `gen` word is optional:

```bash
npx @devbie/apits ./openapi.json
```

Each run writes two files to the output directory:

- `<name>.ts` — type declarations and request functions for every API
- `request.ts` — the default axios client (skipped with `--no-client`)

When `-n/--name` is omitted, the file name is derived from the input:
`http://localhost:3041/api-json` → `localhost.ts`, `./user.openapi.yaml` →
`userOpenapi.ts`.

## CLI options

| Option                | Description                                                                         | Default                                 |
| --------------------- | ----------------------------------------------------------------------------------- | --------------------------------------- |
| `input` (positional)  | OpenAPI document URL or local `.json` / `.json5` / `.yaml` / `.yml` file            | —                                       |
| `-o, --output <path>` | Output directory                                                                    | `src/api`                               |
| `-n, --name <name>`   | Base name of the generated `<name>.ts`; with a config file, filters sources by name | derived from the input host / file name |
| `--base-url <url>`    | Runtime `baseURL` (supports the `[code]:` prefix)                                   | —                                       |
| `--no-client`         | Do not scaffold the default `request.ts` axios client                               | client is generated                     |
| `-w, --watch`         | Watch a local document and regenerate on change                                     | off                                     |

## Configuration

Create a config only when you need multiple sources, JSON config, or
function-based customization:

```bash
npx @devbie/apits init
npx @devbie/apits init ./openapi.json
```

The config file is auto-discovered from `apits.config.local.ts`,
`apits.config.ts`, `apits.config.local.json`, `apits.config.json`, or the
`apits` field in `package.json`:

```ts
// apits.config.ts
import { defineConfig } from "@devbie/apits";

export default defineConfig([
  {
    input: "http://localhost:3041/api-json",
    output: "src/api/user",
    name: "user", // optional, derived from `input` when omitted
    baseURL: "[code]:process.env.BASE_API_URL",
    clientImportTemplate: () => "import request from './request'",
    client: true,
  },
]);
```

CLI flags take precedence over config-file values. With a config file,
`-n/--name` selects which source(s) to run:

```bash
npx @devbie/apits gen
npx @devbie/apits gen -n user
```

## License

[MIT](https://github.com/worldzhy/devbie/blob/dev/LICENSE)
