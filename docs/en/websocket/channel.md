---
outline: deep
---

# Event channels

Web tells APIs apart by path, for example `GET /users`. After a WebSocket connects, both sides keep talking on the same connection, so this message’s job is named by an **event**, for example `ping` or `chat.send`.

A **Channel** is the file that holds those handlers. You split files under `src/channels` by business. Each file exports a `Channel` and registers handlers with `channel.on('event-name', { ... })`. Then you attach them all at once on `WebsocketApp` with `channels('./src/channels')`, the same habit as `routers('./src/routers')` on Web.

A Channel only groups code in one file. Rooms such as a lobby or an order id come from later `join` and `room(...).send`. One Channel file can handle several events and enter several rooms.

If the realtime channel is not attached to HTTP yet, finish [WebSocket app entry](/en/websocket/) first. That page installs packages, writes `src/ws.ts`, and `attach`es in the HTTP entry. The two files below are a minimal entry you can compare with.

## What the client sends, and what the server receives

With standard WebSocket, every frame the browser sends is JSON:

```json
{ "event": "chat.send", "data": { "roomId": "lobby", "text": "hi" } }
```

`event` must match the string in `channel.on` exactly. `data` is this message’s payload. A real API should validate with [payload](/en/websocket/payload). Do not guess field types in the handler.

When the transport is Socket.IO, the browser side becomes `socket.emit('chat.send', { ... })`. The event name still maps to `channel.on`. See [Transport](/en/websocket/transport).

An event name cannot be an empty string, and cannot contain invisible whitespace characters. Otherwise registration throws. With standard WebSocket, an event name is at most 128 characters. A name that is too long, or a frame that is not valid JSON, closes the connection.

## If the entry is not attached yet, add these two files

`src/ws.ts`:

```typescript
// src/ws.ts
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  path: '/ws',
  transport: new WsTransport(),
  mount: [channels('./src/channels')], // [!code highlight]
});
```

In `src/web.ts`, attach before `listen`:

```typescript
const server = app.http({});
ws.attach(app, server);
server.listen(3000);
```

`channels('./src/channels')` scans `.ts` / `.js` files in that directory and collects only `Channel` instances. So every file must `export const channel = new Channel()`. If the scan finds no files, nothing handles the events you send.

For a unit test, or when you do not want to scan a directory, pass instances:

```typescript
mount: [channels([chatChannel, pingChannel])],
```

## Start with ping / pong

Create `src/channels/ping.channel.ts`:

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

Start the HTTP entry, then run this in the browser console:

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onopen = () => {
  socket.send(JSON.stringify({ event: 'ping', data: {} }));
};
socket.onmessage = (ev) => {
  console.log(JSON.parse(String(ev.data)));
};
```

If it worked, you see `{ event: 'pong', data: { at: ... } }`.

The same event name cannot be registered twice: not in the same file, and not across two Channel files. Load throws, so two handlers cannot both look attached while only one actually runs.

If the client sends an event name that no Channel claims, it is handed to the outer layer. By default it is dropped quietly. During wiring, write `unknownEvent: 'error'` in `src/ws.ts`; the framework then pushes `event: 'error'`.

## Join a room, then send a chat message

A room is a list of connections. After you call `ctx.client.join('lobby')`, this connection is in the room named `lobby`. Later `ctx.room('lobby').send(...)` pushes to the people in that room.

Create `src/channels/chat.channel.ts`. Declare inbound fields with `payload()` first, so `ctx.payload` has a type and a missing field does not enter business code. Details are on [Inbound payload](/en/websocket/payload).

```typescript
// src/channels/chat.channel.ts
import { Channel, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';

export const channel = new Channel();

channel.on('room.join', { // [!code focus:9]
  mount: [payload({ roomId: rule.string() })],
  action: async (ctx) => {
    await ctx.client.join(ctx.payload.roomId);
    await ctx.room(ctx.payload.roomId).send('room.joined', {
      id: ctx.client.id,
    });
  },
});

channel.on('chat.send', {
  mount: [
    payload({
      roomId: rule.string(),
      text: rule.string().length({ max: 2000 }),
    }),
  ],
  action: async (ctx) => {
    await ctx.room(ctx.payload.roomId).send(
      'chat.message',
      { from: ctx.client.id, text: ctx.payload.text },
      { except: ctx.client },
    );
  },
});
```

Save and restart (or wait for hot reload). Open **two** browser tabs and paste the script below in each. After the second tab joins, the first tab should see `room.joined` in the console.

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onopen = () => {
  socket.send(JSON.stringify({ event: 'room.join', data: { roomId: 'lobby' } }));
};
socket.onmessage = (ev) => {
  console.log(JSON.parse(String(ev.data)));
};
```

Then send a chat message from one of the tabs:

```typescript
socket.send(
  JSON.stringify({
    event: 'chat.send',
    data: { roomId: 'lobby', text: 'hello' },
  }),
);
```

The other tab that already joined `lobby` sees `chat.message`. The sender wrote `{ except: ctx.client }`, so it does not receive the message it just sent.

If you open only one tab and also set `except`, your console may show no new message. That is expected. To hear your own echo, drop `except` for now.

If you `room('lobby').send` without `join`, the room is empty and nobody receives. When a connection is first established, the framework only auto-joins a room named `client.id`. It does not auto-join `lobby`.

## What ctx can do in a handler

Think of `ctx` as the workbench for this inbound message. When the connection drops, the framework takes this connection out of every room. You usually do not write cleanup yourself.

| What you want | How to write it |
| --- | --- |
| Read the event name | `ctx.event` |
| Read the raw data (not validated yet) | `ctx.rawPayload` |
| Read validated data | `ctx.payload` (you must attach `payload()` first) |
| Reply only to this connection | `await ctx.send(...)` or `await ctx.client.send(...)` |
| Join / leave a room | `await ctx.client.join(name)` / `await ctx.client.leave(name)` |
| See which rooms you are in | `await ctx.client.getRooms()` |
| Push to a room | `await ctx.room(name).send(...)` (includes yourself by default) |
| Push to everyone online | `await ctx.all.send(...)` |
| Kick this connection | `await ctx.client.close(code, reason)` |
| Read cookies / IP from the handshake | `ctx.client.request.cookies`, `ctx.client.request.ip` |
| Log | `ctx.logger` (the same instance you passed when constructing `WebsocketApp`) |

A room broadcast includes yourself by default. In chat, if you do not want to receive the message you just sent, add `{ except: ctx.client }`:

```typescript
await ctx.room('lobby').send(
  'chat.message',
  { from: ctx.client.id, text: ctx.payload.text },
  { except: ctx.client }, // [!code highlight]
);
```

`except` can also be an id string. Point to point can be `await ctx.room(the other client.id).send(...)`.

When you kick someone, you and the frontend agree on the close code. Standard WebSocket can pass code / reason to the browser:

```typescript
channel.on('session.kick', {
  action: async (ctx) => {
    await ctx.client.close(4000, 'kicked');
  },
});
```

## Keep a little business data on the connection

`ctx.client.data` is a plain object that lives with this connection. After login succeeds, put `userId` in it, and later events can read it. When the connection closes, this data is gone. Do not treat it as a database.

The default type is fairly wide. If you want editor hints, augment the module in the project. Create for example `src/types/websocket.d.ts`:

```typescript
channel.on('auth.ok', {
  mount: [payload({ userId: rule.string() })],
  action: async (ctx) => {
    ctx.client.data['userId'] = ctx.payload.userId; // [!code highlight]
    await ctx.send('auth.ok', { ok: true });
  },
});
```

```typescript
declare module '@aomex/websocket' {
  namespace WebsocketContext {
    interface Props {
      userId: string;
    }
  }
}
```

Messages on the same connection are handled in order, so two messages cannot change `client.data` or join and leave rooms at the same time. Different connections still run in parallel.

## Mount shared by the whole Channel

Every event in a file should check login first? Put that on `new Channel({ mount })` instead of copying it onto every `on`. An event’s own `mount` can still attach `payload()`, and that applies only to this event. Order: Channel `mount` first, then this event’s `mount`, then `action`.

`requireLogin` below is only a placeholder name. You write a WebSocket middleware yourself: if the client is not logged in, `ctx.client.send('error', ...)` and stop. How to write middleware is on [Middleware](/en/core/middleware).

```typescript
export const channel = new Channel({
  mount: [requireLogin()], // [!code highlight]
});

channel.on('chat.send', {
  mount: [payload({ text: rule.string().length({ max: 2000 }) })],
  action: async (ctx) => {
    await ctx.room('lobby').send('chat.message', {
      from: ctx.client.id,
      text: ctx.payload.text,
    });
  },
});
```

To turn off a debug event for a while, use `disabled`. When it is `true`, this event is not registered at all. In production, if a client still sends that name, it is treated as an unknown event:

```typescript
channel.on('debug.dump', {
  disabled: process.env.NODE_ENV === 'production', // [!code highlight]
  action: async (ctx) => {
    await ctx.send('debug.dump', ctx.client.data);
  },
});
```

How to validate inbound fields and declare outbound events: [Inbound payload](/en/websocket/payload) and [Outbound emit](/en/websocket/emit).
