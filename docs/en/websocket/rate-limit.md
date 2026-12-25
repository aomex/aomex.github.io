---
outline: deep
---

# Rate limit

When someone keeps a WebSocket open and floods messages in a short time, you need a count that stops them. This limit is on **each inbound message**, not on how many connections are allowed.

The WebSocket usage of `@aomex/rate-limit` is `websocketRateLimit()`: attach it **before** `channels()`. Over the limit, the current connection is pushed `event: 'error'`, business code does not run, and the connection stays open. It does not disconnect, so the client cannot reconnect immediately and flood again.

Counts live on a required [`Caching`](/en/core/cache). Locally, use memory. Multiple replicas need a shared Redis adapter, and every process must pass a cache they can all see.

This page covers only WebSocket inbound rate limit. HTTP API rate limit is on [Rate limit (Web)](/en/web/security/rate-limit).

First get WebSocket running as on [App entry](/en/websocket/). The project already has a `Caching`. The scaffold usually exports `cache` from `src/services/cache.service.ts`. If not, create it from [Cache](/en/core/cache) first.

## Install

```bash
pnpm add @aomex/rate-limit
```

You also need the cache package. The project usually already has it:

```bash
pnpm add @aomex/cache
```

Import WebSocket usage from the subpath `@aomex/rate-limit/websocket`.

## Stop a flood first

Open `src/ws.ts`. `store` is required; pass the `cache` from the composition root. The time window is `window` (milliseconds, or a readable duration such as `'10s'` / `'1 minute'`). The count is `limit`.

The default counts by the IP on the handshake request: several connections from the same IP share the quota. After the handshake, `ctx.client.request` is available.

```typescript
// src/ws.ts
import { websocketRateLimit } from '@aomex/rate-limit/websocket';
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';
import { cache } from '@/services/cache.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  transport: new WsTransport(),
  mount: [
    websocketRateLimit({ // [!code focus:5]
      store: cache,
      limit: 30,
      window: '10s',
    }),
    channels('./src/channels'),
  ],
});
```

If you omit `limit` / `window`, the default is 2500 messages in 1 hour. That is loose for most chat apps and will not stop a script flood. “30 messages in 10 seconds” above is a better first gate against a bot. Relax or tighten it for your app.

After start, connect from the browser and send more than 30 messages in a row in the console. The event name can be anything. Rate limit runs before the Channel:

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onmessage = (ev) => {
  console.log(JSON.parse(String(ev.data)));
};
socket.onopen = () => {
  for (let i = 0; i < 40; i++) {
    socket.send(JSON.stringify({ event: 'ping', data: {} }));
  }
};
```

The first several messages may still enter business code (for example you receive `pong`). After the window limit, you see `{ event: 'error', data: { message: 'Too many requests' } }`. If the language is not English, the copy follows the app `language`. The connection should still show as connected. You can wait for the window to pass and send again.

If you attach it **after** `channels()`, business code has already run before the limit, and a flood is not stopped.

## Over-limit copy

The default copy is “Too many requests”. To use your own sentence, pass `errorMessage`:

```typescript
websocketRateLimit({
  store: cache,
  limit: 30,
  window: '10s',
  errorMessage: 'Sending too often, try again later', // [!code highlight]
}),
```

Flood again. `message` in the console should become the sentence you wrote.

## Count by logged-in user

A company egress or a campus network often shares one IP among many people. After login, counting by user id is more reasonable. Write an `id` function: return a string to count by that key. Return `false` to skip the limit for this message.

You need to write the user id into `ctx.client.data` in a Channel first. See [Event channels](/en/websocket/channel). If the user is not logged in yet, you can fall back to IP.

```typescript
websocketRateLimit({
  store: cache,
  limit: 60,
  window: '1 minute',
  id: (ctx) => { // [!code focus:7]
    const userId = ctx.client.data['userId'];
    if (typeof userId === 'string') {
      return userId;
    }
    return ctx.client.request.ip;
  },
}),
```

A typical use of `id` returning `false` is: health-check events should not use the quota.

```typescript
websocketRateLimit({
  store: cache,
  limit: 30,
  window: '10s',
  id: (ctx) => { // [!code focus:6]
    if (ctx.event === 'ping') {
      return false;
    }
    return ctx.client.request.ip;
  },
}),
```

## Allow list and deny list

- `allowList`: returning `true` means this message is not counted and not blocked. Useful for local debugging.
- `denyList`: returning `true` pushes “Denied” immediately, does not continue handling, and does not count. Useful for a mark that is already banned.

```typescript
websocketRateLimit({
  store: cache,
  limit: 60,
  window: '1 minute',
  allowList: (ctx) => {
    return ctx.client.request.ip === '127.0.0.1';
  },
  denyList: (ctx) => {
    return ctx.client.data['banned'] === true;
  },
  errorMessage: 'Sending too often, try again later',
}),
```

If local debugging went through `allowList`, sending 40 messages will not show over-limit. That is expected. To verify the limit, remove the allow list first, or visit in a way that is not `127.0.0.1`.

When `denyList` matches, the copy always uses “Denied” (it follows the language). It does not use `errorMessage`. `errorMessage` only covers the over-count case.

Both functions can return a Promise, so you can look up the cache first.

## Multiple replicas: share one Caching

Locally, the memory `Caching` from the composition root is enough. Multiple replicas must switch to a Redis adapter every process can read and write. Otherwise each machine counts on its own, and the total limit is about `limit × machine count`.

You can pass the same [`Caching`](/en/core/cache) as HTTP rate limit. Even with the same instance, WebSocket rate-limit keys and HTTP rate-limit keys are different, so the two quotas do not eat each other.

```typescript
import { websocketRateLimit } from '@aomex/rate-limit/websocket';
import { cache } from '@/services/cache.service';

websocketRateLimit({
  store: cache,
  limit: 30,
  window: '10s',
});
```

The real IP depends on `proxyIP` on the Web app. The handshake request uses the same path as ordinary HTTP. Behind a reverse proxy, if everyone becomes the gateway IP, the limit will hit a whole group of users by mistake.

Rate limit is a soft cap: over the limit, the connection stays open. If the other side is scanning event names that should not exist, [Abuse protection](/en/websocket/abuse) is a better fit. When the count is full, it bans the IP and disconnects.
