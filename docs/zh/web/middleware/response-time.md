---
outline: deep
---

# 响应时间

排查「这个接口是不是慢了」时，最省事的办法是看**这一次响应自己带了什么**。`@aomex/response-time` 的 `responseTime()` 会在每个 HTTP 响应头里写入服务端处理耗时，头名字是 `X-Response-Time`，值类似 `12.345ms`。浏览器 Network 面板、网关、接口测试都可以直接读这个头。

它没有配置项：要这个头就挂上，不要就不挂。它**不写日志文件**。要把耗时收进日志平台、按路由做告警，用 [HTTP 访问日志](/zh/web/middleware/access-log) 里的 `duration`。头给正在看这一次请求的人，日志给事后聚合。已经有能跑的 [Web 应用](/zh/web/)。中间件挂在 `src/web.ts` 的 `mount` 数组里，越靠前越先接到请求，不熟先看 [中间件](/zh/core/middleware)。

在项目根目录执行：

```bash
pnpm add @aomex/response-time
```

## 挂上就能在 curl 里看到耗时

`responseTime()` 没有选项，调用时不要传对象。把它放在 `routers` 前面，并靠近访问日志：这样成功和失败的响应都能带上头。若还没装访问日志，可以先只挂 `responseTime()` 和 `routers`。

```typescript
// src/web.ts
import { responseTime } from '@aomex/response-time';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    responseTime(), // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

若你已经按 [HTTP 访问日志](/zh/web/middleware/access-log) 挂了 `httpAccessLog()`，把耗时头放在它旁边即可：

```typescript
import { httpAccessLog } from '@aomex/access-log';
import { responseTime } from '@aomex/response-time';

mount: [ // [!code focus:5]
  responseTime(),
  httpAccessLog(),
  routers('./src/routers'),
],
```

在项目根目录执行 `pnpm start`，然后：

```bash
curl -i http://localhost:3000/users
```

成功时响应头里有一行（大小写不敏感，数字每次不同）：

```http
X-Response-Time: 3.421ms
```

浏览器打开同一地址，在 Network 里点这条请求，响应头里也能看到。故意请求会 400 的接口，这个头仍应出现。业务 action 里不用、也不要手写这个头。

`responseTime()` 不往 `ctx` 上加字段。

挂到 `routers` **后面**时，路由已经把响应送出，头补不上，`curl -i` 里看不到 `X-Response-Time`。

## 这个数字量的是哪一段

`X-Response-Time` 量的是：**请求进入这个中间件之后，到框架准备把响应交出去**这一段。它方便对比「改路由前后，同一次调用在 Node 里花了多久」。

它**不是**用户从点击到看见页面的总时间。前面还有 DNS、TLS、网关排队、下载 body。头里是 `5ms`、用户却等了 2 秒时，慢的地方可能根本不在这个 Node 进程里。整条链路用 [链路追踪](/zh/core/async-trace)。

对外 API 若不想让调用方看到服务端耗时，可以在 Nginx / 网关剥掉 `X-Response-Time`。内网或自己的前端一般可以留着。只开头、不落盘时，高峰期排障仍然要靠访问日志或网关日志里的耗时，因为你没法把每一次的响应头都存下来。

| 你看到的 | 给谁用 | 没有它会怎样 |
| --- | --- | --- |
| 响应头 `X-Response-Time` | 浏览器、网关、测试断言 | 只能靠日志或自己掐表 |
| 访问日志里的耗时 | 日志平台、按路由聚合 | 见 [HTTP 访问日志](/zh/web/middleware/access-log) |

生产常与 `httpAccessLog()` 一起开；访问日志仍优先看网关。本地只盯终端日志时，可以只留访问日志；要在 Network 里对耗时再挂本中间件。

没有「阈值」「采样率」这类选项。想按慢请求打额外追踪，用链路追踪或自己的中间件。
