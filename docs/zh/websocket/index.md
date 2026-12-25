---
outline: deep
---

# WebSocket 应用入口

普通 HTTP 是一问一答：浏览器发请求，等响应，这一轮就结束。聊天、订单状态、协作光标这类场景里，连接要一直挂着，服务端随时可以把新消息推给还在线的人。

[WebSocket](https://developer.mozilla.org/zh-CN/docs/Web/API/WebSocket) 就是干这个的。浏览器和服务器先握手，之后双方都能主动发消息。aomex 里用 `WebsocketApp` 管这条实时通道。它和 [Web 应用](/zh/web/) 同级：你单独建一份实例，再挂到**同一个** HTTP 端口上。客户端按事件名进业务。写库成功后，普通 HTTP 路由也可以调同一份实例，把消息推给还连着的人。

跟着这一页做完，本机可以连上 `ws://localhost:3000/ws`，发出 `ping`，并在浏览器控制台看到 `pong`。

推送是尽力送达。`await ws.room(...).send(...)` 结束，只表示框架已经往外写（或多机时丢给 Redis）。对方不一定收到，也没有自动重发、离线信箱。重要数据照样落库。客户端重连后用 HTTP 把漏掉的状态补回来。

第一次接实时通道时，先确认这几件事：

- 本机已装 Node.js，要求见 [快速安装](/zh/starting/installation)。
- 已经有一个能跑起来的 aomex Web 项目。还没有的话，先走 [Web 应用入口](/zh/web/)。
- 项目里已有 `src/services/logger.service.ts`，导出一份 `logger`。没有的话按 [日志](/zh/core/logger) 先建好。Web 和 WebSocket 传**同一个**实例。

后面的命令都在项目根目录执行。

## 装上实时相关的包

入门先用浏览器自带的 WebSocket 协议：

```bash
pnpm add @aomex/websocket @aomex/websocket-ws-transport
```

- `@aomex/websocket`：`WebsocketApp`、Channel、房间推送都从这里来。
- `@aomex/websocket-ws-transport`：用标准 WebSocket 做传输，对应库是 [ws](https://github.com/websockets/ws)。你平时只配 `new WsTransport()`。

前端已经在用 [Socket.IO](https://socket.io/docs/v4/) 时，传输层换成另一套包，见 [传输层](/zh/websocket/transport)。这一页先把标准协议跑通。

## 单独建一份 WebsocketApp 并导出

`WebsocketApp` 放在独立文件 `src/ws.ts` 里，并 `export` 出去。HTTP 入口负责挂到端口上。路由、Console 指令都去 `import` 这一份。不要在每个文件里 `new` 一次，否则推送会对不上已经连上的人。

还没有 `src/ws.ts` 时，新建这个文件，把下面整段贴进去：

```typescript
// src/ws.ts
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({ // [!code focus:7]
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  path: '/ws',
  transport: new WsTransport(),
  mount: [channels('./src/channels')],
});
```

`logger`、`language`、`transport` 都是必填，漏了编译器会拦。`mount` 就是把中间件或 Channel 挂到应用上。这里的 `channels('./src/channels')` 会去 `src/channels` 目录把每个 Channel 文件挂上。Channel 是按事件名处理消息的代码，写法见下一节。

不要在 `src/ws.ts` 模块顶层写 `ws.attach(...)`。Console 指令也会 import 这份 `ws`。一 import 就 attach，Console 进程也会去抢 HTTP 升级，推送会对不上。attach 只写在 HTTP 入口里。

## 写一个能回 pong 的 Channel

光有应用还不够。客户端发来的事件，得有人处理。没有对应 Channel 时，默认会把未知事件悄悄丢掉，控制台什么也看不到。

新建目录 `src/channels`（如果还没有），再新建 `src/channels/ping.channel.ts`：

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

文件名建议用 `*.channel.ts`，并 `export const channel`。`channels('./src/channels')` 会扫这个目录，只收集 `Channel` 实例。更完整的进房、聊天写法见 [事件路由](/zh/websocket/channel)。

## 挂到 HTTP 端口上

WebSocket 不能自己再开一个端口听。它要借 Web 那个 HTTP Server 做协议升级：浏览器先走普通 HTTP，再换成 WebSocket。所以进程入口不要再用 `app.listen(3000)` 一把梭，改成：

1. 用 `app.http({})` 拿到还没开始听端口的 Server
2. 调用 `ws.attach(app, server)`，把升级挂上去
3. 再 `server.listen(3000)`

打开 `src/web.ts`（或你项目里真正启动 HTTP 的那个文件），按下面改。原来的 `mount`、中间件可以保留。删掉的行标了减号，新加上的行标了加号：

```typescript
// src/web.ts —— 真正启动 HTTP 的入口
import { routers, WebApp } from '@aomex/web';
import { ws } from '@/ws'; // [!code ++]
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});

app.on('exit', (code) => {
  process.exit(code);
});

if (import.meta.main) {
  app.listen(3000, () => { // [!code --]
    console.log('HTTP 服务已启动'); // [!code --]
  }); // [!code --]
  const server = app.http({}); // [!code ++]
  ws.attach(app, server); // [!code ++]
  server.listen(3000, () => { // [!code ++]
    console.log('HTTP + WebSocket 已启动'); // [!code ++]
  }); // [!code ++]
}
```

`attach` 必须在 `listen` **之前**。同一份 `ws` 只能 attach 一次，再调会抛错，文案类似「WebsocketApp 已 attach，勿重复挂载」。

`app.http({})` 只创建 Server，还不占端口。`listen` 才真正对外。Web 入口里 `listen` / `http` 的更多选项见 [Web 应用入口](/zh/web/)。

`import.meta.main` 用来避免别的文件 import `src/web.ts` 时副作用起服、抢端口。直接跑这个入口文件时，条件为真，服务照常起来。

进程收到关停信号时，框架会一边关 HTTP，一边把 WebSocket 连接断开收尾，最后触发 `exit`。你不用自己再写一套清理。

## 启动，并在浏览器里连上

在项目根目录启动：

```bash
node --import tsx/esm --watch src/web.ts
```

脚手架已经配好 `pnpm start` 时，用项目自己的启动命令也可以。终端里应看到类似「HTTP + WebSocket 已启动」。

打开任意一页（例如 `http://localhost:3000`），按 F12 打开开发者工具，切到 Console，贴上下面这段并回车：

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onopen = () => {
  console.log('已连上');
  socket.send(JSON.stringify({ event: 'ping', data: {} }));
};
socket.onmessage = (ev) => {
  console.log('收到', ev.data);
};
socket.onerror = () => {
  console.log('连接失败，检查路径、端口，以及是否已经 attach');
};
```

做成了你会看到两行：先是「已连上」，然后是类似 `收到 {"event":"pong","data":{"at":1730000000000}}`。`at` 是服务端当前时间，数字每次不同。

配错时常见现象：

| 你看到的                     | 多半是                                                                  |
| ---------------------------- | ----------------------------------------------------------------------- |
| 控制台报 WebSocket 连接失败  | 没启动、端口不对、`path` 改了但地址没改，或忘了 `attach`                |
| 已连上，发了 `ping` 却没有回 | Channel 没挂上、事件名不是 `ping`，或帧不是 `{ event, data }` 这种 JSON |
| 浏览器提示握手被拒绝         | `verify` 返回了 `false` 或状态码，见后面「握手时先拦一把」              |

标准 WebSocket 约定：每一帧是 JSON，里面必须有字符串 `event`，`data` 是这一次的载荷。事件名要和 `channel.on('ping', ...)` 一字不差。

## 客户端连哪、帧长什么样

`path` 决定浏览器连哪里，默认 `/ws`。改了之后，连接地址要一起改：

```typescript
path: '/realtime',
```

这时浏览器应写成 `new WebSocket('ws://localhost:3000/realtime')`。漏改路径时，握手会对不上，连接起不来。

以后换成 Socket.IO 传输时，浏览器不能再用原生 `WebSocket`，要改用 Socket.IO 客户端，见 [传输层](/zh/websocket/transport)。

## 必填项：日志、语言、传输

这三项漏写，TypeScript 会直接报错。

**`logger`**：和 Web / Console 传同一份 `Logger`。传输初始化失败、往房间推消息时出错，都会打到这里。HTTP 和 Console 是两个进程时，各自构造应用时传入本进程的 logger。

**`language`**：管这条连接上的框架文案，包括握手失败、非法帧的关闭原因，以及校验失败或限流时回推的话。后台、内网、只有一种语言时，用 `fixed` 最省事：

```typescript
language: { mode: 'fixed', language: 'zh-CN' },
```

公开给多种客户端、要按握手请求头选语言时，改成 `dynamic`，并给一个对不上时的 `fallback`：

```typescript
language: {
  mode: 'dynamic', // [!code highlight]
  header: 'accept-language',
  fallback: 'zh-CN',
},
```

`header` 默认就是 `accept-language`（按 `q` 排序）。App 自定义头可以写成 `x-language`。语言码写 `zh-CN`、`en-US` 这种带连字符的形式。

你在 **HTTP 路由**里调 `ws.room().send()` 时，跟的是那一次 HTTP 请求的语言，不是某条长连接当初握手时的语言。

**`transport`**：负责握手升级和收发每一帧。入门用 `new WsTransport()` 即可。换成 Socket.IO 时只换这一行，Channel 业务不用动。

## 传输和房间各管各的

两件事分开配：

- `transport` 必填。管客户端用什么协议连上来、帧怎么编。
- `hub` 可不填。管谁在哪个房间、广播怎么扇出去。

不传 `hub` 时，默认是内存实现。房间和广播只在**当前这个 Node 进程**里有效，单机开发完全够用。上了多副本，或者 Console 进程也要推给 Web 上还连着的人，再换成 Redis Hub，见 [多机 Hub](/zh/websocket/hub)。

换传输不必换 Hub。上多机只换 Hub。用了 Socket.IO 时，也不要再挂 Socket.IO 自带的 Redis adapter，房间只认 aomex 的 Hub。

## 握手时先拦一把

连接刚要升级时，可以用 `verify` 做粗门槛。入参是普通的 Web 请求对象，能读 Cookie、请求头、IP。

- 返回 `true`：放行
- 返回 `false`：拒绝，HTTP 403
- 返回状态码（如 `401`）：按该状态码拒绝

细到某一个事件要不要权限，放到 Channel 的 mount 里更合适。`verify` 只拦能不能连上来。

把这段加进 `src/ws.ts` 的 `new WebsocketApp({ ... })` 里：

```typescript
export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  transport: new WsTransport(),
  verify: (request) => { // [!code focus:3]
    return request.cookies['sid'] ? true : 401;
  },
  mount: [channels('./src/channels')],
});
```

没有 `sid` Cookie 时，浏览器控制台会看到连接失败。本地调试若还没做登录，先不要挂 `verify`，否则你会以为是 attach 没写对。

`verify` 也可以返回 Promise，方便你先查会话再决定放不放行：

```typescript
verify: async (request) => {
  const sid = request.cookies['sid'];
  if (!sid) {
    return 401;
  }
  return true;
},
```

## 全局 mount：先中间件，最后挂 Channel

`mount` 和 `WebApp.mount` 一样，是一条按顺序执行的队列。通常最后挂 `channels('./src/channels')`，前面可以挂访问日志、限速、滥用检查。这里只能挂给 WebSocket 用的中间件，不要把 HTTP 专用中间件塞进来。

```typescript
mount: [
  // 访问日志、限速、滥用防护
  channels('./src/channels'),
],
```

对应页面：

- [访问日志](/zh/websocket/access-log)
- [请求限速](/zh/websocket/rate-limit)
- [滥用防护](/zh/websocket/abuse)

## 联调时打开未知事件提示

客户端发来一个你没注册的事件名时，默认 `unknownEvent: 'ignore'`，静默丢掉，控制台什么也没有。联调阶段可以改成 `'error'`。框架会回推一条 `event: 'error'` 的帧，你立刻能发现拼错了事件名。上线后多数项目继续用 `ignore`。

在 `src/ws.ts` 里加上：

```typescript
unknownEvent: 'error',
```

这时若发送 `{ "event": "pingg", "data": {} }`，控制台会收到类似 `{"event":"error","data":{"message":"未知事件：pingg"}}`。

## 单帧大小

`maxPayload` 是单帧最大字节数，默认 `1048576`（1MiB）。超过上限时，连接会被断开。上传很大的 JSON、截图的 base64 时再调大。多数聊天文本保持默认即可。想收紧一点可以写成：

```typescript
maxPayload: 256 * 1024,
```

写成 `0`、负数或不是有效数字时，会退回默认的 1MiB，看起来像改了没生效。

## 看在线人数和处理耗时

想在人数变化、入站处理结束时立刻知道，挂 `onMetric`。有变化才回调。回调里抛错只会记一条警告日志，不影响收发。

```typescript
export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  transport: new WsTransport(),
  mount: [channels('./src/channels')],
  onMetric: (e) => { // [!code focus:8]
    if (e.type === 'online') {
      console.log('当前在线', e.online);
    }
    if (e.type === 'inbound') {
      console.log('入站处理', e.ok, e.durationMs);
    }
  },
});
```

`onMetric` 还能收到这些本机事件。数字都是当前进程的，不是全集群汇总：

| `e.type`                    | 什么时候出现           | 你能用来做什么                                            |
| --------------------------- | ---------------------- | --------------------------------------------------------- |
| `online`                    | 有人连上或断开         | 看本机在线数 `e.online`                                   |
| `inbound`                   | 一条入站消息处理完     | `e.ok` 为 false 表示处理函数抛了错；`e.durationMs` 是耗时 |
| `fanout`                    | 一次房间或全员推送结束 | `e.targets` 实际推了几条连接，`e.failed` 有几条没写出去   |
| `publish`                   | 仅 Redis Hub           | 往 Redis 发布成功或失败                                   |
| `subscribe` / `unsubscribe` | 仅 Redis Hub           | 本机开始或停止收某个房间的跨机消息                        |

也可以自己定时拉一份本机快照。这同样是单机数据：

```typescript
setInterval(async () => {
  const s = await ws.stats();
  console.log(s.online, s.rooms, s.subscribedRooms);
}, 10_000);
```

`online` 是本机当前连接数，`rooms` 是本机非空房间数。`subscribedRooms` 在默认内存 Hub 上一直是 `0`。换成 Redis Hub 后，才是本机实际订了多少个房间频道。

## 在 HTTP 路由里推消息

这是最常见的用法：接口先写库，再推给还在线的人，HTTP 照常返回。

连接刚建立时，框架只会自动加入一个名叫 `client.id` 的房间，方便只推给这一条连接。业务房间（大厅、订单号）要在 Channel 里自己 `join`，否则 `ws.room('lobby').send(...)` 没有人收得到。进房写法见 [事件路由](/zh/websocket/channel)。

打开或新建一条 HTTP 路由，例如 `src/routers/order.router.ts`：

```typescript
// src/routers/order.router.ts
import { Router } from '@aomex/web';
import { ws } from '@/ws';

export const router = new Router();

router.post('/orders', {
  action: async (ctx) => {
    const order = { id: '1001', status: 'paid' };
    await ws.room(`order:${order.id}`).send('order.updated', order); // [!code highlight]
    ctx.send(order);
  },
});
```

上面为了让你先跑通推送，订单数据写成了固定对象。你自己的项目里，这里应换成真正的写库结果。

几种推法：

```typescript
await ws.all.send('system.notice', { text: '维护 5 分钟' });

await ws.room(clientId).send('dm', { text: 'hi' });

await ws.all.send('notice', { text: '...' }, { except: clientId });
```

- `ws.all.send`：推给当前能覆盖到的所有在线连接
- `ws.room(clientId)`：点对点，因为每人一连上就在自己的 id 房间里
- `except`：可以传带 `id` 的连接对象，也可以直接传 id 字符串

房间名不能是空字符串，也不能含看不见的空字符，否则会立刻抛错。

## Console 里只 import，不要 attach

Console 是另一个进程，跑完指令就退出。它要推消息时，同样 `import { ws } from '@/ws'`，然后 `await ws.room(...).send(...)`。不要在 Console 入口调用 `ws.attach`，也不要为了推送去 import `src/web.ts`。

```typescript
// src/commanders/notify.cmd.ts 里的 action
import { ws } from '@/ws';

await ws.room('lobby').send('system.notice', { text: '后台已处理' });
```

默认的内存 Hub 跨不出进程。Console 和 Web 如果不是同一个 Node 进程，即使两边都 import 了 `ws`，浏览器也收不到。两边都换成同一套 Redis Hub，见 [多机 Hub](/zh/websocket/hub)。本地把 Web 和 Console 当成两个进程来跑时，这是最容易误判成「推送坏了」的原因。

## 和 Web、Console 放一起看

|              | Web                   | WebSocket              | Console        |
| ------------ | --------------------- | ---------------------- | -------------- |
| 怎么匹配     | 方法 + 路径           | 事件名                 | 指令名         |
| 入参怎么校验 | query / body / params | `payload()`            | `options()`    |
| 出口怎么声明 | `response()`          | `emit()`               | —              |
| 进程怎么活着 | listen 一直挂着       | attach 到同一个 Server | `run` 完就退出 |

查库、发信继续放 [服务层](/zh/core/service)。实时进出放 Channel。写库成功后再推一把，放在路由或 Console 指令里调 `ws.room`。

进房、校验入站、换传输，分别看 [事件路由 Channel](/zh/websocket/channel)、[入站 payload](/zh/websocket/payload)、[传输层](/zh/websocket/transport)。
