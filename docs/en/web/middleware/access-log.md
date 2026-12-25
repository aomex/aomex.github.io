---
outline: deep
---

# Access log

Want “who hit which route and how long” inside the app? Use `httpAccessLog()` from `@aomex/access-log`. One line when the request finishes.

**Prefer Nginx `access_log` in production** (or the gateway’s built-in log). This package fits local development, no reverse proxy, and lines that must include **userId / tenant / traceId**—only available inside Node.

```bash
pnpm add @aomex/access-log
```

## Mount before routers

Put `httpAccessLog()` **before** `routers`. After the full onion, one line is written; 404 and validation **422** still count. Mount too late and duration / early exits will not match a full-site audit.

```typescript
import { httpAccessLog } from '@aomex/access-log';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:4]
    httpAccessLog(), // [!code highlight]
    routers('./src/routers'),
  ],
});
```

With no options, default console output is combined-ish: ip, method, url, statusCode, duration, contentLength. Mount for local direct access; add [Response time](/en/web/middleware/response-time) when chasing slow routes.

::: warning
Mounted **after** routers, full-chain duration and early-exit 404s may not match a full-site audit.
:::

## Format and file transport

Align field order with ELK / Loki or write to disk with `format` + `transports`. Prefer `HttpAccessLogToken` in `format` over hand-typed placeholders.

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
    HttpAccessLogToken.contentType,
  ].join(' '),
  transports: [new FileTransport({ file: './logs/access.log' })], // [!code highlight]
});
```

When Nginx already logs or you want app access log off—either pattern skips all lines (`next()` only):

```typescript
httpAccessLog({ transports: [] });
```

```typescript
httpAccessLog({ disabled: true });
```

With Nginx in production, **prefer** gateway `access_log`; enable app-layer file / collector only for custom tokens or no reverse proxy—and separate from business logs.

## Add userId

The line is written **after** `await next()`, so inner auth often populated `ctx.auth`. Use `customTokens` in `format`; callbacks receive full `WebContext`.

```typescript
httpAccessLog({
  format: `${HttpAccessLogToken.method} ${HttpAccessLogToken.url} [userId] ${HttpAccessLogToken.statusCode}`,
  customTokens: { // [!code highlight]
    userId: (ctx) => {
      return String(ctx.auth?.bearer?.data?.userId ?? '-');
    },
  },
});
```

Often paired with [Response time](/en/web/middleware/response-time): `X-Response-Time` for clients/gateway, duration in logs for analytics.

Access logs show traffic and latency—**not** the sole audit for sensitive actions (orders, permission changes)—use business logs or audit tables.

## Next steps

- Response header timing: [Response time](/en/web/middleware/response-time)
- WebSocket access log: [Access log (WebSocket)](/en/websocket/access-log)
- Levels / requestId: [Logger](/en/core/logger)