---
outline: deep
---

# 服务端推送 SSE

[SSE](https://developer.mozilla.org/zh-CN/docs/Web/API/Server-sent_events)（Server-Sent Events，服务器推送事件）是一种 HTTP 接口：连接建立之后，**服务器可以持续往浏览器推消息**，浏览器不用反复来问。网页里用 `EventSource` 来听。适合通知、进度条、行情刷新。若双方都要频繁互发、消息种类很杂，再考虑 [WebSocket](/zh/websocket/)。

在 aomex 里，你在路由的 action 里调用 `ctx.sse()` 打开这条流，再用 `send` 或 `stream` 往外推事件。`ctx.sse` 是 Web 上下文自带的方法，不必另装包。服务还没起来时，先看 [Web 应用入口](/zh/web/) 和 [接口路由](/zh/web/router)。浏览器里的 `EventSource` **只能发 GET**。需要跨域时配好 [CORS](/zh/web/middleware/cors)。压缩中间件一般会跳过事件流，见 [响应压缩](/zh/web/middleware/compress)。

SSE 会占住整条响应。打开之后，不要在同一条路由末尾再 `ctx.send` 一份 JSON。打开时必须**还没开始往客户端写响应**，否则会报错。打开后状态码是 **200**，`Content-Type` 是 `text/event-stream`。

## 先推两条固定事件

新建 `src/routers/events.router.ts`：

```typescript
// src/routers/events.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/events', { // [!code focus:8]
  action: async (ctx) => {
    const sse = ctx.sse({ retry: 3_000 });
    sse.send({ event: 'ready', data: { ok: true } });
    sse.send({ event: 'tick', data: { n: 1 } });
    sse.close();
  },
});
```

`ctx.sse()` 与 `ctx.response.sse()` 是同一个方法。`retry: 3_000` 告诉浏览器：断线后隔 3000 毫秒再连。`data` 若是对象，会自动变成 JSON 文本。

启动后：

```bash
curl -N http://localhost:3000/events
```

`-N` 表示不要缓冲，方便立刻看到推送。你应陆续看到类似：

```
retry: 3000

event: ready
data: {"ok":true}

event: tick
data: {"n":1}
```

也可以在浏览器控制台执行 `new EventSource('/events')`（页面需与 API 同域，或已配 CORS）。

连接已经关掉或写不进去时，`send` 会直接忽略，**不保证对方一定收到**。重要数据仍应落库，客户端重连后再用普通 HTTP 补状态。

## 心跳和重连间隔

`ctx.sse({ ... })` 里可以写：

| 选项 | 做什么 | 默认 | 什么时候改 |
| --- | --- | --- | --- |
| `heartbeat` | 每隔多少毫秒发一行注释，避免中间的代理把空闲连接掐掉。单位毫秒 | `15000`（15 秒） | 生产经 Nginx / CDN 时保持开启；本地只想看业务事件、嫌日志吵，可关掉 |
| `retry` | 写在流开头，建议客户端断线后隔多少毫秒重连。单位毫秒 | 不写则不发这一字段 | 通知类长连接常见 `3000` |

关掉心跳：传 `heartbeat: false` 或 `0`。

```typescript
const sse = ctx.sse({
  heartbeat: 10_000,
  retry: 3_000,
});
```

::: warning
长连接经过 Nginx 等反代时，框架会带上关闭代理缓冲的头，但心跳间隔和反代自己的超时仍要对一下，否则连接容易被当成空闲而断开。
:::

## 一条事件里的字段

每次 `send` 可以带这些字段：

| 字段 | 做什么 |
| --- | --- |
| `data` | 载荷。字符串原样发送；对象会先变成 JSON。可以不写 |
| `event` | 事件名。不写时，浏览器走默认的 `message` 事件 |
| `id` | 事件编号。浏览器会记住最后一次 id，重连时带回来，方便你从下一条续推 |
| `retry` | 只改这一条之后的重连间隔（毫秒） |

多种事件同时存在时（例如 `job` / `progress` / `ready`），前端按事件名分别监听。

```typescript
sse.send({ data: { hello: 'world' } });
sse.send({ event: 'ready' });
sse.send({
  id: '42', // [!code highlight]
  event: 'job',
  retry: 5_000,
  data: { step: 1 },
});
```

要做断线续传，就给事件带上稳定的 `id`。否则重连时对不上，只能从头推。

## 跟着数据源推，断开就停

更常见的写法是 `stream`：你提供一个异步函数，框架把 `emit`（用来推一条）和 `signal`（连接断开时会被标记为取消）交给你。函数结束或客户端断开后，会自动关掉这条 SSE。优先用它，少手写一堆定时器和 close。

`sse.lastEventId` 来自浏览器重连时带回的编号；第一次连接、或你从未给事件写过 `id` 时，它是 `undefined`。`sse.onClose` 登记连接关闭时要做的清理；若登记时连接已经关了，回调会马上执行。任务推完也可以主动 `sse.close()`（`stream` 结束时会自动关）。

`sse.signal` 与 `stream` 的第二个参数是同一个取消信号，可传给订阅、队列监听，这样客户端一走，上游读取也会停。

把路由改成持续推送（`watchTicks` 换成你自己的数据源；下面用定时器模拟）：

```typescript
// src/routers/events.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/events', {
  action: async (ctx) => {
    const sse = ctx.sse({ retry: 3_000, heartbeat: 10_000 });
    await sse.stream(async (emit, signal) => { // [!code focus:15]
      let n = Number(sse.lastEventId ?? '0');
      const timer = setInterval(() => {
        n += 1;
        emit({ id: String(n), event: 'tick', data: { n } });
      }, 1000);
      sse.onClose(() => {
        clearInterval(timer);
      });
      await new Promise<void>((resolve) => {
        signal.addEventListener('abort', () => {
          resolve();
        });
      });
    });
  },
});
```

```bash
curl -N http://localhost:3000/events
```

你会大约每秒看到一条 `tick`。Ctrl+C 断开 curl 后，服务器上的定时器应被清掉（进程不应因为这条连接一直忙着推）。带上上次的编号重连：

```bash
curl -N -H 'Last-Event-ID: 5' http://localhost:3000/events
```

下一条应从 `6` 开始（上面的示例用 `lastEventId` 当作起点）。

## 用 response() 收窄事件形状

挂上 `response({ contentType: 'sse', ... })` 有两件事：OpenAPI 知道这是事件流；若再写 `content`，则按「事件名 → data 规则」收窄 `ctx.sse().send`。简写 `'sse'` 和完整的 `'text/event-stream'` 都可以。SSE 只允许 `statusCode: 200`（浏览器的 EventSource 遇到非 200 会断开）。普通 JSON 响应怎么声明，见 [约束响应](/zh/web/response)。

这只约束类型和文档，**不能代替** action 里的 `ctx.sse()`。真正往连接上写事件，仍要你自己 `send` / `stream`。

`content` 必须是**非空对象**。不要传数组，也不要传 `{}`。若暂时不约束每条事件的形状，就省略 `content`。键名 `message` 表示「默认事件」：发送时可以不写 `event`，或显式写 `event: 'message'`。

```typescript
// src/routers/events.router.ts
import { rule } from '@aomex/common';
import { response, Router } from '@aomex/web';

export const router = new Router();

router.get('/events', { // [!code focus:25]
  mount: [
    response({
      statusCode: 200,
      contentType: 'sse',
      content: {
        ready: {
          ok: rule.boolean(),
          message: rule.string().optional(),
        },
        tick: rule.object({ n: rule.number() }),
        message: rule.string(),
      },
      description: 'SSE 事件流',
    }),
    response({ statusCode: 403 }),
  ],
  action: async (ctx) => {
    const sse = ctx.sse({ retry: 3_000 });
    sse.send({ event: 'ready', data: { ok: true } });
    sse.send({ event: 'tick', data: { n: 1 } });
    sse.send({ data: 'plain' });
    sse.close();
  },
});
```

```bash
curl -N -i http://localhost:3000/events
```

应看到 `Content-Type: text/event-stream`，以及 `ready` / `tick` 事件。

挂上事件表之后：`send({ event: 'tick', data: { n: 1, x: 1 } })` 会在类型上报错（多了字段）；`tick` 不能省略 `event`。`message` 那一条可以写成 `send({ data: 'plain' })`。

同一路由还可以再挂 403 等错误声明。这时类型上是「可以开 SSE」加上「可以 throw」，不再提供普通的 `ctx.send` JSON。失败应发生在调用 `ctx.sse()` **之前**（例如先鉴权），否则流已经打开，就不能再改成 JSON 错误体。

OpenAPI 会把事件表写进 `text/event-stream`。全站若开了 [响应体套壳](/zh/web/envelope)，SSE 不会被套成 JSON。
