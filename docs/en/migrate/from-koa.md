---
outline: deep
---

# Migrate from Koa

Koa’s onion middleware and `ctx` are the closest match to aomex: you already know `await next()`. Migration is less about “learning another ctx” and more about—

- Respond with `ctx.send`, not `ctx.body = …`
- Put validation on route mount, not `Number(ctx.query.page)` in the action
- Declare `middleware.web<{ … }>` generics when attaching ctx fields so types flow into actions
- Mount routes with `routers('./src/routers')` by file instead of a hand-written `app.use(router.routes())` list

Shared mental model: [Migration guide overview](/en/migrate/). If you do not have an aomex project yet, start with [Quick install](/en/starting/installation).

## What this page walks you through

1. Replace `new Koa()` with a `WebApp` that has required fields
2. Move `@koa/router` to aomex `Router` + directory scan
3. Align middleware mount layers and Props types
4. Swap hand-written parse for `query` / `body` / `params`
5. Align `ctx.throw` / response style and the global error envelope

## App entry

Koa:

```typescript
import Koa from 'koa';
import bodyParser from 'koa-bodyparser';

const app = new Koa();
app.proxy = true;
app.use(bodyParser());
app.listen(3000);
```

aomex:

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

| Koa                           | aomex                                 | Notes                                                                            |
| ----------------------------- | ------------------------------------- | -------------------------------------------------------------------------------- |
| `app.proxy = true`            | `proxyIP`                             | `detect` is fine locally; production usually `specify` + `header` + `hops`       |
| `koa-bodyparser` / `koa-body` | Per-route [body()](/en/web/body)      | Declare per endpoint; site-wide cap `body.payload.maxSize`                       |
| `app.on('error', …)`          | `app.on('error')` + default to `logger` | Change outward error JSON with [formatError](/en/web/errors)—do not only patch body in the error event |
| Hand-managed SIGTERM          | App shutdown chain                    | See [Web app entry](/en/web/)                                                    |

`language` controls **framework copy** such as validation failures—not product i18n. Product strings: [Business i18n](/en/advanced/i18n).

## Route registration

`@koa/router`:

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

aomex—each file exports one `Router`; responses must use `ctx.send`:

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

Mount on the app:

```typescript
mount: [routers('./src/routers')],
```

| `@koa/router`                                     | aomex                                    |
| ------------------------------------------------- | ---------------------------------------- |
| `prefix` option                                   | `Router({ prefix })`                     |
| `router.use(middleware)`                          | `Router({ mount: [...] })`               |
| Single `router.get(path, mw1, mw2, handler)`      | Object form: `mount: [mw1, mw2]` + `action` |
| `allowedMethods()`                                | Disallowed methods are framework-handled; no extra layer |
| Multiple `app.use(a.routes()); app.use(b.routes())` | Directory scan, or `routers([a, b])`   |

Details: [HTTP routes](/en/web/router).

## Middleware: familiar shape, declare types

Signature stays `(ctx, next)`; remember `await next()`. The main engineering difference vs Koa is **Props generics**—assign without generics and fields exist at runtime while TypeScript pretends they do not.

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

Mount layers vs Koa:

| Koa                             | aomex                           |
| ------------------------------- | ------------------------------- |
| `app.use(...)`                  | `WebApp.mount`                  |
| `router.use(...)`               | `Router({ mount: [...] })`      |
| `router.get(path, mw, handler)` | That route object’s `mount` + `action` |

Site-wide example:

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

When global mount attaches ctx fields, also write `declare module '@aomex/web'` at the entry so site-wide types see them—see the tip on [Web app entry](/en/web/). Middleware guide: [Middleware](/en/core/middleware).

::: tip
If you already have Koa middleware that only reads headers, writes logs, and never assigns `ctx.body`, porting often means only: rename reads (`ctx.request.headers`) + export as `middleware.web`. The real work is folding validation scattered in actions into `rule`.
:::

## Input validation: stop parsing in the action

Common in Koa:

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

Move to validators on mount:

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

Then `ctx.query.page` is a number; `default(1)` keeps the type a required number when omitted. Without `query()` you only have a wider `ctx.request.query`—do not treat it as trusted input.

| Need           | Docs                              |
| -------------- | --------------------------------- |
| Query string   | [Query string](/en/web/query)     |
| JSON / form    | [Request body](/en/web/body)      |
| `:id`          | [Path params](/en/web/params)     |
| Upload         | [File upload](/en/web/attach)     |
| Reusable fields| [schema](/en/validators/schema)   |

## Responses and errors

| Koa                                 | aomex                                       |
| ----------------------------------- | ------------------------------------------- |
| `ctx.body = data`                   | `ctx.send(data)`                            |
| `ctx.status = 201; ctx.body = data` | `ctx.send(201, data)`                       |
| `ctx.status = 204`                  | `ctx.send(204)`                             |
| `ctx.throw(404, 'msg')`             | `ctx.throw(404, 'msg')` (same)              |
| `ctx.redirect('/x')`                | `ctx.redirect('/x')`                        |
| `ctx.set('X-Foo', '1')`             | Set headers via response APIs / middleware (follow type hints) |
| Build JSON in `app.on('error')`     | Prefer [formatError](/en/web/errors)        |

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
Assigning only `ctx.body = …` in aomex does **not** leave the way it did in Koa. Switch to `ctx.send` / `ctx.throw` / `ctx.redirect` so types and OpenAPI stay in sync.
:::

Success body shapes for docs use [response()](/en/web/response); site-wide `{ code, data }` uses [envelope](/en/web/envelope).

## State, sessions, auth

Map `koa-session` and home-grown JWT middleware to [`@aomex/auth`](/en/plugins/auth) (Bearer / Session / JWT / API Key)—do not keep `app.use`-ing a hand-rolled token check:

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

CORS, compression, Helmet, rate limit, and similar use matching `@aomex/*` packages. Mounting feels like Koa’s `app.use(cors())`, but instances come from aomex packages—not arbitrary Koa middleware from npm.

## Service layer

Koa projects often put data access in route files or `ctx.state`. After moving to aomex, prefer `Service` + `combineServices` so Console / Cron can also `await services.user.find`:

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

See [Service layer](/en/core/service).

## Next steps

1. [Web app entry](/en/web/) — logger / language / proxyIP / shutdown
2. [HTTP routes](/en/web/router) — method-level and router-level mount
3. [Validators](/en/validators/) — replace hand-written parse
4. [Middleware](/en/core/middleware) — Props, skip, dependsOn
5. [Service layer](/en/core/service) — shared with Web / Console
6. [Migration guide overview](/en/migrate/)
