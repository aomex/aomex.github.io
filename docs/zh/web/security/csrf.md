---
outline: deep
---

# CSRF 防护

浏览器访问你的站点时，会自动带上这个站点的 Cookie。用户已经登录时，登录 Cookie 也会被带上。这时如果攻击者的页面诱使浏览器对你的 API 发一次 POST，服务端可能以为「这是用户本人在操作」——这就是跨站请求伪造（CSRF）。

`@aomex/csrf` 用双提交 Cookie 来挡这件事：服务端签发一个前端 JavaScript **读得到**的 Cookie（默认名 `csrfToken`）；前端发写请求时，把同一个值再放进请求头（默认名 `x-csrf-token`）。两边一致才放行。攻击者的页面读不到你站点的 Cookie，也就拼不出正确的请求头。

和 [Session](/zh/web/auth/auth-session-strategy) 几乎总是成对出现。只用 `Authorization: Bearer <token>` 这类请求头、不依赖 Cookie 登录态时，通常不必挂 CSRF。HTTP 服务还没跑起来时，先看 [Web 应用入口](/zh/web/)。浏览器前端和 API 不在同一个源时，先配好 [CORS](/zh/web/middleware/cors)：带 Cookie 时必须 `credentials: true` 且写明 `origin`。

## 装包

在项目根目录执行：

```bash
pnpm add @aomex/csrf
```

跨域还要带 Cookie 时，一并安装：

```bash
pnpm add @aomex/cors @aomex/csrf
```

## 挂在 routers 之前

无参 `csrf()` 即可工作：

- `GET` / `HEAD` / `OPTIONS` / `QUERY`：只负责签发或沿用 Cookie，不校验请求头
- `POST` / `PUT` / `PATCH` / `DELETE` 等写方法：要求 Cookie 与请求头一致，否则 **403**

把 CSRF 放进 `src/web.ts` 的 `mount`，并且放在 `routers('./src/routers')` 前面：

```typescript
// src/web.ts
import { cors } from '@aomex/cors';
import { csrf } from '@aomex/csrf';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:5]
    cors({ origin: 'https://app.example.com', credentials: true }),
    csrf(),
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

同站部署（前后端同一个源）可以不挂 CORS，CSRF 仍建议挂着。本地分端口调试时，把 CORS 的 `origin` 换成你的前端地址，例如 `http://localhost:5173`。

启动后，用任意 HTTP 客户端发一次 GET（浏览器地址栏打开也行）：

```bash
curl -i http://localhost:3000/
```

成功时你会看到：

- 响应头里有 `Set-Cookie: csrfToken=...`，并且没有 `HttpOnly`（前端脚本才能读）
- 默认带 `SameSite=Strict`、`Path=/`
- 这一次 GET 本身返回业务状态码（例如 200），不会因为没带 CSRF 头而 403

然后再发一次不带请求头的 POST：

```bash
curl -i -X POST http://localhost:3000/
```

你会看到 **403**。若这次请求本来没有合法 Cookie，响应里仍可能带上新签发的 `Set-Cookie`，方便前端读到后再重试。语言为 `zh-CN` 时，403 正文一般是「CSRF 校验失败」。

必须挂在 `routers` 之前。校验失败走错误处理时，若 CSRF 在后面，刚签发的 `Set-Cookie` 可能到不了浏览器，前端会一直缺 token。

中间件会往 `ctx` 挂 `csrfToken`（当前 token 字符串）。后面的中间件和同一条请求的路由 action 里可以读 `ctx.csrfToken`。CSRF 只读 Header 和 Cookie，不读 body，和路由上的 `body()` 互不干扰。

跨域还要带登录 Cookie 时，CORS 必须 `credentials: true`、显式写出 `origin`，并在 `allowHeaders` 里放行 `x-csrf-token`。漏配的现象见 [CORS](/zh/web/middleware/cors)。

## 前端怎么带

先发任意 GET（或打开页面），让浏览器收下 `csrfToken` Cookie。再用 `document.cookie`（或你的 cookie 工具）读出值。写请求加上头 `x-csrf-token`，值与 Cookie 相同；若还依赖登录 Cookie，加上 `credentials: 'include'`。

下面这段是浏览器端代码，不要贴进 `src/web.ts`：

```typescript
function readCsrfToken() {
  const row = document.cookie.split('; ').find((line) => {
    return line.startsWith('csrfToken=');
  });
  if (!row) {
    return undefined;
  }
  return row.slice('csrfToken='.length);
}

await fetch('/api/orders', {
  method: 'POST',
  credentials: 'include',
  headers: {
    'Content-Type': 'application/json',
    'x-csrf-token': readCsrfToken()!, // [!code highlight]
  },
  body: JSON.stringify({ sku: 'A1' }),
});
```

成功时 POST 返回业务结果（例如 200）。若你改过 Cookie 名或请求头名，前端读取的名字也要一起改。

第一次就对「浏览器里还没有 Cookie」的接口直接 POST：会 403，但响应里往往已经带上新 Cookie。前端读到后再发一次即可。不要在 403 时把 token 打印到页面上给用户看。

## cookie

配置 CSRF Cookie 的名字和属性。双提交要求前端脚本能读到这个 Cookie，所以 `httpOnly` 会被强制设为 `false`，你在类型里也看不到这个字段。

不传时，名字是 `csrfToken`；其余属性跟框架 `setCookie` 的默认走：`path: '/'`，`sameSite` 为 Strict；HTTPS 请求下会带 `Secure`。不传 `maxAge` 时，这是会话 Cookie，关掉浏览器标签后由浏览器决定是否丢掉。

先改名字，对齐已经在用 `XSRF-TOKEN` 的前端：

```typescript
csrf({
  cookie: { name: 'XSRF-TOKEN' },
  headerName: 'x-xsrf-token',
});
```

改完后，GET 的 `Set-Cookie` 名字应变成 `XSRF-TOKEN`。前端读取和请求头也要换成新名字，否则写请求会 403。

Cookie 对象里还能配这些字段（都可以不传）：

| 字段 | 做什么 | 什么时候改 |
| --- | --- | --- |
| `name` | Cookie 名 | 前端约定不是 `csrfToken` 时 |
| `sameSite` | 跨站时带不带这个 Cookie | 跨站前端常改成 `'lax'`；`'none'` 必须同时 `secure: true` |
| `path` | Cookie 对哪些路径生效 | API 只挂在 `/api` 下时可写成 `'/api'` |
| `domain` | Cookie 对哪个域生效 | 子域共享时才写，例如 `'.example.com'` |
| `maxAge` | 存活秒数 | 希望关掉浏览器后仍保留时 |
| `expires` | 到期的 `Date` | 和 `maxAge` 表达同一件事，一般只写一个 |
| `secure` | 是否只在 HTTPS 下发送 | 生产 HTTPS 建议保持默认或显式 `true` |
| `partitioned` | 分区 Cookie（CHIPS） | 跨站嵌入且浏览器支持时才考虑 |
| `priority` | `'low'` / `'medium'` / `'high'` | 极少需要改 |

把 SameSite、路径、有效期对齐业务 Cookie：

```typescript
csrf({
  cookie: {
    name: 'csrfToken',
    sameSite: 'lax', // [!code highlight]
    path: '/',
    maxAge: 86400,
    secure: true,
  },
});
```

`maxAge: 86400` 表示 86400 秒（一天）。改完用 `curl -i` 看 `Set-Cookie` 是否出现 `SameSite=Lax`、`Max-Age=86400`，并且仍然没有 `HttpOnly`。

前端在 `https://app.example.com`、API 在 `https://api.example.com` 时，若仍用默认 `SameSite=Strict`，浏览器跨站请求可能根本不带 CSRF Cookie，写操作会 403。`path` 写成 `/api` 但前端页面在 `/`，脚本可能读不到 Cookie。`sameSite: 'none'` 却没开 `secure`，浏览器会丢掉这个 Cookie。

## headerName

服务端从哪个请求头读取前端提交的 token。默认 `x-csrf-token`。大小写不敏感，写成 `X-CSRF-Token` 也可以。

前端或网关已经约定 `x-xsrf-token` 时，改成同一个名字。CORS 的 `allowHeaders` 也要放行这个头。

```typescript
csrf({
  headerName: 'x-xsrf-token',
});
```

服务端改了头名、前端还在发 `x-csrf-token`，所有写请求都会 403。只改了 CSRF、忘了改 CORS 的 `allowHeaders` 时，浏览器预检失败，看起来像跨域坏了。

## ignoreMethods

列出「只签发 / 沿用 Cookie、不校验请求头」的 HTTP 方法。默认 `GET`、`HEAD`、`OPTIONS`、`QUERY`。大小写不敏感。

绝大多数站点保持默认。只有当你明确希望「PUT 也当安全方法」或「连 GET 也要带头」时，才用它整份覆盖默认列表——传了就不再叠加默认值。

把 PUT 也排除在校验之外（仍会签发 Cookie）：

```typescript
csrf({
  ignoreMethods: ['GET', 'HEAD', 'OPTIONS', 'QUERY', 'PUT'],
});
```

连 GET 也要求 Cookie 与头一致（测试或特殊网关）。空数组表示所有方法都校验：

```typescript
csrf({
  ignoreMethods: [],
});
```

这时第一次 GET 若没有头，也会 403，但响应里仍会带上新签发的 Cookie。

为了放行 webhook，把 `POST` 写进 `ignoreMethods`，等于全站写操作都不再防 CSRF。放行个别路径请用下面的 `ignore`。传了 `ignoreMethods: ['GET']` 却漏了 `HEAD` / `OPTIONS` 时，预检或 HEAD 可能突然 403。

## ignore

按这一次请求决定要不要跳过校验。返回 `true` 时跳过；仍会签发或沿用 Cookie。可以是同步函数，也可以返回 Promise。不传时谁也不跳过（安全方法仍由 `ignoreMethods` 处理）。

第三方支付回调、负载均衡探活没有浏览器 Cookie，也不该走双提交。按路径跳过这些入口，不要全局关掉 CSRF。

```typescript
csrf({
  ignore: (ctx) => { // [!code focus:6]
    if (ctx.request.pathname.startsWith('/webhooks/')) {
      return true;
    }
    return ctx.request.pathname === '/health';
  },
});
```

跳过之后，对 `/webhooks/pay` 发不带 CSRF 头的 POST，应得到业务结果而不是 403；对 `/api/orders` 发同样的 POST，仍应 403。

`ignore` 写得太宽（例如凡是 POST 都返回 `true`），防护形同虚设。路径判断用 `pathname`，不要用可能带查询串的完整 URL，否则 `/health?from=lb` 可能匹配失败，探活被 403。

## 在路由里读当前 token

CSRF 挂上之后，路由 action 里可以读 `ctx.csrfToken`。一般前端自己从 Cookie 读即可；若你有服务端渲染页面，也可以把 token 填进表单隐藏域：

```typescript
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/csrf-token', {
  action: async (ctx) => {
    ctx.send({ csrfToken: ctx.csrfToken }); // [!code highlight]
  },
});
```

先 GET `/csrf-token`，响应 JSON 里的值和 Cookie 里的值应相同。写请求仍然要 Cookie 和头同时对上，这个只读接口替代不了双提交。

Cookie 登录整条链路见 [Session 策略](/zh/web/auth/auth-session-strategy)。安全头见 [Helmet](/zh/web/security/helmet)。
