---
outline: deep
---

# Access log

A realtime channel has no HTTP log of “URL + status code”. You still want to know: which IP, which connection, which event just ran, and how long it took. The WebSocket usage of `@aomex/access-log` is: after each **inbound message** finishes the handler chain (including a throw), write one line.

This page covers only the form you attach on `WebsocketApp`. HTTP request logs are on [Access log (Web)](/en/web/middleware/access-log). Do not mix the two in the same `mount`.

First get a connection and at least one Channel event running as on [App entry](/en/websocket/). The project already has a `logger`: the access-log middleware writes to the transports you give it; app-level errors still go to the `logger` you passed at construct time.

## Install

In the project root:

```bash
pnpm add @aomex/access-log
```

Import WebSocket usage from the subpath `@aomex/access-log/websocket`. Do not look for `websocketAccessLog` on the package main entry.

## Attach it before channels

Put `websocketAccessLog()` in `mount` in `src/ws.ts`, and put it **before** `channels('./src/channels')`. Then this line is written after business handling finishes (or fails midway). If you attach it after the Channels, you will not see the handling result you wanted.

```typescript
// src/ws.ts
import { websocketAccessLog } from '@aomex/access-log/websocket';
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  transport: new WsTransport(),
  mount: [
    websocketAccessLog(), // [!code highlight]
    channels('./src/channels'),
  ],
});
```

With no extra config, the default writes to the console. The format is: IP, connection id, event name, duration. Start the HTTP entry, connect from the browser with the method on [App entry](/en/websocket/), and send `ping`. The terminal shows something like:

```text
127.0.0.1  <a long connection id>  ping  2ms
```

The duration changes each time. Color codes show as gray / bold in some terminals. If you redirect to a file, you may see escape sequences. That is console styling.

If you attach it **after** `channels()`, many messages have already been handled by the time the log runs, so duration and whether business code ran will not line up.

## Change the format

`format` is a one-line template. Use `WebsocketAccessLogToken` for placeholders. Do not type brackets by hand; they are easy to misspell. Available placeholders:

| Token | What it prints |
| --- | --- |
| `WebsocketAccessLogToken.ip` | Client IP at handshake |
| `WebsocketAccessLogToken.clientId` | This connection’s id |
| `WebsocketAccessLogToken.event` | Inbound event name |
| `WebsocketAccessLogToken.duration` | How long this message took to handle |

Still in `src/ws.ts`:

```typescript
import {
  WebsocketAccessLogToken,
  websocketAccessLog,
} from '@aomex/access-log/websocket';

websocketAccessLog({
  format: [
    WebsocketAccessLogToken.event, // [!code highlight]
    WebsocketAccessLogToken.clientId,
    WebsocketAccessLogToken.duration,
  ].join(' '),
}),
```

Send `ping` again. The terminal line becomes “event name, connection id, duration”, and no longer starts with the IP.

## Write to a file

The default writes only to the console. To write a file, pass `transports`. `FileTransport` comes from `@aomex/logger`. If the directory does not exist, it is created. More transports are on [Logger](/en/core/logger).

```typescript
import { websocketAccessLog } from '@aomex/access-log/websocket';
import { FileTransport } from '@aomex/logger';

websocketAccessLog({
  transports: [new FileTransport({ file: './logs/ws-access.log' })], // [!code highlight]
}),
```

After a few events, open `logs/ws-access.log` under the project root. You should see the matching lines. If you want both the file and the terminal, put the console transport and the file transport in the array together.

`file` can also split by date, for example `'./logs/ws/{year}-{month}-{day}.log'`.

## Add a business field

`customTokens` receives the context of this inbound message. You can read a field you stored earlier on `ctx.client.data`, then put it in `format`. In `format`, write `[name]` to match a key in `customTokens`.

For example, after login, remember the room name on the connection and include it in the log:

```typescript
import {
  WebsocketAccessLogToken,
  websocketAccessLog,
} from '@aomex/access-log/websocket';

websocketAccessLog({ // [!code focus:13]
  format: [
    WebsocketAccessLogToken.event,
    WebsocketAccessLogToken.clientId,
    '[room]',
    WebsocketAccessLogToken.duration,
  ].join(' '),
  customTokens: {
    room: (ctx) => {
      return String(ctx.client.data['room'] ?? '-');
    },
  },
}),
```

If `client.data['room']` was never written, this column shows `-`. Assign `ctx.client.data['room']` in the Channel after a successful join, or the log stays `-` forever.

## Turn it off for a while

If a gateway already logs, or local output is too noisy, use one of these. The middleware lets the message through and writes nothing:

```typescript
websocketAccessLog({ disabled: true });
```

```typescript
websocketAccessLog({ transports: [] });
```

`disabled` defaults to `false`.

## This line records inbound messages

It records each inbound message, not connection open or close itself. If you only connect and send no events, the default writes no business event lines. If the handler throws, the line is still written, so you can still match duration. It is useful for event mix and slow handling. Do not use this one line as the only audit for placing an order or changing permissions. Write business logs for those.

The real IP depends on `proxyIP` on the Web app. Behind a reverse proxy, if every address is the gateway, configure proxy IP on [Web app entry](/en/web/) first.

If messages come in too often, continue with [Rate limit](/en/websocket/rate-limit).
