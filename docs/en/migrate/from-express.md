---
outline: deep
---

# Migrate from Express

[Express](https://expressjs.com/) is a common Node.js HTTP framework: you register paths with `app.get`, then read the request and write the response in `(req, res, next)`. This page maps that style to aomex: the entry becomes `WebApp`, routes move into `Router` files, validation goes into mount, and responses use `ctx.send`. Database queries, pricing, and similar business functions can usually be called from the action, or moved into the [service layer](/en/core/service).

How to sequence the whole repo: [Migration overview](/en/migrate/).

Create an aomex project with [Quick install](/en/starting/installation) first. Confirm `http://localhost:3000` shows `Hello World`, and keep Docker running. Then open the original Express project and pick the simplest GET as the first cut. The scaffold already wrote logger, language, and proxyIP in `src/web.ts`. Do not delete those three while you migrate—if one is missing, TypeScript errors and the server will not start.

## Map the app entry to WebApp

A typical Express app creates `app`, mounts global middleware, then calls `listen`:

```typescript
import express from 'express';

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.listen(3000);
```

In aomex you use `new WebApp`. **logger, language, and proxyIP are required**. Routes mount through `mount`, instead of calling `app.use('/users', userRouter)` all over the place.

Open the scaffold-generated `src/web.ts`. You will see a structure like this (how much middleware is present depends on the options you picked at create time). When you migrate routes, first confirm this item is last:

```typescript
mount: [routers('./src/routers')],
```

The smallest comparable entry is below, so you can see the three required fields. The scaffold file is more complete. Day to day, edit the scaffold file. Do not overwrite middleware such as CORS and error format that it already mounted.

```typescript
// Comparison only. Day to day, edit the scaffold-generated src/web.ts. Do not overwrite it with this file.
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

| Express | aomex | Notes |
| --- | --- | --- |
| `express.json()` | [body()](/en/web/body) on the route | Parsed per API declaration. Site-wide size limit uses `WebApp` `body.payload.maxSize` |
| `app.set('trust proxy', …)` | `proxyIP` | Decides `ctx.request.ip`. Locally you can use `detect`. In production switch to `specify` based on reverse-proxy hops |
| `morgan` / handwritten access log | [Access log](/en/web/middleware/access-log) | Mount in `mount`, before `routers` |
| Process handles SIGTERM itself | App shutdown + service teardown | See [Web app entry](/en/web/) · [Service layer](/en/core/service) |

`language` controls framework messages such as validation failures. Product i18n on the page: [Business i18n](/en/advanced/i18n). `proxyIP: { mode: 'detect' }` is convenient locally. In production, if Nginx sits in front and you keep detect, clients can forge forwarded headers, and IPs in logs and risk control will be wrong. Production setup: [Web app entry](/en/web/). Keep `pnpm start` running. If the browser can still open the home page `Hello World`, the entry is intact.

## Write a GET as a Router file

Express can attach handlers directly on `app`, or split them into `express.Router()`:

```typescript
import { Router } from 'express';

const users = Router();
users.get('/', async (req, res) => {
  res.json([{ id: 1, name: 'Ada' }]);
});
app.use('/users', users);
```

aomex convention is one domain per `*.router.ts` file that exports a Router named `router`. `routers('./src/routers')` scans that directory. If the file name is wrong, or you did not export a Router, this path will not appear.

Create `src/routers/user.router.ts` and paste:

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

`prefix: '/users'` is the equivalent of Express `app.use('/users', users)`. The `'/'` in the file ends up as `/users`.

If `pnpm start` is running, saving usually reloads. Open [http://localhost:3000/users](http://localhost:3000/users) in a browser. You should see:

```json
[{ "id": 1, "name": "Ada" }]
```

You can also use:

```bash
curl -i http://localhost:3000/users
```

| Express | aomex |
| --- | --- |
| `Router({ mergeParams: true })` | Path parameters are declared with `params()` on this route |
| `router.route('/x').get().post()` | Write `router.get` / `router.post` separately |
| `app.use('/v1', v1Router)` | `new Router({ prefix: '/v1' })`, or several files with prefixes |
| 404 fallback middleware | Unmatched paths are handled by the framework. “This record was not found” in business code uses `ctx.throw(404, '…')` |

If you write `export const users = new Router()`, the scan will not pick it up, and `/users` returns 404. If you omit `ctx.send`, the client gets no JSON. Method-level and router-level mount, docs fields, and temporarily disabling a route: [HTTP routes](/en/web/router).

## Which side of ctx request fields live on

When you migrate middleware or logs, look up fields in this table:

| Express | aomex |
| --- | --- |
| `req.method` / `req.url` | `ctx.request.method` / `ctx.request.url` |
| `req.headers['x-request-id']` | `ctx.request.headers['x-request-id']` |
| `req.ip` | `ctx.request.ip` (affected by `proxyIP`) |
| `req.query` (unvalidated) | Business input uses `ctx.query` after `query()` is mounted. Raw values are on `ctx.request.query` |
| `req.params` | `ctx.params` after `params()` is mounted |
| `req.body` | `ctx.body` after `body()` is mounted |

If you did not mount `query()` / `body()` / `params()`, do not treat `ctx.request.*` as already-checked business input. Those values have wide types, and they will not automatically return 422.

## Replace handwritten parsing with route validation

Express itself does not validate. The usual approach is handwritten checks, or another validation library:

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

In aomex, mount the rules on the route. After the check passes, types narrow. Failure returns **422** automatically and never enters the action.

Replace the whole `src/routers/user.router.ts` with:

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

Check:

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

With no parameters, `page` is `1`. `page=abc` is 422. A valid POST is 201. A username that is too short is 422.

Path parameters are checked first too. Append this block to the same route file:

```typescript
router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

Also add `params` to the import at the top of the file:

```typescript
import { body, params, query, Router } from '@aomex/web';
```

`/users/1` should return `{"id":1}`. `/users/abc` should be 422.

When several list APIs share pagination, pull the fields into `src/schemas/*.schema.ts` and call `query(listQuerySchema)`. See [Query string](/en/web/query) · [Request body](/en/web/body) · [Path parameters](/en/web/params) · [Validators](/en/validators/). File uploads in Express often use multer. aomex uses [file upload attach](/en/web/attach) (`rule.file()`). Do not wrap the same route in multer as well.

## Rewrite Express middleware as `(ctx, next)`

Express middleware is `(req, res, next)`, and errors often go through `next(err)`. aomex is `(ctx, next)`: if later logic should keep running, you must `await next()`. Business rejects use `ctx.throw`. Do not go through `next(err)` anymore.

Express:

```typescript
function requestId(req, res, next) {
  req.requestId = crypto.randomUUID();
  next();
}
app.use(requestId);
```

aomex: when you attach a field on ctx, declare the field name and type with a generic so later actions can autocomplete.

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

To mount it site-wide, open `src/web.ts` and add `withRequestId` in the existing `mount` array, before `routers('./src/routers')`. Do not delete other items the scaffold already has. The full minimal comparison:

```typescript
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [
    withRequestId, // [!code focus:3]
    routers('./src/routers'),
  ],
});
```

After you mount it site-wide and add a field on ctx, keep the scaffold’s `declare module '@aomex/web'` in `src/web.ts`. Otherwise `ctx.requestId` exists at runtime, but the editor does not know it. See [Web app entry](/en/web/).

When a group of resources needs login, use [`@aomex/auth`](/en/web/auth/). Do not keep mounting homemade JWT middleware, or Express middleware that only reads a custom header. The scaffold checks Bearer by default, so `@aomex/auth` is already installed. If you picked “none” at create time, run in the project root:

```bash
pnpm add @aomex/auth
```

So you can verify with curl immediately, `onLoaded` below accepts a hardcoded development token. After you connect a real user table, change it to a database lookup.

If `src/middleware/auth.md.ts` already exists, edit it to match the block below. If it does not exist, create it:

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

Create `src/routers/admin.router.ts`:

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

Check:

```bash
curl -i http://localhost:3000/admin/stats
curl -i http://localhost:3000/admin/stats \
  -H 'Authorization: Bearer dev-token'
```

The first request should be 401. The second should be 200 and return the user object.

| Where to mount | When |
| --- | --- |
| `WebApp` `mount` | CORS, access log, requestId, formatError |
| `Router({ mount })` | The whole `/admin` group needs login (example above) |
| Per-route `mount` | A body / query unique to this route, or `auth.authorize(...)` |

Do not drop Express middleware into aomex `mount` as-is. The signature is `req/res/next`, and types will not merge. Rewrite it as aomex middleware, or in a wrapper read `ctx.request` and call `ctx.send`. Official CORS / Helmet / compression and similar packages: install the matching `@aomex/*` package. More layers: [Middleware](/en/core/middleware). Strategy details: [Authentication](/en/web/auth/).

## How to write responses and errors

| Express | aomex |
| --- | --- |
| `res.json(data)` | `ctx.send(data)` (default 200) |
| `res.status(201).json(data)` | `ctx.send(201, data)` |
| `res.sendStatus(204)` | `ctx.send(204)` |
| `res.redirect(302, '/x')` | `ctx.redirect('/x')` (omitting the status code defaults to 302) |
| `next(err)` / `res.status(404).json(...)` | `ctx.throw(404, 'Not found')` |
| Central `app.use((err, req, res, next) => …)` | [formatError](/en/web/errors) |

Write “get user by id” as a pasteable version. Merge the function and route below into `src/routers/user.router.ts` (if `GET /:id` already exists, replace it with this block):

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

You should get 200, 404, and 422 respectively. The scaffold `src/web.ts` usually already mounts `formatError` (the export is named `globalErrorRewrite`). With it, errors become JSON. Without it, the default is plain text. Unified envelope: [Error format](/en/web/errors). When you need to constrain the success body and write it into OpenAPI, mount [response()](/en/web/response).

Errors thrown inside async functions are forwarded as Promises. Uncaught ones are logged to `logger`. Missing resources and insufficient permissions use `ctx.throw`. Validation failure is handled by `query` / `body` / `params`; you do not hand-write 422. Programming errors can throw `Error`; the framework records them as 5xx, but do not return the stack to the client.

## Static files, CORS, and Console

| Express | aomex |
| --- | --- |
| `express.static('public')` | [Static files](/en/web/middleware/serve-static) |
| `cors` package | [CORS](/en/web/middleware/cors) |

The scaffold usually already mounts CORS. Put both in `WebApp` `mount` (or on the Router that needs them), and before `routers`.

Express projects often have `scripts/migrate.js` and a standalone `bin/`. aomex can turn those into [Console commands](/en/console/), sharing `services` / `schemas` with Web. Cron jobs: [Cron](/en/console/cron). After HTTP is migrated, open another terminal and run `pnpm aomex hello` to confirm the command entry still works. Comparisons for other frameworks: [Migration overview](/en/migrate/).
