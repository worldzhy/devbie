# @devbie/frontend-monitor-sdk

[![npm version](https://img.shields.io/npm/v/@devbie/frontend-monitor-sdk?style=flat-square)](https://www.npmjs.com/package/@devbie/frontend-monitor-sdk)
[![license](https://img.shields.io/npm/l/@devbie/frontend-monitor-sdk?style=flat-square)](https://github.com/worldzhy/devbie/blob/dev/LICENSE)

Browser-side monitoring in one call. The SDK collects page performance, AJAX
calls, resource timing, JavaScript errors and custom business events, and
reports them to your collector endpoint. It does monitoring only — no
heartbeat, no credential logic.

## Highlights

- **Automatic instrumentation.** Page load, `XMLHttpRequest`, `fetch`,
  `window.onerror`, `unhandledrejection`, resource failures and `console.error`
  (opt-in) are captured without touching call sites.
- **Safe defaults.** Request bodies, query strings and `console.error` are off
  by default; enable them together with `redact` when needed.
- **Non-blocking transport.** Reports travel via `fetch` as `text/plain` (so
  they are never re-instrumented); the final unload report uses
  `navigator.sendBeacon`. Unreachable collectors pause reporting instead of
  causing a request storm.
- **Anonymous identity.** Per-user, per-page, unique-visitor and device marks are
  generated in the browser. Phone numbers are never collected.

## Install

```bash
npm install @devbie/frontend-monitor-sdk
```

## Quick start

Initialize the SDK as early as possible — for example in your root layout or
application entry:

```ts
import init from "@devbie/frontend-monitor-sdk";

const monitor = init({
  api: "https://collector.example.com/api/frontend-monitor/reports",
  token: "<report token>",
});
```

`init()` returns helpers for manual reporting:

```ts
monitor.addCustom({
  customName: "checkout",
  customContent: { orderId: "1001", amount: 99 },
});

monitor.setConfig({ uid: "10086" });
```

### Next.js

The Fewbie framework ships a ready-made wrapper component:

```bash
npx @devbie/fewbie-cli modules add frontend-monitor-sdk
```

Add the scaffolded `<FrontendMonitor />` component to your root layout and set
`NEXT_PUBLIC_FRONTEND_MONITOR_ENDPOINT` and
`NEXT_PUBLIC_FRONTEND_MONITOR_TOKEN`. The component is a no-op until both
variables are present.

## Options

| Option                  | Type       | Default      | Description                                                                                                                                                 |
| ----------------------- | ---------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `api`                   | `string`   | —            | **Required.** Collector endpoint that receives report payloads.                                                                                             |
| `token`                 | `string`   | —            | **Required.** Report token issued for the deployment; resolves to the application partition.                                                                |
| `isPage`                | `boolean`  | `true`       | Collect page-view and page-performance data.                                                                                                                |
| `isAjax`                | `boolean`  | `true`       | Instrument XHR and `fetch` requests.                                                                                                                        |
| `isResource`            | `boolean`  | `true`       | Collect resource timing and slow or failed resources.                                                                                                       |
| `isError`               | `boolean`  | `true`       | Collect uncaught JS errors, unhandled rejections and resource load errors.                                                                                  |
| `captureConsoleError`   | `boolean`  | `false`      | Collect `console.error` output as `log` entries. Off by default because console arguments often carry credentials; pair with `redact`.                      |
| `filterUrls`            | `string[]` | `[]`         | URLs excluded from AJAX and resource collection. The collector endpoint is always excluded automatically.                                                   |
| `user`                  | `object`   | `{}`         | Initial user identity: `{ uid? }`.                                                                                                                          |
| `isTraceId`             | `boolean`  | `false`      | Capture the trace ID response header from AJAX calls.                                                                                                       |
| `traceIdHeaderName`     | `string`   | `x-trace-id` | Response header to read when `isTraceId` is enabled.                                                                                                        |
| `customsThrottleMs`     | `number`   | `1000`       | Throttle window for batching custom events, in milliseconds.                                                                                                |
| `captureBody`           | `boolean`  | `false`      | Record request bodies and URL query strings in the report. Off by default — payloads routinely carry credentials; pair with `redact`.                       |
| `redact`                | `function` | —            | Scrub sensitive substrings from captured URLs, bodies and responses: `(value, kind) => string`, where `kind` is `"url" \| "query" \| "body" \| "response"`. |
| `maxResponseTextLength` | `number`   | `1024`       | Maximum characters of a failed response body kept in the error message.                                                                                     |
| `errcodeReport`         | `function` | —            | Business error resolver for HTTP 200 responses, see [Business errors](#business-errors).                                                                    |

### Example with redaction

```ts
init({
  api: "https://collector.example.com/api/frontend-monitor/reports",
  token: "<report token>",
  captureBody: true,
  captureConsoleError: true,
  redact: (value, kind) => value.replace(/Bearer\s+[\w.-]+/g, "Bearer [redacted]"),
});
```

## Returned API

### `addError(error)`

Report a script error immediately:

```ts
monitor.addError({
  msg: "Something went wrong",
  line: 42,
  col: 10,
  resourceUrl: "https://example.com/app.js",
});
```

### `addCustom(event)`

Queue a custom event. Object content is serialized to JSON; events flush after
`customsThrottleMs`. `customFilter`, when provided, must be an object.

```ts
monitor.addCustom({
  customName: "button-click",
  customContent: "pay-now",
  customFilter: { page: "checkout" },
});
```

### `setConfig(config)`

Update the user identity after initialization:

```ts
monitor.setConfig({ uid: "10086" });
```

## Business errors

An HTTP 200 response can still be a business failure. Provide `errcodeReport`
to inspect the parsed response and decide whether to report an error:

```ts
init({
  api: "https://collector.example.com/api/frontend-monitor/reports",
  token: "<report token>",
  errcodeReport: (responseData) => ({
    isReport: responseData.code !== 0,
    errMsg: String(responseData.message ?? ""),
    code: String(responseData.code ?? ""),
  }),
});
```

## Report types

| Type       | Content                                               |
| ---------- | ----------------------------------------------------- |
| `PagePerf` | Page performance, resources and errors on navigation. |
| `AjaxPerf` | AJAX activity and errors between page reports.        |
| `Error`    | Errors captured immediately (debounced).              |
| `Custom`   | Batched custom events.                                |
| `Unload`   | Final report on page unload.                          |
| `SdkError` | Errors thrown inside the SDK itself.                  |

## Global access

For integrations that cannot import the module, the initializer is also exposed
as `window._frontendMonitor`.

## API

| Export                                    | Description                                    |
| ----------------------------------------- | ---------------------------------------------- |
| `default` (`init(options)`)               | Initialize the SDK; returns the helper object. |
| `addError`, `addCustom`, `setConfig`      | Named exports mirroring the returned helpers.  |
| `InitOptions`, `InitReturn`, `ReportType` | TypeScript types.                              |

## Related packages

- [`@devbie/heartbeat-sdk`](https://www.npmjs.com/package/@devbie/heartbeat-sdk)
  — server-side liveness reporting.
- [`@devbie/fewbie-cli`](https://www.npmjs.com/package/@devbie/fewbie-cli) —
  installs the `<FrontendMonitor />` wrapper in Fewbie projects.
- [`@devbie/newbie`](https://www.npmjs.com/package/@devbie/newbie) — Newbie
  backend framework runtime.

## License

[MIT](https://github.com/worldzhy/devbie/blob/dev/LICENSE)
