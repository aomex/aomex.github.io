---
outline: deep
---

# 从 Fastify 迁移

Fastify 强调插件封装、JSON Schema 校验和钩子生命周期。迁到 aomex 时：

| Fastify                            | aomex                                               |
| ---------------------------------- | --------------------------------------------------- |
| `fastify.get` / `route`            | `Router` + `action` + `ctx.send`                    |
| 路由 `schema.querystring` / `body` | mount 上的 `query()` / `body()` + `rule`            |
| `preHandler` / `onRequest`         | 同级或外层 `mount` 中间件                           |
| `fastify-plugin` + `decorate`      | `middleware.web<{…}>` 或 [服务层](/zh/core/service) |
| `setErrorHandler`                  | [formatError](/zh/web/errors)                       |
| `register` 插件树                  | `WebApp.mount` 顺序 + 路由目录                      |

共性心智见 [迁移指南总览](/zh/migrate/)。若还没有 aomex 项目，先走 [快速安装](/zh/starting/installation)。

## 这一页带你做什么

1. 用 `WebApp` 起服，代替 `Fastify()` + `listen`
2. 把一条带 schema 的路由改成 `rule` + mount
3. 对照 `preHandler` 与三层 mount
4. 把插件装饰迁成中间件或 services
5. 对齐 `reply.send` / 错误处理与 OpenAPI

## 应用入口

```typescript
import Fastify from 'fastify';

const app = Fastify({ logger: true, trustProxy: true });

await app.register(corsPlugin);
await app.register(userRoutes, { prefix: '/users' });

await app.listen({ port: 3000, host: '0.0.0.0' });
```

aomex：

```typescript
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  // [!code focus:8]
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [cors(), routers('./src/routers')],
});

app.listen(3000);
```

| Fastify                   | aomex                                                           |
| ------------------------- | --------------------------------------------------------------- |
| 内置 `logger: true`       | 必填 [`Logger`](/zh/core/logger) 实例（脚手架已生成）           |
| `trustProxy`              | `proxyIP`（生产用 `specify`）                                   |
| `register(plugin)`        | `mount` 里的中间件 / `routers`；业务插件改成包或本地 middleware |
| `prefix` 在 register 选项 | `Router({ prefix })`                                            |
| `close` 钩子              | 应用关停 + Service `onDestroy`                                  |

见 [Web 应用入口](/zh/web/)。

## 路由注册

Fastify 支持函数式与 `route` 对象：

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

aomex——**返回值不会自动当响应体**，要 `ctx.send`；schema 进 mount：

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

router.post('/', {
  // [!code focus:12]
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

| Fastify                            | aomex                               |
| ---------------------------------- | ----------------------------------- |
| `return data` / `reply.send(data)` | `ctx.send(data)`                    |
| `reply.code(201).send(data)`       | `ctx.send(201, data)`               |
| `method: ['GET','HEAD']`           | 分别注册或按框架支持的方法 API      |
| 封装路由的 plugin                  | 一个 `src/routers/*.router.ts` 文件 |

见 [接口路由](/zh/web/router)。

## JSON Schema → 验证器

Fastify 用 AJV + JSON Schema，类型往往要再声明一份 TypeScript 接口。aomex 的 `rule` **同时**负责运行时校验与类型推导，并参与 OpenAPI。

查询串对照：

```typescript
// Fastify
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

```typescript
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

// [!code focus:13]
router.get('/', {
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

| JSON Schema                       | aomex `rule`                                           |
| --------------------------------- | ------------------------------------------------------ |
| `type: 'integer'`                 | `rule.int()`                                           |
| `type: 'number'`                  | `rule.number()`                                        |
| `type: 'string', format: 'email'` | `rule.email()`                                         |
| `minLength` / `maxLength`         | `.length({ min, max })` 等                             |
| `minimum` / `maximum`             | `.min` / `.max`                                        |
| `default`                         | `.default(…)`                                          |
| 可选属性                          | `.optional()`                                          |
| `type: 'object', properties`      | `rule.object({ … })` 或 `schema({ … })`                |
| `type: 'array'`                   | `rule.array(…)`；根级数组体见 [请求实体](/zh/web/body) |
| `oneOf` / `anyOf`                 | `rule.oneOf` / `rule.anyOf`                            |

复用字段表放 `src/schemas/*.schema.ts`。见 [验证器](/zh/validators/) · [schema](/zh/validators/schema)。

路径参数：

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

Fastify 的 `schema.response` 对到 [response()](/zh/web/response)：约束 `ctx.send` 并写进 OpenAPI，不代替真正发送。

## 钩子 → mount

| Fastify 钩子                   | aomex 怎么做                                      |
| ------------------------------ | ------------------------------------------------- |
| `onRequest`                    | `WebApp.mount` 或 Router mount 靠前的中间件       |
| `preParsing` / `preValidation` | 一般直接用 `body()`/`query()`；少需再拆           |
| `preHandler`（鉴权、赋用户）   | 路由 / Router 的 `mount`                          |
| `preSerialization` / `onSend`  | `await next()` 之后，或 envelope                  |
| `onResponse`                   | 访问日志等；见 [访问日志](/zh/web/middleware/access-log) |
| `onError` / `setErrorHandler`  | [formatError](/zh/web/errors)                     |

`preHandler` 里做登录校验时，用 [`@aomex/auth`](/zh/web/auth/)，不要手写读 `authorization` / 自定义角色头：

```typescript
// src/middleware/auth.md.ts
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';

export const auth = new Auth({
  strategies: {
    bearer: new AuthBearerStrategy({
      onLoaded: async (token) => {
        const user = await findUserByToken(token);
        return user ?? false; // false → 401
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
  // [!code focus:3]
  prefix: '/admin',
  mount: [auth.authenticate('bearer')],
});

router.get('/stats', {
  action: async (ctx) => {
    ctx.send({ user: ctx.auth.bearer.data });
  },
});
```

策略细节与 `authorize` 见 [身份认证](/zh/web/auth/) · [Bearer 策略](/zh/web/auth/auth-bearer-strategy)。

## 插件与 decorate

Fastify：

```typescript
app.decorate('db', db);
app.decorateRequest('requestId', '');

app.addHook('onRequest', async (req) => {
  req.requestId = crypto.randomUUID();
});
```

aomex 常见两种落点：

1. **请求相关字段** → `middleware.web<{ … }>` 挂到 ctx（登录态用上一节的 `@aomex/auth`，不要再手写一套）
2. **进程级客户端**（DB、Redis）→ [服务层](/zh/core/service) 或 `registerLifecycle`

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

`fastify-plugin` 封装的可复用能力：做成项目内 `src/middleware` 或独立 npm，导出中间件工厂，在 `mount` 里调用——不必保留 Fastify 的 `register` 封装形态。

## 响应与错误

| Fastify                     | aomex                                       |
| --------------------------- | ------------------------------------------- |
| `return data`               | `ctx.send(data)`                            |
| `reply.send(data)`          | `ctx.send(data)`                            |
| `reply.code(404).send(...)` | `ctx.throw(404, '…')`                       |
| `reply.redirect('/x')`      | `ctx.redirect('/x')`                        |
| `setErrorHandler`           | `formatError`                               |
| 验证错误默认形态            | 框架 422；对外信封用 formatError / language |

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';
import { services } from '@/services';

const router = new Router({ prefix: '/users' });

router.get('/:id', {
  // [!code focus:11]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const user = await services.user.findById(ctx.params.id);
    if (!user) {
      return ctx.throw(404, '用户不存在');
    }
    ctx.send(user);
  },
});
```

## 静态资源、限流、压缩

| Fastify 生态          | aomex                                |
| --------------------- | ------------------------------------ |
| `@fastify/static`     | [静态文件](/zh/web/middleware/serve-static) |
| `@fastify/cors`       | [CORS](/zh/web/middleware/cors)             |
| `@fastify/rate-limit` | [请求限速](/zh/web/security/rate-limit)   |
| `@fastify/compress`   | [压缩](/zh/web/middleware/compress)         |
| `@fastify/swagger`    | [生成 OpenAPI](/zh/openapi/) + UI 包 |

挂进 `WebApp.mount` 时注意顺序：跨域 / 日志靠前，`routers` 靠后。

## 接下来

1. [验证器](/zh/validators/) — 替代 JSON Schema 双份维护
2. [接口路由](/zh/web/router) — 替代 `route` / 插件内路由
3. [中间件](/zh/core/middleware) — 替代 preHandler 链
4. [服务层](/zh/core/service) — 替代 decorate 的进程级客户端
5. [生成 OpenAPI](/zh/openapi/) — 从 rule / response 推导
6. [迁移指南总览](/zh/migrate/)
