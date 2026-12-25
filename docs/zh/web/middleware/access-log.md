---
outline: deep
---

# 访问日志

接口上线后，你需要知道：哪个 IP 打了哪个路径、返回了什么状态码、花了多久。这类「每条 HTTP 请求一行」的记录叫访问日志。Nginx 的 [`access_log`](https://nginx.org/en/docs/http/ngx_http_log_module.html) 就是干这个的；前面没有反代、或日志里要带上只有进了 Node 才能拿到的字段（用户 id、租户）时，再用应用里的中间件。

`@aomex/access-log` 的 `httpAccessLog()` 在每条 HTTP 请求结束后打一行。本页只写 HTTP。已经有能跑的 [Web 应用](/zh/web/)，`src/web.ts` 里已有 `logger`，并且至少有一条路由方便对照路径。生产若前面已有 Nginx / 网关，优先用边缘的访问日志。

在项目根目录执行：

```bash
pnpm add @aomex/access-log
```

写文件时还会用到项目里已有的 `@aomex/logger`（脚手架一般已经装好）。若 `import { FileTransport } from '@aomex/logger'` 报找不到包，再执行 `pnpm add @aomex/logger`。

## 挂在路由前面，终端应多出一行

把 `httpAccessLog()` 放在 `routers` **之前**。请求走完整条后续逻辑（包括 404、校验 422）之后，才会打出那一行。挂得太靠后，有的早退请求记不全，耗时也对不齐你想看的「整站」。

```typescript
// src/web.ts
import { httpAccessLog } from '@aomex/access-log';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    httpAccessLog(), // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

什么都不配时，日志打到**当前进程的控制台**，一行里依次是：IP、方法、路径、状态码、耗时、响应体积。在项目根目录 `pnpm start` 后，请求一条真实路由：

```bash
curl -s http://localhost:3000/users
```

跑 `src/web.ts` 的那个终端里，应出现类似：

```text
::ffff:127.0.0.1 GET /users 200 12ms 48b
```

具体数字会变。状态码颜色不同：2xx 偏绿，4xx 偏黄，5xx 偏红。路径在终端里可能是灰色。文件或采集里应以纯文本为准。

再故意请求一个不存在的路径，仍应多出一行，状态码是 404。若终端完全没动静，先看中间件是不是挂在了 `routers` 后面，或是不是把日志关了（见下文 `disabled`）。

挂在 `routers` **后面**时，很多请求已经结束，访问日志中间件轮不到，终端会安静得像没装这个包。

访问日志适合看流量和耗时，**不要**当成下单、改权限的唯一审计。那些操作还要写业务日志或审计表，见 [日志](/zh/core/logger)。

## 改一行里有哪些字段：`format`

`format` 是这一行的模板。默认相当于：

```text
[ip] [method] [url] [statusCode] [duration] [contentLength]
```

方括号里的名字会被换成当前请求的真实值。请用 `HttpAccessLogToken` 来拼，避免手写时把括号或名字写错。

| Token | 写进日志的内容 |
| --- | --- |
| `HttpAccessLogToken.ip` | 客户端 IP |
| `HttpAccessLogToken.method` | HTTP 方法，如 `GET` |
| `HttpAccessLogToken.url` | 路径（含查询字符串） |
| `HttpAccessLogToken.statusCode` | 状态码 |
| `HttpAccessLogToken.duration` | 处理耗时 |
| `HttpAccessLogToken.contentLength` | 响应体积 |
| `HttpAccessLogToken.contentType` | 响应的 Content-Type |

生产要对齐采集平台的字段顺序，或想多看一眼 Content-Type 时再改 `format`。不配就用默认那一串，本地足够。

```typescript
// src/web.ts
import { HttpAccessLogToken, httpAccessLog } from '@aomex/access-log';

httpAccessLog({
  format: [
    HttpAccessLogToken.ip,
    HttpAccessLogToken.method,
    HttpAccessLogToken.url,
    HttpAccessLogToken.statusCode,
    HttpAccessLogToken.duration,
    HttpAccessLogToken.contentType, // [!code highlight]
  ].join(' '),
}),
```

再 `curl` 一次，终端那一行末尾应出现 `application/json` 这类类型，而不再是默认的体积。`format` 里写了自定义名字（如下一节的 `[userId]`），却忘了在 `customTokens` 里提供同名函数时，方括号会原样留在日志里。

## 打到文件：`transports`

`transports` 决定这一行送到哪里。每一项是 `@aomex/logger` 的出口实例，不是 `new Logger` 时那种 `{ transport, level }` 写法。

- 默认：一个控制台出口。本地开发什么都不配就会在启动应用的终端里看到日志。
- 要落盘、要跟业务日志分文件、或要交给采集时再改。
- 传空数组 `[]`：什么都不打，相当于关掉。前面已经有 Nginx、又不想应用再打一遍时，用这个或下面的 `disabled`。

写到单独的访问日志文件：

```typescript
import { HttpAccessLogToken, httpAccessLog } from '@aomex/access-log';
import { FileTransport } from '@aomex/logger';

httpAccessLog({
  format: [
    HttpAccessLogToken.ip,
    HttpAccessLogToken.method,
    HttpAccessLogToken.url,
    HttpAccessLogToken.statusCode,
    HttpAccessLogToken.duration,
  ].join(' '),
  transports: [new FileTransport({ file: './logs/access.log' })], // [!code focus:2]
}),
```

请求几次后，打开项目根下的 `logs/access.log`，应能看到同样格式的行。目录不存在时，文件出口会尝试创建。路径写错或进程没有写权限时，请求本身仍可能成功，但文件是空的，要去看错误日志。

可以同时给多个出口，例如控制台一份、文件一份：

```typescript
import { ConsoleTransport, FileTransport } from '@aomex/logger';

httpAccessLog({
  transports: [ // [!code focus:4]
    new ConsoleTransport(),
    new FileTransport({ file: './logs/access.log' }),
  ],
}),
```

空数组关闭：

```typescript
httpAccessLog({
  transports: [],
}),
```

生产有 Nginx 时，**优先**网关的 `access_log`。只有要自定义字段、或前面没有反代时，再开应用层落盘，并与业务日志分成不同文件，避免检索时搅在一起。文件出口更多写法见 [日志](/zh/core/logger)。

## 整层关掉：`disabled`

`disabled` 为 `true` 时，中间件直接放行，不打任何访问日志。

- 默认：`false`。
- 测试环境、或某次排障要临时静音，又不想从 `mount` 里删掉这一行时用。
- 和 `transports: []` 的效果一样：都不打日志。选一种即可。

```typescript
httpAccessLog({
  disabled: true,
}),
```

再 `curl`，终端不应新增访问日志行。业务接口仍应正常返回。若你只是想按环境关闭，用 `process.env` 下标，例如 `disabled: process.env['NODE_ENV'] === 'test'`。

## 拼上业务字段：`customTokens`

默认一行里没有用户 id。日志是在后续中间件和路由跑完之后写的，所以挂在更里面的鉴权若已经把身份写进 `ctx`，这时读得到。

`customTokens` 是「名字 → 函数」。函数拿到完整 `ctx`，必须返回字符串（可以 `async`）。`format` 里用同样的名字加方括号，例如函数名叫 `userId`，模板里写 `[userId]`。

先配好 [身份认证](/zh/web/auth/)，并保证鉴权中间件在访问日志的**内侧**（全局访问日志在前，路由上的 `authenticate` 在后）。公开接口没有登录态时，写成 `-` 这类占位，避免出现 `undefined`。

```typescript
import { HttpAccessLogToken, httpAccessLog } from '@aomex/access-log';

httpAccessLog({
  format: `${HttpAccessLogToken.method} ${HttpAccessLogToken.url} [userId] ${HttpAccessLogToken.statusCode}`,
  customTokens: { // [!code focus:6]
    userId: (ctx) => {
      const data = ctx.auth?.bearer?.data as { id?: number } | undefined;
      return String(data?.id ?? '-');
    },
  },
}),
```

带上合法 Bearer 再请求私有接口，日志里应出现数字 id；不带 token 的公开接口应是 `-`。`ctx.auth.bearer.data` 的形状以你在策略 `onLoaded` 里返回的对象为准，把上面的 `id` 改成你的字段名。

自定义函数里不要返回对象。需要多个业务字段时，就多写几个 token，各返回一段字符串。

常与 [响应时间](/zh/web/middleware/response-time) 一起用：响应头里的 `X-Response-Time` 给浏览器和网关看，日志里的 `duration` 给采集平台做聚合。实时通道的连接 / 消息日志见 [访问日志（WebSocket）](/zh/websocket/access-log)，不要把两套写法写进同一个入口。
