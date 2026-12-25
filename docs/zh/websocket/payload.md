---
outline: deep
---

# 入站 payload

客户端随事件带来的 `data`，默认不可信：可能缺字段、类型不对、文本超长。在事件的 `mount` 里挂上 `payload()`，用你已经熟悉的 [验证器](/zh/validators/) 声明字段。过关后，处理函数里直接用 `ctx.payload`，类型也是收窄过的。

不过关时，框架会向**当前这条连接**推一条 `{ event: 'error', data: { message } }`，并且不会进入 `action`。思路和 HTTP 上 body 校验失败、不进路由一样。

还没连上 WebSocket、也不会写 `channel.on` 的话，先看 [应用入口](/zh/websocket/) 和 [事件路由](/zh/websocket/channel)。项目里要能 `import { rule } from '@aomex/common'`，验证器入门见 [验证器](/zh/validators/)。`payload` 从 `@aomex/websocket` 导出，不用再装新包。

## 先校验一条聊天入站

打开或新建 `src/channels/chat.channel.ts`，把下面整段贴进去。文件里如果已经有同名事件，先删掉旧的 `chat.send`，否则加载时会报「事件已注册」。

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

`payload({ ... })` 的写法和 HTTP 的 `body()` / `query()` 一样：可以是字段表、`rule.object()`、单个标量规则，或 `schema(...)`。链式规则（可选、默认值、转换）见 [通用链式](/zh/validators/chain)。

确认 `src/ws.ts` 已挂 `channels('./src/channels')`，HTTP 入口已 `attach` 并启动。浏览器先连上，再发合法消息：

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

这条聊天会推给已经 `join('lobby')` 的人。若你还没写进房事件，可以先在 `action` 里临时改成 `await ctx.send('chat.message', ...)`，只回给自己，确认校验链路通了。进房写法见 [事件路由](/zh/websocket/channel)。

再故意发一条缺字段的：

```typescript
socket.send(JSON.stringify({ event: 'chat.send', data: { text: 'hello' } }));
```

你在 `onmessage` 里会收到类似 `{ event: 'error', data: { message: '...' } }`，`action` 不会跑。`text` 超过 2000 字时同样进不了业务。

不要在 `action` 里再手写一遍 `if (typeof raw.text !== 'string')`。那样和校验文案、后面的 [AsyncAPI](/zh/asyncapi/) 都会对不齐。

没挂 `payload()` 时，`ctx.payload` 的类型是 `unknown`，运行时也可能根本没赋值。临时调试可以读 `ctx.rawPayload`（帧里原始的 `data`）。正式接口请挂上 `payload()`。

## 校验失败时客户端看到什么

失败帧固定是事件名 `error`，载荷里有 `message`。前端可以统一监听：

```typescript
socket.onmessage = (ev) => {
  const frame = JSON.parse(String(ev.data));
  if (frame.event === 'error') { // [!code highlight]
    console.log('出错了', frame.data.message);
    return;
  }
  console.log(frame);
};
```

连接会保持打开，你可以改完字段再发。滥用防护不一样：封禁会在回推 `error` 之后把连接断开，见 [滥用防护](/zh/websocket/abuse)。

处理函数自己抛错时，框架也会向当前连接回推 `error`。联调时看到 `error`，先看是校验失败、未知事件，还是业务代码抛了异常。

## 多个事件共用一段字段

比如每个事件都可能带可选 `token`，可以挂在 `new Channel({ mount })` 上。单个事件再挂自己的 `payload()` 补业务字段。类型上，后挂的同名字段会盖住前面的。

仍写在 `src/channels/chat.channel.ts`。也可以按你的拆分保留两个 Channel 文件。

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

Channel 上的 `payload()` 会先跑。`token` 传了但不是字符串时，后面的事件 `payload()` 和 `action` 都不会执行。

浏览器可以这样试：

```typescript
socket.send(
  JSON.stringify({
    event: 'chat.send',
    data: { token: 'abc', text: 'hello' },
  }),
);
```

做成了你会收到 `chat.echo`。

## 和文档的关系

生成 [AsyncAPI](/zh/asyncapi/) 时，这里的声明会写进入站 message。漏挂 `payload()`，文档里这段是空的，运行时却仍可用 `rawPayload` 把业务跑起来，联调时很难发现契约缺了。改字段时只改 `payload()` 这一处，校验、类型和文档会一起变。

限流触发、鉴权失败等业务错误，习惯上也回推 `event: 'error'`，或你在 [emit](/zh/websocket/emit) 里声明的专用事件。前端只监听少数几个出口，会简单一些。

出站事件名和载荷怎么声明，见 [出站 emit](/zh/websocket/emit)。要把这些声明扫成文档，见 [生成 AsyncAPI](/zh/asyncapi/)。
