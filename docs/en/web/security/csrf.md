---
outline: deep
---

# CSRF protection

Browsers send same-site cookies automatically. A malicious page tricking your browser into POSTing your API still sends **HttpOnly session cookies**—cross-site request forgery. `@aomex/csrf` uses **double-submit cookie**: server sets readable `csrfToken` cookie; client mirrors it in a header; match required for writes.

Almost always paired with [Session](/en/web/auth/auth-session-strategy); Bearer-only APIs without cookies usually skip CSRF.

```bash
pnpm add @aomex/csrf
```

## Mount before routers

Parameterless `csrf()`: GET/HEAD/OPTIONS/QUERY issue or refresh cookie without header check; POST and other writes require cookie + `x-csrf-token` or **403**.

```typescript
import { cors } from '@aomex/cors';
import { csrf } from '@aomex/csrf';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  // [!code focus:5]
  mount: [
    cors({ origin: 'https://app.example.com', credentials: true }),
    csrf(), // [!code highlight]
    routers('./src/routers'),
  ],
});
```

::: warning
Must be **before** routers. If csrf is late, error responses may miss fresh `Set-Cookie` and the frontend never gets a token.
:::

Middleware sets `ctx.csrfToken`. Cookie is **forced** `httpOnly: false` (double-submit); tune `sameSite` / `path` / `maxAge` like `setCookie` (default includes `SameSite=Strict`).

Cross-origin session cookies need CORS `credentials: true`, explicit `origin`, and `x-csrf-token` in `allowHeaders`. See [CORS](/en/web/middleware/cors) and [Session](/en/web/auth/auth-session-strategy).

## Frontend usage

1. Any GET (or page load) → `Set-Cookie: csrfToken=...`
2. Read value from `document.cookie` or your helper
3. Writes: header `x-csrf-token: <same>` and `credentials: 'include'` if using login cookie

```typescript
function readCsrfToken() {
  const row = document.cookie.split('; ').find((line) => {
    return line.startsWith('csrfToken=');
  });
  return row?.slice('csrfToken='.length);
}

await fetch('/api/orders', {
  method: 'POST',
  credentials: 'include',
  headers: {
    'Content-Type': 'application/json',
    'x-csrf-token': readCsrfToken()!, // [!code highlight]
  },
  body: JSON.stringify({ sku: 'A1' }),
});
```

First POST without cookie: **403**, but response may still set cookie—retry after read.

## Match frontend conventions

Already using `x-xsrf-token` or different cookie name:

```typescript
csrf({
  cookie: { name: 'XSRF-TOKEN', sameSite: 'lax', maxAge: 86400 }, // [!code highlight]
  headerName: 'x-xsrf-token',
});
```

Align `sameSite` / `path` / `secure` / `maxAge` with business cookies; cross-site frontends often use `lax`.

## Skip webhooks and health checks

Callbacks and probes have no browser cookie—use `ignore` by path; do not disable CSRF globally.

```typescript
csrf({
  // [!code focus:3]
  ignore: (ctx) => {
    return ctx.request.pathname.startsWith('/webhooks/');
  },
});
```

Headers and cookie only—does not read body; independent of `body()`.

Default safe methods: GET / HEAD / OPTIONS / QUERY. Override entire list with **`ignoreMethods`**:

```typescript
csrf({
  ignoreMethods: ['GET', 'HEAD', 'OPTIONS', 'QUERY', 'PUT'], // [!code highlight]
});
```

```typescript
csrf({
  ignoreMethods: [], // [!code highlight]
});
```

Prefer `ignore` for webhooks; do not stuff write methods into `ignoreMethods` casually.

## Related

- [Session strategy](/en/web/auth/auth-session-strategy)
- [CORS](/en/web/middleware/cors)
- [Helmet](/en/web/security/helmet)