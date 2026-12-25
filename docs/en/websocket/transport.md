---
outline: deep
---

# Transport

The transport answers one question: which protocol the client uses to connect, and what each frame looks like. Who is in which room, and how a broadcast crosses machines, is not its job. That is [Hub](/en/websocket/hub).

`transport` on `WebsocketApp` is required. After Channel business code is written, changing transport usually means changing only `new WebsocketApp({ transport: ... })`. `path`, frame size, and handshake `verify` are configured on the app. Do not write those again on the transport constructor.

Two implementations ship today. Start with standard WebSocket.

| What you care about | Package | How the browser connects |
| --- | --- | --- |
| Native `WebSocket`, a simple protocol, a gateway that only forwards the upgrade | `@aomex/websocket-ws-transport` | `new WebSocket('ws://localhost:3000/ws')` |
| The frontend already uses Socket.IO, or you need auto-reconnect and long-poll fallback | `@aomex/websocket-socket-io-transport` | `io('http://localhost:3000', { path: '/ws' })` |

If you do not have `src/ws.ts` yet, and you do not have a Channel that replies `pong`, finish [WebSocket app entry](/en/websocket/) first. The HTTP entry must already `attach`.

## Standard WebSocket: get this running first

Standard WebSocket is built into the browser. The reference is [MDN](https://developer.mozilla.org/en-US/docs/Web/API/WebSocket). On the aomex side, the transport package uses [ws](https://github.com/websockets/ws). You configure `WsTransport`. Day to day you do not `new WebSocketServer` yourself.

If it is not installed yet:

```bash
pnpm add @aomex/websocket @aomex/websocket-ws-transport
```

Open `src/ws.ts` and confirm the transport is `WsTransport`:

```typescript
// src/ws.ts
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  path: '/ws',
  transport: new WsTransport(), // [!code highlight]
  mount: [channels('./src/channels')],
});
```

The HTTP entry is still:

```typescript
const server = app.http({});
ws.attach(app, server);
server.listen(3000);
```

After start, in the browser console:

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');

socket.onmessage = (ev) => {
  const frame = JSON.parse(String(ev.data));
  console.log(frame.event, frame.data);
};

socket.onopen = () => {
  socket.send(JSON.stringify({ event: 'ping', data: {} }));
};
```

If it worked, you see `pong` and the matching data. Server pushes to you are also JSON text frames shaped as `{ event, data }`.

If a frame is illegal (not JSON, missing a string `event`, empty event name, or longer than 128 characters), the connection is closed, with a close reason similar to `Invalid WebSocket frame`. Binary frames are ignored and do not enter a Channel.

## Heartbeat: a half-dead connection is cleared

When the network drops, the browser and the server can both still think the connection is alive. The transport sends a heartbeat to the client every 30 seconds by default. A connection that did not answer the previous round is closed, and that person is removed from the online list.

When to change it:

- The default 30 seconds fits most apps. Leave it alone.
- In unit tests, or when you do not want a timer to keep a test process alive, write `0` to turn heartbeat off.
- If a proxy idle timeout is shorter than 30 seconds, lower the interval so the proxy does not cut the connection first.

In `src/ws.ts`:

```typescript
transport: new WsTransport({
  heartbeatInterval: 30_000,
}),
```

`heartbeatInterval` is in milliseconds. `30000` is 30 seconds. If you write a negative number or a value that is not a valid number, it falls back to the default 30 seconds.

## Compression: saves bandwidth, costs CPU

`path`, `maxPayload`, and handshake checks are injected by `WebsocketApp`. Do not pass those fields when you construct `WsTransport`. Other options are forwarded to the [ws](https://github.com/websockets/ws/blob/master/doc/ws.md) server; the full list is in the official docs. The option you meet first is compression:

```typescript
transport: new WsTransport({
  perMessageDeflate: false,
  heartbeatInterval: 30_000,
}),
```

When `perMessageDeflate` is on, frames are compressed. That saves bandwidth and uses more CPU. Under high concurrency, when the machine CPU is already tight, you can turn it off. Scaffold examples sometimes write `true` explicitly. Choose based on your machine.

## Switch to Socket.IO

[Socket.IO](https://socket.io/docs/v4/) is another realtime protocol: it adds event names and auto-reconnect on top of WebSocket, and it can fall back to long polling when needed. Switch when the frontend already depends on `socket.io-client`, or when the network is poor and you need that fallback.

Rooms still go through aomex Hub. Do not also attach Socket.IO’s official Redis adapter (`@socket.io/redis-adapter`). Two broadcast paths make failures hard to find.

Install the transport package. The browser also needs the client. If the frontend and backend are not in the same repo, install the client on the frontend:

```bash
pnpm add @aomex/websocket-socket-io-transport
pnpm add socket.io-client
```

Change the transport in `src/ws.ts` to:

```typescript
// src/ws.ts
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport'; // [!code --]
import { SocketIoTransport } from '@aomex/websocket-socket-io-transport'; // [!code ++]
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  path: '/ws',
  transport: new WsTransport(), // [!code --]
  transport: new SocketIoTransport(), // [!code ++]
  mount: [channels('./src/channels')],
});
```

Channels do not change: still `channel.on('ping', ...)` and `ctx.send('pong', ...)`.

The browser uses the Socket.IO client. Native `WebSocket` cannot connect:

```typescript
import { io } from 'socket.io-client';

const socket = io('http://localhost:3000', { path: '/ws' });
socket.on('connect', () => {
  socket.emit('ping', {});
});
socket.on('pong', (data) => {
  console.log(data);
});
```

If it worked, the console shows the pong data. On Socket.IO, `socket.on('pong', ...)` receives the payload itself, without the `{ event, data }` wrapper.

`path` must match `path` on `WebsocketApp`. Both default to `/ws`. If you change only one side, the client cannot connect.

## Socket.IO options you often change

`path` and frame size are still injected by the app. The frame cap maps to Socket.IO’s buffer limit; do not pass it again on the constructor. Other options go to the Socket.IO server. See [Server options](https://socket.io/docs/v4/server-options/).

When frontend and backend are different origins, configure CORS. If the local frontend is on another port, you can start with:

```typescript
transport: new SocketIoTransport({
  cors: { origin: '*' }, // [!code highlight]
  pingInterval: 25_000,
  pingTimeout: 20_000,
}),
```

- `cors.origin: '*'` is for local wiring only. In production, set your frontend origin, and do not casually combine it with cookie-based cross-origin requests.
- `pingInterval` / `pingTimeout` are in milliseconds. Socket.IO uses this pair for heartbeat. Defaults follow the Socket.IO docs. Leave them alone unless you are mis-detecting disconnects. Too short an interval makes phones on a weak network reconnect often.

The framework does not provide Socket.IO namespaces, ack callbacks, or `volatile`. Outbound traffic uses Channel or `ws.room(...).send`. If the client puts an ack function at the end of `emit`, the server does not treat it as business payload. When you call `ctx.client.close()`, Socket.IO disconnects, but there is no standard WebSocket close code. The frontend should not depend on `close` code / reason.

If an event name is longer than 128 characters, the connection is closed immediately.

## What you see on shutdown

With the HTTP entry already `attach`ed, when the process is about to exit the framework stops accepting new handshakes and closes existing WebSocket connections. The HTTP Server is still closed by the Web app. You usually do not write another `process.on('SIGTERM')` for the transport.

On standard WebSocket shutdown, the client may see the connection close. The usual meaning is that the server left. A Socket.IO client fires disconnect, and may reconnect with its own policy.

When several replicas, or Console, also need to push, continue with [Multi-machine Hub](/en/websocket/hub). The transport protocol does not have to change with it.
