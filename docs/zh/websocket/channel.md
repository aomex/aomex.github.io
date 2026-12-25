---
outline: deep
---

# 事件路由 Channel

Web 用路径区分接口，例如 `GET /users`。WebSocket 连上之后，双方一直在同一条连接上说话，所以改用**事件名**区分这一条消息要干什么，例如 `ping`、`chat.send`。

**Channel** 是放这些处理函数的文件。你在 `src/channels` 里按业务拆文件，每个文件导出一个 `Channel`，用 `channel.on('事件名', { ... })` 注册处理函数。最后在 `WebsocketApp` 上用 `channels('./src/channels')` 一次性挂上，习惯和 Web 里的 `routers('./src/routers')` 一样。

Channel 只管把代码归到一个文件里。大厅、订单号那种**房间**，要靠后面的 `join` 和 `room(...).send`。一个 Channel 文件里完全可以处理多个事件、进出多个房间。

还没把实时通道挂到 HTTP 上的话，先做完 [WebSocket 应用入口](/zh/websocket/)。那一页会装包、写 `src/ws.ts`、在 HTTP 入口 `attach`。下面也会再给一份最小可跑的入口，方便你对照。

## 客户端怎么发、服务端怎么收

用标准 WebSocket 时，浏览器发出去的每一帧都是 JSON：

```json
{ "event": "chat.send", "data": { "roomId": "lobby", "text": "hi" } }
```

`event` 必须和你在 `channel.on` 里写的字符串一字不差。`data` 是这一次的载荷。正式接口请用 [payload](/zh/websocket/payload) 校验，不要在处理函数里自己猜字段类型。

传输层换成 Socket.IO 时，浏览器侧变成 `socket.emit('chat.send', { ... })`，事件名仍然对应 `channel.on`。见 [传输层](/zh/websocket/transport)。

事件名不能是空字符串，也不能含看不见的空字符，否则注册时就会抛错。标准 WebSocket 下，事件名最长 128 个字符。超长或帧不是合法 JSON 时，连接会被断开。

## 入口还没挂上时，先补这两份文件

`src/ws.ts`：

```typescript
// src/ws.ts
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  path: '/ws',
  transport: new WsTransport(),
  mount: [channels('./src/channels')], // [!code highlight]
});
```

`src/web.ts` 里在 `listen` 之前 attach：

```typescript
const server = app.http({});
ws.attach(app, server);
server.listen(3000);
```

`channels('./src/channels')` 会扫描该目录下的 `.ts` / `.js` 文件，只收集 `Channel` 实例。所以每个文件都要 `export const channel = new Channel()`。扫不到文件时，你发什么事件都不会有人处理。

单测或不想扫目录时，也可以直接塞实例：

```typescript
mount: [channels([chatChannel, pingChannel])],
```

## 先写 ping / pong

新建 `src/channels/ping.channel.ts`：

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

启动 HTTP 入口后，在浏览器控制台执行：

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onopen = () => {
  socket.send(JSON.stringify({ event: 'ping', data: {} }));
};
socket.onmessage = (ev) => {
  console.log(JSON.parse(String(ev.data)));
};
```

做成了你会看到 `{ event: 'pong', data: { at: ... } }`。

同一个事件名不能注册两次：同一个文件里不行，两个 Channel 文件里也不行。加载时就会抛错，避免两个处理函数看起来都挂了、实际只有一个在跑。

客户端发来的事件名若没有任何 Channel 认领，会交给外层。默认悄悄丢掉。联调时可在 `src/ws.ts` 写 `unknownEvent: 'error'`，框架会回推 `event: 'error'`。

## 进房间，再发一条聊天

房间（room）就是一组连接的名单。你调用 `ctx.client.join('lobby')`，这条连接就进了名叫 `lobby` 的房间。之后 `ctx.room('lobby').send(...)` 会推给这个房间里的人。

新建 `src/channels/chat.channel.ts`。入站字段先用 `payload()` 声明，这样 `ctx.payload` 才有类型，缺字段时也不会进业务。细节见 [入站 payload](/zh/websocket/payload)。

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

保存后重启（或等热更新）。浏览器里开**两个**标签页，各贴一次下面脚本。第二个标签进房后，第一个标签应能在控制台看到 `room.joined`。

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onopen = () => {
  socket.send(JSON.stringify({ event: 'room.join', data: { roomId: 'lobby' } }));
};
socket.onmessage = (ev) => {
  console.log(JSON.parse(String(ev.data)));
};
```

再在其中一个标签发聊天：

```typescript
socket.send(
  JSON.stringify({
    event: 'chat.send',
    data: { roomId: 'lobby', text: 'hello' },
  }),
);
```

另一个已进 `lobby` 的标签会看到 `chat.message`。发消息的这一端因为写了 `{ except: ctx.client }`，自己不会再收到刚发出的那条。

只开一个标签、又加了 `except` 时，你这边控制台可能什么新消息都没有。这是预期结果。想自己也看到回声，先去掉 `except`。

忘了 `join` 就 `room('lobby').send`，房间是空的，谁也收不到。连接刚建立时，框架只会自动加入名叫 `client.id` 的房间，不会自动进 `lobby`。

## 处理函数里的 ctx 能做什么

把 `ctx` 想成这一次入站消息的工作台。断线时框架会自动让这条连接离开全部房间，你一般不用手写清理。

| 你要做的事 | 怎么写 |
| --- | --- |
| 看事件名 | `ctx.event` |
| 看原始 data（还没校验） | `ctx.rawPayload` |
| 看校验后的数据 | `ctx.payload`（须先挂 `payload()`） |
| 只回给当前这条连接 | `await ctx.send(...)` 或 `await ctx.client.send(...)` |
| 进 / 出房间 | `await ctx.client.join(name)` / `await ctx.client.leave(name)` |
| 看自己已在哪些房间 | `await ctx.client.getRooms()` |
| 推给某个房间 | `await ctx.room(name).send(...)`（默认含自己） |
| 推给所有在线 | `await ctx.all.send(...)` |
| 踢掉当前连接 | `await ctx.client.close(code, reason)` |
| 读握手时的 Cookie / IP | `ctx.client.request.cookies`、`ctx.client.request.ip` |
| 打日志 | `ctx.logger`（就是构造 `WebsocketApp` 时传入的那份） |

房间广播默认会推给自己。聊天场景不想收到自己刚发的那条，加上 `{ except: ctx.client }`：

```typescript
await ctx.room('lobby').send(
  'chat.message',
  { from: ctx.client.id, text: ctx.payload.text },
  { except: ctx.client }, // [!code highlight]
);
```

`except` 也可以直接传 id 字符串。点对点可以 `await ctx.room(对方的 client.id).send(...)`。

踢人时，关闭码由你和前端约定。标准 WebSocket 能把 code / reason 传给浏览器：

```typescript
channel.on('session.kick', {
  action: async (ctx) => {
    await ctx.client.close(4000, 'kicked');
  },
});
```

## 在连接上记一点业务数据

`ctx.client.data` 是一个普通对象，跟着这条连接走。登录成功后把 `userId` 塞进去，后面的事件直接读。连接断开后这份数据就没了，不要把它当成数据库。

默认类型比较宽。需要编辑器提示时，可在项目里扩充模块，新建例如 `src/types/websocket.d.ts`：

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

同一条连接上的消息会按顺序处理，避免两条消息同时改 `client.data` 或同时进出房间。不同连接之间仍然是并行的。

## 整个 Channel 共用的 mount

某个文件里所有事件都要先检查登录？写在 `new Channel({ mount })` 上，比每个 `on` 复制一份省事。事件自己的 `mount` 仍然可以再挂 `payload()`，只作用于这一条。执行顺序是：先跑 Channel 上的 mount，再跑这一条事件的 mount，最后才进 `action`。

下面的 `requireLogin` 只是示意名字。你需要自己写一个 WebSocket 中间件：发现没登录就 `ctx.client.send('error', ...)` 并停止往后走。中间件怎么写见 [中间件](/zh/core/middleware)。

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

临时关掉某个调试事件，用 `disabled`。为 `true` 时这条事件根本不会注册。生产环境客户端再发这个名字，会按未知事件处理：

```typescript
channel.on('debug.dump', {
  disabled: process.env.NODE_ENV === 'production', // [!code highlight]
  action: async (ctx) => {
    await ctx.send('debug.dump', ctx.client.data);
  },
});
```

入站字段怎么校验、出站事件怎么声明，接着看 [入站 payload](/zh/websocket/payload) 和 [出站 emit](/zh/websocket/emit)。
