---
outline: deep
---

# Rate limit

Count requests per client id in a time window; over limit returns **429**—for API abuse and traffic spikes.

**For site-wide IP / connection limits in production, prefer Nginx** (`limit_req_zone` / `limit_req`): traffic is stopped before Node, and multi-replica does not need Redis first. `@aomex/rate-limit` fits **business keys** (user / API Key), tightening a single route (login, SMS), or holding the line locally without a reverse proxy.

Counts live on required [`Caching`](/en/core/cache) (sliding window via atomic sorted sets). Use memory locally; multi-replica share one Redis-backed `Caching`, or total quota ≈ `limit × instances`.

```bash
pnpm add @aomex/rate-limit
```

## Mount site-wide

If the edge already limits by IP, you do not need another site-wide `rateLimit()`. For business keys or bare local access, put `rateLimit()` early in mount: over limit → **429** without counting in every action.

`store` is **required**—pass the composition-root [`Caching`](/en/core/cache) (memory locally / Redis in production—decided at the root):

```typescript
import { rateLimit } from '@aomex/rate-limit';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';
import { cache } from '@/services/cache.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  // [!code focus:8]
  mount: [
    rateLimit({
      store: cache,
      limit: 100,
      window: 60_000, // [!code highlight]
    }),
    routers('./src/routers'),
  ],
});
```

`window` is the counting window (ms or readable like `'1 hour'` / `'30s'`, default 1 hour); `limit` is max hits in the window (default 2500). Defaults mean “per IP, 2500 / hour”—loosen locally so you do not lock yourself out while debugging.

Plain WebMiddleware; over limit throws HTTP **429**. Responses include `X-RateLimit-*` headers by default. Hide quota details with:

```typescript
rateLimit({
  store: cache,
  limit: 100,
  window: 60_000,
  headers: false, // [!code highlight]
});
```

## By Key / user; skip health checks

Default `id` is `ctx.request.ip`. Bucket by API Key or logged-in user with your own `id`; return `false` to skip counting (health checks). Skip a whole segment with `allowList`; block IPs / probes with **`denyList`** (**403**, no window counting).

```typescript
rateLimit({
  // [!code focus:19]
  store: cache,
  limit: 60,
  window: 60_000,
  id: (ctx) => {
    if (ctx.request.pathname === '/health') {
      return false;
    }
    const key = ctx.request.headers['x-api-key'];
    if (typeof key === 'string') {
      return key;
    }
    return ctx.request.ip;
  },
  allowList: (ctx) => {
    return ctx.request.ip === '127.0.0.1';
  },
  denyList: (ctx) => {
    return ctx.request.ip === '203.0.113.9';
  },
});
```

IP-only limits behind NAT share one key for a whole office. Login / SMS fit user or API Key better. When site-wide is too tight, mount on hot routes.

## Single route only

Login and OTP routes often need a tighter cap than the site. Mount `rateLimit()` on that route next to `body()`.

```typescript
import { body } from '@aomex/web';
import { rule } from '@aomex/common';
import { cache } from '@/services/cache.service';

router.post('/login', {
  mount: [
    rateLimit({
      store: cache,
      limit: 10,
      window: 60_000,
    }), // [!code highlight]
    body({ email: rule.email(), password: rule.string() }),
  ],
  action: async (ctx) => {
    /* ... */
  },
});
```

Password stuffing fits per-account attempts + lockout—see [Attempt limit](/en/web/security/attempt-limit).

## Production multi-replica: shared Caching

Per-Pod memory doubles total quota. Pass the Redis-backed [`Caching`](/en/core/cache) from the composition root as `store`—same instance as Session / Abuse / OTP. Keys use prefix `aomex-rate-limit:…`, so they do not collide with other business keys.

```typescript
import { rateLimit } from '@aomex/rate-limit';
import { cache } from '@/services/cache.service';

rateLimit({
  store: cache, // [!code highlight]
  limit: 500,
  window: 3_600_000,
  id: (ctx) => {
    const key = ctx.request.headers['x-api-key'];
    if (typeof key === 'string') {
      return key;
    }
    return ctx.request.ip;
  },
});
```

Use a memory adapter at the composition root locally; switch to Redis for multi-replica.

::: tip
With Nginx in production: **prefer** `limit_req` for IP / connection limits; leave app-layer for login, SMS, and per-Key quotas. Do not stack the same tight IP cap on both and false-positive users.
:::

## Next

- Password stuffing cooldown: [Attempt limit](/en/web/security/attempt-limit)
- Business period quota: [Period quota](/en/web/security/quota)
- Honeypot / error tally / IP ban: [Abuse](/en/web/security/abuse)
- WebSocket inbound rate limit: [Rate limit (WebSocket)](/en/websocket/rate-limit)
- Shared store: [Cache](/en/core/cache)
- Real IP (rate-limit key): [Web app](/en/web/) proxyIP
- Identity: [Auth](/en/web/auth/)
- Error shape: [Errors](/en/web/errors)
