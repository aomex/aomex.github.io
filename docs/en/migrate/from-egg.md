---
outline: deep
---

# Migrate from Egg

[Egg](https://www.eggjs.org/) and similar convention-based frameworks organize the app with directory conventions, Controllers exported through `exports`, `config.*.js`, and framework extension objects. When you move to aomex, start by mapping these names:

| Egg | aomex |
| --- | --- |
| Framework load + convention boot | Explicit `new WebApp` + `listen` |
| `app/router.js` + `app/controller` | `src/routers/*.router.ts` (path and handler in the same file) |
| `config.middleware = ['a','b']` | `WebApp` or `Router` `mount` array |
| `ctx.service.user` | `import { services }`, then `await services.user` |
| `ctx.body = …` | `ctx.send` |
| `app/schedule` | Console + [Cron](/en/console/cron) |
| Plugins attaching capabilities onto `ctx` | `@aomex/*` packages, project middleware, or Service |

Create an aomex project with [Quick install](/en/starting/installation) first. The home page should show `Hello World`, and Docker should stay running. Then open the original Egg project and pick the simplest query API in `app/controller`. The scaffold already replaced Egg’s convention boot with explicit files. Confirm `src/web.ts` starts, then move Controllers. Whole-repo order: [Migration overview](/en/migrate/).

## How directories map

| Egg | Suggested in aomex |
| --- | --- |
| `app.js` / framework boot | `src/web.ts`, `src/cli.ts` |
| `config/config.default.js` | `WebApp` options + [Environment variables](/en/core/env) + `.env` |
| `app/router.js` | Paths registered in each Router file |
| `app/controller/**` | `src/routers/**` |
| `app/service/**` | `src/services/**` |
| `app/middleware/**` | `src/middleware/**`, then mount |
| `app/extend/context.js` | Middleware attaches fields onto ctx. Only consider extending type declarations for fields the whole site needs |
| `app/schedule/**` | Console commands + [Cron](/en/console/cron) |
| `agent.js` | Background work goes through Console or a separate process |

## Replace the middleware list in config with an explicit entry

Egg loads config through the framework. You rarely call `listen` yourself:

```javascript
// config/config.default.js
exports.keys = 'my-key';
exports.middleware = ['requestId', 'errorHandler'];
exports.bodyParser = {
  jsonLimit: '1mb',
};
exports.proxy = true;
```

aomex creates the app explicitly in the entry. The scaffold `src/web.ts` already wrote the required items. You can add a body size limit as needed, for example site-wide JSON no larger than `1mb`. Open `src/web.ts`, and next to `mount` inside `new WebApp({ ... })` add `body` (do not delete logger / language / proxyIP):

```typescript
body: {
  payload: { maxSize: '1mb' },
},
```

The smallest entry for comparison is below. Day to day, still edit the scaffold file:

```typescript
// Comparison only. Day to day, edit the scaffold-generated src/web.ts.
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code focus:10]
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  body: {
    payload: { maxSize: '1mb' },
  },
  mount: [withRequestId, routers('./src/routers')],
});

app.listen(Number(process.env.PORT) || 3000);
```

The scaffold actually listens on `configs.http_port`, which reads the `PORT` environment variable by default, or `3000` if it is unset.

| Egg config | aomex |
| --- | --- |
| `exports.middleware` | Order of the `mount` array. Earlier items see the request first |
| `exports.proxy` | `proxyIP`. Locally you can use `detect`. In production switch to `specify` |
| `bodyParser.jsonLimit` | `body.payload.maxSize` |
| `exports.security.csrf` | Mount [CSRF](/en/web/security/csrf) when you need it |
| `exports.cors` | [CORS](/en/web/middleware/cors). The scaffold usually already mounts it |
| `config.local.js` / `config.prod.js` | `.env` + `src/configs/`. See [Environment variables](/en/core/env) |

When the body exceeds `maxSize`, the client receives **413** and the action does not run. Full fields: [Web app entry](/en/web/). After the change, `pnpm start`. The home page should still be `Hello World`.

## Collapse router.js and Controller into a Router file

Common in Egg:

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
    ctx.throw(404, 'User not found');
  }
  ctx.body = user;
};

exports.create = async (ctx) => {
  const user = await ctx.service.user.create(ctx.request.body);
  ctx.status = 201;
  ctx.body = user;
};
```

aomex writes the path and the handler in the same file. You no longer maintain a “router.js points at controller” table. `routers('./src/routers')` discovers those files.

First write a version that does not talk to the database, so you can verify immediately. The service-layer section later switches to a Service.

Create `src/routers/user.router.ts`:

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
      return ctx.throw(404, 'User not found');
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

In Egg, assigning `ctx.body` sends the response. aomex must `ctx.send`. Writing only `ctx.body = …` does not work the old way.

Check:

```bash
curl -i 'http://localhost:3000/users?page=2'
curl -i http://localhost:3000/users/1
curl -i http://localhost:3000/users/99
curl -i http://localhost:3000/users/abc
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
```

You should see: a list with `page: 2`, the user object, 404, 422, and 201.

The file name must be `*.router.ts`, and you must `export const router = new Router(...)`. Otherwise the directory scan will not mount it, and the request returns 404. See [HTTP routes](/en/web/router).

## Turn the middleware list into a mount array

Egg:

```javascript
// config/config.default.js
exports.middleware = ['requestId', 'auth'];

exports.requestId = {
  enable: true,
};
```

aomex writes the order in `mount`. Logic that applies to only one group of URLs should not go into the site-wide list.

Do requestId first. Create `src/middleware/request-id.md.ts`:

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

Open `src/web.ts` and add `withRequestId` in the existing `mount`, before `routers('./src/routers')`. Minimal comparison:

```typescript
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [
    cors(), // [!code focus:4]
    withRequestId,
    routers('./src/routers'),
  ],
});
```

When only `/admin` needs login, use [`@aomex/auth`](/en/web/auth/). Do not write the Egg config name `auth` into mount as-is. The scaffold checks Bearer by default. If you picked “none” at create time:

```bash
pnpm add @aomex/auth
```

Use a development token first so curl is easy:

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

Egg’s `match` / `ignore` can become: split a public Router and a private Router; or add `.skip(...)` on middleware. skip only affects whether this request runs the middleware. It does not remove “signed in” from the type. requestId, audit, and other non-login middleware stay as ordinary middleware. See [Middleware](/en/core/middleware). Strategy details: [Authentication](/en/web/auth/).

## Turn `ctx.service` into the service layer

Egg services live in `app/service` by convention and attach onto `ctx.service` at runtime:

```javascript
// app/service/user.js
exports.list = async function (page) {
  return [];
};
```

aomex has no `service` property on ctx. You `import { services }` explicitly.

Create `src/services/user.service.ts`:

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

Open `src/services/index.ts`, keep the existing keys, and add:

```typescript
user: () => import('./user.service.js'),
```

Replace the whole `src/routers/user.router.ts` with the version that goes through the service layer:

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
      return ctx.throw(404, 'User not found');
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

Run the curl commands from the previous section again. The results should match. Methods on `services.user` are always `await`ed from the outside. Lifecycle: [Service layer](/en/core/service). If you keep writing `ctx.service.user`, you get a type error or a runtime failure. If you `new UserService()` yourself without registering it, shutdown cannot manage that instance.

## Stop writing validation in the Controller

Egg often writes checks by hand in the controller, or uses a validation plugin:

```javascript
exports.index = async (ctx) => {
  ctx.validate({
    page: { type: 'int', required: false, default: 1 },
  });
  ctx.body = { page: ctx.request.query.page };
};
```

aomex puts the rules in mount. Failure returns 422 automatically. The `query()` / `params()` / `body()` in the route files above already use this style. When several places reuse the same fields, pull them into `src/schemas/*.schema.ts`:

```typescript
// src/schemas/user.schema.ts
import { rule, schema } from '@aomex/common';

export const listUsersSchema = schema({
  page: rule.int().min(1).default(1),
  keyword: rule.string().optional(),
});
```

On the route:

```typescript
mount: [query(listUsersSchema)],
```

See [Validators](/en/validators/) · [schema](/en/validators/schema).

## How responses and errors map

| Egg | aomex |
| --- | --- |
| `ctx.body = data` | `ctx.send(data)` |
| `ctx.status = 201` + `ctx.body` | `ctx.send(201, data)` |
| `ctx.throw(404)` | `ctx.throw(404, '…')` |
| `ctx.redirect` | `ctx.redirect` |
| Unified error middleware | [formatError](/en/web/errors) |

The scaffold `src/web.ts` usually already mounts formatError. With it, the public body of `ctx.throw` becomes JSON.

## Plugins, extensions, and Cron

| Egg | aomex |
| --- | --- |
| Plugins attaching capabilities onto `ctx` / `app` | `@aomex/*`, project middleware, or Service |
| `app/extend/helper.js` | Ordinary utility functions. `import` them directly. No need to attach onto ctx |
| `app/extend/context.js` | Prefer middleware that attaches fields onto ctx |
| `app/schedule` | [Cron](/en/console/cron) mounted on Console |
| `egg-scripts` / cluster | [Multi-process and scaling](/en/advanced/cluster) |

Commands and HTTP can share the same `services`. Migration scripts and cache flushes fit well as [Console commands](/en/console/). After HTTP is migrated, open another terminal and run `pnpm aomex hello` to confirm the command entry works. Comparisons for other frameworks: [Migration overview](/en/migrate/).
