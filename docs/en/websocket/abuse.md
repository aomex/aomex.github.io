---
outline: deep
---

# Abuse protection

A typical probe on a realtime channel is sending event names that should not exist, for example `admin.destroy` or `debug.dump`. A normal frontend does not send those. [Rate limit](/en/websocket/rate-limit) stops messages that come too often. Abuse protection stops probing your boundary.

`@aomex/abuse` counts by strategy, and when the count is full it **bans the IP**. On the WebSocket side it does two things:

1. Check whether this IP is already banned. An IP banned on HTTP is refused here too.
2. Count bait events with the `socket-events` strategy, and ban this IP when the count is full.

Ban state is the same as the HTTP side: the same `Abuse` instance, the same `store`. An IP banned by a Web honeypot is refused when it connects to WebSocket. Handshake IP depends on `proxyIP` on the Web app. A wrong setting bans the wrong people.

This page covers only WebSocket `abuse.socket()`. HTTP path honeypots and counting by status code are on [Abuse protection (Web)](/en/web/security/abuse).

First get WebSocket running as on [App entry](/en/websocket/). Counts and bans are stored in [`Caching`](/en/core/cache). Locally you can use memory. Multiple replicas switch to a Redis adapter. If the HTTP app already did `new Abuse(...)`, reuse that instance. Do not `new` another one, or the two ban lists will not match.

## Install

```bash
pnpm add @aomex/abuse @aomex/cache
```

If production stores bans in Redis, also install the matching Redis adapter. See [Cache](/en/core/cache).

## Attach the event-name honeypot first

`new Abuse(...)` gives you a service. You cannot drop it into `mount` as-is. On the WebSocket side, call **`abuse.socket()`**, and attach it before `channels('./src/channels')`.

Before the call, the current file must be able to use `@aomex/websocket`. You usually already have `import { WebsocketApp, channels } from '@aomex/websocket'`.

Write bait events into `events` on the `socket-events` strategy:

- A plain string: must match the inbound event name exactly
- A string with `*`: glob-matches the event name
- A regex: matches the whole event name

`events` cannot be empty. Creating `Abuse` checks that. `limit` must be a positive integer. `window` / `blockFor` are durations; you can write `'1 hour'` or `'1 day'`.

The block below can live in `src/ws.ts` so you can get it running first. If the project already has `src/middleware/abuse.md.ts` exporting `abuse`, import from there, and make sure `strategies` includes `socket-events`.

```typescript
// src/ws.ts
import { Abuse } from '@aomex/abuse';
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';
import { cache } from '@/services/cache.service';

const abuse = new Abuse({
  store: cache,
  strategies: [
    { // [!code focus:7]
      strategy: 'socket-events',
      events: ['admin.destroy', 'debug.*', /^internal\./],
      limit: 1,
      window: '1 hour',
      blockFor: '1 day',
    },
  ],
});

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  transport: new WsTransport(),
  mount: [
    abuse.socket(),
    channels('./src/channels'),
  ],
});
```

`limit: 1` means this IP is banned after hitting a bait once inside the window. `window: '1 hour'` is the counting window. `blockFor: '1 day'` is how long the ban lasts. For local verification you can set `blockFor` to `'1 minute'` first, so you do not ban yourself for a day.

After start, connect from the browser and send a bait event on purpose:

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onmessage = (ev) => {
  console.log('message', JSON.parse(String(ev.data)));
};
socket.onclose = (ev) => {
  console.log('closed', ev.code, ev.reason);
};
socket.onopen = () => {
  socket.send(JSON.stringify({ event: 'admin.destroy', data: {} }));
};
```

If it worked, you first see `{ event: 'error', data: { message: 'Access denied' } }`. If the language is not English, the copy changes. Then the connection closes. With standard WebSocket, the close code is **1008**. Then `new WebSocket(...)` again: you should be refused and disconnected again.

A normal event (for example `ping`) should still enter the Channel while you are not banned.

`abuse.socket()` must be attached before `channels()`. If you attach it after, a bait event may already have entered business code, or been dropped as an unknown event, and the count will not match.

Do not write globs and regexes too wide. A regex that matches every event will count ordinary chat as a probe. Bait event names should be names your frontend will never send.

## What you get back after a ban

When the IP is already banned, or `socket-events` just reached the limit: first push `{ event: 'error', data: { message } }`, then disconnect. A ban cuts the connection. Rate limit over the cap keeps the connection open. Do not mix the two expectations.

The default `message` is “Access denied”. To change the copy, write `errorMessage` on `.socket()`. The sentence appears in the error frame and is also used as the close reason. A long string is truncated.

If `bypass` returns `true`, the check is skipped. That fits localhost or a monitor probe:

```typescript
mount: [
  abuse.socket({ // [!code focus:6]
    bypass: (ctx) => {
      return ctx.client.request.ip === '127.0.0.1';
    },
    errorMessage: 'Access restricted',
  }),
  channels('./src/channels'),
],
```

When you verify a ban locally, do not turn on `bypass`, or sending bait will never ban you. `bypass` can return a Promise.

With Socket.IO transport you still receive `error` first and then get disconnected, but the client may not see close code 1008. See [Transport](/en/websocket/transport).

## Report business abuse from a Channel

A honeypot only catches bait event names. Flooding and credential stuffing need business code to decide. If you already configured an `ip-abuse` strategy when constructing `Abuse`, a Channel handler can call the same API.

When `ip-abuse` is full, the IP is banned. Strategy fields are the same as the HTTP side. Details are on [Abuse protection (Web)](/en/web/security/abuse). Below is only how to report from a WebSocket handler.

First add the strategy where you create `Abuse`, in the same `strategies` array as `socket-events`:

```typescript
{
  strategy: 'ip-abuse',
  reason: 'chat-spam',
  limit: 20,
  window: '1 hour',
  blockFor: '1 day',
},
```

Then report from the Channel. `ctx.client.request.ip` is already there at handshake:

```typescript
// src/channels/chat.channel.ts
import { Channel, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';
import { abuse } from '@/middleware/abuse.md';

export const channel = new Channel();

channel.on('chat.send', {
  mount: [payload({ text: rule.string() })],
  action: async (ctx) => {
    if (ctx.payload.text.includes('http://spam.example')) {
      await abuse.ipAbuse(ctx.client.request.ip, 'chat-spam'); // [!code highlight]
    }
    await ctx.send('chat.ack');
  },
});
```

`reason` must match the `reason` declared on the strategy. Otherwise it throws `Unknown IP abuse reason`. When the reported count reaches `limit` inside the window, any later event from this IP follows the ban path: push `error` and disconnect.

To ban an IP by hand immediately, call the same `abuse` from a Console command or a debug script. For example, create `src/commanders/abuse-block.cmd.ts`:

```typescript
// src/commanders/abuse-block.cmd.ts
import { Commander, options } from '@aomex/console';
import { rule } from '@aomex/common';
import { abuse } from '@/middleware/abuse.md';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('abuse:block', {
  docs: { summary: 'Ban or unban an IP by hand' },
  mount: [
    options({
      ip: rule.string(),
      undo: rule.boolean().default(false),
    }),
  ],
  action: async (ctx) => { // [!code focus:10]
    if (ctx.options.undo) {
      await abuse.unblockIP(ctx.options.ip);
      logger.info(`unblocked ${ctx.options.ip}`);
      return;
    }
    await abuse.blockIP(ctx.options.ip, '1 day');
    const blocked = await abuse.isIPBlocked(ctx.options.ip);
    logger.info(`blocked=${blocked} ip=${ctx.options.ip}`);
  },
});
```

In the project root, run `pnpm aomex abuse:block --ip 203.0.113.10`. On success the log shows `blocked=true`. Connecting WebSocket again should receive `error` and then disconnect. To unban: `pnpm aomex abuse:block --ip 203.0.113.10 --undo`. These APIs are the same ones as the HTTP side. If `reason` does not match a strategy, it throws `Unknown IP abuse reason`. A manual `blockIP` does not go through `socket-events` counting.

## Multiple replicas

Ban counts must be visible to every Web process, so `store` must be a `Caching` backed by shared Redis. If you count only in single-machine memory, switching machines looks as if the ban never happened.

Messages that come too often, but with normal event names, still use [Rate limit](/en/websocket/rate-limit). You can attach both, both before `channels()`.
