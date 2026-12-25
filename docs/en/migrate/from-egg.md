---
outline: deep
---

# Migrate from Egg

Egg (and similar convention-based enterprise frameworks) organizes apps via directory conventions, `exports` Controllers, `config.*.js`, and framework extension objects. When moving to aomex:

| Egg                                | aomex                                             |
| ---------------------------------- | ------------------------------------------------- |
| Framework load + convention boot   | Explicit `new WebApp` + `listen`                  |
| `app/router.js` + `app/controller` | `src/routers/*.router.ts` (path and action in one file) |
| `config.middleware = ['a','b']`    | `WebApp.mount` / `Router.mount` arrays            |
| `ctx.service.user`                 | `import { services }` + `await services.user`     |
| `ctx.body = …`                     | `ctx.send`                                        |
| `app/schedule`                     | Console + [Cron](/en/console/cron)                |
| Egg plugins attaching to `ctx`     | `@aomex/*` packages, project middleware, or Service |

Shared mental model: [Migration guide overview](/en/migrate/). If you do not have an aomex project yet, start with [Quick install](/en/starting/installation).

## What this page walks you through

1. Replace convention boot and the config middleware list with an explicit entry
2. Fold `router.js` + Controller into Router files
3. Replace `ctx.service` with `combineServices`
4. Align validation and `ctx.body` with mount / `ctx.send`
5. Map plugins, schedules, and multi-process

## Directory mapping

| Egg                        | Suggested aomex landing                                     |
| -------------------------- | ----------------------------------------------------------- |
| `app.js` / framework boot  | `src/web.ts`, `src/cli.ts`                                  |
| `config/config.default.js` | `WebApp` options + [environment variables](/en/core/env) + `.env` |
| `app/router.js`            | Path registration inside each Router file                   |
| `app/controller/**`        | `src/routers/**`                                            |
| `app/service/**`           | `src/services/**`                                           |
| `app/middleware/**`        | `src/middleware/**`, then into mount                       |
| `app/extend/context.js`    | `middleware.web<{…}>` or declare module (use global extend sparingly) |
| `app/schedule/**`          | Console commander + [Cron](/en/console/cron)                |
| `agent.js`                 | Usually unnecessary; background work via Console / separate process |

## App entry and config

Egg loads config for you; you rarely `listen` yourself:

```javascript
// config/config.default.js
exports.keys = 'my-key';
exports.middleware = ['requestId', 'errorHandler'];
exports.bodyParser = {
  jsonLimit: '1mb',
};
exports.proxy = true;
```

aomex creates the app explicitly at the entry:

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
| `exports.middleware`                 | `mount` array order (earlier = outer)              |
| `exports.proxy`                      | `proxyIP`                                          |
| `bodyParser.jsonLimit`               | `body.payload.maxSize`                             |
| `exports.security.csrf`              | [CSRF](/en/web/security/csrf) and related packages on mount as needed |
| `exports.cors`                       | [CORS](/en/web/middleware/cors)                           |
| `config.local.js` / `config.prod.js` | `.env` + reading env in code; see [Environment variables](/en/core/env) |

Full fields: [Web app entry](/en/web/).

## Routes: router + Controller → Router files

Common Egg:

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

aomex keeps path and handler in the same file—no `router.js → controller` mapping table:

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

`routers('./src/routers')` discovers files—similar to Egg auto-loading the controller directory. See [HTTP routes](/en/web/router).

::: warning
In Egg, assigning `ctx.body` sends the response; in aomex you must `ctx.send`. A bare `ctx.body = …` does not behave the old way.
:::

## Middleware arrays → mount

Egg:

```javascript
// config/config.default.js
exports.middleware = ['requestId', 'auth'];

// config/config.default.js 里还可配 match / ignore
exports.requestId = {
  enable: true,
};
```

aomex: order lives in `mount`; do not put URL-scoped middleware on the global list:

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

When only `/admin` needs login, use [`@aomex/auth`](/en/web/auth/)—do not paste the Egg `auth` middleware name into mount as-is:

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

Non-login middleware like requestId and audit stay `middleware.web`—see [Middleware](/en/core/middleware). Strategies: [Authentication](/en/web/auth/).

Egg `match` / `ignore` map to: split public / private Routers, or middleware `.skip((ctx) => …)` (note skip does not change Props types).

## ctx.service → service layer

Egg services live under `app/service` and hang on `ctx.service` at runtime:

```javascript
// app/service/user.js
exports.list = async function (page) {
  return [];
};
```

aomex:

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

There is no magic `service` property on ctx—explicit `import { services }`. Lifecycle and eager: [Service layer](/en/core/service).

## Input validation

Egg often hand-validates in controllers or uses egg-validate:

```javascript
exports.index = async (ctx) => {
  ctx.validate({
    page: { type: 'int', required: false, default: 1 },
  });
  ctx.body = { page: ctx.request.query.page };
};
```

aomex puts rules on mount; failures are automatic **422**:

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

Reuse across routes via `src/schemas/*.schema.ts`. See [Validators](/en/validators/).

## Responses and errors

| Egg                             | aomex                         |
| ------------------------------- | ----------------------------- |
| `ctx.body = data`               | `ctx.send(data)`              |
| `ctx.status = 201` + `ctx.body` | `ctx.send(201, data)`         |
| `ctx.throw(404)`                | `ctx.throw(404, '…')`         |
| `ctx.redirect`                  | `ctx.redirect`                |
| Unified error middleware        | [formatError](/en/web/errors) |

## Plugins, extensions, and schedules

| Egg                               | aomex                                               |
| --------------------------------- | --------------------------------------------------- |
| Plugin `exports.xxx` on `ctx`/`app` | `@aomex/*`, project middleware, or Service        |
| `app/extend/helper.js`            | Ordinary helpers via `import`—no need to hang on ctx |
| `app/extend/context.js`           | Prefer middleware Props; global declare only for true site-wide fields |
| `app/schedule`                    | [Cron](/en/console/cron) on Console                 |
| `egg-scripts` / cluster           | [Multi-process and scaling](/en/advanced/cluster)   |

Commands and HTTP can share one `services` bag—migration scripts and cache flushes fit well as [Console commands](/en/console/).

## Next steps

1. [Quick install](/en/starting/installation) — scaffold instead of convention directories
2. [Web app entry](/en/web/) — explicit config instead of config file lists
3. [HTTP routes](/en/web/router) — replace router.js + controller
4. [Service layer](/en/core/service) — replace `ctx.service`
5. [Middleware](/en/core/middleware) — replace middleware lists and match/ignore
6. [Migration guide overview](/en/migrate/)
