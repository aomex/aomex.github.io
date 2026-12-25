---
outline: deep
---

# 从 Hono 迁移

[Hono](https://hono.dev/) 的路由可以链式书写，处理函数里用 `c.json` / `c.req` 读写请求。迁到 aomex 时，可以先对上这些名字：

| Hono | aomex |
| --- | --- |
| `new Hono()` + 适配器 `serve` | `new WebApp` + `listen`（跑在 Node 进程里） |
| `app.get(path, handler)` | `Router` + `action` |
| `c.json` / `c.text` | `ctx.send` |
| `c.req.query` / `param` / `json` | mount 上的 `query` / `params` / `body`，然后读 `ctx.*` |
| `c.set` / `c.get` | 中间件把字段挂到 ctx 上 |
| `app.route('/api', sub)` | 多个 `Router({ prefix })`，或目录下多个文件 |
| Zod 校验中间件 | `rule` + `query()` / `body()` |

aomex 面向 Node.js。脚手架和框架都要求 Node `>=26.13.0`。它跑在 Node 进程里，Cloudflare Workers、Deno Deploy、`Bun.serve` 那一套边缘运行时对不上。如果你现在的 Hono 应用跑在边缘，迁过来等于换运行时和部署方式——先确认服务器能跑 Node，再搬路由。

终端执行 `node -v`，确认本机是 Node.js `>=26.13.0`。然后按 [快速安装](/zh/starting/installation) 建好 aomex 项目，首页能看到 `Hello World`，Docker 保持运行。旧的 Hono 服务准备改到 Node 上部署；若必须留在边缘运行时，这一页的步骤无法原样落地。脚手架已写好 `src/web.ts` 的必填项。整仓顺序见 [迁移指南总览](/zh/migrate/)。

## 先确认是 Node，再用 WebApp 起服

Hono 在 Node 上常见：

```typescript
import { Hono } from 'hono';
import { serve } from '@hono/node-server';

const app = new Hono();
app.get('/health', (c) => {
  return c.json({ ok: true });
});

serve({ fetch: app.fetch, port: 3000 });
```

边缘环境则可能是 `export default app`，把 `fetch` 交给平台。aomex 是在进程里 `listen`：

```typescript
// 仅作对照。日常请改脚手架生成的 src/web.ts。
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code focus:5]
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});

app.listen(3000);
```

| Hono | aomex |
| --- | --- |
| `app.fetch` 交给运行时 | `app.listen(port)`，或脚手架里的 `app.http(...).listen(...)` |
| 没有强制 logger | 必填 [`Logger`](/zh/core/logger) |
| 中间件 `app.use('*', …)` | `WebApp` 的 `mount` |
| 是否信任代理（看运行时） | `proxyIP` |

`pnpm start` 后，终端出现 `HTTP server is listening`，浏览器打开首页是 `Hello World`。见 [Web 应用入口](/zh/web/)。Node 版本低于 `26.13.0` 时，脚手架或依赖安装会失败。仍按边缘方式 `export default` 却没有 `listen`，本机不会出现监听端口。

## 链式路由收进 Router 文件

Hono：

```typescript
const app = new Hono().basePath('/api');

app.get('/users', (c) => {
  return c.json([{ id: 1, name: 'Ada' }]);
});

app.get('/users/:id', (c) => {
  return c.json({ id: c.req.param('id') });
});

app.post('/users', async (c) => {
  const body = await c.req.json<{ username: string }>();
  return c.json(body, 201);
});
```

aomex 按文件拆分。路径参数和请求体放进 mount。处理函数必须 `ctx.send`，只 `return` 数据不会发出响应。

新建 `src/routers/user.router.ts`：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/api/users' });

router.get('/', {
  action: async (ctx) => {
    ctx.send([{ id: 1, name: 'Ada' }]);
  },
});

router.get('/:id', { // [!code focus:6]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});

router.post('/', {
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
    }),
  ],
  action: async (ctx) => {
    ctx.send(201, { username: ctx.body.username });
  },
});
```

自测（注意前缀是 `/api/users`）：

```bash
curl -i http://localhost:3000/api/users
curl -i http://localhost:3000/api/users/1
curl -i http://localhost:3000/api/users/abc
curl -i -X POST http://localhost:3000/api/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
```

`/api/users/1` 里的 `id` 已是 number；`abc` 为 422；合法 POST 为 201。

| Hono | aomex |
| --- | --- |
| `.basePath('/api')` | `Router({ prefix: '/api/…' })`，或每个文件自己写前缀 |
| `app.route('/users', usersApp)` | 独立 Router 文件 + 各自的 prefix |
| 链式 `.get().post()` 同一路径 | 分别写 `router.get` / `router.post` |
| 处理函数 `return c.json(...)` | `ctx.send(...)` |

见 [接口路由](/zh/web/router)。

## `c.set` 改成挂到 ctx 的字段

Hono：

```typescript
app.use('*', async (c, next) => {
  c.set('requestId', crypto.randomUUID());
  await next();
});

app.get('/debug', (c) => {
  return c.json({ requestId: c.get('requestId') });
});
```

aomex 用字段名，不用字符串键的 `get` / `set`。往 ctx 挂字段时写上泛型，后面的 action 才能补全。

新建 `src/middleware/request-id.md.ts`：

```typescript
// src/middleware/request-id.md.ts
import { middleware } from '@aomex/common';

export const withRequestId = middleware.mixin<{
  readonly requestId: string;
}>(async (ctx, next) => {
  ctx.requestId = crypto.randomUUID(); // [!code focus:3]
  await next();
});
```

打开 `src/web.ts`，在 `routers('./src/routers')` 前面加上 `withRequestId`：

```typescript
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    withRequestId, // [!code focus:3]
    routers('./src/routers'),
  ],
});
```

日常请在脚手架已有的 `mount` 数组里插入这一项，不要删掉 CORS、错误格式等。全站扩展了 ctx 时，保留 `declare module '@aomex/web'`。见 [Web 应用入口](/zh/web/) · [中间件](/zh/core/middleware)。

然后可以加一条调试路由，确认字段能读到。新建 `src/routers/debug.router.ts`：

```typescript
// src/routers/debug.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/debug', {
  action: async (ctx) => {
    ctx.send({ requestId: ctx.requestId });
  },
});
```

若编辑器不认识 `ctx.requestId`，先检查 `src/web.ts` 是否已挂上该中间件，以及 `declare module` 是否还在。然后：

```bash
curl -i http://localhost:3000/debug
```

应返回带 `requestId` 的 JSON。

`app.use('/admin/*', authMiddleware)` 对到 `Router({ prefix: '/admin', mount: […] })`，比维护一长串路径模式更清楚。Hono 专用中间件不能直接放进 aomex 的 `mount`，上下文对象不是同一个。

## 手写 query 或 Zod 换成验证器

Hono 常手写，或挂 `@hono/zod-validator`：

```typescript
app.get('/users', (c) => {
  const page = Number(c.req.query('page') ?? '1');
  return c.json({ page, items: [] });
});
```

把用户列表改成带校验。可另建 `src/routers/users-page.router.ts`，或把带 prefix `/users` 的列表路由单独放一个文件，避免和前面的 `/api/users` 示例搅在一起。下面用 `/users`：

```typescript
// src/routers/users-page.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:11]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      keyword: rule.string().optional(),
    }),
  ],
  action: async (ctx) => {
    ctx.send({ page: ctx.query.page, keyword: ctx.query.keyword, items: [] });
  },
});
```

```bash
curl -i 'http://localhost:3000/users?page=2'
curl -i 'http://localhost:3000/users?page=abc'
```

| Hono | aomex |
| --- | --- |
| `c.req.query('page')` | `query({ page: rule… })`，然后读 `ctx.query.page` |
| `c.req.param('id')` | `params({ id: rule… })`，然后读 `ctx.params.id` |
| `await c.req.json()` | `body({ … })`，然后读 `ctx.body`（框架负责解析和校验） |
| `zValidator('json', schema)` | `body(schema)` 或 `body({ … })` |

见 [查询字符串](/zh/web/query) · [请求实体](/zh/web/body) · [验证器](/zh/validators/)。

## 响应和错误怎么写

| Hono | aomex |
| --- | --- |
| `c.json(data)` | `ctx.send(data)` |
| `c.json(data, 201)` | `ctx.send(201, data)` |
| `c.body(null, 204)` | `ctx.send(204)` |
| `c.text('…', 404)` | `ctx.throw(404, '…')` |
| `c.notFound()` | `ctx.throw(404, '…')`，或交给框架处理未匹配路由 |
| `c.redirect('/x')` | `ctx.redirect('/x')` |

把按 id 取用户写成可验证版本。可以放进 `src/routers/users-page.router.ts`：

```typescript
import { params, query, Router } from '@aomex/web';
import { rule } from '@aomex/common';

const findUser = async (id: number) => {
  if (id === 1) {
    return { id: 1, name: 'Ada' };
  }
  return null;
};

router.get('/:id', { // [!code focus:10]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const user = await findUser(ctx.params.id);
    if (!user) {
      return ctx.throw(404, '用户不存在');
    }
    ctx.send(user);
  },
});
```

```bash
curl -i http://localhost:3000/users/1
curl -i http://localhost:3000/users/99
curl -i http://localhost:3000/users/abc
```

应分别得到 200、404 和 422。统一错误 JSON 见 [错误格式](/zh/web/errors)。脚手架的 `src/web.ts` 通常已经挂了 formatError。

## 登录、跨域、限流

登录校验用 [`@aomex/auth`](/zh/web/auth/)。不要把 Hono 里自研的 bearer、或 `c.set('user')` 那一套直接搬进 mount。脚手架默认会勾上 Bearer。创建时选了「无」的话：

```bash
pnpm add @aomex/auth
```

```typescript
// src/middleware/auth.md.ts
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';

export const auth = new Auth({
  strategies: {
    bearer: new AuthBearerStrategy({
      onLoaded: async (token) => {
        if (token !== 'dev-token') {
          return false;
        }
        return { id: 1, name: 'Ada' };
      },
    }),
  },
});
```

```typescript
// src/routers/admin.router.ts
import { Router } from '@aomex/web';
import { auth } from '@/middleware/auth.md';

export const router = new Router({
  prefix: '/admin', // [!code focus:3]
  mount: [auth.authenticate('bearer')],
});

router.get('/stats', {
  action: async (ctx) => {
    ctx.send({ user: ctx.auth.bearer.data });
  },
});
```

```bash
curl -i http://localhost:3000/admin/stats
curl -i http://localhost:3000/admin/stats \
  -H 'Authorization: Bearer dev-token'
```

跨域见 [跨域 CORS](/zh/web/middleware/cors)，限流见 [请求限速](/zh/web/security/rate-limit)。

## 业务放进服务层

Hono 常在模块顶层创建客户端。迁到 aomex 后，建议收进 [服务层](/zh/core/service)，让 Console / Cron 共用。

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';

export default class UserService extends Service {
  async findAll() {
    return [{ id: 1, name: 'Ada' }];
  }
}
```

在 `src/services/index.ts` 的 `combineServices` 里登记：

```typescript
user: () => import('./user.service.js'),
```

路由里：

```typescript
import { Router } from '@aomex/web';
import { services } from '@/services';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  action: async (ctx) => {
    const items = await services.user.findAll();
    ctx.send(items);
  },
});
```

若你前面已经建了 `/users` 的列表路由，把 action 改成调用 `services.user.findAll()` 即可，不必再新建一份冲突的 `GET /users`。

## JSX、RPC、客户端

| Hono 能力 | 在 aomex |
| --- | --- |
| JSX 输出 HTML | API 用 JSON，页面交给独立前端 |
| `hc` RPC 客户端 | 用 OpenAPI 生成客户端，或手写 fetch。见 [生成 OpenAPI](/zh/openapi/) |
| 边缘 Streams 特化 | 按 Node 环境重新评估。服务端推送见 [SSE](/zh/web/sse) |

先把 JSON API 迁完，再决定页面层是否留在别的运行时。其它框架的对照见 [迁移指南总览](/zh/migrate/)。
