---
outline: deep
---

# 从 Express 迁移

把 Express 里「`app.get` + `req` / `res` / `next`」的写法对到 aomex：入口换成 `WebApp`，路由拆到 `Router` 文件，校验进 mount，响应用 `ctx.send`。查库、算价等业务函数多数可以直接 `import` 进 action 或收进 [服务层](/zh/core/service)。

共性心智与推荐顺序见 [迁移指南总览](/zh/migrate/)。若还没有 aomex 项目，先走 [快速安装](/zh/starting/installation)。

## 这一页带你做什么

1. 用 `WebApp` 代替 `express()` + `listen`
2. 把一条 `app.get` 写成 `src/routers` 里的 action
3. 用 `query()` / `body()` / `params()` 换掉手写 parse
4. 把 `(req, res, next)` 中间件改成 `middleware.web`
5. 用 `ctx.send` / `ctx.throw` 对齐 `res.json` / `next(err)`

## 应用入口

Express 常见是创建 `app`、挂全局中间件、再 `listen`：

```typescript
import express from 'express';

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.listen(3000);
```

aomex 里用 `new WebApp`。**logger、language、proxyIP 三个必填**——漏一个编译器就会报错。路由通过 `mount` 挂上，而不是 `app.use('/users', userRouter)` 散落调用：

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

| Express                     | aomex                                               | 说明                                                              |
| --------------------------- | --------------------------------------------------- | ----------------------------------------------------------------- |
| `express.json()`            | 路由上的 [body()](/zh/web/body)                     | 按接口声明解析；整站体积上限用 `WebApp` 的 `body.payload.maxSize` |
| `app.set('trust proxy', …)` | `proxyIP`                                           | 决定 `ctx.request.ip`；生产别用可伪造的 detect 凑合               |
| `morgan` / 自写 access log  | [访问日志](/zh/plugins/access-log) 等，挂进 `mount` | 顺序在 `routers` 前                                               |
| 进程收到 SIGTERM 自己收尾   | 应用关停 + 服务 `onDestroy`                         | 见 [Web 应用入口](/zh/web/) · [服务层](/zh/core/service)          |

本地试跑：

```bash
node --import tsx/esm --watch src/web.ts
```

## 路由注册

Express 可以把处理函数直接挂在 `app` 上，或拆 `express.Router()`：

```typescript
import { Router } from 'express';

const users = Router();
users.get('/', async (req, res) => {
  res.json([{ id: 1, name: 'Ada' }]);
});
app.use('/users', users);
```

aomex 约定：**一个领域一个 `*.router.ts` 文件**，导出 `Router`，再用 `routers('./src/routers')` 扫目录挂上（测试时可传实例数组；只有 `*.router.ts` 会被扫到）：

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  // [!code focus:5]
  action: async (ctx) => {
    ctx.send([{ id: 1, name: 'Ada' }]);
  },
});
```

```typescript
import { routers, WebApp } from '@aomex/web';

new WebApp({
  // logger、language、proxyIP …
  mount: [routers('./src/routers')], // [!code highlight]
});
```

| Express                           | aomex                                                       |
| --------------------------------- | ----------------------------------------------------------- |
| `Router({ mergeParams })`         | 路径参数在**本条**路由的 `params()` 里声明                  |
| `router.route('/x').get().post()` | 分别 `router.get` / `router.post`                           |
| `app.use('/v1', v1Router)`        | `new Router({ prefix: '/v1' })` 或多个前缀文件              |
| 404 兜底中间件                    | 未匹配路由由框架处理；业务「找不到资源」用 `ctx.throw(404)` |

方法级与路由级 mount、文档字段、禁用路由等见 [接口路由](/zh/web/router)。

## 读请求：headers、IP、原始 query

迁中间件或日志时，字段名会对一下：

| Express                       | aomex（常见）                                                                 |
| ----------------------------- | ----------------------------------------------------------------------------- |
| `req.method` / `req.url`      | `ctx.request.method` / 路径相关字段（以类型提示为准）                         |
| `req.headers['x-request-id']` | `ctx.request.headers['x-request-id']`                                         |
| `req.ip`                      | `ctx.request.ip`（依赖 `proxyIP`）                                            |
| `req.query`（未校验）         | 业务输入用挂了 `query()` 之后的 `ctx.query`；原始宽类型在 `ctx.request.query` |
| `req.params`                  | 挂了 `params()` 之后的 `ctx.params`                                           |
| `req.body`                    | 挂了 `body()` 之后的 `ctx.body`                                               |

::: warning
没挂 `query()` / `body()` / `params()` 时，不要把 `ctx.request.*` 当已经校验过的业务输入——类型宽、也不会自动 400。
:::

## 输入校验

Express 本身不校验。常见是手写，或挂 Zod / celebrate / express-validator：

```typescript
app.get('/users', async (req, res) => {
  const page = Number(req.query.page) || 1;
  const size = Math.min(Number(req.query.size) || 10, 50);
  res.json({ page, size, items: [] });
});

app.post('/users', async (req, res) => {
  const username = String(req.body?.username ?? '');
  if (username.length < 2) {
    res.status(400).json({ message: 'username invalid' });
    return;
  }
  res.status(201).json({ username });
});
```

在 aomex 里把规则挂到路由 mount；过关后类型收窄，失败自动 **400**，**不进 action**：

```typescript
import { rule } from '@aomex/common';
import { body, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  // [!code focus:14]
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

router.post('/', {
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
      age: rule.int().min(0).max(150).optional(),
    }),
  ],
  action: async (ctx) => {
    const { username, age } = ctx.body;
    ctx.send(201, { username, age });
  },
});
```

路径参数同样先验：

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/:id', {
  // [!code focus:8]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

多条列表接口共用分页时，抽到 `src/schemas/*.schema.ts` 再 `query(listQuerySchema)`。见 [查询字符串](/zh/web/query) · [请求实体](/zh/web/body) · [路径参数](/zh/web/params) · [验证器](/zh/validators/)。

文件上传在 Express 常用 multer；aomex 用 [文件上传 attach](/zh/web/attach)（`rule.file()`），不要再给同一条路由套一层 multer。

## 中间件

Express 是 `(req, res, next)`；出错常 `next(err)`。aomex 是洋葱模型 `(ctx, next)`：**务必 `await next()`**，业务拒绝用 `ctx.throw` / throw，不要靠 `next(err)`。

Express：

```typescript
function requestId(req, res, next) {
  req.requestId = crypto.randomUUID();
  next();
}
app.use(requestId);
```

aomex——往 ctx 挂字段时用泛型声明，后面的 action 才能补全：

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

挂到全站（放在 `routers` 前）：

```typescript
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middlewares/request-id';
import { logger } from '@/services/logger.service';

const app = new WebApp({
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

一组资源要登录时，用 [`@aomex/auth`](/zh/plugins/auth)（别再挂自研 JWT / 只认自定义头的 Express 中间件）：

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

| 挂哪儿              | 什么时候                                        |
| ------------------- | ----------------------------------------------- |
| `WebApp.mount`      | CORS、访问日志、requestId、formatError          |
| `Router({ mount })` | `/admin` 整组要登录（上例）                     |
| 单条路由的 `mount`  | 本条独有的 body/query，或 `auth.authorize(...)` |

更多层级、`.skip`、类型合并见 [中间件](/zh/core/middleware)。策略说明见 [身份认证](/zh/plugins/auth)。

::: warning
不要把 Express 中间件原样 `mount: [expressCors()]` 塞进 aomex——签名是 `req/res/next`，也没有 Props 合并。改写成 `middleware.web`，或在包装函数里读 `ctx.request`、调 `ctx.send`。官方 CORS / Helmet / 压缩等直接装对应 `@aomex/*` 包。
:::

## 响应与错误

| Express                                    | aomex                                                          |
| ------------------------------------------ | -------------------------------------------------------------- |
| `res.json(data)`                           | `ctx.send(data)`（默认 200）                                   |
| `res.status(201).json(data)`               | `ctx.send(201, data)`                                          |
| `res.sendStatus(204)`                      | `ctx.send(204)`                                                |
| `res.type('html').send(html)`              | 按 [约束响应](/zh/web/response) 的能力发送；优先明确状态与类型 |
| `res.redirect(302, '/x')`                  | `ctx.redirect('/x')`（省略状态码时默认 302）                   |
| `next(err)` / `res.status(404).json(...)`  | `ctx.throw(404, '未找到')`                                     |
| 中央 `app.use((err, req, res, next) => …)` | [formatError](/zh/web/errors)                                  |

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

统一错误 JSON 信封：把 `formatError` 挂在 `routers` **外面、靠前**。需要约束成功体并写进 OpenAPI 时再挂 [response()](/zh/web/response)。

## 异步与错误传播

Express 4 里 async 抛错经常要靠包装函数或 `express-async-errors`，否则变成未处理 rejection。aomex 的 action / 中间件按 Promise 传播；未捕获会进应用错误处理并打到 `logger`。

| 场景                 | 建议                                           |
| -------------------- | ---------------------------------------------- |
| 资源不存在、权限不足 | `ctx.throw(404                                 | 403, '…')` |
| 校验失败             | 交给 `query`/`body`/`params`，不必手写 400     |
| 编程错误、驱动异常   | 可抛 Error，由框架记 5xx；别把堆栈返回给客户端 |

## 静态文件与跨域

| Express                    | aomex                                |
| -------------------------- | ------------------------------------ |
| `express.static('public')` | [静态文件](/zh/plugins/serve-static) |
| `cors` 包                  | [跨域 CORS](/zh/plugins/cors)        |

都挂进 `WebApp.mount`（或需要的 Router），注意与 `routers` 的顺序。

## 和 Console 一起迁

Express 项目里常有 `scripts/migrate.js`、独立的 `bin/`。aomex 可以把这些做成 [Console 指令](/zh/console/)，与 Web **共用** `services` / `schemas`，避免两套校验与数据访问。定时任务见 [Cron](/zh/plugins/cron)。

## 接下来

1. [Web 应用入口](/zh/web/) — 必填项、mount 顺序、关停、body 上限
2. [接口路由](/zh/web/router) — prefix、方法级 mount、docs
3. [验证器](/zh/validators/) — `rule.*` 怎么收窄类型
4. [服务层](/zh/core/service) — 把查库从 action 挪出去
5. [身份认证](/zh/plugins/auth) — 替代自研 JWT 中间件
6. 其它框架对照见 [迁移指南总览](/zh/migrate/)
