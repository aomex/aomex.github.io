---
outline: deep
---

# Server-sent events SSE

[SSE](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events) (Server-Sent Events) is an HTTP API: after the connection is open, **the server can keep pushing messages to the browser**, and the browser does not have to keep asking. Pages listen with `EventSource`. It fits notifications, progress bars, and quote refreshes. If both sides send frequently and the message kinds are mixed, consider [WebSocket](/en/websocket/) instead.

In aomex, you call `ctx.sse()` in the route action to open the stream, then `send` or `stream` to push events. `ctx.sse` is a method on the Web context. You do not install another package. If the server is not up yet, see [Web app entry](/en/web/) and [HTTP routes](/en/web/router). Browser `EventSource` **can only send GET**. When you need CORS, configure [CORS](/en/web/middleware/cors). Compression middleware usually skips event streams. See [Response compression](/en/web/middleware/compress).

SSE holds the whole response. After you open it, do not also `ctx.send` a JSON body at the end of the same route. When you open it, the response must **not have started writing to the client**, otherwise it errors. After open, the status code is **200**, and `Content-Type` is `text/event-stream`.

## Push two fixed events first

Create `src/routers/events.router.ts`:

```typescript
// src/routers/events.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/events', { // [!code focus:8]
  action: async (ctx) => {
    const sse = ctx.sse({ retry: 3_000 });
    sse.send({ event: 'ready', data: { ok: true } });
    sse.send({ event: 'tick', data: { n: 1 } });
    sse.close();
  },
});
```

`ctx.sse()` and `ctx.response.sse()` are the same method. `retry: 3_000` tells the browser: after a disconnect, wait 3000 milliseconds and reconnect. If `data` is an object, it becomes JSON text automatically.

After start:

```bash
curl -N http://localhost:3000/events
```

`-N` disables buffering so you see pushes immediately. You should see something like:

```
retry: 3000

event: ready
data: {"ok":true}

event: tick
data: {"n":1}
```

You can also run `new EventSource('/events')` in the browser console (the page must be same-origin with the API, or CORS must be configured).

If the connection is already closed or cannot be written, `send` ignores the event. **It does not guarantee the other side received it.** Important data should still be stored, and the client can refill state with ordinary HTTP after reconnect.

## Heartbeat and reconnect interval

`ctx.sse({ ... })` accepts:

| Option | What it does | Default | When to change |
| --- | --- | --- | --- |
| `heartbeat` | How often, in milliseconds, to send a comment line so an intermediate proxy does not drop an idle connection. Unit is milliseconds | `15000` (15 seconds) | Keep it on in production behind Nginx / CDN. Locally, if you only want business events and the logs are noisy, you can turn it off |
| `retry` | Written at the start of the stream, suggesting how many milliseconds the client should wait before reconnecting. Unit is milliseconds | Omit and this field is not sent | Notification-style long connections commonly use `3000` |

To turn the heartbeat off: pass `heartbeat: false` or `0`.

```typescript
const sse = ctx.sse({
  heartbeat: 10_000,
  retry: 3_000,
});
```

::: warning
When a long connection goes through Nginx or another reverse proxy, the framework sends headers that disable proxy buffering, but you still need to line up the heartbeat interval with the proxy’s own timeout. Otherwise the connection is easily treated as idle and dropped.
:::

## Fields on one event

Each `send` can include:

| Field | What it does |
| --- | --- |
| `data` | Payload. Strings are sent as-is. Objects become JSON first. You may omit it |
| `event` | Event name. If omitted, the browser uses the default `message` event |
| `id` | Event id. The browser remembers the last id and sends it back on reconnect, so you can resume from the next event |
| `retry` | Change the reconnect interval only after this event (milliseconds) |

When several event kinds exist at once (for example `job` / `progress` / `ready`), the frontend listens by event name.

```typescript
sse.send({ data: { hello: 'world' } });
sse.send({ event: 'ready' });
sse.send({
  id: '42', // [!code highlight]
  event: 'job',
  retry: 5_000,
  data: { step: 1 },
});
```

To resume after a disconnect, give events a stable `id`. Otherwise reconnect cannot line up, and you can only push from the start.

## Follow the data source, stop when the client leaves

The more common write is `stream`: you provide an async function, and the framework hands you `emit` (push one event) and `signal` (marked cancelled when the connection drops). After the function ends or the client disconnects, this SSE is closed automatically. Prefer it, and write fewer timers and close calls by hand.

`sse.lastEventId` comes from the id the browser sends back on reconnect. On the first connection, or if you never wrote `id` on events, it is `undefined`. `sse.onClose` registers cleanup when the connection closes. If the connection is already closed when you register, the callback runs immediately. After the job finishes you can also `sse.close()` yourself (`stream` closes automatically when it ends).

`sse.signal` and the second argument of `stream` are the same abort signal. You can pass it to a subscription or queue listener, so when the client leaves, the upstream read also stops.

Change the route to keep pushing (`watchTicks` is your own data source; the snippet below uses a timer to simulate it):

```typescript
// src/routers/events.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/events', {
  action: async (ctx) => {
    const sse = ctx.sse({ retry: 3_000, heartbeat: 10_000 });
    await sse.stream(async (emit, signal) => { // [!code focus:15]
      let n = Number(sse.lastEventId ?? '0');
      const timer = setInterval(() => {
        n += 1;
        emit({ id: String(n), event: 'tick', data: { n } });
      }, 1000);
      sse.onClose(() => {
        clearInterval(timer);
      });
      await new Promise<void>((resolve) => {
        signal.addEventListener('abort', () => {
          resolve();
        });
      });
    });
  },
});
```

```bash
curl -N http://localhost:3000/events
```

You should see a `tick` about once a second. After you Ctrl+C to disconnect curl, the timer on the server should be cleared (the process should not keep pushing because of this connection). Reconnect with the last id:

```bash
curl -N -H 'Last-Event-ID: 5' http://localhost:3000/events
```

The next event should start from `6` (the example above uses `lastEventId` as the starting point).

## Narrow event shapes with response()

Mounting `response({ contentType: 'sse', ... })` does two things: OpenAPI knows this is an event stream; if you also write `content`, then “event name → data rule” narrows `ctx.sse().send`. The alias `'sse'` and the full `'text/event-stream'` both work. SSE only allows `statusCode: 200` (the browser EventSource disconnects on a non-200). How to declare ordinary JSON responses: [Response constraints](/en/web/response).

This only constrains types and docs. It **does not replace** `ctx.sse()` in the action. Actually writing events onto the connection still needs your `send` / `stream`.

`content` must be a **non-empty object**. Do not pass an array, and do not pass `{}`. If you are not constraining each event’s shape yet, omit `content`. The key `message` means “the default event”: when sending, you can omit `event`, or write `event: 'message'` explicitly.

```typescript
// src/routers/events.router.ts
import { rule } from '@aomex/common';
import { response, Router } from '@aomex/web';

export const router = new Router();

router.get('/events', { // [!code focus:25]
  mount: [
    response({
      statusCode: 200,
      contentType: 'sse',
      content: {
        ready: {
          ok: rule.boolean(),
          message: rule.string().optional(),
        },
        tick: rule.object({ n: rule.number() }),
        message: rule.string(),
      },
      description: 'SSE event stream',
    }),
    response({ statusCode: 403 }),
  ],
  action: async (ctx) => {
    const sse = ctx.sse({ retry: 3_000 });
    sse.send({ event: 'ready', data: { ok: true } });
    sse.send({ event: 'tick', data: { n: 1 } });
    sse.send({ data: 'plain' });
    sse.close();
  },
});
```

```bash
curl -N -i http://localhost:3000/events
```

You should see `Content-Type: text/event-stream`, and `ready` / `tick` events.

After the event table is mounted: `send({ event: 'tick', data: { n: 1, x: 1 } })` errors in the types (extra field). `tick` cannot omit `event`. The `message` one can be written as `send({ data: 'plain' })`.

The same route can also declare 403 and similar errors. Then the types are “can open SSE” plus “can throw”, and ordinary `ctx.send` JSON is no longer offered. Failure should happen **before** you call `ctx.sse()` (for example auth first). Once the stream is open, you cannot switch to a JSON error body.

OpenAPI writes the event table into `text/event-stream`. If the whole site has [Response envelope](/en/web/envelope) on, SSE is not wrapped as JSON.
