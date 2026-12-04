---
outline: deep
---

# Multi-instance Hub

Hub tracks **who is in which room** and **how to fan out broadcasts**. The default in-memory Hub only sees connections on **this Node process**—fine for local dev.

When do you need Redis Hub?

- Multiple Web replicas in production; users may hit different machines
- Console (or another process) must `ws.room(...).send` to browsers still connected on Web workers

Transport (ws / Socket.IO) and Hub are **separate**: changing client protocol does not require changing Hub; going multi-instance means changing Hub only.

Delivery remains best-effort: Redis `PUBLISH` succeeding does not mean every machine finished fan-out, let alone every browser rendered the message.

## Default: MemoryHub

Omit `hub` to use memory. Single machine / local pairing stays this way—the entry doc’s `new WebsocketApp({ ... })` already does.

Limitation: `room().send` in process A does **not** reach connections on process B. Web and Console as separate processes—Console sends never reach browsers without a shared Hub.

## Production: RedisHub

```bash
pnpm add @aomex/websocket-redis-hub
```

Each machine still tracks local connections and room membership; cross-machine broadcast uses Redis Pub/Sub. When a room has no local members, it unsubscribes to avoid idle subscriptions.

`host` / `port` / password match usual ioredis setup. Shared Redis across projects: change `channel` (Pub/Sub prefix, default `aomex:websocket:hub`). `fanoutBatchSize` is local fan-out batch size—usually leave default.

```typescript
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { RedisHub } from '@aomex/websocket-redis-hub';
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  transport: new WsTransport(),
  hub: new RedisHub({ // [!code focus:8]
    host: '127.0.0.1',
    port: 6379,
    password: process.env.REDIS_PASSWORD,
    db: 2,
    channel: 'aomex:websocket:hub',
    fanoutBatchSize: 512,
  }),
  mount: [channels('./src/channels')],
});
```

Actual channels are `{prefix}:a` (everyone) and `{prefix}:r:{room}`. **Every process that must interoperate** (Web replicas, Console that pushes) needs the same Redis and `channel` prefix.

::: warning
With Socket.IO transport, **do not** also mount Socket.IO’s official Redis adapter. Rooms and broadcast use aomex `hub` only—two systems is trouble.
:::

## Console cross-process push

Same pattern as the entry doc: `ws` in its own module; Web `attach`; Console **import only, never attach**. Both construct with the same `RedisHub` config:

```typescript
// In a Console command
import { ws } from '@/ws';

await ws.room(`order:${orderId}`).send('order.updated', order);
await ws.all.send('system.notice', { text: 'Maintenance at 23:00 tonight' });
```

Sends wait until Hub is ready. Clients offline at send time miss the message—on next page load, reconcile state over HTTP.

## Next steps

- [App entry](/en/websocket/) — attach and push patterns
- [Transport](/en/websocket/transport)
- [Clustering and scale](/en/advanced/cluster)