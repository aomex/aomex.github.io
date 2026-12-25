---
outline: deep
---

# Session strategy

Browser login state in **HttpOnly Cookie**: cookie holds opaque `sessionId`; user payload lives in shared [`Caching`](/en/core/cache) (memory / Redis). Cross-origin SPAs also need [CORS](/en/web/middleware/cors) with credentials and [CSRF](/en/web/security/csrf)—missing either breaks login or enables cross-site writes.

Good for same-site or trusted frontends with server-side revocation; mobile / machine clients often use [Bearer](/en/web/auth/auth-bearer-strategy) or [JWT](/en/web/auth/auth-jwt-strategy).

## Install

Session from `@aomex/auth`; storage needs `@aomex/cache` (Redis adapter for production). CORS / CSRF for cross-origin cookies.

```bash
pnpm add @aomex/auth @aomex/cache
# Cross-origin: pnpm add @aomex/cors @aomex/csrf
# Shared sessions: pnpm add @aomex/cache-redis-adapter
```

```typescript
import { AuthSessionStrategy } from '@aomex/auth/session';
```

## Mount CORS and CSRF first

Cross-origin cookies require:

1. `credentials: 'include'` on requests
2. `Access-Control-Allow-Credentials: true` and concrete `Access-Control-Allow-Origin` (not `*`)
3. CSRF header on writes

`credentials: true` **requires explicit `origin`**—parameterless `cors()` throws. CSRF double-submit: `csrfToken` cookie + `x-csrf-token` header.

```typescript
import { cors } from '@aomex/cors';
import { csrf } from '@aomex/csrf';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [
    // [!code focus:8]
    cors({
      origin: 'https://app.example.com',
      credentials: true,
      allowHeaders: ['Content-Type', 'x-csrf-token'],
    }),
    csrf(),
    routers('./src/routers'),
  ],
});
```

::: tip
Local split ports: `origin: 'http://localhost:5173'`, not `*`. Same origin may omit `cors()`; CSRF still recommended.
:::

Order: cors → csrf → routers—both **before** routers so errors carry CORS / fresh CSRF cookie.

Frontend writes:

```typescript
const csrfToken = document.cookie
  .split('; ')
  .find((row) => row.startsWith('csrfToken='))
  ?.split('=')[1];

await fetch('https://api.example.com/api/posts', {
  method: 'POST',
  credentials: 'include', // [!code highlight]
  headers: {
    'Content-Type': 'application/json',
    'x-csrf-token': csrfToken!, // [!code highlight]
  },
  body: JSON.stringify({ title: 'hi' }),
});
```

Safe methods skip CSRF check by default; first visit issues `csrfToken` (`HttpOnly=false`). Details: [CSRF](/en/web/security/csrf).

## store, cookie, onLoaded

`cookie.maxAge` (seconds) required—also cache TTL. `onLoaded` maps Stored to identity; `false` → **401**.

```typescript
import { Auth } from '@aomex/auth';
import { AuthSessionStrategy } from '@aomex/auth/session';
import { Caching } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';
import { body, Router } from '@aomex/web';
import { rule } from '@aomex/common';

const cache = new Caching(new CacheMemoryAdapter());

const auth = new Auth({
  strategies: {
    session: new AuthSessionStrategy({
      store: cache, // [!code highlight]
      cookie: {
        maxAge: 7 * 24 * 3600,
        // Cross-site SPA prod: sameSite: 'none', secure: true
      },
      onLoaded: async (data: { userId: number }) => {
        const user = await findActiveUser(data.userId);
        return user ?? false;
      },
      onAuthorize(minRole: number) {
        return this.getIdentity().role >= minRole;
      },
    }),
  },
});
```

Production / multi-instance: same `Caching` with Redis—[Cache](/en/core/cache).

Default cookie name **`sessionId`**; `setCookie` defaults `httpOnly: true`, `sameSite: 'strict'`. Cross-site SPA: `'none'` + `secure`, align `name` / `path` / `domain`:

```typescript
new AuthSessionStrategy({
  store: cache,
  cookie: {
    // [!code focus:7]
    maxAge: 7 * 24 * 3600,
    name: 'sid',
    path: '/',
    domain: '.example.com',
    sameSite: 'none',
    secure: true,
  },
  onLoaded: async (data: { userId: number }) => {
    const user = await findActiveUser(data.userId);
    return user ?? false;
  },
});
```

**`sliding`**: renew TTL and cookie on each auth. **`generateCacheKey`**: prefix when sharing Redis (default `auth:session:${sessionId}`):

```typescript
new AuthSessionStrategy({
  store: cache,
  cookie: { maxAge: 7 * 24 * 3600 },
  sliding: true, // [!code highlight]
  generateCacheKey: (sessionId) => {
    return `shop:session:${sessionId}`;
  },
  onLoaded: async (data: { userId: number }) => {
    const user = await findActiveUser(data.userId);
    return user ?? false;
  },
});
```

## Login, auth, logout

Login routes **without** `authenticate`. `strategy.login(ctx, stored)` writes cache and cookie (new `sessionId`; removes old session if cookie present). Private routes `authenticate('session')`, read `ctx.auth.session`.

```typescript
const session = auth.strategy('session');

export const publicRouter = new Router({ prefix: '/api' });

// [!code focus:12]
publicRouter.post('/login', {
  mount: [body({ email: rule.email(), password: rule.string() })],
  action: async (ctx) => {
    const user = await verifyPassword(ctx.body);
    if (!user) {
      return ctx.throw(401, 'invalid credentials');
    }

    await session.login(ctx, { userId: user.id }); // [!code highlight]
    ctx.send({ ok: true });
  },
});

publicRouter.post('/logout', {
  action: async (ctx) => {
    await session.logout(ctx);
    ctx.send(204, null);
  },
});

export const privateRouter = new Router({
  prefix: '/api',
  mount: [auth.authenticate('session')],
});

privateRouter.get('/me', {
  action: async (ctx) => {
    ctx.send(ctx.auth.session.data); // [!code highlight]
  },
});
```

```typescript
ctx.auth.session; // { sessionId: string; data: Loaded }
```

`logout` clears cache and cookie; `touch` renews only. `regenerateSessionId(ctx)` after privilege changes (optional new Stored).

::: warning
Cross-origin frontends must use `credentials: 'include'` or `sessionId` never sends—login OK then immediate 401.
:::

## Session vs Bearer / JWT

| | Session | Bearer / JWT |
| ---------- | ------------------------------- | ------------------------------------ |
| Credential | HttpOnly Cookie | Header / local storage |
| Cross-origin | CORS credentials + often CSRF | Usually `Authorization` only |
| Revoke | Delete cache | Bearer delete session; JWT TTL / denylist |
| Clients | Browser SPA / admin | Apps, open API, service-to-service |

Same-site admin: Session; open API: Bearer or JWT. Entry: [Auth](/en/web/auth/).

## Related

- [CORS](/en/web/middleware/cors)
- [CSRF](/en/web/security/csrf)
- [Auth](/en/web/auth/)
- [Cache](/en/core/cache)
- [Bearer strategy](/en/web/auth/auth-bearer-strategy)