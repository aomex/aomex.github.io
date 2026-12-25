---
outline: deep
---

# 从 Express 迁移

[Express](https://expressjs.com/) 是常见的 Node.js HTTP 框架：你用 `app.get` 登记路径，在 `(req, res, next)` 里读请求、写响应。这一页把这种写法对到 aomex：入口换成 `WebApp`，路由拆到 `Router` 文件，校验放进 mount，响应用 `ctx.send`。查库、算价等业务函数多数可以直接在 action 里调用，或收进 [服务层](/zh/core/service)。

整仓怎么排顺序，见 [迁移指南总览](/zh/migrate/)。

先按 [快速安装](/zh/starting/installation) 建好 aomex 项目，确认 `http://localhost:3000` 能看到 `Hello World`，Docker 保持运行。再打开原来的 Express 项目，挑一条最简单的 GET 当第一刀。脚手架已经写好 `src/web.ts` 里的 logger、language、proxyIP。迁的过程中先不要删这三项——漏一项，TypeScript 会报错，服务也起不来。

## 应用入口对上 WebApp

Express 常见写法是创建 `app`、挂全局中间件、再 `listen`：

```typescript
import express from 'express';

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.listen(3000);
```

aomex 里用 `new WebApp`。**logger、language、proxyIP 三个必填**。路由通过 `mount` 挂上，而不是到处调用 `app.use('/users', userRouter)`。

打开脚手架生成的 `src/web.ts`，你会看到类似结构（中间件多少取决于你创建时的选项）。迁路由时，先确认最后有这一项：

```typescript
mount: [routers('./src/routers')],
```

下面是一份最小可对照的入口，方便你看清三件必填项。脚手架文件比这更完整，日常以脚手架文件为准，不要整文件覆盖掉已挂好的 CORS、错误格式等中间件。

```typescript
// 仅作对照。日常请改脚手架生成的 src/web.ts，不要用这份覆盖它。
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

| Express | aomex | 说明 |
| --- | --- | --- |
| `express.json()` | 路由上的 [body()](/zh/web/body) | 按接口声明解析。整站体积上限用 `WebApp` 的 `body.payload.maxSize` |
| `app.set('trust proxy', …)` | `proxyIP` | 决定 `ctx.request.ip`。本地可用 `detect`；生产按反向代理层数改成 `specify` |
| `morgan` / 自写访问日志 | [访问日志](/zh/web/middleware/access-log) | 挂进 `mount`，顺序放在 `routers` 前面 |
| 进程收到 SIGTERM 自己收尾 | 应用关停 + 服务释放 | 见 [Web 应用入口](/zh/web/) · [服务层](/zh/core/service) |

`language` 管的是校验失败等框架提示文案，页面上的业务多语言见 [业务国际化](/zh/advanced/i18n)。`proxyIP: { mode: 'detect' }` 方便本地。生产环境如果前面有 Nginx，继续用 detect 时，客户端可以伪造转发头，日志和风控里的 IP 会不准。生产写法见 [Web 应用入口](/zh/web/)。保持 `pnpm start` 运行，浏览器仍能打开首页的 `Hello World`，说明入口没坏。

## 把一条 GET 写成 Router 文件

Express 可以把处理函数直接挂在 `app` 上，或拆 `express.Router()`：

```typescript
import { Router } from 'express';

const users = Router();
users.get('/', async (req, res) => {
  res.json([{ id: 1, name: 'Ada' }]);
});
app.use('/users', users);
```

aomex 约定一个领域一个 `*.router.ts` 文件，导出名为 `router` 的 Router。`routers('./src/routers')` 会扫描这个目录。文件名不对、或没有导出 Router 时，这条路径不会出现。

新建 `src/routers/user.router.ts`，贴进：

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:5]
  action: async (ctx) => {
    ctx.send([{ id: 1, name: 'Ada' }]);
  },
});
```

`prefix: '/users'` 相当于 Express 的 `app.use('/users', users)`。文件里的 `'/'` 最终路径就是 `/users`。

如果 `pnpm start` 正在跑，保存后一般会重载。浏览器打开 [http://localhost:3000/users](http://localhost:3000/users)，应看到：

```json
[{ "id": 1, "name": "Ada" }]
```

也可用：

```bash
curl -i http://localhost:3000/users
```

| Express | aomex |
| --- | --- |
| `Router({ mergeParams: true })` | 路径参数在本条路由的 `params()` 里声明 |
| `router.route('/x').get().post()` | 分别写 `router.get` / `router.post` |
| `app.use('/v1', v1Router)` | `new Router({ prefix: '/v1' })`，或多个带前缀的文件 |
| 404 兜底中间件 | 未匹配的路径由框架处理。业务上「找不到这条数据」用 `ctx.throw(404, '…')` |

写成 `export const users = new Router()` 时，扫描时认不到，访问 `/users` 会 404。漏写 `ctx.send`，客户端拿不到 JSON。方法级与路由级 mount、文档字段、临时关掉某条路由，见 [接口路由](/zh/web/router)。

## 请求字段在 ctx 的哪一侧

迁中间件或日志时，按这张表找字段：

| Express | aomex |
| --- | --- |
| `req.method` / `req.url` | `ctx.request.method` / `ctx.request.url` |
| `req.headers['x-request-id']` | `ctx.request.headers['x-request-id']` |
| `req.ip` | `ctx.request.ip`（受 `proxyIP` 影响） |
| `req.query`（未校验） | 业务输入用挂了 `query()` 之后的 `ctx.query`。原始值在 `ctx.request.query` |
| `req.params` | 挂了 `params()` 之后的 `ctx.params` |
| `req.body` | 挂了 `body()` 之后的 `ctx.body` |

没挂 `query()` / `body()` / `params()` 时，不要把 `ctx.request.*` 当成已经检查过的业务输入。那些值类型很宽，也不会自动返回 422。

## 手写解析换成路由上的校验

Express 本身不校验。常见是手写，或再挂别的校验库：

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

在 aomex 里把规则挂到路由的 mount。检查通过后类型会收窄；失败自动 **422**，不会进入 action。

把 `src/routers/user.router.ts` 整文件换成：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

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

自测：

```bash
curl -i "http://localhost:3000/users"
curl -i "http://localhost:3000/users?page=2&size=10"
curl -i "http://localhost:3000/users?page=abc"
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"a"}'
```

不带参数时 `page` 为 `1`；`page=abc` 为 422；合法 POST 为 201；用户名太短为 422。

路径参数同样先检查。把下面这段追加进同一个路由文件：

```typescript
router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

同时在文件顶部的 import 里加上 `params`：

```typescript
import { body, params, query, Router } from '@aomex/web';
```

访问 `/users/1` 应返回 `{"id":1}`；访问 `/users/abc` 应是 422。

多条列表接口共用分页时，抽到 `src/schemas/*.schema.ts` 再 `query(listQuerySchema)`。见 [查询字符串](/zh/web/query) · [请求实体](/zh/web/body) · [路径参数](/zh/web/params) · [验证器](/zh/validators/)。文件上传在 Express 里常用 multer；aomex 用 [文件上传 attach](/zh/web/attach)（`rule.file()`）。不要给同一条路由再套一层 multer。

## Express 中间件改成 `(ctx, next)`

Express 中间件是 `(req, res, next)`，出错常调用 `next(err)`。aomex 是 `(ctx, next)`：后面的逻辑要继续跑时，必须 `await next()`。业务拒绝用 `ctx.throw`，不要再走 `next(err)`。

Express：

```typescript
function requestId(req, res, next) {
  req.requestId = crypto.randomUUID();
  next();
}
app.use(requestId);
```

aomex：往 ctx 挂字段时，用泛型声明字段名和类型，后面的 action 才能补全。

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

挂到全站时，打开 `src/web.ts`，在现有 `mount` 数组里、`routers('./src/routers')` 前面加上 `withRequestId`。不要删掉脚手架已有的其它项。完整最小对照如下：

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

全站挂上、并且往 ctx 加了字段之后，还要在 `src/web.ts` 保留脚手架里的 `declare module '@aomex/web'`，否则运行时有 `ctx.requestId`，编辑器却不认识。见 [Web 应用入口](/zh/web/)。

一组资源要登录时，用 [`@aomex/auth`](/zh/web/auth/)。不要继续挂自研 JWT、或只认自定义头的 Express 中间件。脚手架默认会勾上 Bearer，这时 `@aomex/auth` 已经装好。创建时选了「无」的话，在项目根目录执行：

```bash
pnpm add @aomex/auth
```

为了你能立刻用 curl 验证，下面的 `onLoaded` 先认一个写死的开发令牌。接上真实用户表后，再改成查库。

如果 `src/middleware/auth.md.ts` 已存在，按下面内容改；不存在就新建：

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

新建 `src/routers/admin.router.ts`：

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

自测：

```bash
curl -i http://localhost:3000/admin/stats
curl -i http://localhost:3000/admin/stats \
  -H 'Authorization: Bearer dev-token'
```

第一条应是 401，第二条应是 200，并带回用户对象。

| 挂哪儿 | 什么时候 |
| --- | --- |
| `WebApp` 的 `mount` | CORS、访问日志、requestId、formatError |
| `Router({ mount })` | `/admin` 整组要登录（上例） |
| 单条路由的 `mount` | 本条独有的 body / query，或 `auth.authorize(...)` |

不要把 Express 中间件原样写进 aomex 的 `mount`。签名是 `req/res/next`，类型也不会合并。改写成 aomex 中间件，或在包装函数里读 `ctx.request`、调 `ctx.send`。官方 CORS / Helmet / 压缩等直接装对应 `@aomex/*` 包。更多层级见 [中间件](/zh/core/middleware)。策略说明见 [身份认证](/zh/web/auth/)。

## 响应和错误怎么写

| Express | aomex |
| --- | --- |
| `res.json(data)` | `ctx.send(data)`（默认 200） |
| `res.status(201).json(data)` | `ctx.send(201, data)` |
| `res.sendStatus(204)` | `ctx.send(204)` |
| `res.redirect(302, '/x')` | `ctx.redirect('/x')`（省略状态码时默认 302） |
| `next(err)` / `res.status(404).json(...)` | `ctx.throw(404, '未找到')` |
| 中央 `app.use((err, req, res, next) => …)` | [formatError](/zh/web/errors) |

把「按 id 取用户」写成可粘贴版本。将下面函数和路由合并进 `src/routers/user.router.ts`（若已有 `GET /:id`，用这一段替换）：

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

应分别得到 200、404 和 422。脚手架的 `src/web.ts` 通常已经挂了 `formatError`（导出名叫 `globalErrorRewrite`）。有它时，错误会变成 JSON；没有时，默认是纯文本。统一信封的写法见 [错误格式](/zh/web/errors)。需要约束成功体并写进 OpenAPI 时，再挂 [response()](/zh/web/response)。

异步函数里抛出的错误，aomex 会按 Promise 传下去；没接住的会记到 `logger`。资源不存在、权限不足用 `ctx.throw`。校验失败交给 `query` / `body` / `params`，不必手写 422。编程错误可以抛 `Error`，框架会记成 5xx，但不要把堆栈返回给客户端。

## 静态文件、跨域，以及 Console

| Express | aomex |
| --- | --- |
| `express.static('public')` | [静态文件](/zh/web/middleware/serve-static) |
| `cors` 包 | [跨域 CORS](/zh/web/middleware/cors) |

脚手架通常已经挂了 CORS。都放进 `WebApp` 的 `mount`（或需要的 Router），并放在 `routers` 前面。

Express 项目里常有 `scripts/migrate.js`、独立的 `bin/`。aomex 可以把这些做成 [Console 指令](/zh/console/)，与 Web 共用 `services` / `schemas`。定时任务见 [Cron](/zh/console/cron)。HTTP 迁完后，可以另开终端执行 `pnpm aomex hello`，确认指令入口也还在。其它框架的对照见 [迁移指南总览](/zh/migrate/)。
