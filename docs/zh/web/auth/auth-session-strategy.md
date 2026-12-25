---
outline: deep
---

# Session 策略

**Session**（会话）是浏览器登录的常见做法：登录成功后，服务器发给浏览器一枚 Cookie；之后每次请求，浏览器自动带上这枚 Cookie，服务器据此认出你是谁。Cookie 是什么、有哪些属性，见 [MDN Set-Cookie](https://developer.mozilla.org/zh-CN/docs/Web/HTTP/Headers/Set-Cookie)。

在 aomex 里，Cookie **只存一串不透明的 `sessionId`**。真正的用户数据放在共享的 [`Caching`](/zh/core/cache)（本地 memory，生产 Redis）里。服务端删掉缓存，这枚会话立刻失效。这和把 JWT 整段塞进 Cookie 不是同一件事。

浏览器会自动带 Cookie，所以跨站页面也可能借用你的登录态去发写请求，这叫 CSRF。SPA 若和 API 不同源，还要配 [CORS](/zh/web/middleware/cors) 并允许带凭证。少一块，就会出现「登录成功但下一跳 401」，或写接口被别人的页面滥用。纯手机 App、开放平台更常见 [Bearer](/zh/web/auth/auth-bearer-strategy) 或 [JWT](/zh/web/auth/auth-jwt-strategy)。怎么选见 [身份认证](/zh/web/auth/)。

项目要已经能 `pnpm start`。从下面开始装包、写登录、挂鉴权，本机就能：用 curl 登录并保存 Cookie → 再访问 `/api/me` 看到身份 → 退出后再访问得到 **401**。然后再按需加上跨域和 CSRF。

## 装上策略和缓存

Session 策略在 `@aomex/auth` 里；存会话还要缓存包。在**项目根目录**执行：

```bash
pnpm add @aomex/auth @aomex/cache
```

跨域 Cookie 时再装：

```bash
pnpm add @aomex/cors @aomex/csrf
```

多台机器共享会话时再装 Redis 适配器，见 [缓存](/zh/core/cache)：

```bash
pnpm add @aomex/cache-redis-adapter
```

## 准备一份共享缓存

若项目里还没有 `src/services/cache.service.ts`，新建它。本地用内存适配器即可；进程重启会话会丢，只适合本机试玩。

```typescript
// src/services/cache.service.ts
import { Caching } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';

export const cache = new Caching(new CacheMemoryAdapter());
```

生产或多实例时，换成挂了 Redis 的同一份 `cache` 再传给 Session，否则登录打到 A 机、下一跳打到 B 机，会像「刚登录就 401」。组合根只 `new` 一次，各插件共享，不要每个策略各自建缓存。

## 把 Cookie 里的 sessionId 换成用户

新建 `src/auth.ts`。`store` 必填，传入上面那份 `cache`。`cookie.maxAge` 必填，单位是**秒**，同时也是缓存里这份会话的存活时间。下面写 `7 * 24 * 3600`，就是 7 天。

`onLoaded` 把「你登录时存进去的数据」收成业务身份。请在形参上标注存储类型。用户已注销时返回 `false`，结果是 **401**。

```typescript
// src/auth.ts
import { Auth } from '@aomex/auth';
import { AuthSessionStrategy } from '@aomex/auth/session';
import { cache } from '@/services/cache.service';

type Stored = { userId: number };
type Loaded = { userId: number; email: string; role: number };

const demoUsers = new Map<number, Loaded>([
  [1, { userId: 1, email: 'ada@example.com', role: 1 }],
]);

export const auth = new Auth({
  strategies: {
    session: new AuthSessionStrategy({ // [!code focus:13]
      store: cache,
      cookie: {
        maxAge: 7 * 24 * 3600,
      },
      onLoaded: async (data: Stored) => {
        const user = demoUsers.get(data.userId);
        return user ?? false;
      },
      onAuthorize(minRole: number) {
        return this.getIdentity().role >= minRole;
      },
    }),
  },
});
```

Cookie 默认名是 **`sessionId`**。`setCookie` 默认带 `httpOnly: true`（前端 JS 读不到，降低 XSS 偷会话的风险）、`sameSite` 为 Strict。只要求登录、不卡角色时，可以不写 `onAuthorize`。

## 登录、看自己、退出

新建 `src/routers/account.router.ts`。登录、退出都不要挂 `authenticate`：登录时还没有会话；退出时即使会话已经坏了，也应该能把 Cookie 清掉。

登录成功后调用 `auth.strategy('session').login(ctx, stored)`：它会写入缓存并 `Set-Cookie`。你存进去的形状必须和 `onLoaded` 的形参一致，这里是 `{ userId }`。

```typescript
// src/routers/account.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';
import { auth } from '@/auth';

const demoUser = {
  id: 1,
  email: 'ada@example.com',
  password: 'secret',
};

export const publicRouter = new Router({ prefix: '/api' });

publicRouter.post('/login', { // [!code focus:30]
  mount: [body({ email: rule.email(), password: rule.string() })],
  action: async (ctx) => {
    const { email, password } = ctx.body;
    if (email !== demoUser.email || password !== demoUser.password) {
      return ctx.throw(401, '邮箱或密码不对');
    }

    await auth.strategy('session').login(ctx, { userId: demoUser.id });
    ctx.send({ ok: true });
  },
});

publicRouter.post('/logout', {
  action: async (ctx) => {
    await auth.strategy('session').logout(ctx);
    ctx.send(204, null);
  },
});

export const privateRouter = new Router({
  prefix: '/api',
  mount: [auth.authenticate('session')],
});

privateRouter.get('/me', {
  action: async (ctx) => {
    ctx.send(ctx.auth.session.data);
  },
});
```

认证成功后，`ctx.auth.session` 是 `{ sessionId, data }`。`data` 是 `onLoaded` 的返回值，所以上面 `/me` 会把邮箱和角色一并送出。不要把 `sessionId` 返回给前端当令牌用。

若请求在登录时已经带着旧 Cookie，新会话写成功后会删掉旧会话，避免旧 id 继续可用。

## 用 curl 保存 Cookie 再访问

先确认应用**还没有**全局挂 `csrf()`。若脚手架已经挂了，POST 登录会 403，先看下一节「浏览器跨域」把 CSRF 头带上，或暂时从 `src/web.ts` 的 mount 里拿掉 csrf 再试 curl。

```bash
pnpm start
```

用 Cookie 罐登录（`-c` 把服务器发的 Cookie 存进文件）：

```bash
curl -s -c /tmp/aomex-session.txt -X POST http://localhost:3000/api/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"ada@example.com","password":"secret"}'
```

成功时正文是 `{ "ok": true }`。打开 `/tmp/aomex-session.txt`，应能看到名为 `sessionId` 的 Cookie。再用 `-b` 带上它访问：

```bash
curl -s -b /tmp/aomex-session.txt http://localhost:3000/api/me
```

成功时类似：

```json
{ "userId": 1, "email": "ada@example.com", "role": 1 }
```

不带 Cookie 访问 `/me` 会 **401**：

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/me
```

退出后再访问，也应是 401：

```bash
curl -s -b /tmp/aomex-session.txt -c /tmp/aomex-session.txt \
  -X POST http://localhost:3000/api/logout
curl -s -o /dev/null -w '%{http_code}\n' -b /tmp/aomex-session.txt \
  http://localhost:3000/api/me
```

没挂 [错误格式](/zh/web/errors) 时，401 正文常常是 `Unauthorized`。邮箱或密码错时，登录接口也是 401，正文类似 `邮箱或密码不对`。

## 浏览器跨域时挂上 CORS 和 CSRF

前端页面和 API 不在同一个 origin（例如页面 `http://localhost:5173`，API `http://localhost:3000`）时，要同时满足：

1. 前端请求写 `credentials: 'include'`（或 XHR 的 `withCredentials`）
2. 服务端 CORS 打开 `credentials: true`，并且 `origin` 写成**具体前端地址**，不能是 `*`
3. 写操作带上 CSRF 头，否则别人的网站也能借用你的 Cookie 发 POST

`credentials: true` 时必须显式配 `origin`（本机也可 `allowLocalhost: true`），不能再靠无参 `cors()` 的默认反射，否则启动或请求阶段会抛错。CSRF 用双提交：浏览器能读的 Cookie `csrfToken` 必须和请求头 `x-csrf-token` 一致。细则见 [CSRF](/zh/web/security/csrf)。

打开 `src/web.ts`，把 CORS、CSRF 挂在 `routers` **之前**：

```typescript
import { cors } from '@aomex/cors';
import { csrf } from '@aomex/csrf';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:9]
    cors({
      origin: 'http://localhost:5173',
      credentials: true,
      allowHeaders: ['Content-Type', 'x-csrf-token'],
    }),
    csrf(),
    routers('./src/routers'),
  ],
});
```

本地分端口时，把 `origin` 换成你的前端地址。前后端已经同站（同一个 origin）可以不挂 CORS，但 CSRF 仍建议挂着。挂反了（csrf 在 routers 后面）时，错误响应可能带不上刚签发的 Cookie，前端会一直缺 token。

前端先发一次 GET，读出 `csrfToken`，再在写请求里带上：

```typescript
function readCsrfToken() {
  const row = document.cookie.split('; ').find((line) => {
    return line.startsWith('csrfToken=');
  });
  return row?.slice('csrfToken='.length);
}

await fetch('http://localhost:3000/api/login', {
  method: 'POST',
  credentials: 'include', // [!code highlight]
  headers: {
    'Content-Type': 'application/json',
    'x-csrf-token': readCsrfToken()!, // [!code highlight]
  },
  body: JSON.stringify({ email: 'ada@example.com', password: 'secret' }),
});
```

GET 等安全方法默认不校验 CSRF。挂上 `csrf()` 之后，再用 curl 做 POST，也要先 GET 拿到 Cookie，并把同一值放进 `x-csrf-token`，否则会 **403**。

跨域时前端必须 `credentials: 'include'`，否则浏览器不会带上 `sessionId`，看起来像「登录接口 200，紧接着 `/me` 却 401」。

## Cookie 名、域和 SameSite

跨站前端（页面和 API 的站点不同）要把 `sameSite` 设为 `'none'`，并且打开 `secure: true`（只走 HTTPS）。同时把 `name` / `path` / `domain` 和前端能带上 Cookie 的域对齐。本地 `http://localhost` 不要开 `none` + `secure`，否则浏览器可能直接丢掉 Cookie。

```typescript
new AuthSessionStrategy({
  store: cache,
  cookie: { // [!code focus:8]
    maxAge: 7 * 24 * 3600,
    name: 'sid',
    path: '/',
    domain: '.example.com',
    sameSite: 'none',
    secure: true,
  },
  onLoaded: async (data: { userId: number }) => {
    const user = demoUsers.get(data.userId);
    return user ?? false;
  },
});
```

改了 Cookie 名之后，OpenAPI 里的 session 方案也会跟着变。退出时清 Cookie 会带上你配置的 `path` / `domain`，所以登录和退出要用同一套属性。

## 滑动续期、缓存键和轮换 id

用户一直在操作却突然掉线时，打开 **`sliding`**：每次认证成功都会把缓存 TTL 和 Cookie 过期时间重新算一遍。默认 `false`，也就是从登录时刻起固定 `maxAge` 秒后失效。

多套业务共用一个 Redis、怕键撞车时，用 **`generateCacheKey`** 换前缀。不配时默认键是 `auth:session:` 加上 `sessionId`。

```typescript
new AuthSessionStrategy({
  store: cache,
  cookie: { maxAge: 7 * 24 * 3600 },
  sliding: true, // [!code highlight]
  generateCacheKey: (sessionId) => {
    return `shop:session:${sessionId}`;
  },
  onLoaded: async (data: { userId: number }) => {
    const user = demoUsers.get(data.userId);
    return user ?? false;
  },
});
```

只想续期、不改存储内容时，对已有会话调用 `touch(ctx)`；没有有效会话时返回 `false`。

登录之后如果权限变了（例如刚完成二次验证），应换一个新的 `sessionId`，防止旧 id 被别人继续用。调用 `regenerateSessionId(ctx)`；也可以传入新的 Stored，在换 id 的同时更新存储。没有有效会话时返回 `false`。

```typescript
privateRouter.post('/elevate', {
  action: async (ctx) => {
    const nextId = await auth.strategy('session').regenerateSessionId(ctx); // [!code highlight]
    if (!nextId) {
      return ctx.throw(401);
    }
    ctx.send({ ok: true });
  },
});
```

## Session 和 Bearer / JWT 怎么分工

|  | Session | Bearer / JWT |
| --- | --- | --- |
| 凭证放哪 | HttpOnly Cookie | 头，或前端自己存 |
| 跨域 | 要 CORS credentials，写操作常要 CSRF | 一般只带 `Authorization` |
| 作废 | 删缓存即可 | Bearer 删会话；JWT 靠短过期或黑名单 |
| 典型客户端 | 浏览器管理台 | App、开放平台、服务之间 |

同站管理台优先 Session；开放 API 优先 Bearer 或 JWT。
