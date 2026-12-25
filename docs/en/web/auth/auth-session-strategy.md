---
outline: deep
---

# Session strategy

A **session** is the usual browser login: after login succeeds, the server sends the browser a cookie; on later requests the browser sends that cookie automatically, and the server uses it to recognize you. What a cookie is, and which attributes it has, is on [MDN Set-Cookie](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Set-Cookie).

In aomex the cookie **stores only an opaque `sessionId`**. The real user data lives in shared [`Caching`](/en/core/cache) (memory locally, Redis in production). Delete the cache on the server and that session dies at once. That is not the same as stuffing a whole JWT into a cookie.

The browser sends cookies automatically, so a cross-site page can also borrow your login state for write requests; that is CSRF. If the SPA and API are different origins, you also need [CORS](/en/web/middleware/cors) with credentials allowed. Miss one piece and you get “login succeeded but the next hop 401,” or write APIs abused from someone else’s page. A pure mobile app or open platform more often uses [Bearer](/en/web/auth/auth-bearer-strategy) or [JWT](/en/web/auth/auth-jwt-strategy). How to choose is on [Authentication](/en/web/auth/).

The project must already `pnpm start`. From here you install, write login, and mount auth; locally you can: log in with curl and save the cookie → call `/api/me` and see identity → log out and call again, get **401**. Then add CORS and CSRF if you need them.

## Install the strategy and cache

The Session strategy lives in `@aomex/auth`; storing sessions also needs the cache package. In the **project root**:

```bash
pnpm add @aomex/auth @aomex/cache
```

For cross-origin cookies, also install:

```bash
pnpm add @aomex/cors @aomex/csrf
```

When several machines must share sessions, install the Redis adapter; see [Cache](/en/core/cache):

```bash
pnpm add @aomex/cache-redis-adapter
```

## Prepare one shared cache

If the project has no `src/services/cache.service.ts` yet, create it. Locally the memory adapter is enough; a process restart drops sessions, so this is only for trying on your machine.

```typescript
// src/services/cache.service.ts
import { Caching } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';

export const cache = new Caching(new CacheMemoryAdapter());
```

In production or with several instances, switch to the same Redis-backed `cache` and pass it to Session, or login lands on machine A and the next hop on machine B, which looks like “just logged in, then 401.” The composition root `new`s once and plugins share it; do not build a cache per strategy.

## Map the cookie sessionId to a user

Create `src/auth.ts`. `store` is required; pass the `cache` above. `cookie.maxAge` is required, in **seconds**, and is also how long this session lives in the cache. The demo writes `7 * 24 * 3600`, which is 7 days.

`onLoaded` turns “the data you stored at login” into a business identity. Annotate the stored type on the parameter. When the user is gone, return `false`; the result is **401**.

```typescript
// src/auth.ts
import { Auth } from '@aomex/auth';
import { AuthSessionStrategy } from '@aomex/auth/session';
import { cache } from '@/services/cache.service';

type Stored = { userId: number };
type Loaded = { userId: number; email: string; role: number };

const demoUsers = new Map<number, Loaded>([
  [1, { userId: 1, email: 'ada@example.com', role: 1 }],
]);

export const auth = new Auth({
  strategies: {
    session: new AuthSessionStrategy({ // [!code focus:13]
      store: cache,
      cookie: {
        maxAge: 7 * 24 * 3600,
      },
      onLoaded: async (data: Stored) => {
        const user = demoUsers.get(data.userId);
        return user ?? false;
      },
      onAuthorize(minRole: number) {
        return this.getIdentity().role >= minRole;
      },
    }),
  },
});
```

The default cookie name is **`sessionId`**. `setCookie` defaults to `httpOnly: true` (frontend JS cannot read it, which lowers XSS stealing the session) and `sameSite` Strict. If login is enough and you do not check role, you can omit `onAuthorize`.

## Login, see yourself, log out

Create `src/routers/account.router.ts`. Do not mount `authenticate` on login or logout: at login there is no session yet; at logout, even if the session is already broken, you should still be able to clear the cookie.

After login succeeds, call `auth.strategy('session').login(ctx, stored)`: it writes the cache and `Set-Cookie`. The shape you store must match `onLoaded`’s parameter; here it is `{ userId }`.

```typescript
// src/routers/account.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';
import { auth } from '@/auth';

const demoUser = {
  id: 1,
  email: 'ada@example.com',
  password: 'secret',
};

export const publicRouter = new Router({ prefix: '/api' });

publicRouter.post('/login', { // [!code focus:30]
  mount: [body({ email: rule.email(), password: rule.string() })],
  action: async (ctx) => {
    const { email, password } = ctx.body;
    if (email !== demoUser.email || password !== demoUser.password) {
      return ctx.throw(401, 'Wrong email or password');
    }

    await auth.strategy('session').login(ctx, { userId: demoUser.id });
    ctx.send({ ok: true });
  },
});

publicRouter.post('/logout', {
  action: async (ctx) => {
    await auth.strategy('session').logout(ctx);
    ctx.send(204, null);
  },
});

export const privateRouter = new Router({
  prefix: '/api',
  mount: [auth.authenticate('session')],
});

privateRouter.get('/me', {
  action: async (ctx) => {
    ctx.send(ctx.auth.session.data);
  },
});
```

After a successful check, `ctx.auth.session` is `{ sessionId, data }`. `data` is what `onLoaded` returned, so `/me` above also sends email and role. Do not return `sessionId` to the frontend as a token.

If the login request already carried an old cookie, after the new session is written the old session is deleted so the old id cannot keep working.

## Save the cookie with curl, then call

First confirm the app has **not** mounted `csrf()` globally. If the scaffold already mounted it, POST login 403s; go to “Browser cross-origin” below, send the CSRF header, or temporarily remove csrf from `src/web.ts`’s mount and retry curl.

```bash
pnpm start
```

Log in with a cookie jar (`-c` writes the server’s cookies to a file):

```bash
curl -s -c /tmp/aomex-session.txt -X POST http://localhost:3000/api/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"ada@example.com","password":"secret"}'
```

On success the body is `{ "ok": true }`. Open `/tmp/aomex-session.txt`; you should see a cookie named `sessionId`. Then send it with `-b`:

```bash
curl -s -b /tmp/aomex-session.txt http://localhost:3000/api/me
```

On success it looks like:

```json
{ "userId": 1, "email": "ada@example.com", "role": 1 }
```

Calling `/me` without the cookie returns **401**:

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/me
```

After logout, calling again should also be 401:

```bash
curl -s -b /tmp/aomex-session.txt -c /tmp/aomex-session.txt \
  -X POST http://localhost:3000/api/logout
curl -s -o /dev/null -w '%{http_code}\n' -b /tmp/aomex-session.txt \
  http://localhost:3000/api/me
```

Without [error format](/en/web/errors), a 401 body is often `Unauthorized`. Wrong email or password on login is also 401; the body looks like `Wrong email or password`.

## Browser cross-origin: mount CORS and CSRF

When the frontend page and API are not the same origin (for example the page is `http://localhost:5173` and the API is `http://localhost:3000`), all of these must hold:

1. Frontend requests use `credentials: 'include'` (or XHR `withCredentials`)
2. Server CORS sets `credentials: true`, and `origin` is the **concrete frontend URL**, not `*`
3. Writes send the CSRF header, or another site can borrow your cookie to POST

With `credentials: true` you must set `origin` explicitly (locally you can also use `allowLocalhost: true`); you cannot rely on parameterless `cors()` reflection, or startup or the request throws. CSRF uses double-submit: the readable cookie `csrfToken` must match the `x-csrf-token` header. Details are on [CSRF](/en/web/security/csrf).

Open `src/web.ts` and mount CORS and CSRF **before** `routers`:

```typescript
import { cors } from '@aomex/cors';
import { csrf } from '@aomex/csrf';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:9]
    cors({
      origin: 'http://localhost:5173',
      credentials: true,
      allowHeaders: ['Content-Type', 'x-csrf-token'],
    }),
    csrf(),
    routers('./src/routers'),
  ],
});
```

For local split ports, change `origin` to your frontend URL. Same-site frontend and backend (same origin) can skip CORS; still mount CSRF. If the order is reversed (csrf after routers), error responses may miss the freshly issued cookie, and the frontend stays without a token.

The frontend sends a GET first, reads `csrfToken`, then sends it on writes:

```typescript
function readCsrfToken() {
  const row = document.cookie.split('; ').find((line) => {
    return line.startsWith('csrfToken=');
  });
  return row?.slice('csrfToken='.length);
}

await fetch('http://localhost:3000/api/login', {
  method: 'POST',
  credentials: 'include', // [!code highlight]
  headers: {
    'Content-Type': 'application/json',
    'x-csrf-token': readCsrfToken()!, // [!code highlight]
  },
  body: JSON.stringify({ email: 'ada@example.com', password: 'secret' }),
});
```

Safe methods such as GET are not CSRF-checked by default. After `csrf()` is mounted, POST with curl also needs a GET first to get the cookie, then the same value in `x-csrf-token`, or you get **403**.

Cross-origin frontend must use `credentials: 'include'`, or the browser will not send `sessionId`, which looks like “login returned 200, then `/me` is 401.”

## Cookie name, domain, and SameSite

A cross-site frontend (page and API on different sites) must set `sameSite` to `'none'` and turn on `secure: true` (HTTPS only). Also align `name` / `path` / `domain` with the domain the frontend can send cookies from. Do not turn on `none` + `secure` for local `http://localhost`, or the browser may drop the cookie.

```typescript
new AuthSessionStrategy({
  store: cache,
  cookie: { // [!code focus:8]
    maxAge: 7 * 24 * 3600,
    name: 'sid',
    path: '/',
    domain: '.example.com',
    sameSite: 'none',
    secure: true,
  },
  onLoaded: async (data: { userId: number }) => {
    const user = demoUsers.get(data.userId);
    return user ?? false;
  },
});
```

After you change the cookie name, the session scheme in OpenAPI changes too. Logout clears the cookie with the `path` / `domain` you configured, so login and logout must use the same attributes.

## Sliding renewal, cache keys, and rotating the id

When the user stays active but suddenly drops offline, turn on **`sliding`**: every successful auth recomputes cache TTL and cookie expiry. Default `false`, which means the session dies a fixed `maxAge` seconds after login.

When several businesses share one Redis and you fear key collisions, change the prefix with **`generateCacheKey`**. If you omit it, the default key is `auth:session:` plus `sessionId`.

```typescript
new AuthSessionStrategy({
  store: cache,
  cookie: { maxAge: 7 * 24 * 3600 },
  sliding: true, // [!code highlight]
  generateCacheKey: (sessionId) => {
    return `shop:session:${sessionId}`;
  },
  onLoaded: async (data: { userId: number }) => {
    const user = demoUsers.get(data.userId);
    return user ?? false;
  },
});
```

To renew without changing stored content, call `touch(ctx)` on an existing session; with no valid session it returns `false`.

If permission changes after login (for example second-factor just finished), issue a new `sessionId` so an old id cannot keep working. Call `regenerateSessionId(ctx)`; you can also pass a new Stored to update storage while rotating the id. With no valid session it returns `false`.

```typescript
privateRouter.post('/elevate', {
  action: async (ctx) => {
    const nextId = await auth.strategy('session').regenerateSessionId(ctx); // [!code highlight]
    if (!nextId) {
      return ctx.throw(401);
    }
    ctx.send({ ok: true });
  },
});
```

## How Session splits from Bearer / JWT

|  | Session | Bearer / JWT |
| --- | --- | --- |
| Where credentials sit | HttpOnly cookie | Header, or the frontend stores it |
| Cross-origin | Needs CORS credentials; writes often need CSRF | Usually only `Authorization` |
| Revoke | Delete the cache | Bearer deletes the session; JWT uses short expiry or a denylist |
| Typical client | Browser admin | App, open platform, service to service |

Same-site admin prefers Session; open APIs prefer Bearer or JWT.
