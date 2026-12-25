---
outline: deep
---

# 从 Hono 迁移

Hono 的链式路由和 `Context`（`c.json` / `c.req`）很轻。迁到 aomex 时：

| Hono                             | aomex                                            |
| -------------------------------- | ------------------------------------------------ |
| `new Hono()` + 适配器 `serve`    | `new WebApp` + `listen`（Node 进程）             |
| `app.get(path, handler)`         | `Router` + `action`                              |
| `c.json` / `c.text`              | `ctx.send`                                       |
| `c.req.query` / `param` / `json` | mount 上的 `query` / `params` / `body` → `ctx.*` |
| `c.set` / `c.get`                | `middleware.web<{ … }>` 挂到 ctx 字段            |
| `app.route('/api', sub)`         | 多个 `Router({ prefix })` 或目录下多文件         |
| Zod validator 中间件             | `rule` + `query()` / `body()`                    |

::: warning
aomex 面向 **Node.js**（脚手架要求 Node `>=26.13.0`），不是 Cloudflare Workers、Deno Deploy、Bun.serve 边缘那一套。若你的 Hono 应用跑在边缘，迁过来等于**换运行时与部署模型**——先确认基础设施，再搬路由。
:::

共性心智见 [迁移指南总览](/zh/migrate/)。若还没有 aomex 项目，先走 [快速安装](/zh/starting/installation)。

## 这一页带你做什么

1. 确认运行时是 Node，再用 `WebApp` 起服
2. 把链式 `app.get` 收进 `src/routers`
3. 用验证器换掉 `c.req.query` 手写与 Zod 中间件
4. 把 `c.set` 变量槽改成 Props 泛型
5. 对齐响应 / 错误，并说明 JSX、RPC 不在核心路径

## 应用入口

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

边缘则可能是 `export default app`。aomex 是进程内 listen：

```typescript
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  // [!code focus:5]
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});

app.listen(3000);
```

| Hono                     | aomex                            |
| ------------------------ | -------------------------------- |
| `app.fetch` 交给运行时   | `app.listen(port)`               |
| 无强制 logger            | 必填 [`Logger`](/zh/core/logger) |
| 中间件 `app.use('*', …)` | `WebApp.mount`                   |
| 信任代理（视运行时）     | `proxyIP`                        |

见 [Web 应用入口](/zh/web/)。

## 路由：链式 → Router 文件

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

aomex 按文件拆，路径与 body 进 mount：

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

router.get('/:id', {
  // [!code focus:8]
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

| Hono                            | aomex                                            |
| ------------------------------- | ------------------------------------------------ |
| `.basePath('/api')`             | `Router({ prefix: '/api/…' })` 或外层统一 prefix |
| `app.route('/users', usersApp)` | 独立 Router 文件 + 各自 prefix                   |
| 链式 `.get().post()` 同一 path  | 分别 `router.get` / `router.post`                |
| handler `return c.json`         | `ctx.send`（不要只 `return` 数据）               |

见 [接口路由](/zh/web/router)。

## 中间件与变量槽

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

aomex 用字段名 + 泛型（不是字符串键 `get/set`）：

```typescript
import { middleware } from '@aomex/common';

export const withRequestId = middleware.web<{
  readonly requestId: string;
}>(async (ctx, next) => {
  // [!code focus:4]
  ctx.requestId = crypto.randomUUID();
  await next();
});
```

```typescript
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    // [!code focus:3]
    withRequestId,
    routers('./src/routers'),
  ],
});
```

```typescript
router.get('/debug', {
  action: async (ctx) => {
    ctx.send({ requestId: ctx.requestId });
  },
});
```

全局 mount 扩展了 ctx 时，入口还要 `declare module '@aomex/web'`，见 [Web 应用入口](/zh/web/)。中间件专页：[中间件](/zh/core/middleware)。

`app.use('/admin/*', authMiddleware)` 对到 `Router({ prefix: '/admin', mount: […] })`，比一长串 path 模式好维护。

## 输入校验

Hono 常手写或挂 `@hono/zod-validator`：

```typescript
app.get('/users', (c) => {
  const page = Number(c.req.query('page') ?? '1');
  return c.json({ page, items: [] });
});
```

aomex：

```typescript
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

// [!code focus:11]
router.get('/', {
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

| Hono                         | aomex                                         |
| ---------------------------- | --------------------------------------------- |
| `c.req.query('page')`        | `query({ page: rule… })` → `ctx.query.page`   |
| `c.req.param('id')`          | `params({ id: rule… })` → `ctx.params.id`     |
| `await c.req.json()`         | `body({ … })` → `ctx.body`（框架解析 + 校验） |
| `zValidator('json', schema)` | `body(schema)` / `body({ … })`                |

见 [查询字符串](/zh/web/query) · [请求实体](/zh/web/body) · [验证器](/zh/validators/)。

## 响应与错误

| Hono                | aomex                              |
| ------------------- | ---------------------------------- |
| `c.json(data)`      | `ctx.send(data)`                   |
| `c.json(data, 201)` | `ctx.send(201, data)`              |
| `c.body(null, 204)` | `ctx.send(204)`                    |
| `c.text('…', 404)`  | `ctx.throw(404, '…')`              |
| `c.notFound()`      | `ctx.throw(404, '…')` 或未匹配路由 |
| `c.redirect('/x')`  | `ctx.redirect('/x')`               |

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

const router = new Router({ prefix: '/users' });

router.get('/:id', {
  // [!code focus:11]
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

统一错误 JSON 见 [错误格式](/zh/web/errors)。

## 鉴权、CORS、限流

登录校验用 [`@aomex/auth`](/zh/web/auth/)，不要把 Hono 自研 bearer / `c.set('user')` 那套直接搬进 mount：

```typescript
// src/middleware/auth.md.ts
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';

export const auth = new Auth({
  strategies: {
    bearer: new AuthBearerStrategy({
      onLoaded: async (token) => {
        const user = await findUserByToken(token);
        return user ?? false;
      },
    }),
  },
});
```

```typescript
import { Router } from '@aomex/web';
import { auth } from '@/middleware/auth.md';

export const router = new Router({
  // [!code focus:3]
  prefix: '/admin',
  mount: [auth.authenticate('bearer')],
});
```

其它常见能力：

- [跨域 CORS](/zh/web/middleware/cors)
- [请求限速](/zh/web/security/rate-limit)

不要把 Hono 专用中间件函数直接丢进 aomex `mount`——Context 类型不同。

## 服务层

Hono 常在模块顶层建客户端，或用简单 DI。迁到 aomex 后建议收进 [服务层](/zh/core/service)，让 Console / Cron 共用：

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

## JSX / RPC / 客户端

| Hono 能力         | 在 aomex                                                             |
| ----------------- | -------------------------------------------------------------------- |
| JSX 出 HTML       | 不是核心路径；API 用 JSON + 独立前端                                 |
| `hc` RPC 客户端   | 用 OpenAPI 生成客户端，或手写 fetch；见 [生成 OpenAPI](/zh/openapi/) |
| 边缘 Streams 特化 | 按 Node 与 aomex SSE 等能力另估；见 [SSE](/zh/web/sse)               |

先把 JSON API 迁完，再决定页面层是否保留在别的运行时。

## 接下来

1. [Web 应用入口](/zh/web/) — Node 进程怎么起
2. [接口路由](/zh/web/router) — 替代链式 `app.get`
3. [验证器](/zh/validators/) — 替代手写 / Zod 中间件
4. [中间件](/zh/core/middleware) — Props 替代 `c.set`
5. [服务层](/zh/core/service) — 可复用业务
6. [迁移指南总览](/zh/migrate/)
