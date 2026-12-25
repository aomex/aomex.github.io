---
outline: deep
---

# Web app entry

The HTTP server starts from `src/web.ts`: you `new WebApp({ ... })`, fill the site-wide required items, then mount routes. When a browser or another client hits the port, the request enters the APIs you wrote.

This page is about **how the whole site is configured**. How a single API `send`s / `throw`s / `redirect`s: [Response constraints](/en/web/response). Splitting URLs by file: [HTTP routes](/en/web/router).

You need Node installed. If you do not have a project yet, generate one with [Quick install](/en/starting/installation). It already includes `src/web.ts`, `src/services/logger.service.ts`, and `src/routers/`. The path alias `@/` points at `src/`. If you have no alias, replace `@/` with a relative path such as `./services/logger.service.js`. Where database and cache access live: [Service layer](/en/core/service). Demos on this page use in-memory data only.

If you create a project yourself, run this in the **project root**:

```bash
pnpm add @aomex/web @aomex/common @aomex/logger
pnpm add tsx -D
```

`@aomex/web` provides `WebApp` and routing. `@aomex/logger` provides logging. In development, `tsx` runs TypeScript directly.

## Get /hello running

First listen on port 3000 and mount a `/hello` route.

If you do not have a logger yet, create `src/services/logger.service.ts`:

```typescript
// src/services/logger.service.ts
import { Logger, ConsoleTransport } from '@aomex/logger';

export const logger = new Logger({
  transports: [{ transport: new ConsoleTransport() }],
});
```

Then create `src/routers/hello.router.ts`. The file name uses `*.router.ts`, and you export an instance named `router`, so later `routers('./src/routers')` can find it:

```typescript
// src/routers/hello.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/hello', {
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

Then write the entry `src/web.ts`. `logger`, `language`, and `proxyIP` are required. Missing any of them fails the compiler. `mount` is optional, but if you serve APIs you need to mount the routes.

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({ // [!code focus:6]
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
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

Paste `declare module` as-is for now: it lets TypeScript see fields that global middleware attaches on the request context (called ctx from here on). You have not attached custom fields yet, so writing it does no harm. If you skip it and later attach fields on ctx, runtime has the values while the types do not.

Scaffold projects use `pnpm start`. If you built this page from scratch, run this in the project root:

```bash
node --import tsx/esm --watch src/web.ts
```

The terminal should print “HTTP server started”. Open [http://localhost:3000/hello](http://localhost:3000/hello) in a browser. You should see:

```json
{ "ok": true }
```

A path that does not exist (for example `/no-such`) returns **404** and a piece of plain text, because there is no such route yet.

If you omit `logger` / `language` / `proxyIP`, type checking fails. If you forget `app.listen(3000)`, the process only has an App object, and the browser cannot reach it. If `mount` does not include `routers('./src/routers')`, or the route file is not named `*.router.ts`, or there is no `export const router`, the process can start, but every path is 404.

The fields below all live in `new WebApp({ ... })`. Routes only decide “what this path does”. These decide “how the whole site runs”.

## logger

`logger` is a log instance. Validation failures, uncaught exceptions, and your own `logger.info(...)` go here by default. Business code imports `import { logger } from '@/services/logger.service'` directly. `ctx.logger` is the same instance, for middleware that only has ctx.

Every `new WebApp` must receive it. If you omit it, type checking fails.

```typescript
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code highlight]
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});
```

Whether logs go to the console or a file, and how levels are filtered: [Logging](/en/core/logger). Cache: [Cache](/en/core/cache).

If you pass `undefined`, or temporarily `new` another logger, the entry and business code log separately, and troubleshooting cannot line up the same request.

## language

`language` decides which language **body() / query() validation failures and built-in framework messages** use. It controls framework copy, not a frontend component library locale, and not your own product strings. Product i18n: [Advanced: business i18n](/en/advanced/i18n). Console can only hardcode one language: [Console app entry](/en/console/#language).

Language tags use hyphens: `zh-CN`, `en-US`. Do not write `zh_CN`. Forms such as `zh_CN` and `zh-cn` are normalized to the standard tag.

| What you want | `mode` | What else you must write |
| --- | --- | --- |
| One language for the whole site | `'fixed'` | `language`: the language tag |
| Switch from the request header | `'dynamic'` | `fallback`: the language used when nothing matches; `header` is optional |

### One language for the whole site: `mode: 'fixed'`

Use this for an internal admin, or a site that only serves one language. You must write `language`. Do not write `header` / `fallback`.

```typescript
const app = new WebApp({
  logger,
  language: {
    mode: 'fixed', // [!code highlight]
    language: 'en-US',
  },
  proxyIP: { mode: 'detect' },
});
```

After you change it to `language: 'zh-CN'`, the same validation failure messages become Chinese.

### Switch from the request header: `mode: 'dynamic'`

Use this for APIs open to several kinds of clients. You must write `fallback`. If you omit `header`, it reads `accept-language` by default.

| `header` | How this header is read | When to use |
| --- | --- | --- |
| `'accept-language'` (default) | Browser language list, ordered by preference | Browsers, standard HTTP clients |
| `'x-language'` and other custom headers | Comma-separated language tags | Language header your app agreed on |

Follow the browser language:

```typescript
const app = new WebApp({
  logger,
  language: {
    mode: 'dynamic', // [!code highlight]
    header: 'accept-language',
    fallback: 'en-US', // [!code highlight]
  },
  proxyIP: { mode: 'detect' },
});
```

Custom header:

```typescript
const app = new WebApp({
  logger,
  language: {
    mode: 'dynamic',
    header: 'x-language', // [!code highlight]
    fallback: 'en-US',
  },
  proxyIP: { mode: 'detect' },
});
```

To test, first send a request that will fail validation on purpose (the route must mount query; see [Query string](/en/web/query)). For example:

```bash
curl -H 'Accept-Language: zh-CN' 'http://localhost:3000/users?page=0'
```

If `page` is declared with `min(1)`, you should see Chinese validation copy. Drop that request header, and you go back to the `fallback` English.

::: warning
Set language on `new WebApp`. If you change language only in a later middleware, earlier body() / query() may already have reported errors in the language that was active then.
:::

If you use `dynamic` and omit `fallback`, type checking fails. If a language tag cannot be normalized, the client still sees the fallback language.

## proxyIP

`proxyIP` decides which address is filled into `ctx.request.ip`. Rate limits, risk control, and audit all read this field. Getting it wrong means identifying the wrong person.

| What you want | `mode` | What else you must write |
| --- | --- | --- |
| Local, tests, just get running | `'detect'` | Nothing |
| Production, trust only your own reverse proxy | `'specify'` | `header`, `hops` |

### Get running locally: `mode: 'detect'`

Use this when you run with `tsx` locally, or in unit tests. The framework looks at common proxy headers (such as `X-Forwarded-For`, `X-Real-IP`, `CF-Connecting-IP`). If none are present, it uses the direct connection address.

```typescript
proxyIP: { mode: 'detect' },
```

::: warning
Do not leave production on the public internet on `detect` for long: clients can send these headers themselves, and rate limits and audit will identify the wrong person. Switch to `specify` at launch, and trust only headers your own reverse proxy writes.
:::

### Strict production values: `mode: 'specify'`

You must write both `header` and `hops`.

Common `header` values:

| `header` | Typical source |
| --- | --- |
| `x-forwarded-for` | Appended by Nginx / Caddy (most common) |
| `x-real-ip` | Overwritten by the reverse proxy (for example `proxy_set_header X-Real-IP $remote_addr`) |
| `cf-connecting-ip` | Client IP forwarded by Cloudflare orange-cloud |
| `forwarded` / `true-client-ip` / `fastly-client-ip` and others | Other CDN / platform conventions |

You can also write a custom header name from your reverse proxy.

`hops` is “how many reverse proxies sit in front”, and it must match the real deploy:

| `hops` | Meaning |
| --- | --- |
| `0` | Ignore proxy headers. `ctx.request.ip` equals the direct connection address. If a reverse proxy still sits in front of Node, you usually read the proxy’s own IP |
| `1` | One Nginx / Caddy appended `X-Forwarded-For` |
| `2` | For example a CDN and your own Nginx both appended |

A single Nginx reverse-proxying to Node:

```typescript
const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: {
    mode: 'specify',
    header: 'x-forwarded-for', // [!code highlight]
    hops: 1, // [!code highlight]
  },
});
```

When traffic only goes through Cloudflare orange-cloud, and Node sees `CF-Connecting-IP` directly:

```typescript
const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: {
    mode: 'specify',
    header: 'cf-connecting-ip', // [!code highlight]
    hops: 1,
  },
});
```

Match your topology:

| Your deploy | How to configure |
| --- | --- |
| Local direct / dev machine | `detect`, or `specify` with `hops: 0` |
| One Nginx → Node | `specify` + `x-forwarded-for`, `hops: 1` |
| CDN + your own Nginx | `x-forwarded-for`, set `hops` to the real layer count (commonly `2`) |
| Only Cloudflare orange-cloud | `specify` + `cf-connecting-ip`, `hops: 1` |

To test: in a route action, `ctx.send({ ip: ctx.request.ip })`. Locally you should see an address such as `127.0.0.1` or `::1`.

If `hops` is one too few, you may read the previous hop’s private address. If it is one too many, you may read the part the client forged. Login-from-new-location alerts and per-IP rate limits will both be wrong.

## mount

`mount` is the site-wide middleware list. Every request walks the array **from front to back**: earlier items see the request first. If a middleware still has code after `await next()`, that code runs after later logic finishes.

Each item in the list is one middleware, for example your own `middleware.web(...)`, [formatError](/en/web/errors), and the APIs scanned by `routers('./src/routers')`. **Order matters**: auth and access log usually go first, `routers(...)` goes later.

Logic that only affects one group of URLs belongs on a [Router](/en/web/router) or a single route’s mount. Do not stuff everything into WebApp.

Omitting `mount` means an empty list: the process can start, but there are no routes, and the browser only gets 404.

Add a layer that logs how long the request took. Change `src/web.ts` to:

```typescript
// src/web.ts
import { middleware } from '@aomex/common'; // [!code ++]
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [
    middleware.web(async (ctx, next) => { // [!code ++]
      const start = Date.now(); // [!code ++]
      await next(); // [!code ++]
      const cost = Date.now() - start; // [!code ++]
      const { method, url } = ctx.request; // [!code ++]
      logger.info(`${method} ${url} ${cost}ms`); // [!code ++]
    }), // [!code ++]
    routers('./src/routers'),
  ],
});

app.listen(3000, () => {
  console.log('HTTP server started');
});
```

Hit `/hello` again. The terminal should add a line similar to `GET /hello 2ms`.

If a global middleware attaches a field on ctx (for example `ctx.tenant`), the entry file must keep `declare module '@aomex/web'`, and `WebApp.Infer<typeof app>` must point at **this** `app`. If a route mounts [response()](/en/web/response), the shapes of `ctx.send` / `ctx.throw` narrow to what you declared.

If you put `routers(...)` before auth, later auth may not cover routes that already matched. If middleware forgets `await next()`, the request stops at this layer, and the browser keeps spinning or never gets a business result. Details: [Middleware](/en/core/middleware).

## shutdown

When the process receives `SIGTERM` / `SIGINT` (`docker stop`, Ctrl+C, rolling deploy), WebApp first tries to wait for in-flight requests to finish, then closes the port. That period is graceful shutdown.

| Nested property | Required | What it does | Default |
| --- | --- | --- | --- |
| `timeout` | No | Upper bound for waiting on in-flight requests, in **milliseconds**. When it expires, connections that have not finished are forced closed | `5000` (5 seconds) |

`timeout` is a number only. For example `10_000` means 10 seconds. Do not write `'10s'`. Local development rarely changes this. In production, if you have uploads, long polling, or slow queries, raise it to the worst-case time of one request.

```typescript
const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  shutdown: {
    timeout: 10_000, // [!code highlight]
  },
  mount: [routers('./src/routers')],
});
```

During shutdown, new requests cannot enter. The load balancer should take this instance out of rotation first, then send the stop signal. If WebSocket is attached, `attach` on the [WebSocket app entry](/en/websocket/) drains those connections with it. You do not bind another set of signals. Multi-process scaling is **one of** `pm2-runtime` / `clusterListen` / orchestrator replicas. See [Multi-process and scaling](/en/advanced/cluster).

If `timeout` is too short, slow requests are cut off. Passing `'10s'` as a string is the wrong type. If the process never exits after shutdown, some connection, timer, or service is still open. Check teardown on [Service layer](/en/core/service) first. Do not jump straight to `process.exit`.

## Drain extra connections before shutdown: `onShutdown`

`app.onShutdown(hook)` registers cleanup that should finish when shutdown starts, for example stop accepting new WebSocket handshakes. It runs together with closing the HTTP server. The return value is a function that unregisters the hook.

Write this only when you attached extra long-lived connections in the same process and need to notify the other side before the port closes. If you only use ordinary HTTP, you can skip it. Do not close the database or Redis here—those should be released by service teardown after requests finish. See [Service layer](/en/core/service). Replace `drainMyLongConnections` below with your own drain function:

```typescript
const stopExtra = app.onShutdown(async () => {
  await drainMyLongConnections();
});
```

If you disconnect the database early in the hook, HTTP requests still being handled fail suddenly.

## body

Before you open an upload API, or a webhook that accepts large JSON, check whether the default limits are enough. This limits **site-wide** request body size. It is a different layer from [body()](/en/web/body) on the route, which describes “what the fields look like”: a package that is too large is rejected before field validation.

| Nested property | What it does |
| --- | --- |
| `payload` | Non-file bodies such as JSON, form key-value pairs, and plain text. The whole package is read into memory |
| `formData` | `multipart/form-data` uploads |

Both are optional. If you omit them, the defaults below apply.

### payload

Applicable Content-Types: `application/json`, `application/*+json`, `application/csp-report`, `application/x-www-form-urlencoded`, `text/*`.

| Nested property | What it does | Default | Over the limit |
| --- | --- | --- | --- |
| `maxSize` | Whole-package size limit. A number is bytes. You can also write `'2mb'` | `'2mb'` | HTTP **413** |

```typescript
const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  body: {
    payload: {
      maxSize: '1mb', // [!code highlight]
    },
  },
  mount: [routers('./src/routers')],
});
```

Field validation failure is **422**. A package that is too large is **413**. If you only change the route and not app-level `body.payload`, oversized JSON may still be rejected during parse, or the default 2mb may be too loose.

### formData

Controls multipart uploads. If the route’s body() declares file fields, the stricter of that limit and this one wins. How to write uploads: [File upload](/en/web/attach).

| Nested property | What it does | Default |
| --- | --- | --- |
| `maxFileSize` | Per-file size limit (byte count or `'20mb'`) | `50mb` (`52428800` bytes) |
| `maxFiles` | Max number of files in one request | `10` |
| `maxFields` | Max combined count of text fields + file fields | `100` |

```typescript
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  body: { // [!code focus:8]
    payload: { maxSize: '1mb' },
    formData: {
      maxFileSize: '20mb',
      maxFiles: 5,
      maxFields: 50,
    },
  },
  mount: [routers('./src/routers')],
});
```

If an avatar field writes `maxSize('2mb')` but app-level `maxFileSize` is still 50mb, the stricter 2mb wins. The other way around: if the field allows 20mb and the app only allows 10mb, anything over 10mb is **413**.

## envelope

If the team requires **success and failure to share the same JSON wrapper**, and the outer HTTP status to stay **200** (the real status code lives in the body), set `envelope` on `new WebApp`. Routes still `send` / `throw` as usual. The framework wraps the response before handing it to the client. You do not add another layer in `mount`.

| Nested property | Required | What it does |
| --- | --- | --- |
| `content` | Yes | What the wrapper looks like: built-in slots or `envelope.slot` that assemble the final JSON |
| `description` | No | Description copy written into OpenAPI |

Leaves of `content` can only be built-in slots or `envelope.slot`. You can also nest ordinary objects. Do not put `rule.string()` in directly—that form has no runtime source of values.

| Built-in slot | What it is at runtime |
| --- | --- |
| `envelope.success` | Whether the original status code was less than 400 |
| `envelope.payload` | Response body before wrapping |
| `envelope.statusCode` | HTTP status code before wrapping (after write-out the outer status is still 200) |

Whether the field is named `data`, `result`, or `payload` is up to you: attach the built-in slot to whichever key you want. Often used together with [formatError](/en/web/errors). When a particular status should be written as-is, use `response({ skipEnvelope: true })`. Custom slots, and which responses are not wrapped: [Response envelope](/en/web/envelope).

```typescript
import { rule } from '@aomex/common';
import { envelope, formatError, routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  envelope: { // [!code focus:9]
    content: {
      success: envelope.success,
      statusCode: envelope.statusCode,
      data: envelope.payload,
    },
    description:
      'Unified business envelope: success is the outcome, statusCode is the application-level status, data is the payload',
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

After this is set, hit `/hello`. HTTP is still 200, and the body looks like:

```json
{ "success": true, "statusCode": 200, "data": { "ok": true } }
```

If you only set `envelope` and do not set `formatError`, failure responses still enter the wrapper, but `data` is often a piece of plain text, not the `{ code, message }` you expected. If the client still only looks at the HTTP status code, it will treat business failures as success.

## listen, http, https

`listen` is what actually binds the server to a port. If you never call it, nothing outside can reach the app. `app.listen(3000)` uses plain HTTP, equivalent to `app.http({})` then `listen`.

`http(options)` / `https(options)` create a Node server object that has not started listening yet. `options` matches the Node docs, for example keep-alive timeouts. The framework fills in its own request/response types. You should not, and do not need to, change those two.

| Method | What you usually change | What it does |
| --- | --- | --- |
| `http` | `keepAliveTimeout`, `headersTimeout`, and similar | Connection keep-alive, timeout waiting for request headers. Units are milliseconds. Meaning matches [Node HTTP](https://nodejs.org/api/http.html) |
| `https` | `key`, `cert` (or `pfx`, and so on) | TLS private key and certificate. Missing either, HTTPS will not start |

Local development can use `app.listen(3000)`. If Nginx keep-alive sits in front, Node’s keep-alive is often set a bit longer than the reverse proxy:

```typescript
app.http({ keepAliveTimeout: 65_000 }).listen(3000);
```

When you need WebSocket in the same process, or you hold the Server yourself and then `listen`, call `app.http({})` first. See [WebSocket app entry](/en/websocket/).

In production it is more common for Nginx / Caddy to terminate TLS and reverse-proxy to Node HTTP—then you must set [proxyIP](#proxyip) to `specify`. Only when Node serves HTTPS directly do you read certificates in the entry:

```typescript
import fs from 'node:fs';
import path from 'node:path';

app
  .https({ // [!code focus:4]
    key: fs.readFileSync(path.resolve('ca', 'cert.key')),
    cert: fs.readFileSync(path.resolve('ca', 'cert.pem')),
  })
  .listen(443);
```

If the certificate path or permissions are wrong, the process errors at startup, not when the first request arrives.

You can call `http()` / `https()` more than once to get several ports. They share the same signal-based shutdown. Do not stack multi-process scaling on top of this. See [Multi-process and scaling](/en/advanced/cluster).

## app.on('error') {#apponerror}

When an API or middleware leaves an error uncaught, the framework emits an `error` event. By default, errors that should not show details to the client (commonly 5xx that were not marked public) go to the [logger](/en/core/logger) you passed in. Day to day, the console or log file is enough. You do **not** need to listen to `error` again just to report.

The callback takes two arguments:

| Argument | Meaning |
| --- | --- |
| `err` | The uncaught error for this request, with `statusCode`, `message`, `code`, and so on |
| `ctx` | The current request. You can read the path, request headers, and so on |

Listen only when you need a side path **unrelated to logging**, for example counting by path. Most entries can skip this. If you do listen, do not write another error log in the callback, and do not change the response body.

```typescript
app.on('error', (err, ctx) => {
  metrics.increment('http_error', {
    path: ctx.request.pathname,
    status: String(err.statusCode),
  });
});
```

Replace `metrics.increment` with your own counter.

::: warning
Do not change the response body in `app.on('error')`—the response is often already being written by then. Site-wide JSON error shape uses [formatError](/en/web/errors). When success and failure must share one wrapper and the outer HTTP status stays 200, use [Response envelope](/en/web/envelope).
:::

## app.on('exit')

After shutdown finishes, the framework emits an `exit` event with argument `code`: a clean finish is `0`; a failed shutdown hook or service teardown is `1`. The framework does **not** call `process.exit` for you. After connections, timers, and service teardown are cleaned up and the event loop is empty, the process exits on its own.

If you still listen, it only fits the rare case where you explicitly want to end the process with that exit code. Do not pile business cleanup in the callback—cleanup belongs in Service teardown.

```typescript
app.on('exit', (code) => {
  process.exit(code);
});
```

When you use [clusterListen](/en/advanced/cluster#clusterlisten), how each worker exits is on that page.

::: warning
Try not to listen to `exit` and then force `process.exit`. If the process hangs after Ctrl+C or `SIGTERM`, some logic or handle is still open (database / Redis not closed, `setInterval` not cleared, and so on). Check those teardown steps first.
:::

How to split APIs into files and register GET / POST: [HTTP routes](/en/web/router).
