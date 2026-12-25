---
outline: deep
---

# 滥用防护

实时通道上的探测，常见是乱发根本不该存在的事件名，例如 `admin.destroy`、`debug.dump`。正常人的前端不会发这些。[请求限速](/zh/websocket/rate-limit) 挡的是发得太勤。滥用防护挡的是在摸你的边界。

`@aomex/abuse` 按策略计数，满额后**封 IP**。WebSocket 侧做两件事：

1. 看这个 IP 是否已经被封。HTTP 那边封过的，这边同样拒绝。
2. 用 `socket-events` 策略给诱饵事件计数，满额后封这个 IP。

封禁状态和 HTTP 侧是同一份：同一个 `Abuse` 实例、同一个 `store`。Web 蜜罐封掉的 IP，再连 WebSocket 也会被拒。握手 IP 依赖 Web 应用上的 `proxyIP`，配错会封错人。

这一页只讲 WebSocket 的 `abuse.socket()`。HTTP 路径蜜罐、按状态码累计，见 [滥用防护（Web）](/zh/web/security/abuse)。

先按 [应用入口](/zh/websocket/) 跑通 WebSocket。计数和封禁都存在 [`Caching`](/zh/core/cache) 里。本地可用 memory，多副本换 Redis 适配器。若 HTTP 应用里已经 `new Abuse(...)` 过一份，复用同一个实例，不要再 new 一份，否则两边封禁对不上。

## 安装

```bash
pnpm add @aomex/abuse @aomex/cache
```

生产用 Redis 存封禁时，再装对应的 Redis 适配器，见 [缓存](/zh/core/cache)。

## 先挂事件名蜜罐

`new Abuse(...)` 得到的是一份服务，不能直接塞进 `mount`。WebSocket 侧要调用 **`abuse.socket()`**，并挂在 `channels('./src/channels')` 前面。

调用前，当前文件需要能用到 `@aomex/websocket`。通常你已经 `import { WebsocketApp, channels } from '@aomex/websocket'`。

把诱饵事件写进 `socket-events` 策略的 `events`：

- 普通字符串：必须和入站事件名完全一致
- 带 `*` 的字符串：按通配匹配事件名
- 正则：整串匹配事件名

`events` 不能为空，创建 `Abuse` 时就会检查。`limit` 必须是正整数。`window` / `blockFor` 是时长，可写 `'1 hour'`、`'1 day'`。

下面这份可以单独放在 `src/ws.ts`，方便你先跑通。若项目已有 `src/middleware/abuse.md.ts` 并导出了 `abuse`，改为从那里 import，并确保 `strategies` 里包含 `socket-events`。

```typescript
// src/ws.ts
import { Abuse } from '@aomex/abuse';
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';
import { cache } from '@/services/cache.service';

const abuse = new Abuse({
  store: cache,
  strategies: [
    { // [!code focus:7]
      strategy: 'socket-events',
      events: ['admin.destroy', 'debug.*', /^internal\./],
      limit: 1,
      window: '1 hour',
      blockFor: '1 day',
    },
  ],
});

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  transport: new WsTransport(),
  mount: [
    abuse.socket(),
    channels('./src/channels'),
  ],
});
```

`limit: 1` 表示这个 IP 在窗口内命中 1 次诱饵就封。`window: '1 hour'` 是计数窗口。`blockFor: '1 day'` 是封多久。本地验证可以把 `blockFor` 先写成 `'1 minute'`，避免把自己封一天。

启动后，浏览器连上，故意发一条诱饵事件：

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onmessage = (ev) => {
  console.log('消息', JSON.parse(String(ev.data)));
};
socket.onclose = (ev) => {
  console.log('断开', ev.code, ev.reason);
};
socket.onopen = () => {
  socket.send(JSON.stringify({ event: 'admin.destroy', data: {} }));
};
```

做成了你会先看到 `{ event: 'error', data: { message: '禁止访问' } }`。语言不是中文时文案会变。随后连接关闭。标准 WebSocket 下，关闭码是 **1008**。然后再 `new WebSocket(...)` 连一次，应再次被拒绝并断开。

正常事件（例如 `ping`）在未被封禁时应照常进入 Channel。

`abuse.socket()` 必须挂在 `channels()` 前面。挂后面的话，诱饵事件可能已经进了业务，或被当成未知事件丢掉，计数对不上。

通配和正则不要写得太宽。例如匹配所有事件的正则，会把正常聊天也算成探测。诱饵事件名应是你的前端永远不会发的名字。

## 被封之后回什么

IP 已封禁，或 `socket-events` 刚满额时：先回推 `{ event: 'error', data: { message } }`，再断开。封禁会把连接掐掉。限速超限后连接保持打开，这两套不要混着用错预期。

默认 `message` 是「禁止访问」。要换文案，在 `.socket()` 上写 `errorMessage`。这句话既出现在 error 帧里，也会作为关闭原因。过长时会被截断。

`bypass` 返回 `true` 则跳过检查，适合本机或监控探针：

```typescript
mount: [
  abuse.socket({ // [!code focus:6]
    bypass: (ctx) => {
      return ctx.client.request.ip === '127.0.0.1';
    },
    errorMessage: '已限制访问',
  }),
  channels('./src/channels'),
],
```

本机验证封禁时，不要开 `bypass`，否则你怎么发诱饵都不会被封。`bypass` 可以返回 Promise。

Socket.IO 传输下同样会先收到 `error` 再被断开，但客户端不一定能拿到关闭码 1008，见 [传输层](/zh/websocket/transport)。

## 在 Channel 里上报业务滥用

蜜罐只能抓住发了诱饵事件。刷屏、撞库这类要靠业务自己判断。若构造 `Abuse` 时已经配好 `ip-abuse` 策略，Channel 的处理函数里可以调用同一套 API。

`ip-abuse` 满额后封 IP。策略字段与 HTTP 侧相同，细节见 [滥用防护（Web）](/zh/web/security/abuse)。下面只示范在 WebSocket 处理函数里怎么上报。

先在创建 `Abuse` 的地方加上策略，和 `socket-events` 写在同一个 `strategies` 数组里：

```typescript
{
  strategy: 'ip-abuse',
  reason: 'chat-spam',
  limit: 20,
  window: '1 hour',
  blockFor: '1 day',
},
```

再在 Channel 里上报。`ctx.client.request.ip` 握手时就有：

```typescript
// src/channels/chat.channel.ts
import { Channel, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';
import { abuse } from '@/middleware/abuse.md';

export const channel = new Channel();

channel.on('chat.send', {
  mount: [payload({ text: rule.string() })],
  action: async (ctx) => {
    if (ctx.payload.text.includes('http://spam.example')) {
      await abuse.ipAbuse(ctx.client.request.ip, 'chat-spam'); // [!code highlight]
    }
    await ctx.send('chat.ack');
  },
});
```

`reason` 必须和策略里声明的 `reason` 一致，否则会抛「未知的 IP 滥用原因」。上报次数在窗口内达到 `limit` 后，这个 IP 再发任何事件都会走封禁逻辑：回 `error` 并断开。

需要立刻手工封某个 IP 时，在 Console 指令或排障脚本里直接调同一份 `abuse`。例如新建 `src/commanders/abuse-block.cmd.ts`：

```typescript
// src/commanders/abuse-block.cmd.ts
import { Commander, options } from '@aomex/console';
import { rule } from '@aomex/common';
import { abuse } from '@/middleware/abuse.md';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('abuse:block', {
  docs: { summary: '手工封禁或解封 IP' },
  mount: [
    options({
      ip: rule.string(),
      undo: rule.boolean().default(false),
    }),
  ],
  action: async (ctx) => { // [!code focus:10]
    if (ctx.options.undo) {
      await abuse.unblockIP(ctx.options.ip);
      logger.info(`unblocked ${ctx.options.ip}`);
      return;
    }
    await abuse.blockIP(ctx.options.ip, '1 day');
    const blocked = await abuse.isIPBlocked(ctx.options.ip);
    logger.info(`blocked=${blocked} ip=${ctx.options.ip}`);
  },
});
```

在项目根目录执行 `pnpm aomex abuse:block --ip 203.0.113.10`。成功时日志里 `blocked=true`。再连 WebSocket 应先收到 `error` 再断开。解封：`pnpm aomex abuse:block --ip 203.0.113.10 --undo`。这些 API 与 HTTP 侧是同一份。`reason` 对不上策略时会抛「未知的 IP 滥用原因」；手工 `blockIP` 不走 `socket-events` 的计数。

## 多副本

封禁计数必须让各 Web 进程看见同一份数据，所以 `store` 要用共享 Redis 的 `Caching`。只在单机 memory 上计数时，换一台机器就像没封过。

发得太勤、但事件名是正常的，继续用 [请求限速](/zh/websocket/rate-limit)。两边可以同时挂，都放在 `channels()` 前面。
