---
outline: deep
---

# Inbound payload

The `data` a client sends with an event is untrusted by default: fields may be missing, types may be wrong, text may be too long. Attach `payload()` on the event `mount`, and declare fields with the [validators](/en/validators/) you already use. After it passes, the handler uses `ctx.payload` directly, and the type is narrowed.

If it fails, the framework pushes `{ event: 'error', data: { message } }` to **this connection**, and `action` does not run. That is the same idea as a failed body check on HTTP: the route handler never runs.

If you cannot connect WebSocket yet, or you have not written `channel.on`, start with [App entry](/en/websocket/) and [Event channels](/en/websocket/channel). The project must be able to `import { rule } from '@aomex/common'`. Validator basics are on [Validators](/en/validators/). `payload` is exported from `@aomex/websocket`; you do not install another package.

## Validate one chat inbound first

Open or create `src/channels/chat.channel.ts` and paste the whole block. If the file already has the same event, delete the old `chat.send` first, or load throws that the event is already registered.

```typescript
// src/channels/chat.channel.ts
import { Channel, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';

export const channel = new Channel();

channel.on('chat.send', { // [!code focus:17]
  mount: [
    payload({
      roomId: rule.string(),
      text: rule.string().length({ max: 2000 }),
    }),
  ],
  action: async (ctx) => {
    await ctx
      .room(ctx.payload.roomId)
      .send(
        'chat.message',
        { from: ctx.client.id, text: ctx.payload.text },
        { except: ctx.client },
      );
  },
});
```

`payload({ ... })` is written the same way as HTTP `body()` / `query()`: a field table, `rule.object()`, a single scalar rule, or `schema(...)`. Chain methods (optional, default, transform) are on [Common chains](/en/validators/chain).

Confirm `src/ws.ts` already mounts `channels('./src/channels')`, and that the HTTP entry has `attach`ed and started. Connect from the browser, then send a valid message:

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onopen = () => {
  socket.send(
    JSON.stringify({
      event: 'chat.send',
      data: { roomId: 'lobby', text: 'hello' },
    }),
  );
};
socket.onmessage = (ev) => {
  console.log(JSON.parse(String(ev.data)));
};
```

This chat message is pushed to people who already `join('lobby')`. If you have not written the join event yet, temporarily change `action` to `await ctx.send('chat.message', ...)` so it only replies to you, and confirm the validation path works. Join-room usage is on [Event channels](/en/websocket/channel).

Then send a message that is missing a field on purpose:

```typescript
socket.send(JSON.stringify({ event: 'chat.send', data: { text: 'hello' } }));
```

`onmessage` receives something like `{ event: 'error', data: { message: '...' } }`, and `action` does not run. If `text` is longer than 2000 characters, it also never enters business code.

Do not write `if (typeof raw.text !== 'string')` again in `action`. That drifts from the validation copy and from later [AsyncAPI](/en/asyncapi/).

If you did not attach `payload()`, `ctx.payload` has type `unknown`, and at runtime it may not be assigned at all. For a quick debug you can read `ctx.rawPayload` (the raw `data` in the frame). A real API should attach `payload()`.

## What the client sees when validation fails

The failure frame always uses the event name `error`, and the payload has `message`. The frontend can listen once:

```typescript
socket.onmessage = (ev) => {
  const frame = JSON.parse(String(ev.data));
  if (frame.event === 'error') { // [!code highlight]
    console.log('error', frame.data.message);
    return;
  }
  console.log(frame);
};
```

The connection stays open. You can fix the fields and send again. Abuse protection is different: a ban pushes `error` and then closes the connection. See [Abuse protection](/en/websocket/abuse).

If the handler itself throws, the framework also pushes `error` to the current connection. When you see `error` while wiring, check whether it is a validation failure, an unknown event, or a throw from business code.

## Share a field across several events

If every event may carry an optional `token`, attach it on `new Channel({ mount })`. Each event then attaches its own `payload()` for business fields. In the types, a later field with the same name covers the earlier one.

Keep this in `src/channels/chat.channel.ts`. You can also keep two Channel files if that is how you split.

```typescript
import { Channel, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';

export const channel = new Channel({
  mount: [
    payload({
      token: rule.string().optional(),
    }),
  ],
});

channel.on('chat.send', { // [!code focus:12]
  mount: [
    payload({
      text: rule.string().length({ max: 2000 }),
    }),
  ],
  action: async (ctx) => {
    ctx.payload.token; // string | undefined
    ctx.payload.text; // string
    await ctx.send('chat.echo', { text: ctx.payload.text });
  },
});
```

The Channel `payload()` runs first. If `token` is present but is not a string, the event `payload()` and `action` after it do not run.

You can try it from the browser like this:

```typescript
socket.send(
  JSON.stringify({
    event: 'chat.send',
    data: { token: 'abc', text: 'hello' },
  }),
);
```

If it worked, you receive `chat.echo`.

## How this relates to docs

When you generate [AsyncAPI](/en/asyncapi/), these declarations are written into inbound messages. If you omit `payload()`, that section of the document is empty, while runtime can still run business code from `rawPayload`. During wiring it is hard to notice that the contract is missing. When you change a field, change only `payload()`. Validation, types, and docs change together.

Rate-limit hits, auth failures, and similar business errors usually also push `event: 'error'`, or a dedicated event you declared in [emit](/en/websocket/emit). The frontend then listens to a small set of exits, which stays simpler.

How to declare outbound event names and payloads is on [Outbound emit](/en/websocket/emit). To scan these declarations into a document, see [Generate AsyncAPI](/en/asyncapi/).
