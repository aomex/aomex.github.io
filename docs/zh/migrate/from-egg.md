---
outline: deep
---

# 从 Egg 迁移

[Egg](https://www.eggjs.org/) 以及同类约定式框架，靠目录约定、`exports` 出来的 Controller、`config.*.js` 和框架扩展对象来组织应用。迁到 aomex 时，可以先对上这些名字：

| Egg | aomex |
| --- | --- |
| 框架加载 + 约定启动 | 显式 `new WebApp` + `listen` |
| `app/router.js` + `app/controller` | `src/routers/*.router.ts`（路径和处理函数写在同一文件） |
| `config.middleware = ['a','b']` | `WebApp` 或 `Router` 的 `mount` 数组 |
| `ctx.service.user` | `import { services }`，再 `await services.user` |
| `ctx.body = …` | `ctx.send` |
| `app/schedule` | Console + [Cron](/zh/console/cron) |
| 插件往 `ctx` 挂能力 | `@aomex/*` 包、项目中间件或 Service |

先按 [快速安装](/zh/starting/installation) 建好 aomex 项目，首页能看到 `Hello World`，Docker 保持运行。再打开原来的 Egg 项目，先锁定 `app/controller` 里一个最简单的查询接口。脚手架已经用显式文件代替了 Egg 的约定启动。先确认 `src/web.ts` 能起来，再搬 Controller。整仓顺序见 [迁移指南总览](/zh/migrate/)。

## 目录怎么对

| Egg | aomex 建议 |
| --- | --- |
| `app.js` / 框架启动 | `src/web.ts`、`src/cli.ts` |
| `config/config.default.js` | `WebApp` 选项 + [环境变量](/zh/core/env) + `.env` |
| `app/router.js` | 各 Router 文件里登记路径 |
| `app/controller/**` | `src/routers/**` |
| `app/service/**` | `src/services/**` |
| `app/middleware/**` | `src/middleware/**`，再挂进 mount |
| `app/extend/context.js` | 中间件往 ctx 挂字段。全站都要的字段才考虑扩展类型声明 |
| `app/schedule/**` | Console 指令 + [Cron](/zh/console/cron) |
| `agent.js` | 后台任务走 Console 或独立进程 |

## 用显式入口代替 config 里的中间件名单

Egg 由框架加载配置，你很少自己调用 `listen`：

```javascript
// config/config.default.js
exports.keys = 'my-key';
exports.middleware = ['requestId', 'errorHandler'];
exports.bodyParser = {
  jsonLimit: '1mb',
};
exports.proxy = true;
```

aomex 要在入口显式创建应用。脚手架的 `src/web.ts` 已经写好必填项。你可以按需补上请求体上限，例如整站 JSON 不超过 `1mb`。打开 `src/web.ts`，在 `new WebApp({ ... })` 里、`mount` 旁边加上 `body`（不要删 logger / language / proxyIP）：

```typescript
body: {
  payload: { maxSize: '1mb' },
},
```

完整对照用的最小入口如下。日常仍以脚手架文件为准：

```typescript
// 仅作对照。日常请改脚手架生成的 src/web.ts。
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code focus:10]
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  body: {
    payload: { maxSize: '1mb' },
  },
  mount: [withRequestId, routers('./src/routers')],
});

app.listen(Number(process.env.PORT) || 3000);
```

脚手架实际监听的是 `configs.http_port`，默认读环境变量 `PORT`，没有则 `3000`。

| Egg config | aomex |
| --- | --- |
| `exports.middleware` | `mount` 数组顺序。越靠前，越先碰到请求 |
| `exports.proxy` | `proxyIP`。本地可用 `detect`，生产改 `specify` |
| `bodyParser.jsonLimit` | `body.payload.maxSize` |
| `exports.security.csrf` | 需要时再挂 [CSRF](/zh/web/security/csrf) |
| `exports.cors` | [CORS](/zh/web/middleware/cors)。脚手架通常已挂上 |
| `config.local.js` / `config.prod.js` | `.env` + `src/configs/`。见 [环境变量](/zh/core/env) |

请求体超过 `maxSize` 时，客户端会收到 **413**，不会进入 action。完整字段见 [Web 应用入口](/zh/web/)。改完后 `pnpm start`，首页仍应是 `Hello World`。

## router.js 和 Controller 收成 Router 文件

Egg 常见：

```javascript
// app/router.js
module.exports = (app) => {
  const { router, controller } = app;
  router.get('/users', controller.user.index);
  router.get('/users/:id', controller.user.show);
  router.post('/users', controller.user.create);
};
```

```javascript
// app/controller/user.js
exports.index = async (ctx) => {
  const page = Number(ctx.query.page) || 1;
  ctx.body = { page, items: await ctx.service.user.list(page) };
};

exports.show = async (ctx) => {
  const user = await ctx.service.user.find(ctx.params.id);
  if (!user) {
    ctx.throw(404, '用户不存在');
  }
  ctx.body = user;
};

exports.create = async (ctx) => {
  const user = await ctx.service.user.create(ctx.request.body);
  ctx.status = 201;
  ctx.body = user;
};
```

aomex 把路径和处理写在同一文件，不再维护「router.js 指向 controller」这张表。`routers('./src/routers')` 负责发现这些文件。

先写不连库的版本，方便你马上验证。后面接服务层那一节再换成 Service。

新建 `src/routers/user.router.ts`：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, params, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:13]
  mount: [
    query({
      page: rule.int().min(1).default(1),
    }),
  ],
  action: async (ctx) => {
    ctx.send({
      page: ctx.query.page,
      items: [{ id: 1, name: 'Ada' }],
    });
  },
});

router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    if (ctx.params.id !== 1) {
      return ctx.throw(404, '用户不存在');
    }
    ctx.send({ id: 1, name: 'Ada' });
  },
});

router.post('/', {
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
    }),
  ],
  action: async (ctx) => {
    ctx.send(201, { id: 1, username: ctx.body.username });
  },
});
```

Egg 里给 `ctx.body` 赋值就会发出响应。aomex 必须 `ctx.send`。只写 `ctx.body = …` 不会按旧习惯生效。

自测：

```bash
curl -i 'http://localhost:3000/users?page=2'
curl -i http://localhost:3000/users/1
curl -i http://localhost:3000/users/99
curl -i http://localhost:3000/users/abc
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
```

你应分别看到：带 `page: 2` 的列表、用户对象、404、422、201。

文件名必须是 `*.router.ts`，并且 `export const router = new Router(...)`。否则目录扫描挂不上，访问会 404。见 [接口路由](/zh/web/router)。

## 中间件名单改成 mount 数组

Egg：

```javascript
// config/config.default.js
exports.middleware = ['requestId', 'auth'];

exports.requestId = {
  enable: true,
};
```

aomex 把顺序写在 `mount` 里。只对某一组 URL 生效的逻辑，不要塞进全站。

先做 requestId。新建 `src/middleware/request-id.md.ts`：

```typescript
// src/middleware/request-id.md.ts
import { middleware } from '@aomex/common';

export const withRequestId = middleware.mixin<{
  readonly requestId: string;
}>(async (ctx, next) => {
  ctx.requestId = crypto.randomUUID();
  await next();
});
```

打开 `src/web.ts`，在现有 `mount` 里、`routers('./src/routers')` 前面加上 `withRequestId`。最小对照：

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

仅 `/admin` 需要登录时，用 [`@aomex/auth`](/zh/web/auth/)。不要把 Egg 配置里的 `auth` 这个名字原样写进 mount。脚手架默认会勾上 Bearer。创建时选了「无」的话：

```bash
pnpm add @aomex/auth
```

先用开发令牌，方便 curl：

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

Egg 的 `match` / `ignore` 可以改成：拆开公开 Router 和私有 Router；或给中间件加 `.skip(...)`。skip 只影响这次请求执不执行，不会把「已登录」从类型里拿掉。requestId、审计这类非登录中间件继续用普通中间件，见 [中间件](/zh/core/middleware)。策略说明见 [身份认证](/zh/web/auth/)。

## `ctx.service` 改成服务层

Egg 的 service 按约定放在 `app/service`，运行时挂到 `ctx.service`：

```javascript
// app/service/user.js
exports.list = async function (page) {
  return [];
};
```

aomex 没有挂在 ctx 上的 `service` 属性。你要显式 `import { services }`。

新建 `src/services/user.service.ts`：

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';

export default class UserService extends Service {
  async list(page: number) {
    return [{ id: 1, name: 'Ada', page }];
  }

  async find(id: number) {
    if (id === 1) {
      return { id, name: 'Ada' };
    }
    return null;
  }

  async create(input: { username: string }) {
    return { id: 1, ...input };
  }
}
```

打开 `src/services/index.ts`，保留原有键，并加上：

```typescript
user: () => import('./user.service.js'),
```

把 `src/routers/user.router.ts` 整文件换成走服务层的版本：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, params, query, Router } from '@aomex/web';
import { services } from '@/services';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:11]
  mount: [
    query({
      page: rule.int().min(1).default(1),
    }),
  ],
  action: async (ctx) => {
    const items = await services.user.list(ctx.query.page);
    ctx.send({ page: ctx.query.page, items });
  },
});

router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const user = await services.user.find(ctx.params.id);
    if (!user) {
      return ctx.throw(404, '用户不存在');
    }
    ctx.send(user);
  },
});

router.post('/', {
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
    }),
  ],
  action: async (ctx) => {
    const user = await services.user.create(ctx.body);
    ctx.send(201, user);
  },
});
```

再跑一遍上一节的 curl，结果应与刚才相同。从外面调用 `services.user` 的方法时一律 `await`。生命周期见 [服务层](/zh/core/service)。继续写 `ctx.service.user` 会得到类型错误或运行失败。自己 `new UserService()` 而不登记，关停时框架管不到这份实例。

## 校验不要再写在 Controller 里

Egg 里常在 controller 手写，或使用校验插件：

```javascript
exports.index = async (ctx) => {
  ctx.validate({
    page: { type: 'int', required: false, default: 1 },
  });
  ctx.body = { page: ctx.request.query.page };
};
```

aomex 把规则放进 mount，失败自动 422。前面路由文件里的 `query()` / `params()` / `body()` 已经是这种写法。多处复用时抽到 `src/schemas/*.schema.ts`：

```typescript
// src/schemas/user.schema.ts
import { rule, schema } from '@aomex/common';

export const listUsersSchema = schema({
  page: rule.int().min(1).default(1),
  keyword: rule.string().optional(),
});
```

路由上改为：

```typescript
mount: [query(listUsersSchema)],
```

见 [验证器](/zh/validators/) · [schema](/zh/validators/schema)。

## 响应和错误怎么对

| Egg | aomex |
| --- | --- |
| `ctx.body = data` | `ctx.send(data)` |
| `ctx.status = 201` + `ctx.body` | `ctx.send(201, data)` |
| `ctx.throw(404)` | `ctx.throw(404, '…')` |
| `ctx.redirect` | `ctx.redirect` |
| 统一错误中间件 | [formatError](/zh/web/errors) |

脚手架的 `src/web.ts` 通常已经挂了 formatError。有它时，`ctx.throw` 的对外正文会变成 JSON。

## 插件、扩展与定时任务

| Egg | aomex |
| --- | --- |
| 插件把能力挂到 `ctx` / `app` | `@aomex/*`、项目中间件，或 Service |
| `app/extend/helper.js` | 普通工具函数，直接 `import`，不必挂到 ctx |
| `app/extend/context.js` | 优先用中间件往 ctx 挂字段 |
| `app/schedule` | [Cron](/zh/console/cron) 挂在 Console |
| `egg-scripts` / 集群 | [多进程与扩容](/zh/advanced/cluster) |

指令和 HTTP 可以共用同一份 `services`。迁移脚本、刷缓存很适合做成 [Console 指令](/zh/console/)。HTTP 迁完后，另开终端执行 `pnpm aomex hello` 确认指令入口可用。其它框架的对照见 [迁移指南总览](/zh/migrate/)。
