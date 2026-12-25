---
outline: deep
---

# Migrate from Fastify

[Fastify](https://fastify.dev/) emphasizes plugin encapsulation, JSON Schema for validation, and hooks for the request lifecycle. When you move to aomex, start by mapping these names:

| Fastify | aomex |
| --- | --- |
| `fastify.get` / `route` | `Router` + `action` + `ctx.send` |
| `schema.querystring` / `body` on the route | `query()` / `body()` + `rule` on mount |
| `preHandler` / `onRequest` | `mount` middleware at the same level or outer |
| `fastify-plugin` + `decorate` | Middleware attaches onto ctx, or goes into the [service layer](/en/core/service) |
| `setErrorHandler` | [formatError](/en/web/errors) |
| `register` plugin tree | `WebApp` `mount` order + route directory |

Create an aomex project with [Quick install](/en/starting/installation) first. The home page should show `Hello World`, and Docker should stay running. Whole-repo order: [Migration overview](/en/migrate/). Then open the original Fastify project and pick a GET that has a schema. The scaffold already wrote `src/web.ts`. While you migrate, add route files first, and confirm `mount` still ends with `routers('./src/routers')`.

## Map the app entry to WebApp

Fastify:

```typescript
import Fastify from 'fastify';

const app = Fastify({ logger: true, trustProxy: true });

await app.register(corsPlugin);
await app.register(userRoutes, { prefix: '/users' });

await app.listen({ port: 3000, host: '0.0.0.0' });
```

aomex must receive a [`Logger`](/en/core/logger) instance. The scaffold already generated `src/services/logger.service.ts`. The block below is for comparison only. Do not overwrite the scaffold file:

```typescript
// Comparison only. Day to day, edit the scaffold-generated src/web.ts.
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code focus:7]
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [cors(), routers('./src/routers')],
});

app.listen(3000);
```

| Fastify | aomex |
| --- | --- |
| Built-in `logger: true` | Required Logger instance (scaffold already generated it) |
| `trustProxy` | `proxyIP`. Locally you can use `detect`. In production switch to `specify` |
| `register(plugin)` | Middleware or `routers` in `mount`. Reusable capabilities become `@aomex/*` packages or local middleware |
| `prefix` on `register` | `Router({ prefix })` |
| `close` hook | App shutdown + Service teardown |

After `pnpm start`, the home page is still `Hello World`. See [Web app entry](/en/web/).

## Change routes into Router files, and send explicitly

Fastify supports returning a value directly, and also a `route` object:

```typescript
app.get('/users', async () => {
  return [{ id: 1, name: 'Ada' }];
});

app.route({
  method: 'POST',
  url: '/users',
  schema: {
    body: {
      type: 'object',
      required: ['username'],
      properties: {
        username: { type: 'string', minLength: 2 },
      },
    },
  },
  handler: async (req, reply) => {
    reply.code(201);
    return req.body;
  },
});
```

aomex does not treat a return value as the response body. You must `ctx.send`. Validation is written in mount.

Create `src/routers/user.router.ts`:

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  action: async (ctx) => {
    ctx.send([{ id: 1, name: 'Ada' }]);
  },
});

router.post('/', { // [!code focus:11]
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
      email: rule.email().optional(),
    }),
  ],
  action: async (ctx) => {
    ctx.send(201, ctx.body);
  },
});
```

Check:

```bash
curl -i http://localhost:3000/users
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
curl -i -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"a"}'
```

The first two should succeed. A username that is too short should be 422.

| Fastify | aomex |
| --- | --- |
| `return data` / `reply.send(data)` | `ctx.send(data)` |
| `reply.code(201).send(data)` | `ctx.send(201, data)` |
| Registering several methods on the same path | Write `router.get` / `router.post` separately |
| Plugin that encapsulates routes | One `src/routers/*.router.ts` file |

If the action only `return`s an array, the client gets no JSON. See [HTTP routes](/en/web/router).

## Replace JSON Schema with validators

Fastify uses JSON Schema for runtime validation. TypeScript types often need a second interface. aomex `rule` checks and infers types in one place, and also feeds OpenAPI.

Fastify query string:

```typescript
app.get('/users', {
  schema: {
    querystring: {
      type: 'object',
      properties: {
        page: { type: 'integer', minimum: 1, default: 1 },
        size: { type: 'integer', minimum: 5, maximum: 50, default: 10 },
      },
    },
  },
  handler: async (req) => {
    return { page: req.query.page, items: [] };
  },
});
```

Replace `GET /` in `src/routers/user.router.ts` with:

```typescript
import { rule } from '@aomex/common';
import { body, query, Router } from '@aomex/web';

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
```

```bash
curl -i 'http://localhost:3000/users?page=2&size=10'
curl -i 'http://localhost:3000/users?page=abc'
```

On a valid request, `page` and `size` are already numbers. `page=abc` is 422.

| JSON Schema | aomex `rule` |
| --- | --- |
| `type: 'integer'` | `rule.int()` |
| `type: 'number'` | `rule.number()` |
| `type: 'string', format: 'email'` | `rule.email()` |
| `minLength` / `maxLength` | `.length({ min, max })` |
| `minimum` / `maximum` | `.min` / `.max` |
| `default` | `.default(…)` |
| Optional property | `.optional()` |
| `type: 'object', properties` | `rule.object({ … })` or `schema({ … })` |
| `type: 'array'` | `rule.array(…)`. Root-level array bodies: [Request body](/en/web/body) |
| `oneOf` / `anyOf` | `rule.oneOf` / `rule.anyOf` |

Reusable field tables go in `src/schemas/*.schema.ts`. See [Validators](/en/validators/) · [schema](/en/validators/schema).

Path parameters:

```typescript
router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

Remember to add the `params` import at the top of the file. `/users/1` should return `{"id":1}`.

Fastify’s `schema.response` maps to [response()](/en/web/response): it constrains `ctx.send` and writes into OpenAPI, but it does not send the response for you.

## Turn hooks into mount

| Fastify hook | How aomex does it |
| --- | --- |
| `onRequest` | Middleware near the front of `WebApp` or Router mount |
| `preParsing` / `preValidation` | Usually just `body()` / `query()`. You do not split another layer |
| `preHandler` (auth, attach user) | Route or Router `mount` |
| `preSerialization` / `onSend` | After `await next()` in middleware, or envelope |
| `onResponse` | Access log and similar, see [Access log](/en/web/middleware/access-log) |
| `onError` / `setErrorHandler` | [formatError](/en/web/errors) |

When `preHandler` checks login, use [`@aomex/auth`](/en/web/auth/). Do not hand-write code that reads the `authorization` header. The scaffold checks Bearer by default. If you picked “none” at create time:

```bash
pnpm add @aomex/auth
```

Use a development token first so you can verify immediately:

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

You should get 401 and 200 respectively. Strategy details: [Authentication](/en/web/auth/) · [Bearer strategy](/en/web/auth/auth-bearer-strategy).

## Turn decorate into ctx fields or the service layer

Fastify:

```typescript
app.decorate('db', db);
app.decorateRequest('requestId', '');

app.addHook('onRequest', async (req) => {
  req.requestId = crypto.randomUUID();
});
```

Fields that belong to this request attach onto ctx with middleware. Login state uses `@aomex/auth` from the previous section. Process-level clients (database, Redis) go into the [service layer](/en/core/service), or you use the `cache` / `prisma` the scaffold already generated.

Request-id example. Create `src/middleware/request-id.md.ts`:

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

Then add `withRequestId` in `src/web.ts` `mount`, before `routers(...)`. After you mount it site-wide, keep `declare module '@aomex/web'` at the end of the file.

Reusable capabilities wrapped in `fastify-plugin`: turn them into project `src/middleware`, or a separate package, export a middleware function, and call it from `mount`. You do not need to keep Fastify’s `register` encapsulation. Fastify plugins cannot go into aomex `mount` as-is either.

## How to write responses and errors

| Fastify | aomex |
| --- | --- |
| `return data` | `ctx.send(data)` |
| `reply.send(data)` | `ctx.send(data)` |
| `reply.code(404).send(...)` | `ctx.throw(404, '…')` |
| `reply.redirect('/x')` | `ctx.redirect('/x')` |
| `setErrorHandler` | `formatError` |
| Default shape of validation errors | The framework returns 422. Public envelope uses formatError and language |

Write get-user-by-id as a verifiable version. Merge the block below into `src/routers/user.router.ts`:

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

You should get 200, 404, and 422 respectively.

## Static assets, rate limits, compression

| Fastify ecosystem | aomex |
| --- | --- |
| `@fastify/static` | [Static files](/en/web/middleware/serve-static) |
| `@fastify/cors` | [CORS](/en/web/middleware/cors) |
| `@fastify/rate-limit` | [Rate limit](/en/web/security/rate-limit) |
| `@fastify/compress` | [Compression](/en/web/middleware/compress) |
| `@fastify/swagger` | [Generate OpenAPI](/en/openapi/) + docs UI packages |

When you mount into `WebApp` `mount`: CORS and logs go near the front, `routers` near the back. In production, per-IP rate limits and compression usually belong on Nginx, not in the Node process. Validation rules: [Validators](/en/validators/). Comparisons for other frameworks: [Migration overview](/en/migrate/).
