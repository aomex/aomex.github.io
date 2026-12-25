---
outline: deep
---

# Migrate from Fastify

Fastify emphasizes plugin packaging, JSON Schema validation, and hook lifecycles. When moving to aomex:

| Fastify                            | aomex                                               |
| ---------------------------------- | --------------------------------------------------- |
| `fastify.get` / `route`            | `Router` + `action` + `ctx.send`                    |
| Route `schema.querystring` / `body` | Mount `query()` / `body()` + `rule`                |
| `preHandler` / `onRequest`         | Same-level or outer `mount` middleware              |
| `fastify-plugin` + `decorate`      | `middleware.web<{…}>` or [service layer](/en/core/service) |
| `setErrorHandler`                  | [formatError](/en/web/errors)                       |
| `register` plugin tree             | `WebApp.mount` order + route directory              |

Shared mental model: [Migration guide overview](/en/migrate/). If you do not have an aomex project yet, start with [Quick install](/en/starting/installation).

## What this page walks you through

1. Boot with `WebApp` instead of `Fastify()` + `listen`
2. Rewrite one schema-backed route as `rule` + mount
3. Map `preHandler` to the three mount layers
4. Move plugin decoration into middleware or services
5. Align `reply.send` / error handling with OpenAPI

## App entry

```typescript
import Fastify from 'fastify';

const app = Fastify({ logger: true, trustProxy: true });

await app.register(corsPlugin);
await app.register(userRoutes, { prefix: '/users' });

await app.listen({ port: 3000, host: '0.0.0.0' });
```

aomex:

```typescript
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  // [!code focus:8]
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [cors(), routers('./src/routers')],
});

app.listen(3000);
```

| Fastify                   | aomex                                                           |
| ------------------------- | --------------------------------------------------------------- |
| Built-in `logger: true`   | Required [`Logger`](/en/core/logger) instance (scaffold provides one) |
| `trustProxy`              | `proxyIP` (use `specify` in production)                         |
| `register(plugin)`        | Middleware / `routers` in `mount`; business plugins become packages or local middleware |
| `prefix` on register options | `Router({ prefix })`                                         |
| `close` hooks             | App shutdown + Service `onDestroy`                              |

See [Web app entry](/en/web/).

## Route registration

Fastify supports functional style and `route` objects:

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

aomex—**return values are not the response body**; use `ctx.send`. Schema goes on mount:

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

router.post('/', {
  // [!code focus:12]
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

| Fastify                            | aomex                               |
| ---------------------------------- | ----------------------------------- |
| `return data` / `reply.send(data)` | `ctx.send(data)`                    |
| `reply.code(201).send(data)`       | `ctx.send(201, data)`               |
| `method: ['GET','HEAD']`           | Register separately or use supported method APIs |
| Route plugin wrappers              | One `src/routers/*.router.ts` file  |

See [HTTP routes](/en/web/router).

## JSON Schema → validators

Fastify uses AJV + JSON Schema; TypeScript interfaces are often declared again. aomex `rule` covers **both** runtime validation and type inference, and feeds OpenAPI.

Query string mapping:

```typescript
// Fastify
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

```typescript
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

// [!code focus:13]
router.get('/', {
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

| JSON Schema                       | aomex `rule`                                           |
| --------------------------------- | ------------------------------------------------------ |
| `type: 'integer'`                 | `rule.int()`                                           |
| `type: 'number'`                  | `rule.number()`                                        |
| `type: 'string', format: 'email'` | `rule.email()`                                         |
| `minLength` / `maxLength`         | `.length({ min, max })` etc.                           |
| `minimum` / `maximum`             | `.min` / `.max`                                        |
| `default`                         | `.default(…)`                                          |
| Optional property                 | `.optional()`                                          |
| `type: 'object', properties`      | `rule.object({ … })` or `schema({ … })`                |
| `type: 'array'`                   | `rule.array(…)`; root array bodies: [Request body](/en/web/body) |
| `oneOf` / `anyOf`                 | `rule.oneOf` / `rule.anyOf`                            |

Reusable field tables live in `src/schemas/*.schema.ts`. See [Validators](/en/validators/) · [schema](/en/validators/schema).

Path params:

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

Fastify’s `schema.response` maps to [response()](/en/web/response): it constrains `ctx.send` and feeds OpenAPI—it does not replace actually sending.

## Hooks → mount

| Fastify hook                   | What to do in aomex                                   |
| ------------------------------ | ----------------------------------------------------- |
| `onRequest`                    | Early middleware on `WebApp.mount` or Router mount    |
| `preParsing` / `preValidation` | Usually just `body()`/`query()`; rarely need a split  |
| `preHandler` (auth, attach user) | Route / Router `mount`                              |
| `preSerialization` / `onSend`  | After `await next()`, or envelope                     |
| `onResponse`                   | Access logs etc.; see [Access log](/en/web/middleware/access-log) |
| `onError` / `setErrorHandler`  | [formatError](/en/web/errors)                         |

For login checks in `preHandler`, use [`@aomex/auth`](/en/web/auth/)—do not hand-read `authorization` / custom role headers:

```typescript
// src/middleware/auth.md.ts
import { Auth } from '@aomex/auth';
import { AuthBearerStrategy } from '@aomex/auth/bearer';

export const auth = new Auth({
  strategies: {
    bearer: new AuthBearerStrategy({
      onLoaded: async (token) => {
        const user = await findUserByToken(token);
        return user ?? false; // false → 401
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
  // [!code focus:3]
  prefix: '/admin',
  mount: [auth.authenticate('bearer')],
});

router.get('/stats', {
  action: async (ctx) => {
    ctx.send({ user: ctx.auth.bearer.data });
  },
});
```

Strategy details and `authorize`: [Authentication](/en/web/auth/) · [Bearer strategy](/en/web/auth/auth-bearer-strategy).

## Plugins and decorate

Fastify:

```typescript
app.decorate('db', db);
app.decorateRequest('requestId', '');

app.addHook('onRequest', async (req) => {
  req.requestId = crypto.randomUUID();
});
```

Two common landings in aomex:

1. **Request-scoped fields** → `middleware.web<{ … }>` on ctx (login state uses `@aomex/auth` above—do not hand-roll another)
2. **Process-level clients** (DB, Redis) → [service layer](/en/core/service) or `registerLifecycle`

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

Reusable `fastify-plugin` capabilities become project `src/middleware` or a standalone npm package exporting middleware factories called from `mount`—you do not keep Fastify’s `register` packaging shape.

## Responses and errors

| Fastify                     | aomex                                       |
| --------------------------- | ------------------------------------------- |
| `return data`               | `ctx.send(data)`                            |
| `reply.send(data)`          | `ctx.send(data)`                            |
| `reply.code(404).send(...)` | `ctx.throw(404, '…')`                       |
| `reply.redirect('/x')`      | `ctx.redirect('/x')`                        |
| `setErrorHandler`           | `formatError`                               |
| Default validation error shape | Framework **422**; outward envelope via formatError / language |

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';
import { services } from '@/services';

const router = new Router({ prefix: '/users' });

router.get('/:id', {
  // [!code focus:11]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const user = await services.user.findById(ctx.params.id);
    if (!user) {
      return ctx.throw(404, '用户不存在');
    }
    ctx.send(user);
  },
});
```

## Static assets, rate limit, compression

| Fastify ecosystem     | aomex                                  |
| --------------------- | -------------------------------------- |
| `@fastify/static`     | [Static files](/en/web/middleware/serve-static) |
| `@fastify/cors`       | [CORS](/en/web/middleware/cors)               |
| `@fastify/rate-limit` | [Rate limit](/en/web/security/rate-limit)   |
| `@fastify/compress`   | [Compression](/en/web/middleware/compress)    |
| `@fastify/swagger`    | [Generate OpenAPI](/en/openapi/) + UI packages |

On `WebApp.mount`, watch order: CORS / logs early, `routers` later.

## Next steps

1. [Validators](/en/validators/) — replace dual JSON Schema + TS maintenance
2. [HTTP routes](/en/web/router) — replace `route` / in-plugin routes
3. [Middleware](/en/core/middleware) — replace preHandler chains
4. [Service layer](/en/core/service) — replace process-level decorate clients
5. [Generate OpenAPI](/en/openapi/) — derive from rule / response
6. [Migration guide overview](/en/migrate/)
