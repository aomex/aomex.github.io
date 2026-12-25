---
outline: deep
---

# Migrate from Koa

[Koa](https://koajs.com/) handles HTTP with onion middleware and `ctx`. If you already write `await next()`, the middleware layer will feel familiar. When you move to aomex, responses become `ctx.send`. Validation goes into the route mount. When you attach a field on ctx, write the generic. Routes mount from files with `routers('./src/routers')`, instead of a handwritten list of `app.use(router.routes())`.

Create an aomex project with [Quick install](/en/starting/installation) first. Confirm the home page is `Hello World`, and keep Docker running. Then open the original Koa project and pick a GET that needs no login. The scaffold already wrote logger, language, and proxyIP in `src/web.ts`. Do not delete them yet. Whole-repo order: [Migration overview](/en/migrate/).

## Map the app entry to WebApp

Koa:

```typescript
import Koa from 'koa';
import bodyParser from 'koa-bodyparser';

const app = new Koa();
app.proxy = true;
app.use(bodyParser());
app.listen(3000);
```

The scaffold-generated `src/web.ts` already includes the required items below. While you migrate, first confirm `mount` ends with `routers('./src/routers')`:

```typescript
// Comparison only. Day to day, edit the scaffold-generated src/web.ts.
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code focus:5]
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});

app.listen(3000);
```

| Koa | aomex | Notes |
| --- | --- | --- |
| `app.proxy = true` | `proxyIP` | `detect` is convenient locally. In production use `specify` based on reverse-proxy hops, and write `header` and `hops` |
| `koa-bodyparser` / `koa-body` | [body()](/en/web/body) on the route | Declared per API. Site-wide limit uses `body.payload.maxSize` |
| `app.on('error', …)` | Unhandled errors go to `logger` by default | To change the public error JSON, use [formatError](/en/web/errors). Do not only rewrite the body in the error event |
| Handling SIGTERM yourself | App shutdown chain | See [Web app entry](/en/web/) |

`language` controls framework messages such as validation failures. Product i18n: [Business i18n](/en/advanced/i18n). After `pnpm start`, the home page is still `Hello World`, which means the entry still starts.

## Collapse `@koa/router` into a Router file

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

In aomex each file exports one `Router`, and the response must use `ctx.send`. Path parameters must go through `params()` first.

Create `src/routers/user.router.ts`:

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

Confirm `src/web.ts` already has:

```typescript
mount: [routers('./src/routers')],
```

Check:

```bash
curl -i http://localhost:3000/users
curl -i http://localhost:3000/users/1
curl -i http://localhost:3000/users/abc
```

The first two should be 200 JSON. `/users/abc` should be 422.

| `@koa/router` | aomex |
| --- | --- |
| `prefix` option | `Router({ prefix })` |
| `router.use(middleware)` | `Router({ mount: [...] })` |
| Per-route `router.get(path, mw1, mw2, handler)` | Object form: `mount: [mw1, mw2]` + `action` |
| `allowedMethods()` | Disallowed methods are handled by the framework. You do not mount another layer |
| Several `app.use(a.routes())` | Directory scan, or `routers([a, b])` in tests |

Writing only `ctx.body = …` does not send the response the way Koa does. Always switch to `ctx.send` / `ctx.throw` / `ctx.redirect`. Details: [HTTP routes](/en/web/router).

## The middleware signature looks similar; types still need a declaration

The signature is still `(ctx, next)`. Remember `await next()`. The biggest difference from Koa: if you only assign on ctx and do not write the generic, the field exists at runtime, but TypeScript still treats it as missing.

Create `src/middleware/request-id.md.ts`:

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
| `app.use(...)` | `WebApp` `mount` |
| `router.use(...)` | `Router({ mount: [...] })` |
| `router.get(path, mw, handler)` | That route object’s `mount` + `action` |

Open `src/web.ts`, add `withRequestId` before `routers('./src/routers')`, and add the import. Do not delete items the scaffold already has. Minimal comparison:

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

When site-wide mount attaches a field on ctx, keep `declare module '@aomex/web'` in `src/web.ts`. See [Web app entry](/en/web/). Middleware page: [Middleware](/en/core/middleware).

If you already have Koa middleware that only reads headers, writes logs, and does not change the body, a migration usually changes two places: read fields from `ctx.request.headers`, and export it as aomex middleware. The work that actually takes time is collecting validation that was scattered in actions into `rule`. Koa middleware cannot go into aomex `mount` as-is. Official CORS, compression, Helmet, and rate limits: use the matching `@aomex/*` package.

## Stop parsing parameters in the action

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

Switch to validators on mount. Change the list and create routes in `src/routers/user.router.ts` to:

```typescript
// Add these imports to src/routers/user.router.ts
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

Check:

```bash
curl -i 'http://localhost:3000/users?page=2'
curl -i 'http://localhost:3000/users?page=0'
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
```

`default(1)` keeps page a required number in the type even when the client omits it. Without `query()` you only have the wider `ctx.request.query`. Do not treat that as trusted input. `page=0` should return 422. Query string: [Query string](/en/web/query). JSON / forms: [Request body](/en/web/body). `:id`: [Path parameters](/en/web/params). Uploads: [File upload](/en/web/attach). Reusable field tables: [schema](/en/validators/schema).

## How responses and errors map

| Koa | aomex |
| --- | --- |
| `ctx.body = data` | `ctx.send(data)` |
| `ctx.status = 201; ctx.body = data` | `ctx.send(201, data)` |
| `ctx.status = 204` | `ctx.send(204)` |
| `ctx.throw(404, 'msg')` | `ctx.throw(404, 'msg')` (keep) |
| `ctx.redirect('/x')` | `ctx.redirect('/x')` |
| `ctx.set('X-Foo', '1')` | Use `ctx.response.setHeader(...)` (follow the editor type hints) |
| Building JSON in `app.on('error')` | Prefer [formatError](/en/web/errors) |

Write get-user-by-id as a pasteable version. Merge the block below into `src/routers/user.router.ts`, replacing the original `GET /:id`:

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
      return ctx.throw(404, 'User not found');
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

You should get 200, 404, and 422 respectively. To put the success body shape in docs, use [response()](/en/web/response). To wrap the whole site in `{ code, data }`, use [envelope](/en/web/envelope).

## Move login onto `@aomex/auth`

Koa’s `koa-session` and homemade JWT middleware map to [`@aomex/auth`](/en/web/auth/) (Bearer / Session / JWT / API Key). The scaffold checks Bearer by default. If you picked “none” at create time:

```bash
pnpm add @aomex/auth
```

To verify immediately, the block below accepts the development token `dev-token`. After you connect a user table, change `onLoaded`.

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

You should get 401 and 200 respectively. Strategy details: [Authentication](/en/web/auth/).

## Move database access into the service layer

Koa projects often put data access directly in route files or on `ctx.state`. After you move to aomex, collect it into a Service and register it with `combineServices`, so Console / Cron can call the same methods.

First put in an example that does not connect to a database, so you can get a run. Create `src/services/user.service.ts`:

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';

export default class UserService extends Service {
  async findAll() {
    return [{ id: 1, name: 'Ada' }];
  }
}
```

Open `src/services/index.ts` and add a line inside the existing `combineServices({ ... })` (keep the original keys; do not delete `passport` and similar):

```typescript
user: () => import('./user.service.js'),
```

Then change the route:

```typescript
// GET / in src/routers/user.router.ts
import { services } from '@/services';

router.get('/', {
  action: async (ctx) => { // [!code focus:4]
    const items = await services.user.findAll();
    ctx.send(items);
  },
});
```

Open `/users` in the browser again. You should see the user array. See [Service layer](/en/core/service). If you `new UserService()` yourself without registering it, shutdown cannot manage that instance. In real code, keep lazy factories written as `() => import('./user.service.js')`. Comparisons for other frameworks: [Migration overview](/en/migrate/).
