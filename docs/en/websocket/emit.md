---
outline: deep
---

# Outbound emit

HTTP uses `response()` to declare what this API returns. On WebSocket the counterpart is `emit()`: it declares which event names you may `send` while handling this inbound event, and what the payload looks like.

At runtime it almost does nothing. It does not stop you from passing a mismatched object. The useful parts are two. TypeScript narrows `ctx.send` / `ctx.room().send` / `ctx.all.send`, so a misspelled event name or a missing field is marked in the editor. When you generate [AsyncAPI](/en/asyncapi/), outbound messages also come from here.

If you have not written `channel.on` or attached `payload()` yet, start with [Event channels](/en/websocket/channel) and [Inbound payload](/en/websocket/payload). `emit` is exported from `@aomex/websocket`; you do not install another package.

## Attach an outbound contract to one inbound event

Open `src/channels/chat.channel.ts`. Next to `chat.send`, attach two `emit()` calls: one for the room message, one for the send ack. Omit `data` when there is no payload. `description` is for docs only; it does not change runtime.

```typescript
// src/channels/chat.channel.ts
import { Channel, emit, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';

export const channel = new Channel();

channel.on('chat.send', { // [!code focus:25]
  mount: [
    payload({
      roomId: rule.string(),
      text: rule.string().length({ max: 2000 }),
    }),
    emit({
      event: 'chat.message',
      description: 'Chat message in the room',
      data: {
        from: rule.string(),
        text: rule.string(),
      },
    }),
    emit({ event: 'chat.ack', description: 'Send ack' }),
  ],
  action: async (ctx) => {
    await ctx.room(ctx.payload.roomId).send(
      'chat.message',
      { from: ctx.client.id, text: ctx.payload.text },
      { except: ctx.client },
    );
    await ctx.send('chat.ack');
  },
});
```

You can attach many `emit()` calls. The contract is merged into one table. If the same outbound event name is declared more than once, the later one wins. Doc generation collects the declarations you wrote.

Start the server, then connect from the browser like this. First make sure you already joined `lobby` (see [Event channels](/en/websocket/channel)). So that you can also see `chat.message` yourself, drop `{ except: ctx.client }` from `action` for this try, or open another tab in the same room.

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onopen = () => {
  socket.send(JSON.stringify({ event: 'room.join', data: { roomId: 'lobby' } }));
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

If it worked, you see `chat.ack`. If someone else is in the room, or you dropped `except`, you also see `chat.message` with `from` and `text`.

After you attach `emit()`, if you write `await ctx.send('chat.ackk')`, TypeScript errors. That is there to keep docs honest. Runtime will not stop the call.

## Omit data, optional fields, required fields

Three common forms:

```typescript
emit({ event: 'chat.ack', description: 'Send ack' });

emit({
  event: 'chat.notice',
  data: {
    text: rule.string().optional(),
  },
});

emit({
  event: 'chat.message',
  data: {
    from: rule.string(),
    text: rule.string(),
  },
});
```

- Omit `data`: this outbound event has no payload. Call it as `await ctx.send('chat.ack')`.
- Every field is optional: the call may omit the second argument.
- There is a required field: the call must pass the whole object. A missing field is marked in the editor.

`data` can also be `rule.object({ ... })` or `schema(...)`, the same validators as `payload()`. A field table and an object rule declare the same payload:

```typescript
import { emit } from '@aomex/websocket';
import { rule } from '@aomex/common';

emit({
  event: 'chat.message',
  data: rule.object({ // [!code highlight]
    from: rule.string(),
    text: rule.string(),
  }),
});
```

If you omit `from` or `text`, the editor still marks it. Runtime still does not check the object you pass to `send`.

## Runtime does not validate the outbound object

`emit()` does not check at runtime whether the object you pass to `send` is correct. Types come from TypeScript. Docs come from the generator reading the declarations. If you omit `emit`, `send` goes back to any event name you type, and AsyncAPI will not show this outbound message.

So even after you attach `emit({ event: 'chat.message', data: { from: rule.string(), text: rule.string() } })`, if you use a type assertion and force `send` an object that is missing a field, the client may still receive incomplete data. Build outbound content yourself in business code.

`await ws.room(...).send('order.updated', order)` written in a route or in Console does not automatically pick up `emit` types from some Channel. That is a different call surface. To keep the push body aligned with the docs, assemble the same field shape. If this push should also appear in AsyncAPI, declare an outbound event with the same name in some Channel’s `emit()`, or the generator will not scan it.

## Should you declare the error frame

Validation failure, rate limit, and unknown events (when `'error'` mode is on) all push `event: 'error'`. Those frames are not sent by `send` in `action`. The service still runs without `emit({ event: 'error' })`. If you want the docs to show what a failure looks like, you can add one yourself:

```typescript
emit({
  event: 'error',
  description: 'Validation failed or business error',
  data: {
    message: rule.string(),
  },
});
```

The frontend should still listen for `error` in one place. See [Inbound payload](/en/websocket/payload).

When the contract is complete, [Generate AsyncAPI](/en/asyncapi/) can scan `payload` / `emit` into a document, and [AsyncAPI UI](/en/asyncapi/asyncapi-ui) can render it in the browser.
