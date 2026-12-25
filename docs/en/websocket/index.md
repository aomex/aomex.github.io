---
outline: deep
---

# WebSocket app entry

Ordinary HTTP is request and response: the browser sends a request, waits, and that round is over. Chat, order status, and collaborative cursors need the connection to stay open, so the server can push a new message to anyone still online.

[WebSocket](https://developer.mozilla.org/en-US/docs/Web/API/WebSocket) is the protocol for that. The browser and the server handshake first; after that either side can send a message. In aomex, `WebsocketApp` owns this realtime channel. It sits next to the [Web app](/en/web/): you create a separate instance, then attach it to the **same** HTTP port. Clients reach business code by event name. After a write to the database succeeds, an ordinary HTTP route can call the same instance and push to whoever is still connected.

When you finish this page, you can connect to `ws://localhost:3000/ws` on this machine, send `ping`, and see `pong` in the browser console.

Delivery is best-effort. When `await ws.room(...).send(...)` finishes, the framework has handed the message out (or, with more than one machine, to Redis). The other side may not have received it. There is no automatic retry and no offline mailbox. Persist anything important. After the client reconnects, catch the missing state back up over HTTP.

The first time you add a realtime channel, confirm these first:

- Node.js is installed locally. The requirement is on [Quick installation](/en/starting/installation).
- You already have an aomex Web project that starts. If not, follow [Web app entry](/en/web/) first.
- The project already has `src/services/logger.service.ts` exporting a `logger`. If not, create it from [Logger](/en/core/logger). Web and WebSocket pass the **same** instance.

Commands below run in the project root.

## Install the realtime packages

Start with the WebSocket protocol the browser already has:

```bash
pnpm add @aomex/websocket @aomex/websocket-ws-transport
```

- `@aomex/websocket`: `WebsocketApp`, Channel, and room fan-out come from here.
- `@aomex/websocket-ws-transport`: uses standard WebSocket as the transport. The library underneath is [ws](https://github.com/websockets/ws). Day to day you only configure `new WsTransport()`.

If the frontend already uses [Socket.IO](https://socket.io/docs/v4/), switch the transport package. See [Transport](/en/websocket/transport). This page gets the standard protocol running first.

## Create one WebsocketApp and export it

Put `WebsocketApp` in its own file, `src/ws.ts`, and `export` it. The HTTP entry attaches it to the port. Routes and Console commands `import` this instance. Do not `new` it in every file, or a push will miss the people who already connected.

If `src/ws.ts` does not exist yet, create it and paste the whole block:

```typescript
// src/ws.ts
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({ // [!code focus:7]
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  path: '/ws',
  transport: new WsTransport(),
  mount: [channels('./src/channels')],
});
```

`logger`, `language`, and `transport` are required. The compiler stops you if one is missing. `mount` is how you attach middleware or Channels to the app. Here `channels('./src/channels')` loads every Channel file in `src/channels`. A Channel is the code that handles messages by event name; the next section shows how to write one.

Do not call `ws.attach(...)` at the top of the `src/ws.ts` module. Console commands also import this `ws`. If import attaches, the Console process also tries the HTTP upgrade, and pushes will miss. Attach only in the HTTP entry.

## Write a Channel that replies pong

The app alone is not enough. Something has to handle the events the client sends. With no matching Channel, an unknown event is dropped by default, and the console shows nothing.

Create the directory `src/channels` if it is missing, then create `src/channels/ping.channel.ts`:

```typescript
// src/channels/ping.channel.ts
import { Channel } from '@aomex/websocket';

export const channel = new Channel();

channel.on('ping', {
  action: async (ctx) => {
    await ctx.send('pong', { at: Date.now() });
  },
});
```

Name files `*.channel.ts`, and `export const channel`. `channels('./src/channels')` scans this directory and collects only `Channel` instances. Join-room and chat examples are on [Event channels](/en/websocket/channel).

## Attach it to the HTTP port

WebSocket cannot listen on a second port of its own. It borrows the Web HTTP Server for the protocol upgrade: the browser starts with ordinary HTTP, then switches to WebSocket. So the process entry should not call `app.listen(3000)` in one step. Change it to:

1. Get a Server that is not listening yet with `app.http({})`
2. Call `ws.attach(app, server)` so the upgrade is attached
3. Then `server.listen(3000)`

Open `src/web.ts` (or whichever file actually starts HTTP in your project) and change it as below. Keep your existing `mount` and middleware. Removed lines are marked with a minus; added lines are marked with a plus:

```typescript
// src/web.ts — the entry that actually starts HTTP
import { routers, WebApp } from '@aomex/web';
import { ws } from '@/ws'; // [!code ++]
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});

app.on('exit', (code) => {
  process.exit(code);
});

if (import.meta.main) {
  app.listen(3000, () => { // [!code --]
    console.log('HTTP server started'); // [!code --]
  }); // [!code --]
  const server = app.http({}); // [!code ++]
  ws.attach(app, server); // [!code ++]
  server.listen(3000, () => { // [!code ++]
    console.log('HTTP + WebSocket started'); // [!code ++]
  }); // [!code ++]
}
```

`attach` must run **before** `listen`. The same `ws` can be attached only once. A second call throws, with a message similar to `WebsocketApp is already attached`.

`app.http({})` only creates the Server. It does not take the port yet. `listen` is what starts serving. More `listen` / `http` options on the Web entry are on [Web app entry](/en/web/).

`import.meta.main` stops another file that imports `src/web.ts` from starting the server as a side effect and taking the port. When you run this entry file directly, the condition is true and the server starts as usual.

When the process receives a shutdown signal, the framework closes HTTP, closes WebSocket connections, then emits `exit`. You do not write a second cleanup path.

## Start the server and connect from the browser

Start from the project root:

```bash
node --import tsx/esm --watch src/web.ts
```

If the scaffold already has `pnpm start`, your project start command is fine too. The terminal should print something like `HTTP + WebSocket started`.

Open any page (for example `http://localhost:3000`), press F12 for developer tools, switch to Console, paste the block below, and press Enter:

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onopen = () => {
  console.log('connected');
  socket.send(JSON.stringify({ event: 'ping', data: {} }));
};
socket.onmessage = (ev) => {
  console.log('received', ev.data);
};
socket.onerror = () => {
  console.log('connection failed; check path, port, and whether attach already ran');
};
```

If it worked, you see two lines: first `connected`, then something like `received {"event":"pong","data":{"at":1730000000000}}`. `at` is the server’s current time; the number changes each run.

If something is wrong:

| What you see | Likely cause |
| --- | --- |
| Console reports a WebSocket connection failure | The server is not running, the port is wrong, `path` changed but the URL did not, or you forgot `attach` |
| Connected, sent `ping`, no reply | The Channel is not attached, the event name is not `ping`, or the frame is not JSON shaped as `{ event, data }` |
| The browser says the handshake was refused | `verify` returned `false` or a status code; see “Block at handshake” later |

Standard WebSocket convention: every frame is JSON, it must have a string `event`, and `data` is this message’s payload. The event name must match `channel.on('ping', ...)` exactly.

## Where the client connects, and what a frame looks like

`path` is where the browser connects. The default is `/ws`. If you change it, change the URL too:

```typescript
path: '/realtime',
```

Then the browser should write `new WebSocket('ws://localhost:3000/realtime')`. If you forget the path, the handshake misses and the connection does not open.

When you later switch to Socket.IO transport, the browser cannot use native `WebSocket`. Switch to the Socket.IO client. See [Transport](/en/websocket/transport).

## Required: logger, language, transport

If any of these three is missing, TypeScript errors.

**`logger`**: pass the same `Logger` as Web / Console. Transport init failures and room fan-out errors land here. When HTTP and Console are two processes, each process passes its own logger when it constructs the app.

**`language`**: framework copy on this connection, including handshake failure, the close reason for an illegal frame, and messages pushed back on validation or rate-limit failure. For a backend, an intranet, or a single language, `fixed` is the simplest:

```typescript
language: { mode: 'fixed', language: 'en-US' },
```

If you serve several kinds of client and should pick a language from the handshake request headers, switch to `dynamic` and give a `fallback` for when nothing matches:

```typescript
language: {
  mode: 'dynamic', // [!code highlight]
  header: 'accept-language',
  fallback: 'en-US',
},
```

`header` defaults to `accept-language` (sorted by `q`). An app custom header can be `x-language`. Write language codes with a hyphen, such as `en-US` or `zh-CN`.

When you call `ws.room().send()` from an **HTTP route**, the language is that HTTP request’s language, not the language from when this long connection first handshook.

**`transport`**: handshake upgrade and every frame. For a first run, `new WsTransport()` is enough. To switch to Socket.IO you change only this line; Channel business code stays the same.

## Transport and rooms are configured separately

These are two different settings:

- `transport` is required. It decides which protocol the client uses and how frames are encoded.
- `hub` is optional. It tracks who is in which room, and how a broadcast fans out.

If you omit `hub`, the default is in-memory. Rooms and broadcasts work only inside **this Node process**, which is enough for local development on one machine. After you run several replicas, or when a Console process also needs to push to people still connected on Web, switch to a Redis Hub. See [Multi-machine Hub](/en/websocket/hub).

Changing transport does not require changing Hub. Going multi-machine only changes Hub. If you use Socket.IO, do not also attach Socket.IO’s own Redis adapter. Rooms only follow aomex Hub.

## Block at handshake

When a connection is about to upgrade, `verify` is a coarse gate. The argument is an ordinary Web request object, so you can read cookies, headers, and IP.

- Return `true`: allow
- Return `false`: refuse with HTTP 403
- Return a status code (for example `401`): refuse with that status

Whether a single event needs permission belongs on the Channel mount. `verify` only decides whether the client can connect.

Add this into `new WebsocketApp({ ... })` in `src/ws.ts`:

```typescript
export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  transport: new WsTransport(),
  verify: (request) => { // [!code focus:3]
    return request.cookies['sid'] ? true : 401;
  },
  mount: [channels('./src/channels')],
});
```

Without a `sid` cookie, the browser console shows a failed connection. If local debugging has no login yet, do not attach `verify`, or you may think `attach` is wrong.

`verify` can also return a Promise, so you can look up a session first:

```typescript
verify: async (request) => {
  const sid = request.cookies['sid'];
  if (!sid) {
    return 401;
  }
  return true;
},
```

## Global mount: middleware first, Channels last

`mount` is a queue that runs in order, the same as `WebApp.mount`. Usually `channels('./src/channels')` goes last. Access log, rate limit, and abuse checks can go in front. Only WebSocket middleware belongs here. Do not drop HTTP-only middleware into this list.

```typescript
mount: [
  // access log, rate limit, abuse protection
  channels('./src/channels'),
],
```

Matching pages:

- [Access log](/en/websocket/access-log)
- [Rate limit](/en/websocket/rate-limit)
- [Abuse protection](/en/websocket/abuse)

## Turn on unknown-event hints while wiring

When the client sends an event name you did not register, the default is `unknownEvent: 'ignore'`: the event is dropped quietly, and the console shows nothing. During wiring you can set `'error'`. The framework pushes a frame with `event: 'error'`, so a misspelled event name shows up immediately. After launch, most projects keep `ignore`.

Add this in `src/ws.ts`:

```typescript
unknownEvent: 'error',
```

If you then send `{ "event": "pingg", "data": {} }`, the console receives something like `{"event":"error","data":{"message":"Unknown event: pingg"}}`.

## Frame size

`maxPayload` is the maximum bytes in one frame. The default is `1048576` (1MiB). Over the limit, the connection is closed. Raise it when you upload large JSON or a screenshot as base64. Most chat text can keep the default. To tighten it a little:

```typescript
maxPayload: 256 * 1024,
```

If you write `0`, a negative number, or a value that is not a valid number, it falls back to the default 1MiB, which looks as if the change did nothing.

## See online count and handling time

If you want to know as soon as the online count changes or an inbound message finishes, attach `onMetric`. It is called only when something changes. A throw in the callback only writes a warning log; it does not stop send or receive.

```typescript
export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  transport: new WsTransport(),
  mount: [channels('./src/channels')],
  onMetric: (e) => { // [!code focus:8]
    if (e.type === 'online') {
      console.log('online now', e.online);
    }
    if (e.type === 'inbound') {
      console.log('inbound handled', e.ok, e.durationMs);
    }
  },
});
```

`onMetric` can also receive these local events. The numbers are for this process, not a cluster total:

| `e.type` | When it appears | What you can do with it |
| --- | --- | --- |
| `online` | Someone connected or disconnected | Read the local online count `e.online` |
| `inbound` | One inbound message finished | `e.ok` false means the handler threw; `e.durationMs` is the time |
| `fanout` | One room or all-client push finished | `e.targets` is how many connections were written; `e.failed` is how many did not |
| `publish` | Redis Hub only | Publish to Redis succeeded or failed |
| `subscribe` / `unsubscribe` | Redis Hub only | This machine started or stopped receiving cross-machine messages for a room |

You can also pull a local snapshot on a timer. This is still per-machine data:

```typescript
setInterval(async () => {
  const s = await ws.stats();
  console.log(s.online, s.rooms, s.subscribedRooms);
}, 10_000);
```

`online` is the current connection count on this machine. `rooms` is the number of non-empty rooms on this machine. `subscribedRooms` stays `0` on the default in-memory Hub. After you switch to Redis Hub, it is how many room channels this machine is actually subscribed to.

## Push from an HTTP route

This is the common path: the API writes the database, then pushes to whoever is still online, and HTTP still returns.

When a connection is first established, the framework automatically joins one room named `client.id`, so you can push to this one connection. Business rooms (lobby, order id) must `join` in a Channel. Otherwise `ws.room('lobby').send(...)` has nobody to receive. Join-room usage is on [Event channels](/en/websocket/channel).

Open or create an HTTP route, for example `src/routers/order.router.ts`:

```typescript
// src/routers/order.router.ts
import { Router } from '@aomex/web';
import { ws } from '@/ws';

export const router = new Router();

router.post('/orders', {
  action: async (ctx) => {
    const order = { id: '1001', status: 'paid' };
    await ws.room(`order:${order.id}`).send('order.updated', order); // [!code highlight]
    ctx.send(order);
  },
});
```

The order above is a fixed object so you can get a push working first. In your project, replace it with the real write result.

A few push forms:

```typescript
await ws.all.send('system.notice', { text: 'Maintenance for 5 minutes' });

await ws.room(clientId).send('dm', { text: 'hi' });

await ws.all.send('notice', { text: '...' }, { except: clientId });
```

- `ws.all.send`: push to every online connection this instance can reach
- `ws.room(clientId)`: point to point, because each client is in its own id room as soon as it connects
- `except`: a connection object with `id`, or an id string

A room name cannot be an empty string, and cannot contain invisible whitespace characters. Otherwise the call throws immediately.

## Console only imports; it does not attach

Console is another process. It runs a command and exits. When it needs to push, it also `import { ws } from '@/ws'`, then `await ws.room(...).send(...)`. Do not call `ws.attach` in the Console entry, and do not import `src/web.ts` just to push.

```typescript
// action in src/commanders/notify.cmd.ts
import { ws } from '@/ws';

await ws.room('lobby').send('system.notice', { text: 'handled in the background' });
```

The default in-memory Hub cannot cross processes. If Console and Web are not the same Node process, even if both import `ws`, the browser will not receive the message. Switch both to the same Redis Hub. See [Multi-machine Hub](/en/websocket/hub). When you run Web and Console as two processes locally, this is the usual reason a push looks broken.

## Web, WebSocket, and Console side by side

| | Web | WebSocket | Console |
| --- | --- | --- | --- |
| Match | method + path | event name | command name |
| Input validation | query / body / params | `payload()` | `options()` |
| Output declaration | `response()` | `emit()` | — |
| How the process stays up | `listen` stays up | attach to the same Server | exits after `run` |

Database queries and outbound mail stay in the [service layer](/en/core/service). Realtime in and out live on Channels. After a write succeeds, the route or Console command calls `ws.room` to push.

Join rooms, validate inbound payloads, and change transport: [Event channels](/en/websocket/channel), [Inbound payload](/en/websocket/payload), [Transport](/en/websocket/transport).
