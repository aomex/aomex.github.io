---
outline: deep
---

# 跨域 CORS

前端页面跑在 `http://localhost:5173`，接口在 `http://localhost:3000`。你用 `curl` 能拿到 JSON，浏览器里页面脚本却读不到——控制台常见 `blocked by CORS policy`。原因是浏览器的同源策略：脚本默认只能读**自己这个源**（协议、主机、端口都一样）返回的内容。

[CORS](https://developer.mozilla.org/zh-CN/docs/Web/HTTP/Guides/CORS)（Cross-Origin Resource Sharing，跨源资源共享）是服务端用一组 `Access-Control-*` 响应头告诉浏览器：这个源可以读这份响应。对 POST、带自定义头这类「非简单」请求，浏览器还会先发一次 **预检**（OPTIONS），问能不能用这个方法和这些请求头。

`@aomex/cors` 的 `cors()` 负责写这些头，并处理预检。先保证 [Web 应用](/zh/web/) 能起来；没有 [接口路由](/zh/web/router) 时跨域头仍能写上，你只能看到 404。

在项目根目录执行：

```bash
pnpm add @aomex/cors
```

## 挂在路由前面，再用 curl 看响应头

`mount` 就是把中间件或路由按顺序挂到应用上。`cors()` 要放在 `routers(...)` **前面**：成功响应、404、校验失败 422 都会带上 CORS 头。挂到路由后面时，业务已经报错结束，预检和错误体可能缺头，前端只会看到「跨域失败」，把真正的 422 盖住。

打开 `src/web.ts`，保留原来的 `logger` / `language` / `proxyIP`，只改 import 和 `mount`：

```typescript
// src/web.ts
import { cors } from '@aomex/cors';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    cors(), // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

本地前后端不同端口、**请求不带 Cookie** 时，无参 `cors()` 会把请求头里的 `Origin` 回写到 `Access-Control-Allow-Origin`，一般够用。业务照常 `ctx.send`。

脚手架用 `pnpm start`。没有这个脚本时，在项目根目录执行：

```bash
node --import tsx/esm --watch src/web.ts
```

另开一个终端，假装浏览器带上 Origin：

```bash
curl -i -H 'Origin: http://localhost:5173' http://localhost:3000/users
```

成功时响应头里能看到类似：

```http
Access-Control-Allow-Origin: http://localhost:5173
Vary: Origin
```

浏览器打开前端页去调这个接口，Network 里该请求也应有 `Access-Control-Allow-Origin`。

再模拟一次预检：

```bash
curl -i -X OPTIONS \
  -H 'Origin: http://localhost:5173' \
  -H 'Access-Control-Request-Method: POST' \
  http://localhost:3000/users
```

成功时状态码是 **204**，并带上 `Access-Control-Allow-Origin` 和 `Access-Control-Allow-Methods`。没有 `Access-Control-Request-Method` 的 OPTIONS **不算**预检，会继续往下走，多半得到 404。

浏览器报跨域时，先核对 `cors()` 是否写在 `routers('./src/routers')` 前面。挂载顺序的通用规则见 [中间件](/zh/core/middleware)。

请求没有 `Origin`（终端直接打开地址、服务端互相调用）时，中间件**不会**写 `Access-Control-Allow-Origin`。`Origin: null`（沙箱 iframe 等）一律不授予 CORS。无参 `cors()` 等于任意网页都能读你的响应，本机联调可以，**生产请改成白名单**。

## Cookie 登录必须写明允许哪几个源

`credentials` 表示这次跨域要不要允许浏览器带上凭证（Cookie、`Authorization` 头、客户端证书）。默认 `false`。前端 `fetch` 要写成 `credentials: 'include'`（或 XHR 的 `withCredentials`），两边都开才带得上 Cookie。

前端和 API **不同源**，又要用 [Session](/zh/web/auth/auth-session-strategy) 这类 Cookie 登录时，改成 `true`。只把 token 放在 `Authorization` 头、不依赖 Cookie 时，通常保持默认即可。

开了 `credentials: true` 之后，必须配 `origin` 或打开 `allowLocalhost`，否则应用起不来；也不能再靠无参回写，也不能写 `origin: '*'`。规范和浏览器都不接受「任意源 + 凭证」。

把 `src/web.ts` 里的 `cors()` 换成：

```typescript
// src/web.ts 的 mount 里
cors(), // [!code --]
cors({ // [!code ++]
  origin: 'https://app.example.com', // [!code ++]
  credentials: true, // [!code ++]
  allowHeaders: ['Content-Type', 'Authorization', 'x-csrf-token'], // [!code ++]
  exposeHeaders: ['X-Request-Id'], // [!code ++]
}), // [!code ++]
```

```bash
curl -i -H 'Origin: https://app.example.com' http://localhost:3000/users
```

成功时除了 `Access-Control-Allow-Origin: https://app.example.com`，还会有 `Access-Control-Allow-Credentials: true`。名单外的 Origin（例如 `https://evil.example`）这两项都不会出现，页面脚本读不到 body。

`credentials` 也可以写成函数。返回 `true` 时同样必须已经配好允许来源；漏配会在**请求阶段**抛错：

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: (ctx) => { // [!code highlight]
    return ctx.request.pathname.startsWith('/api/');
  },
}),
```

Session 还要挂 [CSRF](/zh/web/security/csrf)，并让前端 `fetch` 使用 `credentials: 'include'`。只开 CORS 凭证、不挂 CSRF 时，别的网站仍可能借用浏览器里的登录 Cookie 发写请求。`allowHeaders`、`exposeHeaders` 的用法见后面「预检允许哪些方法、哪些请求头」。

## 允许哪些前端：`origin`

`origin` 决定响应头 `Access-Control-Allow-Origin` 写成什么，也就是**哪些页面源可以读你的 API**。

| 写法                                   | 不配或这样写会怎样                    | 什么时候用                       |
| -------------------------------------- | ------------------------------------- | -------------------------------- |
| 不写 `origin`，也不开 `allowLocalhost` | 未开凭证时，回写请求里的 `Origin`     | 本机联调、不带 Cookie 的公开接口 |
| 字符串，一个具体源                     | 只有这个源能过                        | 生产只有一个前端域名             |
| 字符串数组                             | 只有名单里的源能过                    | App、管理端各一个域名            |
| 带 `*` 的模式                          | 按后面的通配规则匹配                  | 多环境子域共用一个父域           |
| 函数                                   | 按请求算出允许的源                    | 名单在数据库里，或要按路径区分   |
| `'*'`                                  | 写死 `Access-Control-Allow-Origin: *` | 完全公开、**不开**凭证的只读接口 |
| `''`                                   | 显式关闭 CORS                         | 某套环境要关掉跨域               |

没有 `*` 时，条目必须和浏览器发来的 Origin **整串一致**：协议、主机、端口都要对上，不要带路径，不要带末尾 `/`。写成 `HTTPS://App.Example.com` 或 `https://app.example.com:443`，对不上 `https://app.example.com`，就不会放行。

```typescript
cors({
  origin: 'https://app.example.com',
}),
```

命中后回写的是**请求里的 Origin**。没命中时不写 CORS 头，请求仍会进路由；浏览器那边表现为跨域失败。

App 和管理端分域名时：

```typescript
const allowlist = ['https://app.example.com', 'https://admin.example.com'];

cors({
  origin: allowlist, // [!code highlight]
  credentials: true,
  allowHeaders: ['Content-Type', 'x-csrf-token'],
}),
```

`https://app.example.com.evil.com` 这种「后面多一截」的源不应命中。空数组 `origin: []` 表示任何业务源都过不了；若同时还开了 `allowLocalhost`，只有本机源能过。

名单要按请求现算时，用函数。返回具体源表示允许；`undefined` 表示这次不启用 CORS；`''` 表示显式关闭。函数可以是 `async`。

```typescript
const allowlist = ['https://app.example.com', 'https://admin.example.com'];

cors({
  origin: (ctx) => {
    const origin = ctx.request.headers['origin'];
    if (typeof origin === 'string' && allowlist.includes(origin)) {
      return origin;
    }
    return undefined;
  },
  credentials: true,
}),
```

开了凭证时，不要「不管是谁，把请求 Origin 原样返回」。返回值必须是规范 Origin；`HTTPS://app.example.com` 这种写法不会授予 CORS。

## 子域通配、写死 `*`、显式关掉

多套前端共用父域时，字符串或数组里可以写 `*`。`*` 必须**单独占一段**（左右是 `.`、`/`、`:` 或字符串两端），并且只匹配**不含点**的一段字符。

- `*.example.com` 能放行 `https://app.example.com`，也能放行 `http://bar.example.com:8080`。
- **不能**放行主域 `https://example.com`，也**不能**放行 `https://a.b.example.com`。要放行两级就写 `*.*.example.com`。
- 模式**不含** `://`：只比主机名。模式**含** `://`：协议、端口都要对上。
- `*example.com`、`ex*mple.com` 这种粘连写法永远不命中。
- `origin: ['*']` **不是**「允许全部」，也永远不命中。要写死 `*`，必须用字符串 `origin: '*'`，并且不能开凭证。

```typescript
cors({
  origin: ['https://app.example.com', '*.example.com'],
  credentials: true,
}),
```

只写通配字符串也可以：

```typescript
cors({
  origin: '*.example.com',
  credentials: true,
}),
```

前端是 `https://example.com`、你只写了 `*.example.com` 时，预检会失败。用 `curl` 带上真实 Origin 看有没有允许头。

完全公开、不带 Cookie 的只读接口可以 `origin: '*'`，这时不要求请求带 Origin。开了 `credentials` 再写 `*`，创建时就会抛错。某套环境要彻底关掉跨域，写 `origin: ''`；即使同时开了 `allowLocalhost`，本机 Origin 也不会被放行。

```typescript
cors({
  origin: '*',
}),
```

```typescript
cors({
  origin: '',
}),
```

## 本机开发：`allowLocalhost`

线上域名写在 `origin` 里，本机前端却是 `http://localhost:5173`。打开 `allowLocalhost` 后，主机是 `localhost`、`*.localhost`、`127.0.0.1` 或 `::1`，且协议是 `http:` 或 `https:` 时放行，任意端口都可以。默认 `false`。

只开这一项、不写 `origin` 时，只放行本机，不会回写任意外网站点。它代替不了生产 `origin`。生产务必关掉：

```typescript
cors({
  origin: ['https://app.example.com', '*.example.com'],
  allowLocalhost: process.env['NODE_ENV'] !== 'production', // [!code highlight]
  credentials: true,
}),
```

```bash
curl -i -H 'Origin: http://localhost:5173' http://localhost:3000/users
```

应看到 `Access-Control-Allow-Origin: http://localhost:5173`。带 `https://evil.com` 则没有这行。`origin: ''` 或函数返回空串时，本机开关也不会再生效。

## 预检允许哪些方法、哪些请求头

### `allowMethods`

预检会问接下来要用的方法允不允许。`allowMethods` 写进 `Access-Control-Allow-Methods`。默认 `GET,HEAD,QUERY,PUT,POST,DELETE,PATCH`。数组或逗号字符串都可以。写成 `allowMethods: undefined` 时，预检响应里**不会**带这个头。

```typescript
cors({
  origin: ['https://app.example.com', 'https://admin.example.com'],
  credentials: true,
  allowMethods: ['GET', 'POST', 'OPTIONS'], // [!code highlight]
  allowHeaders: ['Content-Type', 'x-csrf-token'],
}),
```

```bash
curl -i -X OPTIONS \
  -H 'Origin: https://app.example.com' \
  -H 'Access-Control-Request-Method: POST' \
  http://localhost:3000/users
```

这里只影响浏览器预检。预检允许了 DELETE，不代表没挂鉴权的删除接口就安全了。一般保持默认即可；只有明确不想声明方法列表时才写 `undefined`：

```typescript
cors({
  origin: 'https://app.example.com',
  allowMethods: undefined,
}),
```

### `allowHeaders`

预检还会问要带哪些请求头。`allowHeaders` 写进 `Access-Control-Allow-Headers`。不配时，把浏览器预检里的 `Access-Control-Request-Headers` 原样抄回去。Session + CSRF 时通常要放行 `Content-Type` 和 `x-csrf-token`；Bearer 再加 `Authorization`。

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: true,
  allowHeaders: ['Content-Type', 'Authorization', 'x-csrf-token'], // [!code highlight]
}),
```

```bash
curl -i -X OPTIONS \
  -H 'Origin: https://app.example.com' \
  -H 'Access-Control-Request-Method: POST' \
  -H 'Access-Control-Request-Headers: x-csrf-token' \
  http://localhost:3000/users
```

漏写 `x-csrf-token` 时，浏览器预检失败，真正的 POST 发不出去，看起来像 CSRF 或登录坏了。

### `exposeHeaders`

浏览器默认只让页面脚本读少数安全响应头。接口若返回 `X-Request-Id`，前端 `response.headers.get('X-Request-Id')` 默认是 `null`，除非服务端写了 `Access-Control-Expose-Headers`。默认不设置。说明见 [MDN：Access-Control-Expose-Headers](https://developer.mozilla.org/zh-CN/docs/Web/HTTP/Reference/Headers/Access-Control-Expose-Headers)。

```typescript
cors({
  origin: 'https://app.example.com',
  exposeHeaders: ['X-Request-Id', 'Content-Encoding'],
}),
```

带 Origin 的 GET 响应里能看到这个头。只在 Network 里能看到自定义头、前端代码却读不到，就是漏了这一项。

### `maxAge`

预检成功后，浏览器可以把允许的方法和头缓存一段时间。`maxAge` 对应 `Access-Control-Max-Age`，单位是**秒**，也可以写成 `'3600'`。默认 `3600`。只出现在预检响应里。本地刚改完配置却还按旧结果走，可临时设 `-1`；生产可以拉长到一天 `86400`。改完允许的头或方法后，已缓存的浏览器要等到过期才会看到新规则。

```typescript
cors({
  origin: 'http://localhost:5173',
  credentials: true,
  maxAge: -1, // [!code highlight]
}),
```

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: true,
  maxAge: 86_400, // [!code highlight]
}),
```

对 OPTIONS 看 `Access-Control-Max-Age`。本地改了 `allowHeaders` 却不生效，先把 `maxAge` 设成 `-1`，或清掉浏览器缓存再试。

## 跨源隔离和内网访问

普通 JSON API、普通管理后台不要开下面两项。

`secureContext` 给需要 `SharedArrayBuffer` 的页面加上跨源隔离头：`Cross-Origin-Opener-Policy: same-origin` 和 `Cross-Origin-Embedder-Policy: require-corp`。默认 `false`。误开后，跨域图片、脚本若没配合适的 CORP 头会加载失败。见 [SharedArrayBuffer](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SharedArrayBuffer)。

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: true,
  secureContext: true, // [!code highlight]
}),
```

`privateNetworkAccess` 处理 Chrome 的 [Private Network Access](https://wicg.github.io/private-network-access/)：公网页访问用户内网接口时，预检会带 `Access-Control-Request-Private-Network`。打开后回 `Access-Control-Allow-Private-Network: true`。默认 `false`。

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: true,
  privateNetworkAccess: true, // [!code highlight]
}),
```

```bash
curl -i -X OPTIONS \
  -H 'Origin: https://app.example.com' \
  -H 'Access-Control-Request-Method: GET' \
  -H 'Access-Control-Request-Private-Network: true' \
  http://localhost:3000/users
```

打开后预检应有该允许头；普通 GET 不会带。把**所有**会在浏览器里调这个 API 的源都写进 `origin`，包括文档站和管理端。本地 Session 把线上域名写进 `origin` 并打开 `allowLocalhost`；生产关掉本机开关。安全响应头见 [Helmet](/zh/web/security/helmet)。
