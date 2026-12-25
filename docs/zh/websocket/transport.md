---
outline: deep
---

# 传输层

传输层只回答一件事：客户端用什么协议连上来、每一帧长什么样。谁在哪个房间、怎么跨机器广播，不归它管，那是 [Hub](/zh/websocket/hub) 的事。

`WebsocketApp` 的 `transport` 必填。业务 Channel 写好之后，换传输通常只改 `new WebsocketApp({ transport: ... })` 这一处。`path`、单帧大小、握手 `verify` 都在应用上配，不要在传输构造参数里再写一遍。

现在有两条现成实现。入门先用标准 WebSocket。

| 你更在意                                         | 选哪个包                               | 浏览器怎么连                                   |
| ------------------------------------------------ | -------------------------------------- | ---------------------------------------------- |
| 原生 `WebSocket`、协议尽量简单、网关只转发升级   | `@aomex/websocket-ws-transport`        | `new WebSocket('ws://localhost:3000/ws')`      |
| 前端已经是 Socket.IO，或需要自动重连、长轮询降级 | `@aomex/websocket-socket-io-transport` | `io('http://localhost:3000', { path: '/ws' })` |

还没有 `src/ws.ts`、也还没有回 `pong` 的 Channel 时，先做完 [WebSocket 应用入口](/zh/websocket/)。HTTP 入口也要已经 `attach`。

## 标准 WebSocket：先跑通这一套

标准 WebSocket 是浏览器自带的能力，说明见 [MDN](https://developer.mozilla.org/zh-CN/docs/Web/API/WebSocket)。aomex 这一侧的传输包内部使用 [ws](https://github.com/websockets/ws)。你配置的是 `WsTransport`，日常不必直接 `new WebSocketServer`。

若还没安装：

```bash
pnpm add @aomex/websocket @aomex/websocket-ws-transport
```

打开 `src/ws.ts`，确认传输是 `WsTransport`：

```typescript
// src/ws.ts
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  path: '/ws',
  transport: new WsTransport(), // [!code highlight]
  mount: [channels('./src/channels')],
});
```

HTTP 入口仍然是：

```typescript
const server = app.http({});
ws.attach(app, server);
server.listen(3000);
```

启动后，在浏览器控制台：

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');

socket.onmessage = (ev) => {
  const frame = JSON.parse(String(ev.data));
  console.log(frame.event, frame.data);
};

socket.onopen = () => {
  socket.send(JSON.stringify({ event: 'ping', data: {} }));
};
```

做成了你会看到 `pong` 以及对应的 data。服务端推给你的也是 `{ event, data }` 这种 JSON 文本帧。

帧不合法时（不是 JSON、没有字符串 `event`、事件名为空或超过 128 个字符），连接会被断开，关闭原因类似「非法的 WebSocket 帧」。二进制帧会被忽略，不会进入 Channel。

## 心跳：连接假死时会被清掉

网络断开时，有时浏览器和服务器都还以为连接活着。传输层默认每隔 30 秒向客户端发一次心跳。上一轮没有回应的连接会被强制断开，在线列表里也会去掉这个人。

什么时候改：

- 默认 30 秒适合大多数业务，不用动。
- 单测、或不希望测试进程被定时器拖住时，写成 `0` 关掉心跳。
- 代理空闲超时比 30 秒更短时，把间隔改小，避免代理先把连接掐掉。

在 `src/ws.ts` 里：

```typescript
transport: new WsTransport({
  heartbeatInterval: 30_000,
}),
```

`heartbeatInterval` 的单位是毫秒。`30000` 就是 30 秒。写成负数或不是有效数字时，会退回默认 30 秒。

## 压缩：省带宽，也更耗 CPU

`path`、`maxPayload`、握手校验由 `WebsocketApp` 注入，构造 `WsTransport` 时不要再传这些字段。其余选项会传给 [ws](https://github.com/websockets/ws/blob/master/doc/ws.md) 服务端，完整列表见官方文档。入门最常碰到的是压缩：

```typescript
transport: new WsTransport({
  perMessageDeflate: false,
  heartbeatInterval: 30_000,
}),
```

`perMessageDeflate` 打开后，帧会压缩，省带宽，但更耗 CPU。高并发、机器 CPU 已经很紧时，可以关掉。脚手架示例里有时会显式写成 `true`，按你的机器情况选择即可。

## 换成 Socket.IO

[Socket.IO](https://socket.io/docs/v4/) 是另一套实时协议：在 WebSocket 之上加了事件名、自动重连，必要时还能退回长轮询。当前端已经依赖 `socket.io-client`，或网络环境很差、需要它的降级时再换。

房间仍然走 aomex 的 Hub。不要再挂 Socket.IO 官方的 Redis adapter（`@socket.io/redis-adapter`），否则会出现两套广播，出了问题很难查。

安装传输包。浏览器侧还要装客户端。前端项目和后端不在同一个仓库时，客户端装在前端：

```bash
pnpm add @aomex/websocket-socket-io-transport
pnpm add socket.io-client
```

把 `src/ws.ts` 的传输换成：

```typescript
// src/ws.ts
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport'; // [!code --]
import { SocketIoTransport } from '@aomex/websocket-socket-io-transport'; // [!code ++]
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  path: '/ws',
  transport: new WsTransport(), // [!code --]
  transport: new SocketIoTransport(), // [!code ++]
  mount: [channels('./src/channels')],
});
```

Channel 不用改：仍然是 `channel.on('ping', ...)` 和 `ctx.send('pong', ...)`。

浏览器用 Socket.IO 客户端。原生 `WebSocket` 连不上：

```typescript
import { io } from 'socket.io-client';

const socket = io('http://localhost:3000', { path: '/ws' });
socket.on('connect', () => {
  socket.emit('ping', {});
});
socket.on('pong', (data) => {
  console.log(data);
});
```

做成了你会在控制台看到 pong 的 data。Socket.IO 这边 `socket.on('pong', ...)` 拿到的是载荷本身，没有 `{ event, data }` 那一层外壳。

`path` 必须和 `WebsocketApp` 的 `path` 一致。默认都是 `/ws`。漏改一边时，客户端会连不上。

## Socket.IO 常改选项

`path` 和单帧大小仍由应用注入。单帧上限会对应到 Socket.IO 的缓冲上限，构造时不要重复传。其余选项交给 Socket.IO 服务端，见 [Server options](https://socket.io/docs/v4/server-options/)。

前后端不同源时，要配 CORS。本地前端在别的端口时可以先写成：

```typescript
transport: new SocketIoTransport({
  cors: { origin: '*' }, // [!code highlight]
  pingInterval: 25_000,
  pingTimeout: 20_000,
}),
```

- `cors.origin: '*'` 只适合本地联调。生产应收成你的前端域名，并且不要和带 Cookie 的跨域随便叠在一起。
- `pingInterval` / `pingTimeout` 单位是毫秒。Socket.IO 用这对参数做心跳。默认值以 Socket.IO 文档为准。没有掉线误判就不必改。间隔改得太短，弱网手机会频繁重连。

框架不提供 Socket.IO 的 namespace、ack 回调、`volatile`。出站统一用 Channel 或 `ws.room(...).send`。客户端若在 `emit` 末尾塞了 ack 函数，服务端不会把它当成业务载荷。调用 `ctx.client.close()` 时，Socket.IO 会断开连接，但没有标准 WebSocket 那种关闭码，前端不要依赖 `close` 的 code / reason。

事件名超过 128 个字符时，连接会被直接断开。

## 关停时你会看到什么

HTTP 入口已经 `attach` 的前提下，进程准备退出时，框架会停止接受新的握手，并断开现有 WebSocket 连接。HTTP Server 仍由 Web 应用自己关闭。你一般不用再为传输层写一遍 `process.on('SIGTERM')`。

标准 WebSocket 关停时，客户端可能看到连接被关闭，常见关闭含义是服务端离开。Socket.IO 客户端则会触发断开，并可能按它自己的策略重连。

多副本或 Console 也要推消息时，接着看 [多机 Hub](/zh/websocket/hub)。传输协议不用跟着换。
