---
outline: deep
---

# 请求限速

有人连着 WebSocket 不放、在短时间里疯狂发消息时，需要按次数拦住。这里限的是**每一条入站消息**，不是最多允许几条连接。

`@aomex/rate-limit` 的 WebSocket 用法是 `websocketRateLimit()`：挂在 `channels()` **前面**。超限时向当前连接回推一条 `event: 'error'`，不进入业务，连接保持打开。不断开，是为了避免客户端立刻重连再刷一轮。

计数落在必填的 [`Caching`](/zh/core/cache) 上。本地用 memory。多副本要用共享的 Redis 适配器，并且各进程传同一份能互相看见的缓存。

这一页只讲 WebSocket 入站限速。HTTP 接口限速见 [请求限流（Web）](/zh/web/security/rate-limit)。

先按 [应用入口](/zh/websocket/) 跑通 WebSocket。项目里已有一份 `Caching`。脚手架通常在 `src/services/cache.service.ts` 导出 `cache`。还没有的话，先按 [缓存](/zh/core/cache) 建好。

## 安装

```bash
pnpm add @aomex/rate-limit
```

还需要缓存包。项目里一般已经有了：

```bash
pnpm add @aomex/cache
```

WebSocket 用法从子路径导入：`@aomex/rate-limit/websocket`。

## 先挡住刷屏

打开 `src/ws.ts`。`store` 必填，传入组合根那份 `cache`。时间窗用 `window`（毫秒数，或 `'10s'` / `'1 minute'` 这类可读时长），次数用 `limit`。

默认按握手请求里的 IP 计数：同一 IP 开多条连接，配额是共享的。握手完成后 `ctx.client.request` 就能用。

```typescript
// src/ws.ts
import { websocketRateLimit } from '@aomex/rate-limit/websocket';
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';
import { cache } from '@/services/cache.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  transport: new WsTransport(),
  mount: [
    websocketRateLimit({ // [!code focus:5]
      store: cache,
      limit: 30,
      window: '10s',
    }),
    channels('./src/channels'),
  ],
});
```

不传 `limit` / `window` 时，默认是 1 小时内 2500 条。多数聊天场景偏松，挡不住脚本刷屏。上面这种「10 秒 30 条」更适合先挡住机器人。按你的业务再放宽或收紧。

启动后，浏览器连上，在控制台连续发送超过 30 条。事件名随意，限速发生在进 Channel 之前：

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onmessage = (ev) => {
  console.log(JSON.parse(String(ev.data)));
};
socket.onopen = () => {
  for (let i = 0; i < 40; i++) {
    socket.send(JSON.stringify({ event: 'ping', data: {} }));
  }
};
```

前若干条仍可能进业务（例如收到 `pong`）。超过窗口上限之后，你会看到 `{ event: 'error', data: { message: '请求过于频繁' } }`。语言不是中文时，文案跟应用的 `language` 走。连接应仍显示为已连接，还可以等窗口过去再发。

挂在 `channels()` **后面**时，业务已经跑完才限速，刷屏挡不住。

## 超限文案

默认文案是「请求过于频繁」。要换成自己的句子，传 `errorMessage`：

```typescript
websocketRateLimit({
  store: cache,
  limit: 30,
  window: '10s',
  errorMessage: '发送过于频繁，稍后再试', // [!code highlight]
}),
```

再刷一次，控制台里的 `message` 应变为你写的那句。

## 按登录用户计数

公司出口、校园网很多人共用一个 IP。登录之后更合理的是按用户 id 计数。自己写 `id` 函数：返回字符串就按这个键计数。返回 `false` 表示这一条消息不限速。

用户 id 需要你先在 Channel 里写进 `ctx.client.data`，见 [事件路由](/zh/websocket/channel)。还没登录时，可以退回 IP。

```typescript
websocketRateLimit({
  store: cache,
  limit: 60,
  window: '1 minute',
  id: (ctx) => { // [!code focus:7]
    const userId = ctx.client.data['userId'];
    if (typeof userId === 'string') {
      return userId;
    }
    return ctx.client.request.ip;
  },
}),
```

`id` 返回 `false` 的典型用法是：健康探测类事件不占配额。

```typescript
websocketRateLimit({
  store: cache,
  limit: 30,
  window: '10s',
  id: (ctx) => { // [!code focus:6]
    if (ctx.event === 'ping') {
      return false;
    }
    return ctx.client.request.ip;
  },
}),
```

## 白名单和黑名单

- `allowList`：返回 `true` 时，这条消息不计数、不拦截。适合本机调试。
- `denyList`：返回 `true` 时，直接回推「已拒绝」，不进入后续处理，也不计数。适合已经封禁的标记。

```typescript
websocketRateLimit({
  store: cache,
  limit: 60,
  window: '1 minute',
  allowList: (ctx) => {
    return ctx.client.request.ip === '127.0.0.1';
  },
  denyList: (ctx) => {
    return ctx.client.data['banned'] === true;
  },
  errorMessage: '发送过于频繁，稍后再试',
}),
```

本机调试若走了 `allowList`，你连发 40 条也不会看到超限，这是预期。验证限速时，先把白名单拿掉，或换一台不是 `127.0.0.1` 的方式访问。

`denyList` 命中时的文案固定走「已拒绝」（随语言变化），不会用 `errorMessage`。`errorMessage` 只覆盖次数超限那一种。

两个函数都可以返回 Promise，方便你先查缓存再决定。

## 多副本：共享同一份 Caching

本地用组合根的 memory `Caching` 即可。多副本必须换成各进程都能读写的 Redis 适配器，否则每台机器各算各的，总限额大约等于 `limit × 机器数`。

和 HTTP 限速可以传同一份 [`Caching`](/zh/core/cache)。即使是同一个实例，WebSocket 限速的键和 HTTP 限速的键也不一样，两边配额不会互相吃掉。

```typescript
import { websocketRateLimit } from '@aomex/rate-limit/websocket';
import { cache } from '@/services/cache.service';

websocketRateLimit({
  store: cache,
  limit: 30,
  window: '10s',
});
```

真实 IP 依赖 Web 应用上的 `proxyIP`。握手请求和普通 HTTP 走同一套。反代后面若大家都变成网关 IP，限速会误伤一整片用户。

限速是软限制：超限不断开。若对方是在扫不该存在的事件名，用 [滥用防护](/zh/websocket/abuse) 更合适，满额后会封 IP 并断开。
