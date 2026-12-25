---
outline: deep
---

# Migrate from Hono

[Hono](https://hono.dev/) can write routes as a chain. Handlers use `c.json` / `c.req` to read and write the request. When you move to aomex, start by mapping these names:

| Hono | aomex |
| --- | --- |
| `new Hono()` + adapter `serve` | `new WebApp` + `listen` (runs in a Node process) |
| `app.get(path, handler)` | `Router` + `action` |
| `c.json` / `c.text` | `ctx.send` |
| `c.req.query` / `param` / `json` | `query` / `params` / `body` on mount, then read `ctx.*` |
| `c.set` / `c.get` | Middleware attaches fields onto ctx |
| `app.route('/api', sub)` | Several `Router({ prefix })`, or several files in a directory |
| Zod validation middleware | `rule` + `query()` / `body()` |

aomex is for Node.js. The scaffold and the framework both require Node `>=26.13.0`. It runs in a Node process. Edge runtimes such as Cloudflare Workers, Deno Deploy, and `Bun.serve` do not match. If your Hono app currently runs on the edge, moving it also means changing runtime and deploy—confirm the server can run Node before you move routes.

Run `node -v` in a terminal and confirm this machine is Node.js `>=26.13.0`. Then create an aomex project with [Quick install](/en/starting/installation). The home page should show `Hello World`, and Docker should stay running. Plan to deploy the old Hono service on Node. If you must stay on an edge runtime, the steps on this page cannot land as written. The scaffold already wrote the required items in `src/web.ts`. Whole-repo order: [Migration overview](/en/migrate/).

## Confirm you are on Node, then start with WebApp

Common Hono on Node:

```typescript
import { Hono } from 'hono';
import { serve } from '@hono/node-server';

const app = new Hono();
app.get('/health', (c) => {
  return c.json({ ok: true });
});

serve({ fetch: app.fetch, port: 3000 });
```

On the edge it may be `export default app`, handing `fetch` to the platform. aomex `listen`s in the process:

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

| Hono | aomex |
| --- | --- |
| Hand `app.fetch` to the runtime | `app.listen(port)`, or `app.http(...).listen(...)` in the scaffold |
| Logger is not required | Required [`Logger`](/en/core/logger) |
| Middleware `app.use('*', …)` | `WebApp` `mount` |
| Whether to trust the proxy (depends on runtime) | `proxyIP` |

After `pnpm start`, the terminal prints `HTTP server is listening`, and the browser home page is `Hello World`. See [Web app entry](/en/web/). If Node is below `26.13.0`, the scaffold or dependency install fails. If you still `export default` the edge way and never `listen`, this machine will not open a listening port.

## Collapse chained routes into a Router file

Hono:

```typescript
const app = new Hono().basePath('/api');

app.get('/users', (c) => {
  return c.json([{ id: 1, name: 'Ada' }]);
});

app.get('/users/:id', (c) => {
  return c.json({ id: c.req.param('id') });
});

app.post('/users', async (c) => {
  const body = await c.req.json<{ username: string }>();
  return c.json(body, 201);
});
```

aomex splits by file. Path parameters and the body go into mount. The handler must `ctx.send`. Returning data does not send a response.

Create `src/routers/user.router.ts`:

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/api/users' });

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

Check (note the prefix is `/api/users`):

```bash
curl -i http://localhost:3000/api/users
curl -i http://localhost:3000/api/users/1
curl -i http://localhost:3000/api/users/abc
curl -i -X POST http://localhost:3000/api/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
```

In `/api/users/1`, `id` is already a number. `abc` is 422. A valid POST is 201.

| Hono | aomex |
| --- | --- |
| `.basePath('/api')` | `Router({ prefix: '/api/…' })`, or each file writes its own prefix |
| `app.route('/users', usersApp)` | A separate Router file + its own prefix |
| Chained `.get().post()` on the same path | Write `router.get` / `router.post` separately |
| Handler `return c.json(...)` | `ctx.send(...)` |

See [HTTP routes](/en/web/router).

## Turn `c.set` into a field on ctx

Hono:

```typescript
app.use('*', async (c, next) => {
  c.set('requestId', crypto.randomUUID());
  await next();
});

app.get('/debug', (c) => {
  return c.json({ requestId: c.get('requestId') });
});
```

aomex uses field names, not string-key `get` / `set`. When you attach a field on ctx, write the generic so later actions can autocomplete.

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

Open `src/web.ts` and add `withRequestId` before `routers('./src/routers')`:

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

Day to day, insert this item into the scaffold’s existing `mount` array. Do not delete CORS, error format, and similar items. When you extend ctx site-wide, keep `declare module '@aomex/web'`. See [Web app entry](/en/web/) · [Middleware](/en/core/middleware).

Then you can add a debug route to confirm the field is readable. Create `src/routers/debug.router.ts`:

```typescript
// src/routers/debug.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/debug', {
  action: async (ctx) => {
    ctx.send({ requestId: ctx.requestId });
  },
});
```

If the editor does not know `ctx.requestId`, first check that `src/web.ts` mounted this middleware, and that `declare module` is still there. Then:

```bash
curl -i http://localhost:3000/debug
```

You should get JSON with `requestId`.

`app.use('/admin/*', authMiddleware)` maps to `Router({ prefix: '/admin', mount: […] })`, which is clearer than maintaining a long list of path patterns. Hono-specific middleware cannot go into aomex `mount` directly. The context object is not the same.

## Replace handwritten query or Zod with validators

Hono often writes checks by hand, or mounts `@hono/zod-validator`:

```typescript
app.get('/users', (c) => {
  const page = Number(c.req.query('page') ?? '1');
  return c.json({ page, items: [] });
});
```

Change the user list to include validation. You can create `src/routers/users-page.router.ts`, or put the list route with prefix `/users` in its own file, so it does not mix with the earlier `/api/users` example. The block below uses `/users`:

```typescript
// src/routers/users-page.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:11]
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

```bash
curl -i 'http://localhost:3000/users?page=2'
curl -i 'http://localhost:3000/users?page=abc'
```

| Hono | aomex |
| --- | --- |
| `c.req.query('page')` | `query({ page: rule… })`, then read `ctx.query.page` |
| `c.req.param('id')` | `params({ id: rule… })`, then read `ctx.params.id` |
| `await c.req.json()` | `body({ … })`, then read `ctx.body` (the framework parses and validates) |
| `zValidator('json', schema)` | `body(schema)` or `body({ … })` |

See [Query string](/en/web/query) · [Request body](/en/web/body) · [Validators](/en/validators/).

## How to write responses and errors

| Hono | aomex |
| --- | --- |
| `c.json(data)` | `ctx.send(data)` |
| `c.json(data, 201)` | `ctx.send(201, data)` |
| `c.body(null, 204)` | `ctx.send(204)` |
| `c.text('…', 404)` | `ctx.throw(404, '…')` |
| `c.notFound()` | `ctx.throw(404, '…')`, or let the framework handle unmatched routes |
| `c.redirect('/x')` | `ctx.redirect('/x')` |

Write get-user-by-id as a verifiable version. You can put it in `src/routers/users-page.router.ts`:

```typescript
import { params, query, Router } from '@aomex/web';
import { rule } from '@aomex/common';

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

You should get 200, 404, and 422 respectively. Unified error JSON: [Error format](/en/web/errors). The scaffold `src/web.ts` usually already mounts formatError.

## Login, CORS, rate limits

Login checks use [`@aomex/auth`](/en/web/auth/). Do not move homemade bearer code from Hono, or `c.set('user')`, into mount. The scaffold checks Bearer by default. If you picked “none” at create time:

```bash
pnpm add @aomex/auth
```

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

CORS: [CORS](/en/web/middleware/cors). Rate limits: [Rate limit](/en/web/security/rate-limit).

## Put business logic in the service layer

Hono often creates clients at module top level. After you move to aomex, collect them into the [service layer](/en/core/service) so Console / Cron can share them.

```typescript
// src/services/user.service.ts
import { Service } from '@aomex/common';

export default class UserService extends Service {
  async findAll() {
    return [{ id: 1, name: 'Ada' }];
  }
}
```

Register in `combineServices` in `src/services/index.ts`:

```typescript
user: () => import('./user.service.js'),
```

In the route:

```typescript
import { Router } from '@aomex/web';
import { services } from '@/services';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  action: async (ctx) => {
    const items = await services.user.findAll();
    ctx.send(items);
  },
});
```

If you already created a `/users` list route earlier, change that action to call `services.user.findAll()`. Do not create another conflicting `GET /users`.

## JSX, RPC, clients

| Hono capability | In aomex |
| --- | --- |
| JSX HTML output | APIs return JSON. Pages go to a separate frontend |
| `hc` RPC client | Generate a client from OpenAPI, or write fetch by hand. See [Generate OpenAPI](/en/openapi/) |
| Edge Streams specializations | Re-evaluate for Node. Server push: [SSE](/en/web/sse) |

Finish migrating the JSON API first, then decide whether the page layer stays on another runtime. Comparisons for other frameworks: [Migration overview](/en/migrate/).
