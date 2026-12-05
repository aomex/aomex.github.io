---
outline: deep
---

# 从 Koa 迁移

Koa 的洋葱中间件和 `ctx` 与 aomex 最接近：你已经习惯 `await next()`。迁过来时重点不是「再学一套 ctx」，而是——

- 响应用 `ctx.send`，不要再 `ctx.body = …`
- 校验进路由 mount，不要在 action 里 `Number(ctx.query.page)`
- 往 ctx 挂字段时写上 `middleware.web<{ … }>` 泛型，类型才会流向 action
- 用 `routers('./src/routers')` 按文件挂路由，代替手写 `app.use(router.routes())` 清单

共性心智见 [迁移指南总览](/zh/migrate/)。若还没有 aomex 项目，先走 [快速安装](/zh/starting/installation)。

## 这一页带你做什么

1. 把 `new Koa()` 换成带必填项的 `WebApp`
2. 把 `@koa/router` 迁成 aomex `Router` + 目录扫描
3. 对照中间件挂载层级与 Props 类型
4. 用 `query` / `body` / `params` 换掉手写 parse
5. 对齐 `ctx.throw` / 响应写法，并处理全局错误信封

## 应用入口

Koa：

```typescript
import Koa from 'koa';
import bodyParser from 'koa-bodyparser';

const app = new Koa();
app.proxy = true;
app.use(bodyParser());
app.listen(3000);
```

aomex：

```typescript
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  // [!code focus:5]
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' }, // 本地；生产常用 mode: 'specify'
  mount: [routers('./src/routers')],
});

app.listen(3000);
```

| Koa                           | aomex                                 | 说明                                                                         |
| ----------------------------- | ------------------------------------- | ---------------------------------------------------------------------------- |
| `app.proxy = true`            | `proxyIP`                             | `detect` 方便本地；生产按反代层数用 `specify` + `header` + `hops`            |
| `koa-bodyparser` / `koa-body` | 路由 [body()](/zh/web/body)           | 按接口声明；整站上限 `body.payload.maxSize`                                  |
| `app.on('error', …)`          | `app.on('error')` + 默认打到 `logger` | 改对外错误 JSON 用 [formatError](/zh/web/errors)，别只在 error 事件里改 body |
| 自管 SIGTERM                  | 应用关停链路                          | 见 [Web 应用入口](/zh/web/)                                                  |

`language` 管的是校验失败等**框架文案**，不是业务 i18n——业务词条见 [业务国际化](/zh/advanced/i18n)。

## 路由注册

`@koa/router`：

```typescript
import Router from '@koa/router';

const router = new Router({ prefix: '/users' });

router.get('/', async (ctx) => {
  ctx.body = [{ id: 1, name: 'Ada' }];
});

router.get('/:id', async (ctx) => {
  ctx.body = { id: ctx.params.id };
});

app.use(router.routes()).use(router.allowedMethods());
```

aomex——每个文件导出一个 `Router`，响应必须 `ctx.send`：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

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
```

挂到应用：

```typescript
mount: [routers('./src/routers')],
```

| `@koa/router`                                     | aomex                                    |
| ------------------------------------------------- | ---------------------------------------- |
| `prefix` 选项                                     | `Router({ prefix })`                     |
| `router.use(middleware)`                          | `Router({ mount: [...] })`               |
| 单条 `router.get(path, mw1, mw2, handler)`        | 对象形式：`mount: [mw1, mw2]` + `action` |
| `allowedMethods()`                                | 未允许的方法由框架处理；不必单独挂一层   |
| 多路由 `app.use(a.routes()); app.use(b.routes())` | 目录扫描，或 `routers([a, b])`           |

细则见 [接口路由](/zh/web/router)。

## 中间件：很像，类型要声明

签名仍是 `(ctx, next)`，记得 `await next()`。和 Koa 最大的工程差异是：**Props 泛型**——只赋值不写泛型，运行时有字段，TypeScript 当它不存在。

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

挂载层级与 Koa 对照：

| Koa                             | aomex                           |
| ------------------------------- | ------------------------------- |
| `app.use(...)`                  | `WebApp.mount`                  |
| `router.use(...)`               | `Router({ mount: [...] })`      |
| `router.get(path, mw, handler)` | 该路由对象的 `mount` + `action` |

全站示例：

```typescript
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { withRequestId } from '@/middlewares/request-id';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    // [!code focus:4]
    cors(),
    withRequestId,
    routers('./src/routers'),
  ],
});
```

全局 mount 往 ctx 挂了字段时，还要在入口写 `declare module '@aomex/web'`，全站类型才能看见——见 [Web 应用入口](/zh/web/) 的提示。中间件专页：[中间件](/zh/core/middleware)。

::: tip
若你已有「只读 header、写 log、不赋 `ctx.body`」的 Koa 中间件，迁逻辑时往往只改：读字段名（`ctx.request.headers`）+ 导出为 `middleware.web`。真正费事的是把散落在 action 里的校验收进 `rule`。
:::

## 输入校验：别再在 action 里 parse

Koa 里常见：

```typescript
router.get('/', async (ctx) => {
  const page = Number(ctx.query.page) || 1;
  ctx.body = { page, items: [] };
});

router.post('/', async (ctx) => {
  const body = ctx.request.body as { username?: string };
  if (!body.username || body.username.length < 2) {
    ctx.throw(400, 'username invalid');
  }
  ctx.body = { username: body.username };
  ctx.status = 201;
});
```

改成 mount 上的验证器：

```typescript
import { rule } from '@aomex/common';
import { body, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  // [!code focus:12]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      keyword: rule.string().optional(),
    }),
  ],
  action: async (ctx) => {
    const { page, keyword } = ctx.query;
    ctx.send({ page, keyword, items: [] });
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

这时 `ctx.query.page` 是 number；`default(1)` 让缺省时类型上仍是必填 number。没挂 `query()` 时只有较宽的 `ctx.request.query`，别当可信输入。

| 需求        | 文档                            |
| ----------- | ------------------------------- |
| 查询串      | [查询字符串](/zh/web/query)     |
| JSON / 表单 | [请求实体](/zh/web/body)        |
| `:id`       | [路径参数](/zh/web/params)      |
| 上传        | [文件上传](/zh/web/attach)      |
| 复用字段表  | [schema](/zh/validators/schema) |

## 响应与错误

| Koa                                 | aomex                                       |
| ----------------------------------- | ------------------------------------------- |
| `ctx.body = data`                   | `ctx.send(data)`                            |
| `ctx.status = 201; ctx.body = data` | `ctx.send(201, data)`                       |
| `ctx.status = 204`                  | `ctx.send(204)`                             |
| `ctx.throw(404, 'msg')`             | `ctx.throw(404, 'msg')`（保持）             |
| `ctx.redirect('/x')`                | `ctx.redirect('/x')`                        |
| `ctx.set('X-Foo', '1')`             | 按响应 API / 中间件设置头（以类型提示为准） |
| `app.on('error')` 里拼 JSON         | 优先 [formatError](/zh/web/errors)          |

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

::: warning
只写 `ctx.body = …` 在 aomex **不会**按你在 Koa 里的习惯出站。统一改成 `ctx.send` / `ctx.throw` / `ctx.redirect`，类型与 OpenAPI 才能跟上。
:::

成功体形状要进文档时用 [response()](/zh/web/response)；整站套 `{ code, data }` 用 [envelope](/zh/web/envelope)。

## 状态与会话、鉴权

Koa 里 `koa-session`、自研 JWT 中间件，对到 [`@aomex/auth`](/zh/plugins/auth)（Bearer / Session / JWT / API Key），不要继续 `app.use` 一套手写验 token：

```typescript
// src/middleware/auth.ts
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
import { auth } from '@/middleware/auth.js';

export const router = new Router({
  // [!code focus:3]
  prefix: '/admin',
  mount: [auth.authenticate('bearer')],
});
```

CORS、压缩、Helmet、限流等用对应 `@aomex/*` 包，挂法与 Koa `app.use(cors())` 类似，但实例来自 aomex 包而不是随意 `npm` 的 Koa 中间件。

## 服务层

Koa 项目常把数据访问直接写在路由文件或 `ctx.state`。迁到 aomex 后，建议收进 `Service` + `combineServices`，让 Console / Cron 也能 `await services.user.find`：

```typescript
import { Router } from '@aomex/web';
import { services } from '@/services';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  action: async (ctx) => {
    // [!code focus:3]
    const items = await services.user.findAll();
    ctx.send(items);
  },
});
```

见 [服务层](/zh/core/service)。

## 接下来

1. [Web 应用入口](/zh/web/) — logger / language / proxyIP / 关停
2. [接口路由](/zh/web/router) — 方法级与路由级 mount
3. [验证器](/zh/validators/) — 替代手写 parse
4. [中间件](/zh/core/middleware) — Props、skip、dependsOn
5. [服务层](/zh/core/service) — 与 Web / Console 共用
6. [迁移指南总览](/zh/migrate/)
