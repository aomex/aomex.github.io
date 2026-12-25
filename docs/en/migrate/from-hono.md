---
outline: deep
---

# Migrate from Hono

Hono’s chained routes and `Context` (`c.json` / `c.req`) stay light. When moving to aomex:

| Hono                             | aomex                                            |
| -------------------------------- | ------------------------------------------------ |
| `new Hono()` + adapter `serve`   | `new WebApp` + `listen` (Node process)           |
| `app.get(path, handler)`         | `Router` + `action`                              |
| `c.json` / `c.text`              | `ctx.send`                                       |
| `c.req.query` / `param` / `json` | Mount `query` / `params` / `body` → `ctx.*`      |
| `c.set` / `c.get`                | `middleware.web<{ … }>` fields on ctx            |
| `app.route('/api', sub)`         | Multiple `Router({ prefix })` or files in the directory |
| Zod validator middleware         | `rule` + `query()` / `body()`                    |

::: warning
aomex targets **Node.js** (scaffold requires Node `>=26.13.0`), not Cloudflare Workers, Deno Deploy, or Bun.serve edge runtimes. If your Hono app runs on the edge, migrating means **changing runtime and deploy model**—confirm infrastructure first, then move routes.
:::

Shared mental model: [Migration guide overview](/en/migrate/). If you do not have an aomex project yet, start with [Quick install](/en/starting/installation).

## What this page walks you through

1. Confirm the runtime is Node, then boot with `WebApp`
2. Fold chained `app.get` into `src/routers`
3. Replace hand-written `c.req.query` and Zod middleware with validators
4. Turn `c.set` variable slots into Props generics
5. Align responses / errors, and note JSX / RPC are off the core path

## App entry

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

On the edge you might `export default app`. aomex listens in-process:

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

| Hono                     | aomex                            |
| ------------------------ | -------------------------------- |
| Hand `app.fetch` to the runtime | `app.listen(port)`        |
| No required logger       | Required [`Logger`](/en/core/logger) |
| Middleware `app.use('*', …)` | `WebApp.mount`               |
| Trust proxy (runtime-dependent) | `proxyIP`                 |

See [Web app entry](/en/web/).

## Routes: chained → Router files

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

aomex splits by file; paths and body go on mount:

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

router.get('/:id', {
  // [!code focus:8]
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

| Hono                            | aomex                                            |
| ------------------------------- | ------------------------------------------------ |
| `.basePath('/api')`             | `Router({ prefix: '/api/…' })` or a shared outer prefix |
| `app.route('/users', usersApp)` | Separate Router files + their own prefixes       |
| Chained `.get().post()` on one path | Separate `router.get` / `router.post`        |
| Handler `return c.json`         | `ctx.send` (do not only `return` data)           |

See [HTTP routes](/en/web/router).

## Middleware and variable slots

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

aomex uses field names + generics (not string-key `get`/`set`):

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

```typescript
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

new WebApp({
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

```typescript
router.get('/debug', {
  action: async (ctx) => {
    ctx.send({ requestId: ctx.requestId });
  },
});
```

When global mount extends ctx, the entry also needs `declare module '@aomex/web'`—see [Web app entry](/en/web/). Middleware guide: [Middleware](/en/core/middleware).

`app.use('/admin/*', authMiddleware)` maps to `Router({ prefix: '/admin', mount: […] })`, which is easier to maintain than a long path-pattern list.

## Input validation

Hono often hand-parses or mounts `@hono/zod-validator`:

```typescript
app.get('/users', (c) => {
  const page = Number(c.req.query('page') ?? '1');
  return c.json({ page, items: [] });
});
```

aomex:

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

| Hono                         | aomex                                         |
| ---------------------------- | --------------------------------------------- |
| `c.req.query('page')`        | `query({ page: rule… })` → `ctx.query.page`   |
| `c.req.param('id')`          | `params({ id: rule… })` → `ctx.params.id`     |
| `await c.req.json()`         | `body({ … })` → `ctx.body` (framework parse + validate) |
| `zValidator('json', schema)` | `body(schema)` / `body({ … })`                |

See [Query string](/en/web/query) · [Request body](/en/web/body) · [Validators](/en/validators/).

## Responses and errors

| Hono                | aomex                              |
| ------------------- | ---------------------------------- |
| `c.json(data)`      | `ctx.send(data)`                   |
| `c.json(data, 201)` | `ctx.send(201, data)`              |
| `c.body(null, 204)` | `ctx.send(204)`                    |
| `c.text('…', 404)`  | `ctx.throw(404, '…')`              |
| `c.notFound()`      | `ctx.throw(404, '…')` or unmatched route |
| `c.redirect('/x')`  | `ctx.redirect('/x')`               |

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

Unified error JSON: [Error format](/en/web/errors).

## Auth, CORS, rate limit

Login checks use [`@aomex/auth`](/en/web/auth/)—do not drop a Hono home-grown bearer / `c.set('user')` stack straight into mount:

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

Other common capabilities:

- [CORS](/en/web/middleware/cors)
- [Rate limit](/en/web/security/rate-limit)

Do not drop Hono-specific middleware functions straight into aomex `mount`—Context types differ.

## Service layer

Hono often builds clients at module top level or uses light DI. After moving to aomex, prefer the [service layer](/en/core/service) so Console / Cron share it:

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

## JSX / RPC / clients

| Hono capability   | In aomex                                                             |
| ----------------- | -------------------------------------------------------------------- |
| JSX HTML output   | Not on the core path; APIs use JSON + a separate frontend            |
| `hc` RPC client   | Generate clients from OpenAPI, or hand-write fetch; see [Generate OpenAPI](/en/openapi/) |
| Edge Streams specialization | Re-estimate under Node and aomex SSE; see [SSE](/en/web/sse) |

Finish migrating the JSON API first, then decide whether the page layer stays on another runtime.

## Next steps

1. [Web app entry](/en/web/) — how a Node process boots
2. [HTTP routes](/en/web/router) — replace chained `app.get`
3. [Validators](/en/validators/) — replace hand-written / Zod middleware
4. [Middleware](/en/core/middleware) — Props instead of `c.set`
5. [Service layer](/en/core/service) — reusable business logic
6. [Migration guide overview](/en/migrate/)
