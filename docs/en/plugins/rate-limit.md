---
outline: deep
---

# Rate limit

Count per client key in a time window; over limit → **429**—blocks abuse and bursts.

**IP / connection limits in production: prefer Nginx** (`limit_req_zone` / `limit_req`)—stops traffic before Node; replicas need no Redis. `@aomex/rate-limit` fits **per-user / API Key** buckets, tight single routes (SMS login), or local without a proxy.

Default **in-memory** per process—fine single instance; multiple replicas in-app counting need Redis or effective limit ≈ `limit × instances`.

```bash
pnpm add @aomex/rate-limit
# Shared in-app counting across instances:
pnpm add @aomex/rate-limit-redis-store
```

## Site-wide mount

If the edge already rate-limits by IP, skip another site-wide layer. For business keys or local direct, mount `rateLimit()` early—**429** without per-action counting.

```typescript
import { rateLimit } from '@aomex/rate-limit';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [
    // [!code focus:7]
    rateLimit({
      limit: 100,
      window: 60_000, // [!code highlight]
    }),
    routers('./src/routers'),
  ],
});
```

`window`: ms or `'1 hour'`, `'30s'` (default 1 hour). `limit`: allowed hits per window (default 2500). Unconfigured ≈ IP, 2500/hour—loosen locally so you do not lock yourself out.

Plain WebMiddleware; **429** on exceed. Default `X-RateLimit-*` headers; hide with:

```typescript
rateLimit({
  limit: 100,
  window: 60_000,
  headers: false, // [!code highlight]
});
```

## Custom id, skip health, deny list

Default `id` is `ctx.request.ip`. API Key or user buckets—custom `id`; `false` skips counting (health). **`allowList`** skips; **`denyList`** → **403** without window.

```typescript
rateLimit({
  // [!code focus:18]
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

IP-only behind NAT can hurt offices; login/SMS fit user or API Key keys. Very tight site limits → per-route mounts for hot paths.

## Single route only

Login / OTP—mount on route `mount` beside `body()`:

```typescript
import { body } from '@aomex/web';
import { rule } from '@aomex/common';

router.post('/login', {
  mount: [
    rateLimit({ limit: 10, window: 60_000 }), // [!code highlight]
    body({ email: rule.email(), password: rule.string() }),
  ],
  action: async (ctx) => {
    /* ... */
  },
});
```

## Production replicas: Redis

Memory store per Pod doubles quotas. `RateLimitRedisStore` shares counts.

Pass `RedisOptions` only—not a built `Redis` instance. `ioredis` bundled. `lazyConnect` via [`registerLifecycle`](/en/core/service#lifecycle-hooks).

```typescript
import { RateLimitRedisStore } from '@aomex/rate-limit-redis-store';

rateLimit({
  store: new RateLimitRedisStore({
    // [!code highlight]
    host: '127.0.0.1',
    port: 6379,
  }),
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

Explicit memory: `@aomex/rate-limit/memory`; cleared on shutdown. Custom store: atomic `getAndSet`; optional `onInit` / `onDestroy`—see types.

::: tip
With Nginx: **prefer** `limit_req` for IP; app layer for login/SMS/key quotas—do not stack identical tight IP limits.
:::

## Next steps

- Honeypot / counters / IP ban: [Abuse protection](/en/plugins/abuse)
- WebSocket message limits: [Rate limit (WebSocket)](/en/websocket/rate-limit)
- Real IP: [Web app entry](/en/web/) `proxyIP`
- Identity: [Auth](/en/plugins/auth)
- Errors: [Error format](/en/web/errors)