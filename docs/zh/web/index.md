---
outline: deep
---

# Web 应用入口

把 HTTP 服务跑起来：`new WebApp` 填齐必填项，用 `routers('./src/routers')` 挂上路由。这一页只讲**应用级配置**——每个字段、以及对象里的子属性做什么、什么时候改、配错会怎样。路由里怎么 `send` / `throw` / `redirect`，见 [约束响应](/zh/web/response)。

```bash
pnpm add @aomex/web @aomex/common @aomex/logger
pnpm add tsx -D
```

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  // [!code focus:5]
  logger, // [!code highlight]
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')], // [!code highlight]
});

app.listen(3000, () => {
  console.log('HTTP 服务已启动');
});

declare module '@aomex/web' {
  namespace WebApp {
    type T = WebApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

`new WebApp({ ... })` 里漏掉 **logger、language、proxyIP** 任一必填项，编译器会直接报错。`mount`、`shutdown`、`body`、`envelope` 是可选的——不写就用框架默认或空队列。业务服务见 [服务层](/zh/core/service)。

::: warning
全局 mount 里用 `middleware.web` 往 ctx 挂了字段，却没写上面的 `declare module` 时，运行时有值、类型里没有，业务里容易到处 as。
:::

```bash
node --import tsx/esm --watch src/web.ts
```

浏览器打开 [http://localhost:3000](http://localhost:3000) 即可。建议把启动命令写进 package.json 的 scripts，团队统一用 `pnpm start`。

下面字段都在 `new WebApp({ ... })` 里动。路由只管「这条路径做什么」；这些是「整站怎么跑」。

## logger

`logger` 是 [`Logger`](/zh/core/logger) 实例（`new Logger({ transports })`）。业务代码直接 `import { logger } from '@/services/logger.service'`；`ctx.logger` 与它是**同一引用**，留给第三方中间件和 app 内中间件用。

```typescript
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code highlight]
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
});
```

首次写日志时懒连接；App 关停时会经内部生命周期自动销毁。没接住的异常**默认**也会打到这份 logger（一般不用再听 [app.on('error')](#apponerror) 去补日志）。缓存见 [`Caching`](/zh/core/cache)。

## language

决定 **body() / query() 校验失败、框架内置提示**用哪种语言。管的是框架侧文案，不是前端 Ant Design / Day.js 的 locale，也不是业务词条——业务多语言见 [高级：业务国际化](/zh/advanced/i18n)。

对象里有这些子属性：

| 子属性     | 出现在             | 做什么                                         |
| ---------- | ------------------ | ---------------------------------------------- |
| `mode`     | 必填               | `'fixed'` 整站一种语；`'dynamic'` 按请求头协商 |
| `language` | 仅 `fixed`         | 固定使用的语言码（如 `zh-CN`）                 |
| `header`   | 仅 `dynamic`，可选 | 读哪个请求头；默认 `accept-language`           |
| `fallback` | 仅 `dynamic`，必填 | 头缺失或都不认识时的兜底语言码                 |

语言码写连字符：`zh-CN`、`en-US`（别写 `zh_CN`）。`zh_CN`、`zh-cn` 等别名会归一到规范码。

### mode: 'fixed'

内网后台、单语种 SaaS——不必读请求头。这时必须写 `language`，不要写 `header` / `fallback`。

```typescript
language: {
  mode: 'fixed', // [!code highlight]
  language: 'zh-CN',
},
```

### mode: 'dynamic'

公开多端 API，按请求协商。这时必须写 `fallback`；`header` 可省略（默认 `accept-language`）。

`header` 决定读哪个头、以及怎么解析：

| `header`                    | 怎么解析               | 什么时候用           |
| --------------------------- | ---------------------- | -------------------- |
| `'accept-language'`（默认） | 按 RFC `q` 排序        | 浏览器、标准客户端   |
| `'x-language'` 等自定义头   | 逗号分隔，一般忽略 `q` | App 自己约定的语言头 |

按 Accept-Language：

```typescript
language: {
  mode: 'dynamic', // [!code highlight]
  header: 'accept-language',
  fallback: 'zh-CN', // [!code highlight]
},
```

自定义头：

```typescript
language: {
  mode: 'dynamic',
  header: 'x-language', // [!code highlight]
  fallback: 'zh-CN',
},
```

自测：

```bash
curl -H 'Accept-Language: en-US' http://localhost:3000/users
```

::: warning
别在很晚的中间件里才设语言——前面的 body() / query() 可能已经按默认语报过错了；交给 `WebApp.language` 才能罩住框架文案。Console 侧只能写死字符串，见 [Console 应用入口](/zh/console/#language)。
:::

## proxyIP

填充 `ctx.request.ip`。限流、风控、审计都读这个字段——配错等于看错人。

| 子属性   | 出现在             | 做什么                                                        |
| -------- | ------------------ | ------------------------------------------------------------- |
| `mode`   | 必填               | `'detect'` 探测常见代理头；`'specify'` 按指定头与层数严格取值 |
| `header` | 仅 `specify`，必填 | 读哪个代理 IP 头                                              |
| `hops`   | 仅 `specify`，必填 | 前置反向代理层数（决定从代理头里取哪一段）                    |

### mode: 'detect'

本机 `tsx`、单测；前面有没有反代不确定，先能跑通。框架会探测 `X-Forwarded-For` / `X-Real-IP` / `CF-Connecting-IP` 等常见头——**可被客户端伪造**，只适合本地 / 测试。

```typescript
proxyIP: { mode: 'detect' },
```

::: warning
公网生产别长期用 detect：客户端能伪造常见代理头，限流和审计会认错人。上线应改 `specify` 并只信自家反代写的头。
:::

### mode: 'specify'

公网生产用这个。必须同时写 `header` 和 `hops`。

`header` 常用取值：

| `header`                                               | 典型来源                                                     |
| ------------------------------------------------------ | ------------------------------------------------------------ |
| `x-forwarded-for`                                      | Nginx / Caddy 追加（最常见）                                 |
| `x-real-ip`                                            | 反代覆盖写入（如 `proxy_set_header X-Real-IP $remote_addr`） |
| `cf-connecting-ip`                                     | Cloudflare 透传的真实客户端 IP                               |
| `forwarded` / `true-client-ip` / `fastly-client-ip` 等 | 其它 CDN / 平台约定                                          |

也可以写你们反代自定义的头名。

`hops` 是前置反向代理层数，要和真实拓扑一致：

| `hops` | 含义                                                                                   |
| ------ | -------------------------------------------------------------------------------------- |
| `0`    | 忽略代理头，`request.ip` = `socket.remoteAddress`（直连；若经反代则多半是代理本机 IP） |
| `1`    | 单层 Nginx / Caddy 追加 `X-Forwarded-For`                                              |
| `2`    | CDN + 自家 Nginx 两层都追加                                                            |

从代理头**右侧**截取 n 段，再取其中最左的合法 IP，用来防客户端在左侧伪造。配错 hops 会读到上一跳内网地址或 CDN 节点，登录异地提醒等风控都会歪。

```typescript
proxyIP: {
  mode: 'specify', // [!code highlight]
  header: 'x-forwarded-for', // [!code highlight]
  hops: 1, // [!code highlight]
},
```

按拓扑对照：

| 拓扑                       | 怎么配                                       |
| -------------------------- | -------------------------------------------- |
| Node 直连公网 / 开发机直连 | `detect`，或 `specify` 且 `hops: 0`          |
| 单层 Nginx → Node          | `specify` + `x-forwarded-for`，`hops: 1`     |
| CDN + 自家 Nginx           | `x-forwarded-for`，`hops: 2`（按实际层数改） |
| 流量只经 Cloudflare        | `specify` + `cf-connecting-ip`，`hops: 1`    |

```typescript
proxyIP: {
  mode: 'specify',
  header: 'cf-connecting-ip', // [!code highlight]
  hops: 1,
},
```

## mount

`mount` 是整站中间件队列：每个请求都会按数组顺序走进来（洋葱模型，可在 `await next()` 前后做事）。跨域、全站鉴权、访问日志、以及 `routers('./src/routers')` 扫出来的接口，都挂在这里。

数组里每一项是一个中间件 token：`middleware.web(...)`、`formatError(...)`、`routers(...)` 等。**顺序有意义**——靠前的先进入、后离开；通常把鉴权 / 日志放在前面，`routers(...)` 放在靠后。

只影响某一组 URL 的逻辑，请放到 [Router](/zh/web/router) 或单条路由的 mount，别全塞进 WebApp。

```typescript
import { middleware } from '@aomex/common';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    // [!code focus:9]
    middleware.web(async (ctx, next) => {
      // [!code highlight]
      const start = Date.now();
      await next();
      const cost = Date.now() - start;
      const { method, url } = ctx.request;
      logger.info(`${method} ${url} ${cost}ms`);
    }),
    routers('./src/routers'),
  ],
});
```

全局中间件往 ctx 挂了字段（例如 `ctx.tenant`）后，务必在入口文件写 `declare module '@aomex/web' { namespace WebApp { interface Props ... } }`，业务类型才能看见。路由若挂了 [response()](/zh/web/response)，`ctx.send` / `ctx.throw` 的 body 形状会跟着声明收窄。

不写 `mount` 等于空队列：进程能起来，但没有任何路由，浏览器只会打到框架默认的未匹配行为。

## shutdown

进程收到 `SIGTERM` / `SIGINT`（例如 `docker stop`、Ctrl+C、K8s 滚动发布）时，WebApp 会做**优雅关停**：`onShutdown` 钩子与 `server.close()` 并行 → 超时则强制断开 → 销毁 `combineServices` 已登记袋与 `registerLifecycle` → 触发 **`exit` 事件**。资源释放干净后进程应能自然退出；**尽量不要**靠 [app.on('exit')](#apponexit) 里 `process.exit` 硬退——挂起说明还有逻辑没结束。

| 子属性    | 必填 | 做什么                                                 | 默认           |
| --------- | ---- | ------------------------------------------------------ | -------------- |
| `timeout` | 否   | 等待在途请求结束的上限；到期强制 `closeAllConnections` | `5000`（毫秒） |

`timeout` 只接受**毫秒数字**（如 `10_000`），不要写 `'10s'`。本地开发很少改；生产若有上传、长轮询、慢查询，可按最坏请求耗时调大。

```typescript
const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  shutdown: {
    timeout: 10_000, // [!code highlight]
  },
});
```

关停期间新请求进不来——负载均衡应先摘掉实例再发信号。挂了 WebSocket 时，`WebsocketApp.attach` 会登记关停钩子，与 `server.close` 并行排空连接——你不用自己再绑一套信号。

## body

上传接口或开放大 JSON 的 webhook 前，先看默认够不够；不够就在应用级收紧或放宽。这是**整站**请求体解析上限，和路由上的 [body()](/zh/web/body) 校验是两层事。

| 子属性     | 做什么                                                     |
| ---------- | ---------------------------------------------------------- |
| `payload`  | 非文件请求体（JSON / urlencoded / text）的限制；整包进内存 |
| `formData` | `multipart/form-data` 上传限制                             |

两者都可选；不写就用下表默认。

### payload

适用 Content-Type：`application/json`、`application/*+json`、`application/csp-report`、`application/x-www-form-urlencoded`、`text/*`。

| 子属性    | 做什么                                          | 默认    | 超限         |
| --------- | ----------------------------------------------- | ------- | ------------ |
| `maxSize` | 整包大小上限；数字为字节，或 `'2mb'` 这类字符串 | `'2mb'` | HTTP **413** |

```typescript
body: {
  payload: {
    maxSize: '1mb', // [!code highlight]
  },
},
```

::: tip
开放 webhook 或大 JSON 前先看默认配额：整包先进内存，超限是 **413**，和校验失败的 **400** 不是一回事；只改路由、不改应用级 `body.payload` 往往不够。
:::

### formData

管 multipart 上传。路由上的 body() 若声明了文件字段，会与这里的上限**取更严**的一方。上传细节见 [文件上传](/zh/web/attach)。

| 子属性        | 做什么                                | 默认                      |
| ------------- | ------------------------------------- | ------------------------- |
| `maxFileSize` | 单个文件大小上限（字节数或 `'20mb'`） | `50mb`（`52428800` 字节） |
| `maxFiles`    | 单次请求允许的文件个数上限            | `10`                      |
| `maxFields`   | 文本字段 + 文件字段合计个数上限       | `100`                     |

```typescript
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  body: {
    // [!code focus:8]
    payload: { maxSize: '1mb' },
    formData: {
      maxFileSize: '20mb', // [!code highlight]
      maxFiles: 5,
      maxFields: 50,
    },
  },
  mount: [routers('./src/routers')],
});
```

## envelope

需要**成功和失败共用同一种 JSON 外壳**、外层 HTTP 固定 **200**（真实状态码写在 body 里）时，在 `new WebApp` 上配 `envelope`。路由里仍照常 `send` / `throw`，框架在写出前套壳。

| 子属性        | 必填 | 做什么                                                          |
| ------------- | ---- | --------------------------------------------------------------- |
| `content`     | 是   | 套壳结构声明树：用内置槽位 / `envelope.slot` 拼出最终 JSON 形状 |
| `description` | 否   | 写进 OpenAPI 的说明文案                                         |

`content` 的叶子只能是内置槽或 `envelope.slot`，也可以嵌套普通对象；别直接塞 `rule.string()`——没有运行时取值来源。

| 内置槽                | 运行时含义                                 |
| --------------------- | ------------------------------------------ |
| `envelope.success`    | 原状态码是否 `< 400`                       |
| `envelope.payload`    | 套壳前的响应 body                          |
| `envelope.statusCode` | 套壳前的 HTTP 状态码（写出后外层仍是 200） |

字段名叫 `data`、`result` 还是 `payload` 由你定：把内置槽挂到哪个键上即可。常与 [formatError](/zh/web/errors) 一起用。个别状态要裸响应时用 `response({ skipEnvelope: true })`。完整规则（自定义 slot、自动跳过重定向 / 204 / SSE 等）见 [响应体套壳](/zh/web/envelope)。

```typescript
import { rule } from '@aomex/common';
import { envelope, formatError, routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  envelope: {
    // [!code focus:9]
    content: {
      success: envelope.success,
      statusCode: envelope.statusCode,
      data: envelope.payload,
    },
    description:
      '统一业务外壳：success 表示成败，statusCode 为应用层状态码，data 为载荷',
  },
  mount: [
    formatError({
      content: { code: rule.string(), message: rule.string() },
      handler(err) {
        return {
          code: err.code ?? 'ERROR',
          message: err.message,
        };
      },
    }),
    routers('./src/routers'),
  ],
});
```

配了 `envelope` 后，框架会自动在全局中间件最外层插入套壳逻辑（OpenAPI 生成也会跟着收成 200 外壳）。不需要自己再手写一层 mount。

## listen、http、https

`listen` 真正把 HTTP 服务绑到端口上；不调用它，进程里只有 App 对象，外面访问不到。`app.listen(port)` 等价于 `app.http({}).listen(port)`，走明文 HTTP。

`http(options)` / `https(options)` 创建 Node 的 `http.Server` / `https.Server`（尚未 listen）。`options` 跟 Node 原生一致，框架会注入自己的 `IncomingMessage` / `ServerResponse`，你不用也不该覆盖这两项。

常见会动的项：

| 方法    | 常改选项                     | 做什么                                         |
| ------- | ---------------------------- | ---------------------------------------------- |
| `http`  | `keepAliveTimeout` 等        | 连接保活、超时等（单位毫秒，含义同 Node 文档） |
| `https` | `key`、`cert`（或 `pfx` 等） | TLS 私钥与证书；缺了起不来 HTTPS               |

```typescript
app.http({ keepAliveTimeout: 65_000 }).listen(3000);
```

需要同进程挂 WebSocket、或自己控制 `Server` 选项时，先 `app.http({})` 拿到 server，再 `listen`（见 [WebSocket 应用入口](/zh/websocket/)）。

```typescript
import fs from 'node:fs';
import path from 'node:path';

app
  .https({
    key: fs.readFileSync(path.resolve('ca', 'cert.key')), // [!code highlight]
    cert: fs.readFileSync(path.resolve('ca', 'cert.pem')),
  })
  .listen(443);
```

生产更常见的是 Nginx / Caddy 终结 TLS，反代到 Node HTTP——同时要配准 proxyIP。

多次调用 `http()` / `https()` 会创建多个 Server，共用同一套信号关停；关掉最后一个 Server 时才会销毁已登记的 services / lifecycle。多进程扩容是 `pm2-runtime` / `clusterListen` / replicas **三选一**，见 [多进程与扩容](/zh/advanced/cluster)。

## app.on('error')

action / 中间件里没接住的异常，框架会 `emit('error', err, ctx)`，并**默认**按 `expose` 决定要不要打 `logger.error`（`expose: true` 的公开 4xx 不刷脏日志）。日常观测走你传入的 [logger](/zh/core/logger) 及其出口（控制台、文件、SentryTransport 等）即可——**不必**为了上报再听一遍 `error`。

回调两个参数：

| 参数  | 含义                                                         |
| ----- | ------------------------------------------------------------ |
| `err` | 未接住的 `HttpError`（含 `statusCode`、`expose`、`code` 等） |
| `ctx` | 当前请求上下文（可取 path、headers 等）                      |

什么时候才监听：要做**与日志无关**的旁路（例如按路径打点、熔断计数）。多数入口可以不写；真要听时也别在回调里再手写一套「错误日志」，更别改响应体。

::: warning
**别在这里改响应体**——时机往往已经晚了，容易和已写出的响应打架。全站统一的 JSON 错误形状用 [formatError](/zh/web/errors)；成功失败都要同一层外壳、外层固定 200 时用 [响应体套壳](/zh/web/envelope)。
:::

## app.on('exit')

关停跑完后，框架会 `emit('exit', code)`，但**不会**替你 `process.exit`。事件循环空了（连接、定时器、`onDestroy` / `registerLifecycle` 都收干净）进程会**自己退出**——这才是正常路径。

若你仍然写了监听，也只适合「明确要按退出码强制结束进程」的少数场景；不要在回调里堆业务清理——清理应放在 Service `onDestroy` / `registerLifecycle`。

```typescript
app.on('exit', (code) => {
  // code：干净结束为 0；onShutdown 或服务销毁失败为 1
  process.exit(code);
});
```

用了 [clusterListen](/zh/advanced/cluster#clusterlisten) 时，各 worker 的退出约定见该页。

::: warning
**尽量不要**听 `exit` 再 `process.exit` 强行收尾。Ctrl+C / `SIGTERM` 之后进程挂住，说明还有逻辑或句柄没正常结束（漏关的 DB / Redis、没清的 `setInterval`、服务 `onDestroy` 没跑完等）。应先查生命周期，而不是用 `process.exit` 盖过去。
:::

## 下一步

- [接口路由](/zh/web/router)：按文件拆 URL 与 HTTP 动词；action 里 `send` / `throw` / `redirect`
- [约束响应](/zh/web/response)：声明状态码与 body 形状，收窄类型并写进 OpenAPI
- [query](/zh/web/query) / [params](/zh/web/params) / [body](/zh/web/body)：入参校验三件套
- [服务端推送 SSE](/zh/web/sse)：`ctx.sse` / stream / 断线续传
- [错误格式](/zh/web/errors)：`ctx.throw` 后的 JSON 错误体
- [响应体套壳](/zh/web/envelope)：统一 JSON 外壳、外层 HTTP 200
- [多进程与扩容](/zh/advanced/cluster)：`pm2-runtime` / `clusterListen` / replicas 三选一
