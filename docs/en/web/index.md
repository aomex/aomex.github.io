---
outline: deep
---

# Web app entry

Start the HTTP server: fill required `WebApp` options and mount routes with `routers('./src/routers')`. This page covers **app-level config only**—what each field and nested property does, when to change it, and what goes wrong if you misconfigure. How to `send` / `throw` / `redirect` in routes: [Response constraints](/en/web/response).

```bash
pnpm add @aomex/web @aomex/common @aomex/logger
pnpm add tsx -D
```

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  // [!code focus:5]
  logger, // [!code highlight]
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')], // [!code highlight]
});

app.listen(3000, () => {
  console.log('HTTP server started');
});

declare module '@aomex/web' {
  namespace WebApp {
    type T = WebApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

Missing any required **logger, language, or proxyIP** on `new WebApp({ ... })` fails at compile time. `mount`, `shutdown`, `body`, and `envelope` are optional—omit them for framework defaults or an empty queue. Business services: [Service layer](/en/core/service).

::: warning
If global `mount` uses `middleware.web` to attach fields on `ctx` but you skip the `declare module` above, values exist at runtime while TypeScript does not see them—easy to end up casting everywhere.
:::

```bash
node --import tsx/esm --watch src/web.ts
```

Open [http://localhost:3000](http://localhost:3000). Put the start command in package.json `scripts` so the team shares `pnpm start`.

Every field below lives on `new WebApp({ ... })`. Routes decide what one path does; these options decide how the whole site runs.

## logger

`logger` is a [`Logger`](/en/core/logger) instance (`new Logger({ transports })`). Business code imports `import { logger } from '@/services/logger.service'` directly; `ctx.logger` is the **same reference**, for third-party and in-app middleware.

```typescript
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code highlight]
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
});
```

First write connects lazily; App shutdown destroys it via the internal lifecycle. Uncaught errors also go to this logger **by default**—you usually do **not** need to listen to [app.on('error')](#apponerror) just to add logging. Cache: [`Caching`](/en/core/cache).

## language

Controls which language **body() / query() validation failures and built-in framework messages** use. This is framework copy—not Ant Design / Day.js locale, not product strings. Product i18n: [Advanced: business i18n](/en/advanced/i18n).

Nested properties:

| Property   | Where                    | What it does                                                                 |
| ---------- | ------------------------ | ---------------------------------------------------------------------------- |
| `mode`     | required                 | `'fixed'` one language site-wide; `'dynamic'` negotiate from request headers |
| `language` | `fixed` only             | Fixed language tag (e.g. `en-US`)                                            |
| `header`   | `dynamic` only, optional | Which request header to read; default `accept-language`                      |
| `fallback` | `dynamic` only, required | Language when the header is missing or unmatched                             |

Use hyphenated tags: `zh-CN`, `en-US` (not `zh_CN`). Aliases like `zh_CN` / `zh-cn` normalize to canonical tags.

### mode: 'fixed'

Internal admin, single-language SaaS—no need to read headers. Required: `language`. Do not set `header` / `fallback`.

```typescript
language: {
  mode: 'fixed', // [!code highlight]
  language: 'en-US',
},
```

### mode: 'dynamic'

Public multi-client APIs negotiate per request. Required: `fallback`. `header` may be omitted (defaults to `accept-language`).

`header` picks which header and how it is parsed:

| `header`                          | Parsing                             | When                        |
| --------------------------------- | ----------------------------------- | --------------------------- |
| `'accept-language'` (default)     | RFC `q` order                       | Browsers, standard clients  |
| `'x-language'` and custom headers | Comma-separated, usually ignore `q` | App-defined language header |

Accept-Language:

```typescript
language: {
  mode: 'dynamic', // [!code highlight]
  header: 'accept-language',
  fallback: 'en-US', // [!code highlight]
},
```

Custom header:

```typescript
language: {
  mode: 'dynamic',
  header: 'x-language', // [!code highlight]
  fallback: 'en-US',
},
```

Smoke test:

```bash
curl -H 'Accept-Language: zh-CN' http://localhost:3000/users
```

::: warning
Do not set language in a late middleware—body() / query() may already have failed in the default language. Use `WebApp.language` so framework messages are covered. Console only accepts a fixed string: [Console app entry](/en/console/#language).
:::

## proxyIP

Fills `ctx.request.ip`. Rate limits, abuse checks, and audit logs read this—wrong config means wrong identity.

| Property | Where                    | What it does                                                                 |
| -------- | ------------------------ | ---------------------------------------------------------------------------- |
| `mode`   | required                 | `'detect'` probe common proxy headers; `'specify'` strict header + hop count |
| `header` | `specify` only, required | Which proxy IP header to read                                                |
| `hops`   | `specify` only, required | Number of reverse proxies in front (which segment to take)                   |

### mode: 'detect'

Local `tsx`, unit tests; unsure whether a proxy sits in front. Probes `X-Forwarded-For` / `X-Real-IP` / `CF-Connecting-IP` and similar—**forgeable by clients**, local / test only.

```typescript
proxyIP: { mode: 'detect' },
```

::: warning
Do not keep `detect` in public production: clients can forge common proxy headers and break rate limits / audit. Ship with `specify` and trust only headers your own proxy writes.
:::

### mode: 'specify'

Use this in public production. You must set both `header` and `hops`.

Common `header` values:

| `header`                                                 | Typical source                                                   |
| -------------------------------------------------------- | ---------------------------------------------------------------- |
| `x-forwarded-for`                                        | Nginx / Caddy append (most common)                               |
| `x-real-ip`                                              | Proxy overwrite (e.g. `proxy_set_header X-Real-IP $remote_addr`) |
| `cf-connecting-ip`                                       | Cloudflare’s real client IP                                      |
| `forwarded` / `true-client-ip` / `fastly-client-ip` etc. | Other CDN / platform conventions                                 |

Custom proxy header names are allowed too.

`hops` is the reverse-proxy depth and must match real topology:

| `hops` | Meaning                                                                                                             |
| ------ | ------------------------------------------------------------------------------------------------------------------- |
| `0`    | Ignore proxy headers; `request.ip` = `socket.remoteAddress` (direct; behind a proxy this is often the proxy itself) |
| `1`    | Single Nginx / Caddy appending `X-Forwarded-For`                                                                    |
| `2`    | CDN + your Nginx both append                                                                                        |

The framework takes **n segments from the right** of the proxy header, then the leftmost valid IP—so clients cannot forge the left side. Wrong `hops` yields the previous hop’s private address or a CDN node; geo / login alerts go wrong.

```typescript
proxyIP: {
  mode: 'specify', // [!code highlight]
  header: 'x-forwarded-for', // [!code highlight]
  hops: 1, // [!code highlight]
},
```

By topology:

| Topology                              | Config                                              |
| ------------------------------------- | --------------------------------------------------- |
| Node on the public net / direct local | `detect`, or `specify` with `hops: 0`               |
| Single Nginx → Node                   | `specify` + `x-forwarded-for`, `hops: 1`            |
| CDN + your Nginx                      | `x-forwarded-for`, `hops: 2` (adjust to real depth) |
| Cloudflare only                       | `specify` + `cf-connecting-ip`, `hops: 1`           |

```typescript
proxyIP: {
  mode: 'specify',
  header: 'cf-connecting-ip', // [!code highlight]
  hops: 1,
},
```

## mount

`mount` is the site-wide middleware queue: every request walks the array in order (onion model—you can work before and after `await next()`). CORS, global auth, access logs, and routes from `routers('./src/routers')` all go here.

Each array item is a middleware token: `middleware.web(...)`, `formatError(...)`, `routers(...)`, etc. **Order matters**—earlier entries enter first and leave last; put auth / logging earlier and `routers(...)` toward the end.

Logic that only affects a URL group belongs on [Router](/en/web/router) or a single route’s `mount`—not the whole WebApp.

```typescript
import { middleware } from '@aomex/common';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [
    // [!code focus:9]
    middleware.web(async (ctx, next) => {
      // [!code highlight]
      const start = Date.now();
      await next();
      const cost = Date.now() - start;
      const { method, url } = ctx.request;
      logger.info(`${method} ${url} ${cost}ms`);
    }),
    routers('./src/routers'),
  ],
});
```

After global middleware attaches fields on `ctx` (e.g. `ctx.tenant`), write `declare module '@aomex/web' { namespace WebApp { interface Props ... } }` in the entry file so business types see them. With [response()](/en/web/response) on a route, `ctx.send` / `ctx.throw` body shapes narrow accordingly.

Omitting `mount` is an empty queue: the process starts, but nothing is routed.

## shutdown

On `SIGTERM` / `SIGINT` (`docker stop`, Ctrl+C, K8s rolling update), WebApp **shuts down gracefully**: `onShutdown` hooks run in parallel with `server.close()` → force-disconnect on timeout → destroy `combineServices` bags and `registerLifecycle` → emit the **`exit` event**. Once resources are clean, the process should exit on its own—**avoid** forcing `process.exit` via [app.on('exit')](#apponexit). A hung process means something has not finished yet.

| Property  | Required | What it does                                                      | Default     |
| --------- | -------- | ----------------------------------------------------------------- | ----------- |
| `timeout` | no       | Max wait for in-flight requests; then force `closeAllConnections` | `5000` (ms) |

`timeout` is a **millisecond number** only (e.g. `10_000`)—not `'10s'`. Rarely changed locally; in production raise it for uploads, long polls, or slow queries.

```typescript
const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  shutdown: {
    timeout: 10_000, // [!code highlight]
  },
});
```

New requests are rejected during shutdown—LB should drain the instance before signaling. With WebSocket attached, `WebsocketApp.attach` registers a shutdown hook that drains connections in parallel with `server.close`—you do not need a second signal handler.

## body

Before upload endpoints or large JSON webhooks, check whether defaults are enough; tighten or raise them at the app level. This is the **site-wide** parse limit—separate from per-route [body()](/en/web/body) validation.

| Property   | What it does                                                                |
| ---------- | --------------------------------------------------------------------------- |
| `payload`  | Limits for non-file bodies (JSON / urlencoded / text); whole body in memory |
| `formData` | Limits for `multipart/form-data` uploads                                    |

Both optional; omit for the defaults below.

### payload

Content-Types: `application/json`, `application/*+json`, `application/csp-report`, `application/x-www-form-urlencoded`, `text/*`.

| Property  | What it does                                                 | Default | Over limit   |
| --------- | ------------------------------------------------------------ | ------- | ------------ |
| `maxSize` | Whole-body size cap; bytes as number or strings like `'2mb'` | `'2mb'` | HTTP **413** |

```typescript
body: {
  payload: {
    maxSize: '1mb', // [!code highlight]
  },
},
```

::: tip
Before open webhooks or large JSON, check the default quota: the whole body is buffered in memory; over limit is **413**, not validation **400**. Changing only the route without app-level `body.payload` is often not enough.
:::

### formData

Multipart uploads. If route `body()` declares file fields, the stricter of route vs app `formData` wins. Details: [File upload](/en/web/attach).

| Property      | What it does                          | Default                   |
| ------------- | ------------------------------------- | ------------------------- |
| `maxFileSize` | Per-file size cap (bytes or `'20mb'`) | `50mb` (`52428800` bytes) |
| `maxFiles`    | Max files per request                 | `10`                      |
| `maxFields`   | Max text + file fields combined       | `100`                     |

```typescript
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  body: {
    // [!code focus:8]
    payload: { maxSize: '1mb' },
    formData: {
      maxFileSize: '20mb', // [!code highlight]
      maxFiles: 5,
      maxFields: 50,
    },
  },
  mount: [routers('./src/routers')],
});
```

## envelope

When success and failure should share one JSON shell with outer HTTP fixed at **200** (real status in the body), set `envelope` on `new WebApp`. Routes still `send` / `throw`; the framework wraps before flush.

| Property      | Required | What it does                                                                           |
| ------------- | -------- | -------------------------------------------------------------------------------------- |
| `content`     | yes      | Envelope declaration tree: built-in slots / `envelope.slot` build the final JSON shape |
| `description` | no       | Description text for OpenAPI                                                           |

`content` leaves must be built-in slots or `envelope.slot`, or nested plain objects—do not put bare `rule.string()` (no runtime value source).

| Built-in slot         | Runtime meaning                               |
| --------------------- | --------------------------------------------- |
| `envelope.success`    | Whether original status was `< 400`           |
| `envelope.payload`    | Response body before wrapping                 |
| `envelope.statusCode` | HTTP status before wrapping (outer stays 200) |

Field names (`data`, `result`, `payload`) are yours—attach slots to whichever keys you want. Often paired with [formatError](/en/web/errors). For a bare response on some statuses, use `response({ skipEnvelope: true })`. Full rules (custom slots, auto-skip redirects / 204 / SSE): [Response envelope](/en/web/envelope).

```typescript
import { rule } from '@aomex/common';
import { envelope, formatError, routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  envelope: {
    // [!code focus:9]
    content: {
      success: envelope.success,
      statusCode: envelope.statusCode,
      data: envelope.payload,
    },
    description:
      'Unified business envelope: success for outcome, statusCode for app-level status, data for payload',
  },
  mount: [
    formatError({
      content: { code: rule.string(), message: rule.string() },
      handler(err) {
        return {
          code: err.code ?? 'ERROR',
          message: err.message,
        };
      },
    }),
    routers('./src/routers'),
  ],
});
```

With `envelope` set, the framework inserts wrap middleware at the outermost global layer (OpenAPI generation follows the 200 shell). You do not mount that layer yourself.

## listen, http, https

`listen` binds the HTTP server to a port; without it you only have an App object. `app.listen(port)` equals `app.http({}).listen(port)`—plain HTTP.

`http(options)` / `https(options)` create Node `http.Server` / `https.Server` (not yet listening). `options` match Node’s; the framework injects its own `IncomingMessage` / `ServerResponse`—do not override those two.

Common knobs:

| Method  | Often changed               | What it does                                          |
| ------- | --------------------------- | ----------------------------------------------------- |
| `http`  | `keepAliveTimeout`, etc.    | Keep-alive / timeouts (ms; same meaning as Node docs) |
| `https` | `key`, `cert` (or `pfx`, …) | TLS key and cert; HTTPS will not start without them   |

```typescript
app.http({ keepAliveTimeout: 65_000 }).listen(3000);
```

For same-process WebSocket or custom `Server` options, take `app.http({})` first, then `listen` (see [WebSocket app entry](/en/websocket/)).

```typescript
import fs from 'node:fs';
import path from 'node:path';

app
  .https({
    key: fs.readFileSync(path.resolve('ca', 'cert.key')), // [!code highlight]
    cert: fs.readFileSync(path.resolve('ca', 'cert.pem')),
  })
  .listen(443);
```

Production more often terminates TLS at Nginx / Caddy and proxies plain HTTP to Node—then configure `proxyIP` correctly.

Multiple `http()` / `https()` calls create multiple Servers sharing one signal shutdown; services destroy when the last Server closes. Scale-out is **one of** `pm2-runtime` / `clusterListen` / replicas: [Clustering & scale-out](/en/advanced/cluster).

## app.on('error')

Uncaught errors in actions / middleware `emit('error', err, ctx)`, and by default the framework may `logger.error` based on `expose` (`expose: true` public 4xx stay quiet). Day-to-day observability goes through the [logger](/en/core/logger) you pass in and its transports (console, file, SentryTransport, …)—you do **not** need a second `error` listener just for reporting.

Callback args:

| Arg   | Meaning                                                  |
| ----- | -------------------------------------------------------- |
| `err` | Uncaught `HttpError` (`statusCode`, `expose`, `code`, …) |
| `ctx` | Current request context (path, headers, …)               |

Listen only for **non-log** side effects (path metrics, circuit-breaker counts). Most entry files can omit this; if you do listen, do not hand-roll another error log in the callback, and do not mutate the response body.

::: warning
**Do not change the response body here**—it is usually too late and fights an already-written response. Unified JSON errors: [formatError](/en/web/errors). Same outer shell with HTTP 200: [Response envelope](/en/web/envelope).
:::

## app.on('exit')

After shutdown finishes, the framework `emit('exit', code)` but does **not** call `process.exit` for you. When the event loop is empty (connections, timers, `onDestroy` / `registerLifecycle` all cleaned up), the process **exits on its own**—that is the normal path.

If you still add a listener, keep it for the rare case where you must force an exit code; do not pile business cleanup into the callback—cleanup belongs in Service `onDestroy` / `registerLifecycle`.

```typescript
app.on('exit', (code) => {
  // code: 0 on clean finish; 1 if onShutdown or service destroy failed
  process.exit(code);
});
```

With [clusterListen](/en/advanced/cluster#clusterlisten), see that page for each worker’s exit conventions.

::: warning
**Avoid** listening for `exit` only to `process.exit` and force a finish. If the process hangs after Ctrl+C / `SIGTERM`, something (or some handle) did not shut down cleanly—leaked DB / Redis, uncleared `setInterval`, unfinished service `onDestroy`, and so on. Fix the lifecycle; do not paper over it with `process.exit`.
:::

## Next steps

- [HTTP routers](/en/web/router): split URLs and verbs by file; `send` / `throw` / `redirect` in actions
- [Response constraints](/en/web/response): declare status and body shapes; narrow types and OpenAPI
- [query](/en/web/query) / [params](/en/web/params) / [body](/en/web/body): input validation trio
- [SSE](/en/web/sse): `ctx.sse` / stream / resume
- [Error format](/en/web/errors): JSON body after `ctx.throw`
- [Response envelope](/en/web/envelope): unified JSON shell, outer HTTP 200
- [Clustering & scale-out](/en/advanced/cluster): pick one of `pm2-runtime` / `clusterListen` / replicas
