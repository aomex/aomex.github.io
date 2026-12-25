---
outline: deep
---

# 从 Fastify 迁移

[Fastify](https://fastify.dev/) 强调插件封装、用 JSON Schema 做校验，以及按钩子安排请求生命周期。迁到 aomex 时，可以先对上这些名字：

| Fastify | aomex |
| --- | --- |
| `fastify.get` / `route` | `Router` + `action` + `ctx.send` |
| 路由上的 `schema.querystring` / `body` | mount 上的 `query()` / `body()` + `rule` |
| `preHandler` / `onRequest` | 同级或外层的 `mount` 中间件 |
| `fastify-plugin` + `decorate` | 中间件挂到 ctx，或放进 [服务层](/zh/core/service) |
| `setErrorHandler` | [formatError](/zh/web/errors) |
| `register` 插件树 | `WebApp` 的 `mount` 顺序 + 路由目录 |

先按 [快速安装](/zh/starting/installation) 建好 aomex 项目，首页能看到 `Hello World`，Docker 保持运行。整仓顺序见 [迁移指南总览](/zh/migrate/)。再打开原来的 Fastify 项目，先挑一条带 schema 的 GET。脚手架已写好 `src/web.ts`。迁的时候先加路由文件，确认 `mount` 末尾仍是 `routers('./src/routers')`。

## 应用入口对上 WebApp

Fastify：

```typescript
import Fastify from 'fastify';

const app = Fastify({ logger: true, trustProxy: true });

await app.register(corsPlugin);
await app.register(userRoutes, { prefix: '/users' });

await app.listen({ port: 3000, host: '0.0.0.0' });
```

aomex 必须传入 [`Logger`](/zh/core/logger) 实例。脚手架已经生成 `src/services/logger.service.ts`。下面仅作对照，不要覆盖脚手架文件：

```typescript
// 仅作对照。日常请改脚手架生成的 src/web.ts。
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code focus:7]
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [cors(), routers('./src/routers')],
});

app.listen(3000);
```

| Fastify | aomex |
| --- | --- |
| 内置 `logger: true` | 必填 Logger 实例（脚手架已生成） |
| `trustProxy` | `proxyIP`。本地可用 `detect`，生产改 `specify` |
| `register(plugin)` | `mount` 里的中间件或 `routers`。可复用能力改成 `@aomex/*` 包或本地中间件 |
| `register` 时的 `prefix` | `Router({ prefix })` |
| `close` 钩子 | 应用关停 + Service 释放 |

`pnpm start` 后首页仍是 `Hello World`。见 [Web 应用入口](/zh/web/)。

## 路由改成 Router 文件，并显式 send

Fastify 支持直接返回值，也支持 `route` 对象：

```typescript
app.get('/users', async () => {
  return [{ id: 1, name: 'Ada' }];
});

app.route({
  method: 'POST',
  url: '/users',
  schema: {
    body: {
      type: 'object',
      required: ['username'],
      properties: {
        username: { type: 'string', minLength: 2 },
      },
    },
  },
  handler: async (req, reply) => {
    reply.code(201);
    return req.body;
  },
});
```

aomex 不会把返回值自动当成响应体，必须 `ctx.send`。校验写在 mount 里。

新建 `src/routers/user.router.ts`：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  action: async (ctx) => {
    ctx.send([{ id: 1, name: 'Ada' }]);
  },
});

router.post('/', { // [!code focus:11]
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
      email: rule.email().optional(),
    }),
  ],
  action: async (ctx) => {
    ctx.send(201, ctx.body);
  },
});
```

自测：

```bash
curl -i http://localhost:3000/users
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"a"}'
```

前两条应成功；用户名太短应是 422。

| Fastify | aomex |
| --- | --- |
| `return data` / `reply.send(data)` | `ctx.send(data)` |
| `reply.code(201).send(data)` | `ctx.send(201, data)` |
| 同一路径登记多个方法 | 分别写 `router.get` / `router.post` |
| 封装路由的 plugin | 一个 `src/routers/*.router.ts` 文件 |

action 里只 `return` 数组的话，客户端拿不到 JSON。见 [接口路由](/zh/web/router)。

## JSON Schema 换成验证器

Fastify 用 JSON Schema 做运行时校验，TypeScript 类型往往还要再写一份接口。aomex 的 `rule` 同时负责检查和类型推导，并参与 OpenAPI。

Fastify 查询串：

```typescript
app.get('/users', {
  schema: {
    querystring: {
      type: 'object',
      properties: {
        page: { type: 'integer', minimum: 1, default: 1 },
        size: { type: 'integer', minimum: 5, maximum: 50, default: 10 },
      },
    },
  },
  handler: async (req) => {
    return { page: req.query.page, items: [] };
  },
});
```

把 `src/routers/user.router.ts` 的 `GET /` 换成：

```typescript
import { rule } from '@aomex/common';
import { body, query, Router } from '@aomex/web';

router.get('/', { // [!code focus:13]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      size: rule.int().min(5).max(50).default(10),
      keyword: rule.string().optional(),
    }),
  ],
  action: async (ctx) => {
    const { page, size, keyword } = ctx.query;
    ctx.send({ page, size, keyword, items: [] });
  },
});
```

```bash
curl -i "http://localhost:3000/users?page=2&size=10"
curl -i "http://localhost:3000/users?page=abc"
```

合法请求里 `page`、`size` 已是 number；`page=abc` 为 422。

| JSON Schema | aomex `rule` |
| --- | --- |
| `type: 'integer'` | `rule.int()` |
| `type: 'number'` | `rule.number()` |
| `type: 'string', format: 'email'` | `rule.email()` |
| `minLength` / `maxLength` | `.length({ min, max })` |
| `minimum` / `maximum` | `.min` / `.max` |
| `default` | `.default(…)` |
| 可选属性 | `.optional()` |
| `type: 'object', properties` | `rule.object({ … })` 或 `schema({ … })` |
| `type: 'array'` | `rule.array(…)`。根级数组正文见 [请求实体](/zh/web/body) |
| `oneOf` / `anyOf` | `rule.oneOf` / `rule.anyOf` |

复用字段表放到 `src/schemas/*.schema.ts`。见 [验证器](/zh/validators/) · [schema](/zh/validators/schema)。

路径参数：

```typescript
router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

记得在文件顶部加上 `params` 的 import。`/users/1` 应返回 `{"id":1}`。

Fastify 的 `schema.response` 对到 [response()](/zh/web/response)：它约束 `ctx.send` 并写进 OpenAPI，但不会替你真正发出响应。

## 钩子改成 mount

| Fastify 钩子 | aomex 怎么做 |
| --- | --- |
| `onRequest` | `WebApp` 或 Router 的 mount 里靠前的中间件 |
| `preParsing` / `preValidation` | 一般直接用 `body()` / `query()`，不必再拆一层 |
| `preHandler`（鉴权、挂用户） | 路由或 Router 的 `mount` |
| `preSerialization` / `onSend` | 中间件里 `await next()` 之后，或 envelope |
| `onResponse` | 访问日志等，见 [访问日志](/zh/web/middleware/access-log) |
| `onError` / `setErrorHandler` | [formatError](/zh/web/errors) |

`preHandler` 里做登录校验时，用 [`@aomex/auth`](/zh/web/auth/)。不要手写读取 `authorization` 头。脚手架默认会勾上 Bearer。创建时选了「无」的话：

```bash
pnpm add @aomex/auth
```

先用开发令牌，方便你马上验证：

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

应分别得到 401 和 200。策略细节见 [身份认证](/zh/web/auth/) · [Bearer 策略](/zh/web/auth/auth-bearer-strategy)。

## decorate 改挂到 ctx 或服务层

Fastify：

```typescript
app.decorate('db', db);
app.decorateRequest('requestId', '');

app.addHook('onRequest', async (req) => {
  req.requestId = crypto.randomUUID();
});
```

跟这一次请求有关的字段，用中间件挂到 ctx。登录态用上一节的 `@aomex/auth`。进程级客户端（数据库、Redis）放进 [服务层](/zh/core/service)，或用脚手架里已经生成的 `cache` / `prisma`。

请求编号示例。新建 `src/middleware/request-id.md.ts`：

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

然后在 `src/web.ts` 的 `mount` 里、`routers(...)` 前面加上 `withRequestId`。全站挂上后，保留文件末尾的 `declare module '@aomex/web'`。

`fastify-plugin` 封装的可复用能力：做成项目内 `src/middleware`，或独立包，导出中间件函数，在 `mount` 里调用。不必保留 Fastify 的 `register` 封装形式。Fastify 插件也不能原样放进 aomex 的 `mount`。

## 响应和错误怎么写

| Fastify | aomex |
| --- | --- |
| `return data` | `ctx.send(data)` |
| `reply.send(data)` | `ctx.send(data)` |
| `reply.code(404).send(...)` | `ctx.throw(404, '…')` |
| `reply.redirect('/x')` | `ctx.redirect('/x')` |
| `setErrorHandler` | `formatError` |
| 校验错误的默认形态 | 框架返回 422。对外信封用 formatError 和 language |

把按 id 取用户写成可验证版本。将下面内容合并进 `src/routers/user.router.ts`：

```typescript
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

应分别得到 200、404 和 422。

## 静态资源、限流、压缩

| Fastify 生态 | aomex |
| --- | --- |
| `@fastify/static` | [静态文件](/zh/web/middleware/serve-static) |
| `@fastify/cors` | [CORS](/zh/web/middleware/cors) |
| `@fastify/rate-limit` | [请求限速](/zh/web/security/rate-limit) |
| `@fastify/compress` | [压缩](/zh/web/middleware/compress) |
| `@fastify/swagger` | [生成 OpenAPI](/zh/openapi/) + 文档 UI 包 |

挂进 `WebApp` 的 `mount` 时：跨域、日志靠前，`routers` 靠后。生产环境的按 IP 限流和压缩，通常优先放在 Nginx，而不是 Node 进程里。校验规则见 [验证器](/zh/validators/)。其它框架的对照见 [迁移指南总览](/zh/migrate/)。
