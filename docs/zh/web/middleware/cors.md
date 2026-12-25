---
outline: deep
---

# 跨域 CORS

让浏览器里的前端页面能合法请求你的 API：开发时前后端分端口要过预检；生产时要收紧「允许哪几个 origin」，需要 Cookie 时还要配上 credentials。

```bash
pnpm add @aomex/cors
```

## 挂在 routers 之前

`cors()` 在中间件阶段写 Access-Control-* 响应头，让浏览器允许跨源读响应体。必须挂在 `routers` **之前**，全站响应（含 4xx/5xx）才会带头，否则预检过了、业务报错时前端却读不到错误体。

```typescript
import { cors } from '@aomex/cors';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  // [!code focus:4]
  mount: [
    cors(), // [!code highlight]
    routers('./src/routers'),
  ],
});
```

::: warning
CORS 挂在 routers **后面** 时，404 和校验 422 可能缺头，浏览器报「跨域」会把真因盖住。
:::

本地前后端不同端口、**又不带 Cookie** 时，无参 `cors()` 会反射请求头里的 Origin，一般够用。一旦要跨域带 Cookie（[Session](/zh/web/auth/auth-session-strategy)），就必须把线上域名写进 `origin`（本机可用 `allowLocalhost` 加成），见下一节。

cors() 返回普通 WebMiddleware，不往 ctx 上挂新字段；业务 action 里照常写，跨域由响应头解决。浏览器里成功时能看到 Access-Control-Allow-Origin；带 Cookie 的场景还要 Access-Control-Allow-Credentials: true，且 **不能** 用 origin: '*'。`Origin: null` 一律不授予 CORS（沙箱可伪造该值）。

## Cookie 登录：必须显式允许来源

`credentials: true`（或函数返回 `true`）时：

- **必须**显式配置允许来源：线上域名写在 `origin`（具体域名、白名单 / 通配、或返回具体来源的函数）；本机开发再加 `allowLocalhost: true`，不必把 localhost 塞进业务白名单。两者都没有会抛错
- **禁止**依赖无参 cors() 的默认反射——漏配会在创建或请求阶段直接抛错
- **禁止** `origin: '*'`（浏览器也不认这种组合）

前端还要带 `Authorization`、`x-csrf-token` 时，用 `allowHeaders` 放行；要让前端脚本读到 `X-Request-Id` 等自定义头，用 `exposeHeaders`。

```typescript
cors({
  origin: 'https://app.example.com', // [!code highlight]
  credentials: true,
  allowHeaders: ['Content-Type', 'Authorization', 'x-csrf-token'],
  exposeHeaders: ['X-Request-Id'],
});
```

::: warning
开了 credentials 却既不写 `origin` 也不开 `allowLocalhost`，或把 origin 写成 `*`，应用起不来或一请求就抛错——这是有意拦住「反射任意 Origin + Cookie」的危险默认。
:::

Session 还要挂 [CSRF](/zh/web/security/csrf)，并让前端 `fetch` 使用 `credentials: 'include'`。完整链路见 [Session 策略](/zh/web/auth/auth-session-strategy)。

## 多套前端白名单

App 与管理端分域名时，`origin` 可以直接给数组；命中才回写请求里的 Origin，未命中等于不启用 CORS。字符串与数组共用同一套匹配：无 `*` 时按完整 Origin **精确**匹配（会做 URL 规范化，再比 `url.origin`）。

```typescript
const allowlist = ['https://app.example.com', 'https://admin.example.com'];

cors({
  origin: allowlist, // [!code highlight]
  credentials: true,
  allowHeaders: ['Content-Type', 'x-csrf-token'],
});
```

也可用函数按请求返回具体 origin（命中白名单才回写；未命中返回 `undefined` 表示不启用 CORS）：

```typescript
cors({
  origin: (ctx) => {
    const origin = ctx.request.headers['origin'];
    if (typeof origin === 'string' && allowlist.includes(origin)) {
      return origin;
    }
    return undefined;
  },
  credentials: true,
});
```

## 子域通配符

多环境前端共用父域时，不必把每个子域写进白名单。`origin` 字符串或数组里可用 `*`，且 `*` 必须**独占一个标签**（两侧是边界），匹配除 `.` 以外的连续字符——例如 `*.example.com` 能放行 `https://app.example.com`，但**不会**命中 apex `https://example.com`，也**不会**命中多级 `https://a.b.example.com`（要多级就写 `*.*.example.com`）。

- 模式**不含** `://`：只比 hostname（任意协议 / 端口，只要主机对上）
- 模式**含** `://`：比完整 Origin（协议、端口都要对上）
- `*example.com` 这类粘连写法永不命中；字面量 `*` 仍是写死 `Access-Control-Allow-Origin: *`，开凭证时禁用

```typescript
// [!code focus:4]
cors({
  origin: ['https://app.example.com', '*.example.com'], // [!code highlight]
  credentials: true,
});
```

只写通配字符串也可以（命中后同样回写请求 Origin）：

```typescript
cors({
  origin: '*.example.com', // [!code highlight]
  credentials: true,
});
```

## 本机开发 allowLocalhost

线上域名仍写在 `origin`；不想把 `http://localhost:5173` 塞进业务白名单时，再开 **`allowLocalhost`**（默认 `false`）。开启后，hostname 为 `localhost`、`*.localhost`、`127.0.0.1`、`::1`（仅 `http:` / `https:`，任意端口）的 Origin 会回写。它是本机加成，**不是**线上 `origin` 的替代——生产域名漏配、只靠本机开关，跨域 Cookie 在真环境会挂。

生产务必关掉本机开关——用环境变量区分（`process.env` 请用下标访问）：

```typescript
// [!code focus:5]
cors({
  origin: ['https://app.example.com', '*.example.com'],
  allowLocalhost: process.env['NODE_ENV'] !== 'production', // [!code highlight]
  credentials: true,
});
```

`origin: ''`（或函数返回空串）是显式禁用，不会再叠加 allowLocalhost。

## 预检缓存与允许的方法

**`maxAge`** 对应 `Access-Control-Max-Age`：浏览器可把预检结果缓存多久，单位**秒**，默认 `3600`。本地改 CORS 配置后若 OPTIONS 仍像「旧的」，可设 `-1` 关掉预检缓存，让每次跨域写请求都重新 OPTIONS：

```typescript
cors({
  origin: 'http://localhost:5173',
  credentials: true,
  maxAge: -1, // [!code highlight]
});
```

生产把预检缓存拉长一点，少打 OPTIONS：

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: true,
  maxAge: 86_400, // [!code highlight]
});
```

只开放读 + 提交时，用 **`allowMethods`** 收紧（默认含 GET/HEAD/QUERY/PUT/POST/DELETE/PATCH）。传数组或逗号串均可：

```typescript
cors({
  origin: allowlist,
  credentials: true,
  allowMethods: ['GET', 'POST', 'OPTIONS'], // [!code highlight]
  allowHeaders: ['Content-Type', 'x-csrf-token'],
});
```

## 隔离上下文与 Private Network Access

需要 SharedArrayBuffer 一类「跨源隔离」页面时，打开 **`secureContext`**（会加 `Cross-Origin-Opener-Policy` / `Cross-Origin-Embedder-Policy`）。公网页面要访问用户内网设备上的 API（Chrome Private Network Access）时，再开 **`privateNetworkAccess`**。普通业务 API **不必**开这两项。

```typescript
cors({
  // [!code focus:5]
  origin: 'https://app.example.com',
  credentials: true,
  secureContext: true,
  privateNetworkAccess: true,
});
```

| 环境                | 建议                                                                                                   |
| ------------------- | ------------------------------------------------------------------------------------------------------ |
| 本地（不带 Cookie） | 无参 `cors()`                                                                                          |
| 本地（Session）     | `origin` 写线上域名 + `allowLocalhost: true`（或临时写死 localhost origin）；调 CORS 时可 `maxAge: -1` |
| 生产                | `origin` 明示域名 / 通配 / 白名单；`allowLocalhost` 关掉；开凭证时绝不用默认反射                       |

只改 Web API、忘了文档站 / Swagger / 管理端的 origin 时，预检会在这些域名上失败。

## 下一步

- Cookie 登录整条链：[Session 策略](/zh/web/auth/auth-session-strategy)
- 写请求防伪造：[CSRF](/zh/web/security/csrf)
- 挂载顺序与洋葱模型：[中间件](/zh/core/middleware)
- 安全响应头（常与 CORS 同排）：[Helmet](/zh/web/security/helmet)
- 全站观测：[HTTP 访问日志](/zh/web/middleware/access-log)
