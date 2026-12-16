---
outline: deep
---

# Migrate from Express

Map Express’s `app.get` + `req` / `res` / `next` style onto aomex: entry becomes `WebApp`, routes move into `Router` files, validation goes on mount, responses use `ctx.send`. Most business helpers (queries, pricing, and so on) can `import` straight into an action or land in the [service layer](/en/core/service).

Shared mental model and suggested order: [Migration guide overview](/en/migrate/). If you do not have an aomex project yet, start with [Quick install](/en/starting/installation).

## What this page walks you through

1. Replace `express()` + `listen` with `WebApp`
2. Rewrite one `app.get` as an action under `src/routers`
3. Swap hand-written parse for `query()` / `body()` / `params()`
4. Turn `(req, res, next)` middleware into `middleware.web`
5. Align `res.json` / `next(err)` with `ctx.send` / `ctx.throw`

## App entry

Express commonly creates `app`, mounts global middleware, then `listen`:

```typescript
import express from 'express';

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.listen(3000);
```

In aomex you use `new WebApp`. **logger, language, and proxyIP are required**—omit any one and the compiler errors. Routes attach via `mount`, not scattered `app.use('/users', userRouter)` calls:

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

| Express                     | aomex                                               | Notes                                                                   |
| --------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------- |
| `express.json()`            | Per-route [body()](/en/web/body)                    | Parse per endpoint; site-wide size cap via `WebApp` `body.payload.maxSize` |
| `app.set('trust proxy', …)` | `proxyIP`                                           | Drives `ctx.request.ip`; do not fake production with forgeable detect   |
| `morgan` / custom access log| [Access log](/en/plugins/access-log) etc. on `mount`| Order before `routers`                                                  |
| Hand-rolled SIGTERM cleanup | App shutdown + service `onDestroy`                  | See [Web app entry](/en/web/) · [Service layer](/en/core/service)       |

Local run:

```bash
node --import tsx/esm --watch src/web.ts
```

## Route registration

Express can hang handlers on `app` directly or split `express.Router()`:

```typescript
import { Router } from 'express';

const users = Router();
users.get('/', async (req, res) => {
  res.json([{ id: 1, name: 'Ada' }]);
});
app.use('/users', users);
```

aomex convention: **one domain per `*.router.ts` file**, export a `Router`, then `routers('./src/routers')` scans the directory (tests can pass an instance array; only `*.router.ts` is scanned):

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
| `Router({ mergeParams })`         | Path params declared on **this** route’s `params()`         |
| `router.route('/x').get().post()` | Separate `router.get` / `router.post`                       |
| `app.use('/v1', v1Router)`        | `new Router({ prefix: '/v1' })` or multiple prefixed files  |
| Catch-all 404 middleware          | Unmatched routes are framework-handled; “resource not found” uses `ctx.throw(404)` |

Method-level and router-level mount, docs fields, disabling routes: [HTTP routes](/en/web/router).

## Reading the request: headers, IP, raw query

When porting middleware or logs, align field names:

| Express                       | aomex (common)                                                                    |
| ----------------------------- | --------------------------------------------------------------------------------- |
| `req.method` / `req.url`      | `ctx.request.method` / path-related fields (follow type hints)                    |
| `req.headers['x-request-id']` | `ctx.request.headers['x-request-id']`                                             |
| `req.ip`                      | `ctx.request.ip` (depends on `proxyIP`)                                           |
| `req.query` (unvalidated)     | Business input: `ctx.query` after `query()`; raw wide type on `ctx.request.query` |
| `req.params`                  | `ctx.params` after `params()`                                                     |
| `req.body`                    | `ctx.body` after `body()`                                                         |

::: warning
Without `query()` / `body()` / `params()`, do not treat `ctx.request.*` as already-validated business input—types are wide and you will not get an automatic **422**.
:::

## Input validation

Express itself does not validate. Common patterns are hand-written checks, or Zod / celebrate / express-validator:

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

In aomex, hang rules on the route mount; after they pass, types narrow; failures are automatic **422** and **never enter the action**:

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

Path params are validated the same way:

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

Shared pagination across list endpoints: extract to `src/schemas/*.schema.ts`, then `query(listQuerySchema)`. See [Query string](/en/web/query) · [Request body](/en/web/body) · [Path params](/en/web/params) · [Validators](/en/validators/).

File uploads in Express often use multer; aomex uses [file upload attach](/en/web/attach) (`rule.file()`)—do not stack another multer on the same route.

## Middleware

Express is `(req, res, next)`; errors often go `next(err)`. aomex is onion-style `(ctx, next)`: **always `await next()`**; reject with `ctx.throw` / throw—do not rely on `next(err)`.

Express:

```typescript
function requestId(req, res, next) {
  req.requestId = crypto.randomUUID();
  next();
}
app.use(requestId);
```

aomex—declare Props generics when attaching fields so later actions get completions:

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

Mount site-wide (before `routers`):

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

When a resource group needs login, use [`@aomex/auth`](/en/plugins/auth) (do not keep a home-grown JWT / custom-header Express middleware):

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

| Where to mount          | When                                                          |
| ----------------------- | ------------------------------------------------------------- |
| `WebApp.mount`          | CORS, access log, requestId, formatError                      |
| `Router({ mount })`     | Whole `/admin` group needs login (example above)              |
| Per-route `mount`       | Route-only body/query, or `auth.authorize(...)`               |

More on layers, `.skip`, and type merging: [Middleware](/en/core/middleware). Strategies: [Authentication](/en/plugins/auth).

::: warning
Do not drop Express middleware into aomex as `mount: [expressCors()]`—signatures are `req/res/next` and there is no Props merging. Rewrite as `middleware.web`, or wrap by reading `ctx.request` and calling `ctx.send`. For official CORS / Helmet / compression, install the matching `@aomex/*` packages.
:::

## Responses and errors

| Express                                    | aomex                                                              |
| ------------------------------------------ | ------------------------------------------------------------------ |
| `res.json(data)`                           | `ctx.send(data)` (default 200)                                     |
| `res.status(201).json(data)`               | `ctx.send(201, data)`                                              |
| `res.sendStatus(204)`                      | `ctx.send(204)`                                                    |
| `res.type('html').send(html)`              | Send per [Response constraints](/en/web/response); prefer explicit status and type |
| `res.redirect(302, '/x')`                  | `ctx.redirect('/x')` (default 302 when status omitted)             |
| `next(err)` / `res.status(404).json(...)`  | `ctx.throw(404, '未找到')`                                         |
| Central `app.use((err, req, res, next) => …)` | [formatError](/en/web/errors)                                   |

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

Unified error JSON envelope: put `formatError` **outside** `routers`, toward the front. When you need constrained success bodies in OpenAPI, also mount [response()](/en/web/response).

## Async and error propagation

In Express 4, async throws often need wrappers or `express-async-errors`, or they become unhandled rejections. aomex actions / middleware propagate as Promises; uncaught errors enter app error handling and hit `logger`.

| Scenario                          | Suggestion                                               |
| --------------------------------- | -------------------------------------------------------- |
| Missing resource, insufficient auth | `ctx.throw(404                                 | 403, '…')` |
| Validation failure                | Leave to `query`/`body`/`params`; no hand-written **422**    |
| Programming bugs, driver errors   | Throw Error; framework logs 5xx—do not return stacks to clients |

## Static files and CORS

| Express                    | aomex                                  |
| -------------------------- | -------------------------------------- |
| `express.static('public')` | [Static files](/en/plugins/serve-static) |
| `cors` package             | [CORS](/en/plugins/cors)               |

Mount on `WebApp.mount` (or the needed Router); watch order relative to `routers`.

## Migrate Console alongside

Express repos often have `scripts/migrate.js` and standalone `bin/`. In aomex you can turn those into [Console commands](/en/console/) that **share** `services` / `schemas` with Web—one validation and data-access stack. Schedules: [Cron](/en/plugins/cron).

## Next steps

1. [Web app entry](/en/web/) — required fields, mount order, shutdown, body limits
2. [HTTP routes](/en/web/router) — prefix, method-level mount, docs
3. [Validators](/en/validators/) — how `rule.*` narrows types
4. [Service layer](/en/core/service) — move DB access out of actions
5. [Authentication](/en/plugins/auth) — replace home-grown JWT middleware
6. Other frameworks: [Migration guide overview](/en/migrate/)
