---
outline: deep
---

# CORS

Lets browser frontends call your API legally: dev with split ports needs preflight; production tightens allowed origins; Cookie login needs credentials.

```bash
pnpm add @aomex/cors
```

## Mount before routers

`cors()` sets Access-Control-* at middleware time so browsers may read cross-origin bodies. Mount **before** `routers` so all responses (including 4xx/5xx) get headers—otherwise preflight passes but error bodies are unreadable.

```typescript
import { cors } from '@aomex/cors';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [
    // [!code focus:4]
    cors(), // [!code highlight]
    routers('./src/routers'),
  ],
});
```

::: warning
CORS **after** routers—404/400 may lack headers; browser shows “CORS” and hides the real error.
:::

Local split ports **without cookies**: parameterless `cors()` reflects `Origin`—usually enough. Cross-origin **cookies** ([Session](/en/plugins/auth-session-strategy)) require explicit `origin`—next section.

`cors()` is plain WebMiddleware—no new ctx fields. Success shows `Access-Control-Allow-Origin`; cookies need `Access-Control-Allow-Credentials: true` and **not** `origin: '*'`.

## Cookie login: explicit origin

With `credentials: true` (or function returning `true`):

- **Must** set `origin` (domain, allowlist array, or function returning a concrete origin)
- **Must NOT** rely on default reflection from parameterless `cors()`—misconfig throws at create or request time
- **MUST NOT** use `origin: '*'` (browsers reject with credentials)

Frontend using `Authorization`, `x-csrf-token`: `allowHeaders`; expose custom headers via `exposeHeaders`.

```typescript
cors({
  origin: 'https://app.example.com', // [!code highlight]
  credentials: true,
  allowHeaders: ['Content-Type', 'Authorization', 'x-csrf-token'],
  exposeHeaders: ['X-Request-Id'],
});
```

::: warning
Credentials without `origin`, or `origin: '*'`, fails at startup or first request—blocks dangerous “reflect any Origin + Cookie” defaults.
:::

Session also needs [CSRF](/en/plugins/csrf) and `fetch` with `credentials: 'include'`. Full chain: [Session strategy](/en/plugins/auth-session-strategy).

## Multiple frontend origins

App + admin on different hosts—`origin` as array; only listed origins get echoed.

```typescript
const allowlist = ['https://app.example.com', 'https://admin.example.com'];

cors({
  origin: allowlist, // [!code highlight]
  credentials: true,
  allowHeaders: ['Content-Type', 'x-csrf-token'],
});
```

Function form returns origin when allowlisted; `undefined` disables CORS for that request:

```typescript
cors({
  origin: (ctx) => {
    const origin = ctx.request.headers['origin'];
    if (typeof origin === 'string' && allowlist.includes(origin)) {
      return origin;
    }
    return undefined;
  },
  credentials: true,
});
```

## Preflight cache and methods

**`maxAge`**: `Access-Control-Max-Age` in **seconds**, default `3600`. After local CORS edits, OPTIONS may look stale—`-1` disables preflight cache:

```typescript
cors({
  origin: 'http://localhost:5173',
  credentials: true,
  maxAge: -1, // [!code highlight]
});
```

Longer cache in production:

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: true,
  maxAge: 86_400, // [!code highlight]
});
```

Tighten **`allowMethods`** (default includes GET/HEAD/QUERY/PUT/POST/DELETE/PATCH). Array or comma string:

```typescript
cors({
  origin: allowlist,
  credentials: true,
  allowMethods: ['GET', 'POST', 'OPTIONS'], // [!code highlight]
  allowHeaders: ['Content-Type', 'x-csrf-token'],
});
```

## Isolation and Private Network Access

**`secureContext`** adds COOP/COEP for cross-origin isolated pages (e.g. SharedArrayBuffer). **`privateNetworkAccess`** for Chrome PNA when public sites hit LAN APIs. Ordinary APIs need neither.

```typescript
cors({
  // [!code focus:5]
  origin: 'https://app.example.com',
  credentials: true,
  secureContext: true,
  privateNetworkAccess: true,
});
```

| Environment | Suggestion |
| ------------------- | ---------------------------------------------------------------------------------- |
| Local (no cookies) | Parameterless `cors()` |
| Local (Session) | `origin: 'http://localhost:5173'` + `credentials: true`; `maxAge: -1` while tuning |
| Production | Explicit domains; never default reflection with credentials |

Forgetting doc sites / Swagger / admin origins breaks preflight on those hosts.

## Next steps

- Cookie login: [Session strategy](/en/plugins/auth-session-strategy)
- CSRF: [CSRF](/en/plugins/csrf)
- Mount order: [Middleware](/en/core/middleware)
- Security headers: [Helmet](/en/plugins/helmet)
- Observability: [HTTP access log](/en/plugins/access-log)