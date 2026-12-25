---
outline: deep
---

# Access log

After an API is live, you need to know: which IP hit which path, what status came back, and how long it took. That “one line per HTTP request” record is an access log. Nginx’s [`access_log`](https://nginx.org/en/docs/http/ngx_http_log_module.html) does the same job; use in-app middleware when there is no reverse proxy in front, or when the log must carry fields Node can see (user id, tenant).

`httpAccessLog()` from `@aomex/access-log` writes one line after each HTTP request ends. This page covers HTTP only. You already have a running [Web app](/en/web/), `src/web.ts` already has `logger`, and at least one route so you can match the path. In production, if Nginx or a gateway is already in front, prefer the edge access log.

In the project root:

```bash
pnpm add @aomex/access-log
```

Writing to a file also uses the `@aomex/logger` already in the project (the scaffold usually installed it). If `import { FileTransport } from '@aomex/logger'` cannot find the package, run `pnpm add @aomex/logger`.

## Mount before routers; the terminal should gain a line

Put `httpAccessLog()` **before** `routers`. The line is written after the rest of the request finishes, including 404 and validation 422. Mount it too late and some early exits are missing, and duration no longer matches the “whole site” you wanted.

```typescript
// src/web.ts
import { httpAccessLog } from '@aomex/access-log';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [
    httpAccessLog(), // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

With no options, logs go to **the current process console**. One line is, in order: IP, method, path, status, duration, response size. After `pnpm start` in the project root, hit a real route:

```bash
curl -s http://localhost:3000/users
```

In the terminal running `src/web.ts`, you should see something like:

```text
::ffff:127.0.0.1 GET /users 200 12ms 48b
```

The numbers change. Status colors differ: 2xx leans green, 4xx yellow, 5xx red. The path may be gray in the terminal. Files and collectors should treat it as plain text.

Request a path that does not exist; you should still get another line, with status 404. If the terminal stays quiet, first check that the middleware is mounted after `routers`, or that logging is turned off (`disabled` below).

Mounted **after** `routers`, many requests have already finished; the access-log middleware never runs, and the terminal looks as if the package was never installed.

Access logs are for traffic and duration. They are **not** the only audit of placing an order or changing permissions. Those actions still need business logs or an audit table. See [Logger](/en/core/logger).

## Change which fields a line has: `format`

`format` is the template for that line. The default is equivalent to:

```text
[ip] [method] [url] [statusCode] [duration] [contentLength]
```

Names in square brackets are replaced with the current request’s real values. Compose them with `HttpAccessLogToken` so you do not mistype a bracket or a name.

| Token | What lands in the log |
| --- | --- |
| `HttpAccessLogToken.ip` | Client IP |
| `HttpAccessLogToken.method` | HTTP method, such as `GET` |
| `HttpAccessLogToken.url` | Path (including the query string) |
| `HttpAccessLogToken.statusCode` | Status code |
| `HttpAccessLogToken.duration` | Handling time |
| `HttpAccessLogToken.contentLength` | Response size |
| `HttpAccessLogToken.contentType` | Response Content-Type |

Change `format` when production must match a collector’s field order, or when you want Content-Type on the line. Leave it unset and the default string is enough locally.

```typescript
// src/web.ts
import { HttpAccessLogToken, httpAccessLog } from '@aomex/access-log';

httpAccessLog({
  format: [
    HttpAccessLogToken.ip,
    HttpAccessLogToken.method,
    HttpAccessLogToken.url,
    HttpAccessLogToken.statusCode,
    HttpAccessLogToken.duration,
    HttpAccessLogToken.contentType, // [!code highlight]
  ].join(' '),
}),
```

`curl` again; the line should end with a type such as `application/json` instead of the default size. If `format` uses a custom name (such as `[userId]` in the next section) and `customTokens` has no function with that name, the brackets stay as-is in the log.

## Write to a file: `transports`

`transports` decides where the line is sent. Each item is a destination instance from `@aomex/logger`, not the `{ transport, level }` shape used when you `new Logger`.

- Default: one console destination. Locally, with no options, you see logs in the terminal that started the app.
- Change it when you need files, a separate file from business logs, or a collector.
- An empty array `[]` writes nothing, which turns the log off. Use this or `disabled` below when Nginx is already in front and you do not want the app to log again.

Write to a dedicated access-log file:

```typescript
import { HttpAccessLogToken, httpAccessLog } from '@aomex/access-log';
import { FileTransport } from '@aomex/logger';

httpAccessLog({
  format: [
    HttpAccessLogToken.ip,
    HttpAccessLogToken.method,
    HttpAccessLogToken.url,
    HttpAccessLogToken.statusCode,
    HttpAccessLogToken.duration,
  ].join(' '),
  transports: [new FileTransport({ file: './logs/access.log' })], // [!code focus:2]
}),
```

After a few requests, open `logs/access.log` under the project root; you should see lines in the same format. If the directory is missing, the file destination tries to create it. A wrong path or no write permission may still let the request succeed, but the file stays empty; check error logs.

You can send to several destinations at once, for example console and file:

```typescript
import { ConsoleTransport, FileTransport } from '@aomex/logger';

httpAccessLog({
  transports: [ // [!code focus:4]
    new ConsoleTransport(),
    new FileTransport({ file: './logs/access.log' }),
  ],
}),
```

Turn it off with an empty array:

```typescript
httpAccessLog({
  transports: [],
}),
```

When production has Nginx, prefer the gateway `access_log`. Only enable in-app files when you need custom fields or there is no reverse proxy, and keep them in a different file from business logs so search does not mix them. More file-destination options are in [Logger](/en/core/logger).

## Turn the whole layer off: `disabled`

When `disabled` is `true`, the middleware lets the request through and writes no access log.

- Default: `false`.
- Use it in tests, or when you want a short mute while debugging and do not want to delete the `mount` line.
- Same effect as `transports: []`: neither writes a log. Pick one.

```typescript
httpAccessLog({
  disabled: true,
}),
```

`curl` again; the terminal should not add an access-log line. Business APIs should still return as usual. To close it by environment, use `process.env` with brackets, for example `disabled: process.env['NODE_ENV'] === 'test'`.

## Add business fields: `customTokens`

The default line has no user id. The log is written after later middleware and routes finish, so if auth that sits further in already wrote identity onto `ctx`, you can read it here.

`customTokens` is “name → function”. The function receives the full `ctx` and must return a string (it may be `async`). In `format`, use the same name in square brackets: a function named `userId` becomes `[userId]` in the template.

Set up [Authentication](/en/web/auth/) first, and keep auth middleware **inside** the access log (global access log first, route `authenticate` later). Public APIs with no login state should write a placeholder such as `-`, so the log does not show `undefined`.

```typescript
import { HttpAccessLogToken, httpAccessLog } from '@aomex/access-log';

httpAccessLog({
  format: `${HttpAccessLogToken.method} ${HttpAccessLogToken.url} [userId] ${HttpAccessLogToken.statusCode}`,
  customTokens: { // [!code focus:6]
    userId: (ctx) => {
      const data = ctx.auth?.bearer?.data as { id?: number } | undefined;
      return String(data?.id ?? '-');
    },
  },
}),
```

Hit a private API with a valid Bearer token; the log should show a numeric id. A public API without a token should show `-`. The shape of `ctx.auth.bearer.data` is whatever you return from the strategy’s `onLoaded`; change `id` above to your field name.

Do not return an object from a custom function. For several business fields, write several tokens, each returning a string.

Often used with [Response time](/en/web/middleware/response-time): `X-Response-Time` on the response is for browsers and gateways; `duration` in the log is for collectors to aggregate. Connection and message logs for realtime channels are on [Access log (WebSocket)](/en/websocket/access-log). Do not mix the two write-ups in one entry.
