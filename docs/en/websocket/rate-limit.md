---
outline: deep
---

# Rate limit

Someone stays connected and floods `send`—WebSocket limits **each inbound message** (not connection count). Use `websocketRateLimit()` from `@aomex/rate-limit/websocket`: mount **before** `channels()`, over limit pushes `event: 'error'`, skips business handlers, keeps the connection open (no disconnect → instant reconnect storm).

Counts use required [`Caching`](/en/core/cache), same as HTTP. Memory locally; multi-replica share one Redis-backed instance.

```bash
pnpm add @aomex/rate-limit
```

## Stop spam first

`store` is **required**. Window via `window` (ms or `'10s'` / `'1 minute'`); count via `limit`. Default id is `ctx.client.request.ip`—multiple connections from the same IP share quota. `ctx.client.request` exists from handshake:

```typescript
import { websocketRateLimit } from '@aomex/rate-limit/websocket';
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';
import { cache } from '@/services/cache.service';

new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  transport: new WsTransport(),
  mount: [
    // [!code focus:7]
    websocketRateLimit({
      store: cache,
      limit: 30,
      window: '10s', // [!code highlight]
    }),
    channels('./src/channels'),
  ],
});
```

Defaults are 1 hour / 2500—loose for chat; “30 per 10s” fits spam bots better.

## By logged-in user; allow / deny lists

Custom `id` for users; return `false` to skip. `allowList` for local debug; `denyList` to reject banned accounts. Override `errorMessage` (default i18n “too many requests”):

```typescript
// [!code focus:19]
websocketRateLimit({
  store: cache,
  limit: 60,
  window: '1 minute',
  id: (ctx) => {
    const userId = ctx.client.data['userId'];
    if (typeof userId === 'string') {
      return userId;
    }
    return ctx.client.request.ip;
  },
  allowList: (ctx) => {
    return ctx.client.request.ip === '127.0.0.1';
  },
  denyList: (ctx) => {
    return ctx.client.data['banned'] === true;
  },
  errorMessage: 'Sending too fast, try again later',
});
```

## Multi-replica: shared Caching

Pass the same [`Caching`](/en/core/cache) as HTTP. Even on one instance, key prefixes differ (`aomex-rate-limit:ws:…` vs `aomex-rate-limit:…`), so quotas do not eat each other. Real IP depends on Web `proxyIP` (handshake uses the same chain).

```typescript
import { websocketRateLimit } from '@aomex/rate-limit/websocket';
import { cache } from '@/services/cache.service';

// [!code focus:5]
websocketRateLimit({
  store: cache,
  limit: 30,
  window: '10s',
});
```

Locally use a memory `Caching` from the composition root; multi-replica should share Redis.

## Next

- [Abuse](/en/websocket/abuse)
- [HTTP rate limit](/en/web/security/rate-limit)
- [App entry](/en/websocket/)
- [Channels](/en/websocket/channel)
