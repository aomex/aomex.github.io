---
outline: deep
---

# Transport layer

The transport answers one question only: **which protocol clients use and what frames look like**. Rooms and cross-machine broadcast are [Hub](/en/websocket/hub)—not transport. After Channels are written, switching transport is usually one line: `new WebsocketApp({ transport })`.

Two built-in implementations; start with standard WebSocket.

| If you care about… | Choose |
| --- | --- |
| Native browser `WebSocket`, simple gateway upgrade, minimal protocol | `@aomex/websocket-ws-transport` |
| Existing Socket.IO client, auto-reconnect / long-polling fallback | `@aomex/websocket-socket-io-transport` |

## Standard WebSocket (recommended first)

```bash
pnpm add @aomex/websocket-ws-transport
```

Configure `path`, max frame size, and `verify` on **`WebsocketApp`**—**not** again on `WsTransport`. Constructor options mostly pass through to `ws`; tune heartbeat with `heartbeatInterval` (default 30s; `0` disables—common in tests):

```typescript
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';

const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  path: '/ws',
  transport: new WsTransport({ // [!code focus:5]
    perMessageDeflate: false,
    clientTracking: true,
    heartbeatInterval: 30_000,
  }),
  mount: [channels('./src/channels')],
});
```

Browser side uses native `WebSocket` with JSON frames:

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');

socket.onmessage = (ev) => {
  const frame = JSON.parse(String(ev.data));
  // frame.event / frame.data
  console.log(frame.event, frame.data);
};

socket.send(JSON.stringify({ event: 'ping', data: {} }));
```

## Socket.IO

Switch when the frontend already uses `socket.io-client`, or you need downgrade on bad networks. **Rooms still use aomex Hub**—do not add `@socket.io/redis-adapter` or you get two broadcast systems.

```bash
pnpm add @aomex/websocket-socket-io-transport
```

Again: `path` and max buffer come from the app. The framework intentionally does not expose namespace, ack, or `volatile`—outbound is unified via Channel / `ws.room().send`. For CORS or ping tuning:

```typescript
import { SocketIoTransport } from '@aomex/websocket-socket-io-transport';

transport: new SocketIoTransport({ // [!code focus:4]
  cors: { origin: '*' },
  pingInterval: 25_000,
  pingTimeout: 20_000,
}),
```

Browser must use the Socket.IO client (native `WebSocket` will not connect):

```typescript
import { io } from 'socket.io-client';

const socket = io('http://localhost:3000', { path: '/ws' });
socket.emit('echo', { text: 'hi' });
socket.on('echo', (data) => {
  console.log(data);
});
```

## What happens on shutdown

`ws.attach(app, server)` registers shutdown hooks on WebApp: on signal, connections are closed and transport winds down—it does **not** close your `http.Server` (WebApp owns that). You usually do not need another `process.on('SIGTERM')` for transport alone.

## Next steps

- [Multi-instance Hub](/en/websocket/hub) — multiple replicas or Console push
- [App entry](/en/websocket/)
- [Event routing](/en/websocket/channel)