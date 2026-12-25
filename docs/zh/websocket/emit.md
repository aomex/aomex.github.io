---
outline: deep
---

# 出站 emit

HTTP 里用 `response()` 声明这个接口会返回什么样。WebSocket 里对应的是 `emit()`：声明处理这个入站事件时，你允许 `send` 出去的事件名，以及载荷长什么样。

运行时它几乎什么都不做，不会拦住你乱传的对象。真正有用的是两件事。TypeScript 会收窄 `ctx.send` / `ctx.room().send` / `ctx.all.send`，拼错事件名、少传字段时编辑器会标红。生成 [AsyncAPI](/zh/asyncapi/) 时，出站 message 也从这里来。

还没写过 `channel.on`、也没挂过 `payload()` 的话，先看 [事件路由](/zh/websocket/channel) 和 [入站 payload](/zh/websocket/payload)。`emit` 从 `@aomex/websocket` 导出，不用再装新包。

## 给一条入站事件挂上出站契约

打开 `src/channels/chat.channel.ts`。在 `chat.send` 旁边挂两个 `emit()`：房间消息一条、发送确认一条。不需要载荷时省略 `data`。`description` 只进文档，不影响运行。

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
      description: '房间内聊天消息',
      data: {
        from: rule.string(),
        text: rule.string(),
      },
    }),
    emit({ event: 'chat.ack', description: '发送确认' }),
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

可以挂很多个 `emit()`，契约会合并成一张表。同一个出站事件名重复声明时，以后面的为准。文档生成也会按你写下的声明收集。

启动服务后，浏览器这样连。先确保自己已经进了 `lobby`（见 [事件路由](/zh/websocket/channel)）。为了让你自己也能看到 `chat.message`，下面的试法请暂时去掉 `action` 里的 `{ except: ctx.client }`，或再开一个标签页进同一房间。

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

做成了你会看到 `chat.ack`。若房间里还有别人，或你去掉了 `except`，还会看到 `chat.message`，里面有 `from` 和 `text`。

挂上 `emit()` 之后，如果你写成 `await ctx.send('chat.ackk')`，TypeScript 会报错。这是在帮你对文档，运行时不会拦。

## data 省略、可选、必填写法

三种常见写法：

```typescript
emit({ event: 'chat.ack', description: '发送确认' });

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

- 省略 `data`：这个出站事件不带载荷，调用时写成 `await ctx.send('chat.ack')`。
- 字段全部可选：调用时可以不传第二个参数。
- 有必填字段：调用时必须把对象传齐，少字段会在编辑器里报错。

`data` 也可以是 `rule.object({ ... })` 或 `schema(...)`，和 `payload()` 同一套验证器。字段表和对象规则声明的是同一份载荷：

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

少写 `from` 或 `text` 时，编辑器仍会标红。运行时依旧不检查你传给 `send` 的对象。

## 运行时不校验出站对象

`emit()` 不会在运行时检查你传给 `send` 的对象对不对。类型靠 TypeScript，文档靠生成器读取声明。漏挂 `emit` 时，`send` 又变回事件名随便写，AsyncAPI 里也看不到这条出站消息。

所以即使挂了 `emit({ event: 'chat.message', data: { from: rule.string(), text: rule.string() } })`，你若用类型断言强行 `send` 一个缺字段的对象，客户端仍可能收到不完整的数据。出站内容请在业务里自己组好。

路由或 Console 里写的 `await ws.room(...).send('order.updated', order)` 不会自动套上某个 Channel 里的 `emit` 类型。那是另一条调用面。想让推送体和文档一致，按同一份字段形状组装即可。若这条推送也要出现在 AsyncAPI 里，需要在某个 Channel 的 `emit()` 中声明同名出站事件，否则生成器扫不到。

## 出错时的 error 帧要不要声明

校验失败、限流、未知事件（打开 `'error'` 模式时）都会回推 `event: 'error'`。这些帧不是你在 `action` 里 `send` 出去的，不挂 `emit({ event: 'error' })` 服务照样能跑。若你希望文档里也写明失败时长什么样，可以自己加一条：

```typescript
emit({
  event: 'error',
  description: '校验失败或业务出错',
  data: {
    message: rule.string(),
  },
});
```

前端仍然建议统一监听 `error`，见 [入站 payload](/zh/websocket/payload)。

契约写全之后，可以用 [生成 AsyncAPI](/zh/asyncapi/) 把 `payload` / `emit` 扫成文档，再用 [AsyncAPI UI](/zh/asyncapi/asyncapi-ui) 在浏览器里翻。
