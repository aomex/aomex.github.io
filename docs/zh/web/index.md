---
outline: deep
---

# Web 应用入口

HTTP 服务从 `src/web.ts` 启动：你 `new WebApp({ ... })`，填好整站必填项，再挂上路由。浏览器或其它客户端打到端口时，请求会走进你写的接口。

这一页讲**整站怎么配**。单条接口怎么 `send` / `throw` / `redirect`，见 [约束响应](/zh/web/response)。按文件拆 URL，见 [接口路由](/zh/web/router)。

本机需要已装 Node。还没有项目时，先按 [快速安装](/zh/starting/installation) 用脚手架生成一份，里面会带好 `src/web.ts`、`src/services/logger.service.ts` 和 `src/routers/`。路径别名 `@/` 指向 `src/`；没有别名时，把 `@/` 换成相对路径，例如 `./services/logger.service.js`。查库、缓存怎么放，见 [服务层](/zh/core/service)。本页 demo 只用内存数据。

自己新建项目时，在**项目根目录**执行：

```bash
pnpm add @aomex/web @aomex/common @aomex/logger
pnpm add tsx -D
```

`@aomex/web` 提供 `WebApp` 和路由；`@aomex/logger` 提供日志；开发时用 `tsx` 直接跑 TypeScript。

## 让 /hello 跑起来

先监听 3000 端口，并挂上一条 `/hello`。

还没有 logger 时，新建 `src/services/logger.service.ts`：

```typescript
// src/services/logger.service.ts
import { Logger, ConsoleTransport } from '@aomex/logger';

export const logger = new Logger({
  transports: [{ transport: new ConsoleTransport() }],
});
```

再新建 `src/routers/hello.router.ts`。文件名用 `*.router.ts`，并导出名为 `router` 的实例，后面 `routers('./src/routers')` 才能扫到：

```typescript
// src/routers/hello.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/hello', {
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

然后写入口 `src/web.ts`。`logger`、`language`、`proxyIP` 必须写，漏任一项编译器会报错。`mount` 可选，但对外提供接口时要把路由挂进去。

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({ // [!code focus:6]
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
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

`declare module` 先原样贴上：它让 TypeScript 看见全局中间件往请求上下文（后面简称 ctx）里挂的字段。现在还没挂自定义字段，写上也不会出错；漏写时，后面若往 ctx 挂了字段，运行时有值、类型里却没有。

脚手架项目用 `pnpm start`。若你按本页从零搭，在项目根目录执行：

```bash
node --import tsx/esm --watch src/web.ts
```

终端应出现「HTTP 服务已启动」。浏览器打开 [http://localhost:3000/hello](http://localhost:3000/hello)，应看到：

```json
{ "ok": true }
```

访问不存在的路径（例如 `/no-such`）会得到 **404** 和一段纯文本，因为还没有这条路由。

漏写 `logger` / `language` / `proxyIP` 时，类型检查过不去。忘了 `app.listen(3000)`，进程里只有 App 对象，浏览器访问不到。`mount` 里没写 `routers('./src/routers')`，或路由文件没叫 `*.router.ts`、没 `export const router`，进程能起来，但任何路径都是 404。

下面字段都写在 `new WebApp({ ... })` 里。路由只管「这条路径做什么」；这些是「整站怎么跑」。

## logger

`logger` 是一份日志实例。校验失败、未接住的异常、你自己的 `logger.info(...)`，默认都往这里打。业务代码直接 `import { logger } from '@/services/logger.service'`；`ctx.logger` 和它是同一份，留给只拿得到 ctx 的中间件用。

每次 `new WebApp` 都必须传入。不传则无法通过类型检查。

```typescript
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code highlight]
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});
```

日志往控制台还是文件、等级怎么滤，见 [日志](/zh/core/logger)。缓存见 [缓存](/zh/core/cache)。

传入 `undefined`，或临时 `new` 另一份 logger，入口和业务会各打各的，排错时对不上同一条请求。

## language

`language` 决定 **body() / query() 校验失败、框架自带提示**用哪种语言。它管的是框架文案，不是前端组件库的 locale，也不是你自己的业务词条。业务多语言见 [高级：业务国际化](/zh/advanced/i18n)。Console 只能写死一种语言，见 [Console 应用入口](/zh/console/#language)。

语言码写连字符：`zh-CN`、`en-US`。不要写 `zh_CN`。像 `zh_CN`、`zh-cn` 这类写法会被收成规范码。

| 你要的效果 | `mode` | 还必须写什么 |
| --- | --- | --- |
| 整站固定一种语言 | `'fixed'` | `language`：语言码 |
| 按请求头切换 | `'dynamic'` | `fallback`：对不上时的兜底语言；`header` 可选 |

### 整站固定一种语言：`mode: 'fixed'`

内网后台、只服务一种语言时用这个。必须写 `language`，不要写 `header` / `fallback`。

```typescript
const app = new WebApp({
  logger,
  language: {
    mode: 'fixed', // [!code highlight]
    language: 'zh-CN',
  },
  proxyIP: { mode: 'detect' },
});
```

改成 `language: 'en-US'` 后，同样的校验失败提示会变成英文。

### 按请求头切换：`mode: 'dynamic'`

公开给多种客户端的 API 用这个。必须写 `fallback`。`header` 不写时，默认读 `accept-language`。

| `header` | 怎么理解这个头 | 什么时候用 |
| --- | --- | --- |
| `'accept-language'`（默认） | 浏览器按偏好排序的语言列表 | 浏览器、标准 HTTP 客户端 |
| `'x-language'` 等自定义头 | 逗号分隔的语言码 | App 自己约定的语言头 |

按浏览器语言：

```typescript
const app = new WebApp({
  logger,
  language: {
    mode: 'dynamic', // [!code highlight]
    header: 'accept-language',
    fallback: 'zh-CN', // [!code highlight]
  },
  proxyIP: { mode: 'detect' },
});
```

自定义头：

```typescript
const app = new WebApp({
  logger,
  language: {
    mode: 'dynamic',
    header: 'x-language', // [!code highlight]
    fallback: 'zh-CN',
  },
  proxyIP: { mode: 'detect' },
});
```

自测时先故意发一个会校验失败的请求（路由上要挂 query，见 [查询字符串](/zh/web/query)）。例如：

```bash
curl -H 'Accept-Language: en-US' 'http://localhost:3000/users?page=0'
```

`page` 若声明了 `min(1)`，你会看到英文校验文案；去掉该请求头，则回到 `fallback` 的中文。

::: warning
语言要在 `new WebApp` 上配好。若等到很后面的中间件才改语言，前面的 body() / query() 可能已经按当时的语言报过错了。
:::

`dynamic` 却不写 `fallback`，类型检查过不去。语言码写成对不上规范码的形式时，客户端看到的仍是兜底语言。

## proxyIP

`proxyIP` 决定 `ctx.request.ip` 里填哪个地址。限流、风控、审计都读这个字段，配错等于认错人。

| 你要的效果 | `mode` | 还必须写什么 |
| --- | --- | --- |
| 本机、测试，先能跑 | `'detect'` | 无 |
| 生产，只信自家反代 | `'specify'` | `header`、`hops` |

### 本机先能跑：`mode: 'detect'`

本机用 `tsx` 跑、或单测时用这个。框架会看常见代理头（如 `X-Forwarded-For`、`X-Real-IP`、`CF-Connecting-IP`）；都没有时，用直连地址。

```typescript
proxyIP: { mode: 'detect' },
```

::: warning
公网生产不要长期用 `detect`：客户端可以自己带这些头，限流和审计会认错人。上线改成 `specify`，只信自家反代写的头。
:::

### 生产严格取值：`mode: 'specify'`

必须同时写 `header` 和 `hops`。

`header` 常用取值：

| `header` | 典型来源 |
| --- | --- |
| `x-forwarded-for` | Nginx / Caddy 追加（最常见） |
| `x-real-ip` | 反代覆盖写入（例如 `proxy_set_header X-Real-IP $remote_addr`） |
| `cf-connecting-ip` | Cloudflare 橙云透传的客户端 IP |
| `forwarded` / `true-client-ip` / `fastly-client-ip` 等 | 其它 CDN / 平台约定 |

也可以写你们反代自定义的头名。

`hops` 是「前面有几层反向代理」，要和真实部署一致：

| `hops` | 含义 |
| --- | --- |
| `0` | 不看代理头，`ctx.request.ip` 等于直连地址。Node 前面若还有反代，读到的多半是代理本机 IP |
| `1` | 一层 Nginx / Caddy 追加了 `X-Forwarded-For` |
| `2` | 例如 CDN 和自家 Nginx 两层都追加 |

单层 Nginx 反代到 Node 时：

```typescript
const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: {
    mode: 'specify',
    header: 'x-forwarded-for', // [!code highlight]
    hops: 1, // [!code highlight]
  },
});
```

流量只经 Cloudflare 橙云、且 Node 直接看到 `CF-Connecting-IP` 时：

```typescript
const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: {
    mode: 'specify',
    header: 'cf-connecting-ip', // [!code highlight]
    hops: 1,
  },
});
```

按拓扑对照：

| 你的部署 | 怎么配 |
| --- | --- |
| 本机直连 / 开发机 | `detect`，或 `specify` 且 `hops: 0` |
| 一层 Nginx → Node | `specify` + `x-forwarded-for`，`hops: 1` |
| CDN + 自家 Nginx | `x-forwarded-for`，`hops` 改成实际层数（常见 `2`） |
| 只经 Cloudflare 橙云 | `specify` + `cf-connecting-ip`，`hops: 1` |

自测：在路由 action 里 `ctx.send({ ip: ctx.request.ip })`，本机应看到 `127.0.0.1` 或 `::1` 这类地址。

`hops` 少写一层，可能读到上一跳的内网地址；多写一层，可能读到客户端自己伪造的那段。登录异地提醒、按 IP 限流都会歪。

## mount

`mount` 是整站中间件列表。每个请求都会按数组**从前往后**走进去：靠前的先接到请求；若中间件在 `await next()` 之后还有代码，那段会在后面的逻辑跑完后再执行。

列表里每一项是一个中间件，例如你自己写的 `middleware.web(...)`、[formatError](/zh/web/errors)、以及 `routers('./src/routers')` 扫出来的接口。**顺序有意义**：鉴权、访问日志通常放前面，`routers(...)` 放靠后。

只影响某一组 URL 的逻辑，放到 [Router](/zh/web/router) 或单条路由的 mount，不要全塞进 WebApp。

不写 `mount` 等于空列表：进程能起来，但没有任何路由，浏览器只会得到 404。

下面在现有入口上加一层「打一行耗时日志」。把 `src/web.ts` 改成：

```typescript
// src/web.ts
import { middleware } from '@aomex/common'; // [!code ++]
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    middleware.web(async (ctx, next) => { // [!code ++]
      const start = Date.now(); // [!code ++]
      await next(); // [!code ++]
      const cost = Date.now() - start; // [!code ++]
      const { method, url } = ctx.request; // [!code ++]
      logger.info(`${method} ${url} ${cost}ms`); // [!code ++]
    }), // [!code ++]
    routers('./src/routers'),
  ],
});

app.listen(3000, () => {
  console.log('HTTP 服务已启动');
});
```

再访问 `/hello`，终端应多出类似 `GET /hello 2ms` 的一行。

若某个全局中间件往 ctx 挂了字段（例如 `ctx.tenant`），入口文件里的 `declare module '@aomex/web'` 必须保留，并且 `WebApp.Infer<typeof app>` 要指向**这一份** `app`。路由若挂了 [response()](/zh/web/response)，`ctx.send` / `ctx.throw` 的形状会跟着声明收窄。

把 `routers(...)` 写在鉴权前面，后面的鉴权可能管不到已经匹配上的路由。中间件忘了 `await next()`，请求会停在这一层，浏览器一直转圈或拿不到业务结果。细节见 [中间件](/zh/core/middleware)。

## shutdown

进程收到 `SIGTERM` / `SIGINT`（`docker stop`、Ctrl+C、编排滚动发布）时，WebApp 会先尽量等正在处理的请求做完，再关掉端口。这一段叫优雅关停。

| 子属性 | 必填 | 做什么 | 默认 |
| --- | --- | --- | --- |
| `timeout` | 否 | 等待在途请求结束的上限，单位**毫秒**；到期会强制断开还没结束的连接 | `5000`（5 秒） |

`timeout` 只写数字，例如 `10_000` 表示 10 秒，不要写 `'10s'`。本地开发很少改。生产若有上传、长轮询、慢查询，按最坏一条请求的耗时调大。

```typescript
const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  shutdown: {
    timeout: 10_000, // [!code highlight]
  },
  mount: [routers('./src/routers')],
});
```

关停期间新请求进不来。负载均衡应先把这台实例摘掉，再发停止信号。挂了 WebSocket 时，[WebSocket 应用入口](/zh/websocket/) 里的 `attach` 会一起排空连接，你不用再绑一套信号。多进程扩容是 `pm2-runtime` / `clusterListen` / 编排副本 **三选一**，见 [多进程与扩容](/zh/advanced/cluster)。

`timeout` 太短，慢请求会被掐断。把 `'10s'` 当字符串传入，类型不对。关停后进程若一直不退出，说明还有连接、定时器或服务没关完，先查 [服务层](/zh/core/service) 的释放，不要一上来就 `process.exit`。

## 关停前先排空额外连接：`onShutdown`

`app.onShutdown(钩子)` 登记一段「开始关停时要先做完」的收尾，例如先停止接受新的 WebSocket 握手。它和关闭 HTTP 服务一起进行。返回值是取消登记的函数。

你自己在同一进程里挂了额外长连接、需要在端口关掉前先通知对方时才写。只用普通 HTTP 时可以不写。不要在这里关掉数据库、Redis——那些应在请求都结束后，由服务的释放逻辑处理，见 [服务层](/zh/core/service)。把下面的 `drainMyLongConnections` 换成你自己的排空函数：

```typescript
const stopExtra = app.onShutdown(async () => {
  await drainMyLongConnections();
});
```

在钩子里提前断开数据库，还在处理的 HTTP 请求会突然失败。

## body

上传接口、或开放较大 JSON 的 webhook 之前，先看默认上限够不够。这里限制的是**整站**请求体有多大，和路由上的 [body()](/zh/web/body)「字段长什么样」是两层事：包太大在进字段校验前就会被拒绝。

| 子属性 | 做什么 |
| --- | --- |
| `payload` | JSON、表单键值对、纯文本这类非文件正文。整包读进内存 |
| `formData` | `multipart/form-data` 上传 |

两者都可选；不写就用下面的默认值。

### payload

适用的 Content-Type：`application/json`、`application/*+json`、`application/csp-report`、`application/x-www-form-urlencoded`、`text/*`。

| 子属性 | 做什么 | 默认 | 超限 |
| --- | --- | --- | --- |
| `maxSize` | 整包大小上限。数字表示字节，也可以写 `'2mb'` | `'2mb'` | HTTP **413** |

```typescript
const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  body: {
    payload: {
      maxSize: '1mb', // [!code highlight]
    },
  },
  mount: [routers('./src/routers')],
});
```

字段校验失败是 **422**，包太大是 **413**。只改路由、不改应用级 `body.payload`，超大 JSON 仍可能在解析阶段就被拒，或反过来把默认 2mb 放得太大。

### formData

管 multipart 上传。路由上的 body() 若声明了文件字段，会与这里的上限**取更严**的一方。上传怎么写，见 [文件上传](/zh/web/attach)。

| 子属性 | 做什么 | 默认 |
| --- | --- | --- |
| `maxFileSize` | 单个文件大小上限（字节数或 `'20mb'`） | `50mb`（`52428800` 字节） |
| `maxFiles` | 单次请求允许的文件个数上限 | `10` |
| `maxFields` | 文本字段 + 文件字段合计个数上限 | `100` |

```typescript
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  body: { // [!code focus:8]
    payload: { maxSize: '1mb' },
    formData: {
      maxFileSize: '20mb',
      maxFiles: 5,
      maxFields: 50,
    },
  },
  mount: [routers('./src/routers')],
});
```

头像接口在字段上写了 `maxSize('2mb')`，但应用级 `maxFileSize` 仍是 50mb 时，以更严的 2mb 为准。反过来，字段允许 20mb、应用级只给 10mb，超过 10mb 会 **413**。

## envelope

若团队要求**成功和失败共用同一种 JSON 外壳**，并且外层 HTTP 固定 **200**（真实状态码写在 body 里），在 `new WebApp` 上配 `envelope`。路由里仍照常 `send` / `throw`，框架在把响应交给客户端之前套上外壳。你不用自己再往 `mount` 里塞一层。

| 子属性 | 必填 | 做什么 |
| --- | --- | --- |
| `content` | 是 | 外壳长什么样：用内置槽位或 `envelope.slot` 拼出最终 JSON |
| `description` | 否 | 写进 OpenAPI 的说明文案 |

`content` 的叶子只能是内置槽或 `envelope.slot`，也可以嵌套普通对象。不要直接塞 `rule.string()`——那种写法没有运行时取值来源。

| 内置槽 | 运行时是什么 |
| --- | --- |
| `envelope.success` | 原来的状态码是否小于 400 |
| `envelope.payload` | 套壳前的响应 body |
| `envelope.statusCode` | 套壳前的 HTTP 状态码（写出后外层仍是 200） |

字段名叫 `data`、`result` 还是 `payload` 由你定：把内置槽挂到哪个键上即可。常与 [formatError](/zh/web/errors) 一起用。个别状态要原样写出时，用 `response({ skipEnvelope: true })`。自定义槽、哪些响应不会套壳，见 [响应体套壳](/zh/web/envelope)。

```typescript
import { rule } from '@aomex/common';
import { envelope, formatError, routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  envelope: { // [!code focus:9]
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

配好后访问 `/hello`，HTTP 仍是 200，body 类似：

```json
{ "success": true, "statusCode": 200, "data": { "ok": true } }
```

只配 `envelope`、不配 `formatError` 时，失败响应仍会进外壳，但 `data` 里往往是一段纯文本，而不是你期望的 `{ code, message }`。客户端若仍只看 HTTP 状态码，会把业务失败也当成成功。

## listen、http、https

`listen` 才真正把服务绑到端口上。不调用它，外面访问不到。`app.listen(3000)` 走明文 HTTP，等价于先 `app.http({})` 再 `listen`。

`http(options)` / `https(options)` 创建尚未开始监听的 Node 服务对象。`options` 与 Node 文档一致，例如保活超时。框架会填好自己的请求/响应类型，你不用、也不该改这两项。

| 方法 | 常改什么 | 做什么 |
| --- | --- | --- |
| `http` | `keepAliveTimeout`、`headersTimeout` 等 | 连接保活、等待请求头的超时，单位毫秒，含义同 [Node HTTP](https://nodejs.org/api/http.html) |
| `https` | `key`、`cert`（或 `pfx` 等） | TLS 私钥和证书；缺了起不来 HTTPS |

本机开发用 `app.listen(3000)` 即可。若前面有 Nginx 保活，常把 Node 的保活略大于反代：

```typescript
app.http({ keepAliveTimeout: 65_000 }).listen(3000);
```

需要同进程挂 WebSocket、或自己拿着 Server 再 `listen` 时，先 `app.http({})`，见 [WebSocket 应用入口](/zh/websocket/)。

生产更常见的是 Nginx / Caddy 终结 TLS，再反代到 Node 的 HTTP——这时务必把 [proxyIP](#proxyip) 配成 `specify`。只有 Node 直接对外提供 HTTPS 时，才在入口读证书：

```typescript
import fs from 'node:fs';
import path from 'node:path';

app
  .https({ // [!code focus:4]
    key: fs.readFileSync(path.resolve('ca', 'cert.key')),
    cert: fs.readFileSync(path.resolve('ca', 'cert.pem')),
  })
  .listen(443);
```

证书路径或权限不对时，进程启动就会报错，而不是等到第一个请求。

可以多次调用 `http()` / `https()` 得到多个端口；它们共用同一次信号关停。多进程扩容不要和这里叠着用，见 [多进程与扩容](/zh/advanced/cluster)。

## app.on('error') {#apponerror}

接口或中间件里没接住的错误，框架会发出 `error` 事件。默认情况下，不该把细节给客户端看的错误（常见是未标明可公开的 5xx）会打到你传入的 [logger](/zh/core/logger)。日常看控制台或文件即可，**不必**为了上报再听一遍 `error`。

回调两个参数：

| 参数 | 含义 |
| --- | --- |
| `err` | 这次没接住的错误，带 `statusCode`、`message`、`code` 等 |
| `ctx` | 当前请求，可取路径、请求头等 |

要做**和打日志无关**的旁路时才听，例如按路径计数。多数入口可以不写。真要听时，不要在回调里再手写一套错误日志，更不要改响应体。

```typescript
app.on('error', (err, ctx) => {
  metrics.increment('http_error', {
    path: ctx.request.pathname,
    status: String(err.statusCode),
  });
});
```

把 `metrics.increment` 换成你自己的计数函数。

::: warning
不要在 `app.on('error')` 里改响应体——这时响应往往已经在写了。全站统一的 JSON 错误形状用 [formatError](/zh/web/errors)；成功失败都要同一层外壳、外层固定 200 时用 [响应体套壳](/zh/web/envelope)。
:::

## app.on('exit')

关停做完后，框架会发出 `exit` 事件，参数 `code`：干净结束为 `0`；关停钩子或服务释放失败为 `1`。框架**不会**替你调用 `process.exit`。连接、定时器、服务释放都收干净后，事件循环空了，进程会自己退出。

若你仍然监听，只适合「明确要按退出码结束进程」的少数场景。不要在回调里堆业务清理——清理放在 Service 的释放逻辑里。

```typescript
app.on('exit', (code) => {
  process.exit(code);
});
```

用了 [clusterListen](/zh/advanced/cluster#clusterlisten) 时，各工作进程怎么退出见该页。

::: warning
尽量不要靠听 `exit` 再 `process.exit` 强行收尾。Ctrl+C 或 `SIGTERM` 之后进程挂住，说明还有逻辑或句柄没结束（漏关的数据库 / Redis、没清的 `setInterval` 等）。应先查这些释放步骤。
:::

接口怎么拆文件、怎么登记 GET / POST，接着看 [接口路由](/zh/web/router)。
