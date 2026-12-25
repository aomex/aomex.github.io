---
outline: deep
---

# Multi-machine Hub

Hub records who is in which room, and how a broadcast reaches those people. The default in-memory Hub only knows connections in **this Node process**. When you run one server locally, that is enough.

You must switch to a Redis Hub in these two cases:

- Production runs several Web replicas, and a user may connect to a different machine
- Console or another process also needs `ws.room(...).send` to push to browsers still connected on the Web process

[Redis](https://redis.io/docs/latest/) is a common in-memory database. This page uses its [publish / subscribe](https://redis.io/docs/latest/develop/pubsub/): one machine publishes “please push this room”, and other machines receive that and push to their own connections. aomex Redis Hub talks to Redis with [ioredis](https://github.com/redis/ioredis).

Transport (standard WebSocket or Socket.IO) and Hub are configured separately. Changing the client protocol does not require changing Hub. Going multi-machine only changes Hub.

First get WebSocket running on one machine as on [App entry](/en/websocket/). For cross-process pushes, this machine or the server needs a Redis you can reach. If it is not installed, you can start one with Docker (you need [Docker](https://docs.docker.com/) already):

```bash
docker run --name aomex-redis -p 6379:6379 -d redis:7
```

After the container is running, `127.0.0.1:6379` is enough for the examples below. In production, use your own Redis address, password, and database number. Do not expose a passwordless development instance to the public internet.

Delivery is still best-effort. Redis reporting a successful publish does not mean every machine has finished the push, and it does not mean the browser has already drawn it. Persist important state, and let the client catch up over HTTP.

## Stay on the in-memory Hub on one machine

If you omit `hub`, the in-memory implementation is used. For one machine and local wiring, leave `hub` out of `src/ws.ts`.

Remember the limit: `room().send` in process A does not reach connections on process B. If Web and Console are two processes, no matter how Console sends, the browser will not receive it.

If you explicitly want to change how many connections one local fan-out writes at a time, you can pass a memory Hub yourself. You usually do not need to:

```typescript
import { MemoryHub, WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  transport: new WsTransport(),
  hub: new MemoryHub({ fanoutBatchSize: 256 }), // [!code highlight]
  mount: [channels('./src/channels')],
});
```

`fanoutBatchSize` defaults to `256`. When a room has a lot of people, the framework writes to local connections in batches so one pass does not fill up. A larger number writes more in one batch. Keep the default until you have measurements.

## Go multi-machine: switch to RedisHub

Install:

```bash
pnpm add @aomex/websocket-redis-hub
```

Each machine still keeps a local map of which connections it has and which rooms they are in. Cross-machine broadcasts go through Redis. When a room has nobody left on this machine, this machine stops receiving that room’s cross-machine messages, so it does not subscribe to empty rooms.

Open `src/ws.ts` and pass `hub`:

```typescript
// src/ws.ts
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

`host` / `port` / `password` / `db` are the same as configuring ioredis. Full options are in [ioredis RedisOptions](https://github.com/redis/ioredis/blob/main/API.md). If local Redis has no password, delete the `password` line.

`channel` is the pub/sub channel **prefix**. The default is `aomex:websocket:hub`. When several projects share one Redis, change it to a name that will not collide, or the two projects’ broadcasts will mix. The real channels are `{prefix}:a` (everyone) and `{prefix}:r:{room-name}` (one room).

Every process that should talk to the others (each Web replica, and any Console that pushes) must use the same Redis and the same `channel` prefix. If one machine writes the wrong prefix, that machine will not receive anyone else’s broadcasts.

`fanoutBatchSize` means the same as on the memory Hub. The default is `256`. The example above uses `512` only to show that you can change it. It is not required.

If you use Socket.IO transport, still do not attach Socket.IO’s official Redis adapter. Rooms and broadcasts only follow aomex `hub`. Stacking two paths is a trap.

Constructing `new RedisHub(...)` does not connect to Redis yet. It connects when someone first opens a WebSocket, or when you first call `room().send`. If Redis is not up, handshake or push fails, and the logs show a transport or Hub init error.

After you change `src/ws.ts`, restart the HTTP entry. The browser still connects to the same URL. On one machine, join-room and chat should work the same as before the Hub change. The difference shows up when a second process pushes.

## Use two processes to confirm a cross-machine push

During local development you can open two terminals to stand in for “Web” and “another push process”. Both sides of `src/ws.ts` must use the same Redis config.

1. Terminal A: start the HTTP entry as usual (already `attach`ed).
2. Connect from the browser, and `join` a room, for example `lobby`.
3. Terminal B: do not `attach`, and do not `listen` on the same port. A small script only imports and pushes.

First make sure a Channel already lets someone join `lobby`. Then create a temporary file `scripts/push-lobby.ts` in the project root:

```typescript
// scripts/push-lobby.ts
import { ws } from '../src/ws';

await ws.room('lobby').send('system.notice', { text: 'from another process' });
```

Run this in the project root:

```bash
node --import tsx/esm scripts/push-lobby.ts
```

The real Console form is in the next section. This only lets you see that the second process has no browser connections, but if Redis and the prefix match, the browser on terminal A still receives `system.notice`.

If the browser does not react, check in this order:

| What you see | Check first |
| --- | --- |
| The second process fails to connect to Redis as soon as it pushes | Redis is not running, or host / port / password is wrong |
| The second process does not error, but the browser gets nothing | The browser did not `join` that room, or the `channel` prefix differs |
| Chat works on one machine, then everything fails after switching to Redis | The Redis address is wrong, or a firewall blocked 6379 |

A client that was offline at the time will not receive the message. The next time the page opens, pull the state over HTTP.

## Push from Console across processes

Same habit as the entry page: `ws` is exported from its own file. The Web process is responsible for `attach`. Console **only imports, and never attaches**. Both sides pass the same `RedisHub` config when they construct, which usually means the same `src/ws.ts`.

In a Console command `action`:

```typescript
// for example src/commanders/notify.cmd.ts
import { ws } from '@/ws';

await ws.room('lobby').send('system.notice', { text: 'Maintenance tonight at 23:00' });
await ws.all.send('system.notice', { text: 'Maintenance tonight at 23:00' });
```

Send waits until Hub is ready. How to write Console commands is on [Console app entry](/en/console/) and [Command routing](/en/console/commander).

Do not call `ws.attach(...)` at the top of `src/cli.ts` or a command file. The Console process does not have the HTTP Server the browser uses. Attach would not match anything.

## Extra numbers in the local snapshot

After you switch to Redis Hub, `subscribedRooms` on `await ws.stats()` is no longer always `0`. It is the number of room channels this machine is currently receiving. `onMetric` may also emit `publish`, `subscribe`, and `unsubscribe`. Those are this machine’s view, not a sum of every machine in the cluster.

## How to start more than one process

How to choose replicas, PM2, or `clusterListen` is on [Multi-process and scaling](/en/advanced/cluster). Whichever you use, as soon as the process that pushes and the process that holds browser connections are not the same, you need Redis Hub.

Attach and push usage still follow [App entry](/en/websocket/). How the protocol connects is on [Transport](/en/websocket/transport).
