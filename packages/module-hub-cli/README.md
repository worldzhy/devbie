# @devbie/module-hub-cli

[![npm version](https://img.shields.io/npm/v/@devbie/module-hub-cli?style=flat-square)](https://www.npmjs.com/package/@devbie/module-hub-cli)
[![node](https://img.shields.io/node/v/@devbie/module-hub-cli?style=flat-square)](https://www.npmjs.com/package/@devbie/module-hub-cli)
[![license](https://img.shields.io/npm/l/@devbie/module-hub-cli?style=flat-square)](https://github.com/worldzhy/devbie/blob/dev/LICENSE)

CLI plugin for the `module-hub` Newbie module. Inspect the module snapshot the
hub recorded for this installation and verify it against the local
`newbie-modules.json`.

Registered as the `module-hub` namespace on the framework CLI by the module
manifest (`"cli": "module-hub"`). Requires `@devbie/newbie-cli`.

## Commands

```bash
newbie module-hub show     # installation facts + reported module snapshot
newbie module-hub verify   # fail when the hub snapshot differs from newbie-modules.json
```

`verify` exits non-zero when:

- the hub has no snapshot yet (the instance never reported), or
- a module is enabled locally but absent on the hub (deployment lagging), or
- a module is on the hub but gone locally (stale deployment), or
- both sides carry a different `sourceCommit` for the same module.

`verify` is meant for post-deploy checks and CI: it compares the local assembly
with what the running process reported, the remote counterpart of `newbie
status`.

## Authentication

The CLI stores no credentials: the installation report token already lives in
the deployment environment.

| Variable                        | Purpose                                                                                                |
| ------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `MODULE_HUB_MODULES_ENDPOINT`   | Complete `GET .../module-hub/me/modules` URL, e.g. `https://api.example.com/api/module-hub/me/modules` |
| `MODULE_HUB_TOKEN`              | Installation report token                                                                              |
| `MODULE_HUB_INSTALLATION_LABEL` | Optional label assertion (the analogue of an expected AWS account id)                                  |

Variables are read from `process.env` first, then the project `.env`. The CLI
posts to the configured URL verbatim — no path is appended or derived. Pass
`--modules-url` to override the whole URL when `MODULE_HUB_MODULES_ENDPOINT` is
not set.

Only token-scoped endpoints are used, so the CLI needs no host user session and
can never see other installations. The host-wide view lives on
`GET /module-hub/installations/:id/modules`, which requires a user session.

## Related packages

- [`@devbie/newbie-cli`](https://www.npmjs.com/package/@devbie/newbie-cli) —
  Newbie framework command-line tool (loads this plugin).
- [`@devbie/newbie`](https://www.npmjs.com/package/@devbie/newbie) — Newbie
  backend framework runtime.

## License

[MIT](https://github.com/worldzhy/devbie/blob/dev/LICENSE)
