---
outline: deep
---

# 从 Koa 迁移

[Koa](https://koajs.com/) 用洋葱中间件和 `ctx` 处理 HTTP。你如果已经习惯 `await next()`，中间件这一层会觉得眼熟。迁到 aomex 时，响应改成 `ctx.send`。校验放进路由的 mount。往 ctx 挂字段时写上泛型。路由用 `routers('./src/routers')` 按文件挂上，代替手写 `app.use(router.routes())` 清单。

先按 [快速安装](/zh/starting/installation) 建好 aomex 项目，确认首页是 `Hello World`，Docker 保持运行。再打开原来的 Koa 项目，先挑一条不用登录的 GET。脚手架已写好 `src/web.ts` 的 logger、language、proxyIP，先不要删。整仓顺序见 [迁移指南总览](/zh/migrate/)。

## 应用入口对上 WebApp

Koa：

```typescript
import Koa from 'koa';
import bodyParser from 'koa-bodyparser';

const app = new Koa();
app.proxy = true;
app.use(bodyParser());
app.listen(3000);
```

aomex 脚手架生成的 `src/web.ts` 已经包含下面这些必填项。迁的时候先确认 `mount` 末尾有 `routers('./src/routers')`：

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

| Koa | aomex | 说明 |
| --- | --- | --- |
| `app.proxy = true` | `proxyIP` | `detect` 方便本地。生产按反向代理层数用 `specify`，并写明 `header` 和 `hops` |
| `koa-bodyparser` / `koa-body` | 路由上的 [body()](/zh/web/body) | 按接口声明。整站上限用 `body.payload.maxSize` |
| `app.on('error', …)` | 默认把未处理错误打到 `logger` | 改对外错误 JSON 用 [formatError](/zh/web/errors)，不要只在 error 事件里改响应体 |
| 自己处理 SIGTERM | 应用关停链路 | 见 [Web 应用入口](/zh/web/) |

`language` 管校验失败等框架提示，业务多语言见 [业务国际化](/zh/advanced/i18n)。`pnpm start` 后首页仍是 `Hello World`，说明入口还能起来。

## `@koa/router` 收成 Router 文件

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

aomex 里每个文件导出一个 `Router`，响应必须 `ctx.send`。路径参数要先用 `params()` 检查。

新建 `src/routers/user.router.ts`：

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

router.get('/:id', { // [!code focus:6]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

确认 `src/web.ts` 里已有：

```typescript
mount: [routers('./src/routers')],
```

自测：

```bash
curl -i http://localhost:3000/users
curl -i http://localhost:3000/users/1
curl -i http://localhost:3000/users/abc
```

前两条应是 200 JSON；`/users/abc` 应是 422。

| `@koa/router` | aomex |
| --- | --- |
| `prefix` 选项 | `Router({ prefix })` |
| `router.use(middleware)` | `Router({ mount: [...] })` |
| 单条 `router.get(path, mw1, mw2, handler)` | 对象形式：`mount: [mw1, mw2]` + `action` |
| `allowedMethods()` | 不允许的方法由框架处理，不必再挂一层 |
| 多份 `app.use(a.routes())` | 目录扫描，或测试时 `routers([a, b])` |

只写 `ctx.body = …` 在 aomex 不会按 Koa 的习惯把响应发出去。一律改成 `ctx.send` / `ctx.throw` / `ctx.redirect`。细则见 [接口路由](/zh/web/router)。

## 中间件签名像，类型要声明

签名仍是 `(ctx, next)`，记得 `await next()`。和 Koa 最大的差别是：只给 ctx 赋值、不写泛型时，运行时有这个字段，TypeScript 仍当它不存在。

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

| Koa | aomex |
| --- | --- |
| `app.use(...)` | `WebApp` 的 `mount` |
| `router.use(...)` | `Router({ mount: [...] })` |
| `router.get(path, mw, handler)` | 该路由对象的 `mount` + `action` |

打开 `src/web.ts`，在 `routers('./src/routers')` 前面加上 `withRequestId`，并补上 import。不要删掉脚手架已有项。最小对照：

```typescript
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    cors(), // [!code focus:4]
    withRequestId,
    routers('./src/routers'),
  ],
});
```

全站 mount 往 ctx 挂了字段时，`src/web.ts` 里要保留 `declare module '@aomex/web'`。见 [Web 应用入口](/zh/web/)。中间件专页：[中间件](/zh/core/middleware)。

如果你已有「只读 header、写日志、不改响应体」的 Koa 中间件，迁的时候通常改两处：读字段改成 `ctx.request.headers`，并导出为 aomex 中间件。真正费事的是把散落在 action 里的校验收进 `rule`。Koa 中间件不能原样塞进 aomex 的 `mount`。官方 CORS、压缩、Helmet、限流请用对应 `@aomex/*` 包。

## 参数不要再在 action 里解析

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

改成 mount 上的验证器。把 `src/routers/user.router.ts` 里的列表和创建改成：

```typescript
// 把这些 import 补进 src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, params, query, Router } from '@aomex/web';

router.get('/', { // [!code focus:12]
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

自测：

```bash
curl -i 'http://localhost:3000/users?page=2'
curl -i 'http://localhost:3000/users?page=0'
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
```

`default(1)` 让没传 page 时类型上仍是必填的 number。没挂 `query()` 时只有较宽的 `ctx.request.query`，不要当可信输入。`page=0` 应得到 422。查询串见 [查询字符串](/zh/web/query)，JSON / 表单见 [请求实体](/zh/web/body)，`:id` 见 [路径参数](/zh/web/params)，上传见 [文件上传](/zh/web/attach)，复用字段表见 [schema](/zh/validators/schema)。

## 响应和错误怎么对

| Koa | aomex |
| --- | --- |
| `ctx.body = data` | `ctx.send(data)` |
| `ctx.status = 201; ctx.body = data` | `ctx.send(201, data)` |
| `ctx.status = 204` | `ctx.send(204)` |
| `ctx.throw(404, 'msg')` | `ctx.throw(404, 'msg')`（保持） |
| `ctx.redirect('/x')` | `ctx.redirect('/x')` |
| `ctx.set('X-Foo', '1')` | 用 `ctx.response.setHeader(...)`（以编辑器类型提示为准） |
| `app.on('error')` 里拼 JSON | 优先 [formatError](/zh/web/errors) |

把按 id 取用户写成可粘贴版本。将下面内容合并进 `src/routers/user.router.ts`，替换原来的 `GET /:id`：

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

应分别得到 200、404 和 422。成功体形状要进文档时用 [response()](/zh/web/response)。整站套一层 `{ code, data }` 用 [envelope](/zh/web/envelope)。

## 登录改挂 `@aomex/auth`

Koa 里的 `koa-session`、自研 JWT 中间件，对到 [`@aomex/auth`](/zh/web/auth/)（Bearer / Session / JWT / API Key）。脚手架默认会勾上 Bearer。创建时选了「无」的话：

```bash
pnpm add @aomex/auth
```

为了立刻验证，下面先认开发令牌 `dev-token`。接上用户表后再改 `onLoaded`。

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

应分别得到 401 和 200。策略细节见 [身份认证](/zh/web/auth/)。

## 查库收进服务层

Koa 项目常把数据访问直接写在路由文件或 `ctx.state` 里。迁到 aomex 后，建议收进 Service，再用 `combineServices` 登记，这样 Console / Cron 也能调用同一套方法。

先放一个不连数据库的示例，方便你跑通。新建 `src/services/user.service.ts`：

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';

export default class UserService extends Service {
  async findAll() {
    return [{ id: 1, name: 'Ada' }];
  }
}
```

打开 `src/services/index.ts`，在已有的 `combineServices({ ... })` 里增加一行（保留原来的键，不要删 `passport` 等）：

```typescript
user: () => import('./user.service.js'),
```

然后改路由：

```typescript
// src/routers/user.router.ts 的 GET /
import { services } from '@/services';

router.get('/', {
  action: async (ctx) => { // [!code focus:4]
    const items = await services.user.findAll();
    ctx.send(items);
  },
});
```

浏览器再打开 `/users`，应看到用户数组。见 [服务层](/zh/core/service)。自己 `new UserService()` 而不登记的话，关停时框架管不到这份实例。正式代码里的懒加载工厂保持 `() => import('./user.service.js')` 这种写法。其它框架的对照见 [迁移指南总览](/zh/migrate/)。
