---
outline: deep
---

# 访问日志

实时通道没有「URL + 状态码」这种 HTTP 日志。你仍然想知道：哪个 IP、哪条连接、刚处理了什么事件、花了多久。`@aomex/access-log` 的 WebSocket 用法就是：每条**入站消息**在处理链跑完（包括抛错）之后打一行。

这一页只讲挂在 `WebsocketApp` 上的写法。HTTP 请求日志见 [访问日志（Web）](/zh/web/middleware/access-log)。两套不要混在同一份 mount 里。

先按 [应用入口](/zh/websocket/) 跑通连接和至少一个 Channel 事件。项目里已有 `logger`：访问日志中间件自己也会往你指定的出口写，应用级错误仍走构造时传入的 `logger`。

## 安装

在项目根目录：

```bash
pnpm add @aomex/access-log
```

WebSocket 用法从子路径导入：`@aomex/access-log/websocket`。不要从包的主入口去找 `websocketAccessLog`。

## 挂在 channels 前面

把 `websocketAccessLog()` 放进 `src/ws.ts` 的 `mount`，并且放在 `channels('./src/channels')` **前面**。这样业务处理完（或中途失败）之后，才会打出这一行。挂到 Channel 后面，就打不到你想看的处理结果。

```typescript
// src/ws.ts
import { websocketAccessLog } from '@aomex/access-log/websocket';
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  transport: new WsTransport(),
  mount: [
    websocketAccessLog(), // [!code highlight]
    channels('./src/channels'),
  ],
});
```

什么都不配时，默认打到控制台，格式是：IP、连接 id、事件名、耗时。启动 HTTP 入口，浏览器用 [应用入口](/zh/websocket/) 里的方法连上并发送 `ping`。终端里会出现类似：

```text
127.0.0.1  <一长串连接id>  ping  2ms
```

具体耗时每次不同。颜色代码在部分终端里会显示成灰色 / 加粗。重定向到文件时可能看到转义符，这是控制台输出的样式。

挂在 `channels()` **后面**时，很多消息已经处理完才轮到日志，耗时和是否进了业务会对不齐。

## 改格式

`format` 是一行模板。占位符请用 `WebsocketAccessLogToken`，不要手写容易拼错的括号。可用的占位符：

| 令牌 | 打出来的内容 |
| --- | --- |
| `WebsocketAccessLogToken.ip` | 握手时的客户端 IP |
| `WebsocketAccessLogToken.clientId` | 这条连接的 id |
| `WebsocketAccessLogToken.event` | 入站事件名 |
| `WebsocketAccessLogToken.duration` | 这一条消息的处理耗时 |

仍写在 `src/ws.ts`：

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

再发一次 `ping`，终端行会变成「事件名、连接 id、耗时」，不再以 IP 开头。

## 写到文件

默认只打控制台。要落盘时传入 `transports`。`FileTransport` 来自 `@aomex/logger`，目录不存在时会自动创建。更多出口见 [日志](/zh/core/logger)。

```typescript
import { websocketAccessLog } from '@aomex/access-log/websocket';
import { FileTransport } from '@aomex/logger';

websocketAccessLog({
  transports: [new FileTransport({ file: './logs/ws-access.log' })], // [!code highlight]
}),
```

发几条事件后，打开项目根目录下的 `logs/ws-access.log`，应能看到对应行。文件和终端都要的话，把控制台出口和文件出口一起放进数组。

`file` 还可以按日期拆文件，例如 `'./logs/ws/{year}-{month}-{day}.log'`。

## 拼上业务字段

`customTokens` 拿到的是这一条入站消息的上下文。你可以读 `ctx.client.data` 里之前存下的字段，再写进 `format`。`format` 里用 `[名字]`，和 `customTokens` 的键对应。

例如登录后把房间名记在连接上，日志里带出来：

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

若 `client.data['room']` 还没写过，这一列会显示 `-`。记得在进房成功的 Channel 里给 `ctx.client.data['room']` 赋值，否则日志永远是 `-`。

## 临时关掉

前面已经有网关日志，或本地嫌吵时，用下面两种之一。中间件会直接放行，不打任何行：

```typescript
websocketAccessLog({ disabled: true });
```

```typescript
websocketAccessLog({ transports: [] });
```

`disabled` 默认 `false`。

## 这一行记的是入站消息

它记的是每一条入站消息，不是连接建立或断开本身。只连上、一条事件都不发，默认不会多出业务事件行。处理函数抛错时，这一行仍会打出来，方便你对耗时。适合看事件分布和慢处理。下单、改权限这类操作不要只靠这一行当审计，那些请另写业务日志。

真实 IP 依赖 Web 应用上的 `proxyIP`。反代后面若全是网关地址，先把 [Web 应用入口](/zh/web/) 里的代理 IP 配好。

发得太勤时，接着看 [请求限速](/zh/websocket/rate-limit)。
