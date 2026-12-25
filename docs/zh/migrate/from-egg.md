---
outline: deep
---

# 从 Egg 迁移

Egg（及同类约定式企业框架）靠目录约定、`exports` Controller、`config.*.js` 和框架扩展对象组织应用。迁到 aomex 时：

| Egg                                | aomex                                             |
| ---------------------------------- | ------------------------------------------------- |
| 框架加载 + 约定启动                | 显式 `new WebApp` + `listen`                      |
| `app/router.js` + `app/controller` | `src/routers/*.router.ts`（路径与 action 同文件） |
| `config.middleware = ['a','b']`    | `WebApp.mount` / `Router.mount` 数组              |
| `ctx.service.user`                 | `import { services }` + `await services.user`     |
| `ctx.body = …`                     | `ctx.send`                                        |
| `app/schedule`                     | Console + [Cron](/zh/console/cron)                |
| Egg 插件往 `ctx` 挂能力            | `@aomex/*` 包、项目中间件或 Service               |

共性心智见 [迁移指南总览](/zh/migrate/)。若还没有 aomex 项目，先走 [快速安装](/zh/starting/installation)。

## 这一页带你做什么

1. 用显式入口代替约定启动与 `config` 中间件名单
2. 把 `router.js` + Controller 收成 Router 文件
3. 用 `combineServices` 替代 `ctx.service`
4. 把校验与 `ctx.body` 对齐到 mount / `ctx.send`
5. 对照插件、定时任务与多进程

## 目录怎么对

| Egg                        | aomex 建议                                              |
| -------------------------- | ------------------------------------------------------- |
| `app.js` / 框架启动        | `src/web.ts`、`src/cli.ts`                              |
| `config/config.default.js` | `WebApp` 选项 + [环境变量](/zh/core/env) + `.env`       |
| `app/router.js`            | 各 Router 文件内的路径注册                              |
| `app/controller/**`        | `src/routers/**`                                        |
| `app/service/**`           | `src/services/**`                                       |
| `app/middleware/**`        | `src/middleware/**`，再挂进 mount                      |
| `app/extend/context.js`    | `middleware.web<{…}>` 或 declare module（慎用全局扩展） |
| `app/schedule/**`          | Console commander + [Cron](/zh/console/cron)            |
| `agent.js`                 | 一般不需要；后台任务走 Console / 独立进程               |

## 应用入口与配置

Egg 由框架加载配置，你很少自己 `listen`：

```javascript
// config/config.default.js
exports.keys = 'my-key';
exports.middleware = ['requestId', 'errorHandler'];
exports.bodyParser = {
  jsonLimit: '1mb',
};
exports.proxy = true;
```

aomex 要在入口显式创建应用：

```typescript
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  // [!code focus:10]
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' }, // 生产按反代用 specify
  body: {
    payload: { maxSize: '1mb' },
  },
  mount: [withRequestId, routers('./src/routers')],
});

app.listen(Number(process.env.PORT) || 3000);
```

| Egg config                           | aomex                                              |
| ------------------------------------ | -------------------------------------------------- |
| `exports.middleware`                 | `mount` 数组顺序（靠前更外层）                     |
| `exports.proxy`                      | `proxyIP`                                          |
| `bodyParser.jsonLimit`               | `body.payload.maxSize`                             |
| `exports.security.csrf`              | [CSRF](/zh/web/security/csrf) 等包，按需挂 mount        |
| `exports.cors`                       | [CORS](/zh/web/middleware/cors)                           |
| `config.local.js` / `config.prod.js` | `.env` + 代码里读 env；见 [环境变量](/zh/core/env) |

完整字段见 [Web 应用入口](/zh/web/)。

## 路由：router + Controller → Router 文件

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

aomex 把路径与处理写在同一文件，不再维护「router.js → controller」映射表：

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, params, query, Router } from '@aomex/web';
import { services } from '@/services';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  // [!code focus:12]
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

`routers('./src/routers')` 负责发现文件，相当于 Egg 自动加载 controller 目录。见 [接口路由](/zh/web/router)。

::: warning
Egg 里赋值 `ctx.body` 就会出站；aomex 必须 `ctx.send`。只写 `ctx.body = …` 不会按旧习惯生效。
:::

## 中间件数组 → mount

Egg：

```javascript
// config/config.default.js
exports.middleware = ['requestId', 'auth'];

// config/config.default.js 里还可配 match / ignore
exports.requestId = {
  enable: true,
};
```

aomex：顺序写在 `mount` 里；只对某组 URL 生效的不要塞进全局：

```typescript
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

new WebApp({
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

仅 `/admin` 需要登录时，用 [`@aomex/auth`](/zh/web/auth/)，不要把 Egg 的 `auth` 中间件名原样搬进 mount：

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

requestId、审计一类非登录中间件继续用 `middleware.web`，见 [中间件](/zh/core/middleware)。策略说明见 [身份认证](/zh/web/auth/)。

Egg 的 `match` / `ignore` 对到：拆公开 / 私有 Router，或中间件 `.skip((ctx) => …)`（注意 skip 不改 Props 类型）。

## ctx.service → 服务层

Egg service 约定在 `app/service`，运行时挂到 `ctx.service`：

```javascript
// app/service/user.js
exports.list = async function (page) {
  return [];
};
```

aomex：

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';

export default class UserService extends Service {
  protected override async onInit(): Promise<void> {
    // 预热连接…
  }

  async list(page: number) {
    return [{ id: 1, name: 'Ada', page }];
  }

  async find(id: number) {
    return { id, name: 'Ada' };
  }

  async create(input: { username: string }) {
    return { id: 1, ...input };
  }
}
```

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';

export const services = await combineServices(
  {
    user: () => import('@/services/user.service'),
  },
  // { eager: ['user'] },
);
```

没有挂在 ctx 上的魔法 `service` 属性——显式 `import { services }`。生命周期与 eager 见 [服务层](/zh/core/service)。

## 输入校验

Egg 里常在 controller 手写，或用 egg-validate：

```javascript
exports.index = async (ctx) => {
  ctx.validate({
    page: { type: 'int', required: false, default: 1 },
  });
  ctx.body = { page: ctx.request.query.page };
};
```

aomex 把规则放进 mount，失败自动 422：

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

多处复用抽到 `src/schemas/*.schema.ts`。见 [验证器](/zh/validators/)。

## 响应与错误

| Egg                             | aomex                         |
| ------------------------------- | ----------------------------- |
| `ctx.body = data`               | `ctx.send(data)`              |
| `ctx.status = 201` + `ctx.body` | `ctx.send(201, data)`         |
| `ctx.throw(404)`                | `ctx.throw(404, '…')`         |
| `ctx.redirect`                  | `ctx.redirect`                |
| 统一错误中间件                  | [formatError](/zh/web/errors) |

## 插件、扩展与定时任务

| Egg                               | aomex                                               |
| --------------------------------- | --------------------------------------------------- |
| 插件 `exports.xxx` 进 `ctx`/`app` | `@aomex/*`、项目 middleware、或 Service             |
| `app/extend/helper.js`            | 普通工具函数 `import`，不必挂 ctx                   |
| `app/extend/context.js`           | 优先中间件 Props；全局 declare 仅在确有全站字段时用 |
| `app/schedule`                    | [Cron](/zh/console/cron) 挂在 Console               |
| `egg-scripts` / 集群              | [多进程与扩容](/zh/advanced/cluster)                |

指令与 HTTP 可共用同一只 `services` 袋——迁移脚本、刷缓存很适合做成 [Console 指令](/zh/console/)。

## 接下来

1. [快速安装](/zh/starting/installation) — 用脚手架代替约定目录
2. [Web 应用入口](/zh/web/) — 显式配置替代 config 文件清单
3. [接口路由](/zh/web/router) — 替代 router.js + controller
4. [服务层](/zh/core/service) — 替代 `ctx.service`
5. [中间件](/zh/core/middleware) — 替代 middleware 名单与 match/ignore
6. [迁移指南总览](/zh/migrate/)
