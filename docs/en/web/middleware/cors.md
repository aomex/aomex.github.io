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
  // [!code focus:4]
  mount: [
    cors(), // [!code highlight]
    routers('./src/routers'),
  ],
});
```

::: warning
CORS **after** routers—404 and validation **422** may lack headers; browser shows “CORS” and hides the real error.
:::

Local split ports **without cookies**: parameterless `cors()` reflects `Origin`—usually enough. Cross-origin **cookies** ([Session](/en/web/auth/auth-session-strategy)) need production domains in `origin` (plus optional `allowLocalhost` for local)—next section.

`cors()` is plain WebMiddleware—no new ctx fields. Success shows `Access-Control-Allow-Origin`; cookies need `Access-Control-Allow-Credentials: true` and **not** `origin: '*'`. `Origin: null` never gets CORS (sandboxes can forge it).

## Cookie login: explicit allowed source

With `credentials: true` (or function returning `true`):

- **Must** configure an allowed source: put production domains in `origin` (domain, allowlist / wildcards, or function returning a concrete origin); add `allowLocalhost: true` for local so localhost stays out of the business allowlist. Missing both throws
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
Credentials with neither `origin` nor `allowLocalhost`, or `origin: '*'`, fails at startup or first request—blocks dangerous “reflect any Origin + Cookie” defaults.
:::

Session also needs [CSRF](/en/web/security/csrf) and `fetch` with `credentials: 'include'`. Full chain: [Session strategy](/en/web/auth/auth-session-strategy).

## Multiple frontend origins

App + admin on different hosts—`origin` as array; only hits echo the request `Origin`. Strings and arrays share the same matcher: without `*`, exact full-Origin match (URL-normalized, then compare `url.origin`).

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

## Subdomain wildcards

Shared parent domain across envs—no need to list every subdomain. Put `*` in an `origin` string or array; `*` must occupy a **whole label** (bounded on both sides) and matches consecutive non-`.` chars—e.g. `*.example.com` allows `https://app.example.com`, but **not** apex `https://example.com`, and **not** multi-level `https://a.b.example.com` (use `*.*.example.com` for that).

- Pattern **without** `://`: hostname only (any scheme / port if host matches)
- Pattern **with** `://`: full Origin (scheme and port must match)
- Stuck forms like `*example.com` never match; literal `*` still means hard-coded `Access-Control-Allow-Origin: *` (forbidden with credentials)

```typescript
// [!code focus:4]
cors({
  origin: ['https://app.example.com', '*.example.com'], // [!code highlight]
  credentials: true,
});
```

A wildcard-only string works too (on hit, still echoes the request Origin):

```typescript
cors({
  origin: '*.example.com', // [!code highlight]
  credentials: true,
});
```

## Local development: allowLocalhost

Production domains still go in `origin`; use **`allowLocalhost`** (default `false`) so `http://localhost:5173` stays out of the business allowlist. When on, Origins whose hostname is `localhost`, `*.localhost`, `127.0.0.1`, or `::1` (`http:` / `https:` only, any port) are echoed. It is a local add-on—**not** a substitute for production `origin`. Skip the real domains and rely only on this flag, and cross-origin cookies break in real environments.

Turn the local flag off in production—gate with an env var (index `process.env`):

```typescript
// [!code focus:5]
cors({
  origin: ['https://app.example.com', '*.example.com'],
  allowLocalhost: process.env['NODE_ENV'] !== 'production', // [!code highlight]
  credentials: true,
});
```

`origin: ''` (or a function returning `''`) explicitly disables CORS and does not stack `allowLocalhost`.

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

| Environment        | Suggestion                                                                                                                    |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| Local (no cookies) | Parameterless `cors()`                                                                                                        |
| Local (Session)    | Production domains in `origin` + `allowLocalhost: true` (or temporary hard-coded localhost origin); `maxAge: -1` while tuning |
| Production         | Explicit domains / wildcards / allowlist in `origin`; `allowLocalhost` off; never default reflection with credentials         |

Forgetting doc sites / Swagger / admin origins breaks preflight on those hosts.

## Next steps

- Cookie login: [Session strategy](/en/web/auth/auth-session-strategy)
- CSRF: [CSRF](/en/web/security/csrf)
- Mount order: [Middleware](/en/core/middleware)
- Security headers: [Helmet](/en/web/security/helmet)
- Observability: [HTTP access log](/en/web/middleware/access-log)
