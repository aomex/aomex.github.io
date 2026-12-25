---
outline: deep
---

# Migration guide overview

Moving from Express, Koa, NestJS, Fastify, Hono, Egg, and similar stacks to aomex: **pure business** work—queries, pricing, third-party calls—usually ports as-is. What changes is **how the app starts, how routes register, how input is validated first, and how responses are written**. This page builds the shared mental model; then pick a framework-specific page and code along.

::: tip
You do not need a “stop everything and rewrite the repo” cutover. A common path: scaffold a new project → migrate one read-only endpoint → then auth and write APIs → finally shift traffic. The old service can run alongside for a while.
:::

## What you get after migrating

- **Types follow mount**: after you attach `query()` / `body()` / `params()` on a route, field types narrow in the action; skip the mount and you have no trustworthy `ctx.query`.
- **Validation and OpenAPI share one source**: the same `rule` set both rejects bad input and feeds [OpenAPI generation](/en/openapi/), so you maintain fewer Swagger decorators or hand-written JSON Schemas.
- **Web and Console share services**: HTTP, commands, and Cron reuse the [service layer](/en/core/service) and validators—migration scripts do not need a second DI stack.

## Build these mental models first

Map concepts from your source framework to aomex so you do not hunt for “Module” or `app.use(express.json())` by habit:

| What you are used to                                    | In aomex                                                                    | Dig deeper                                                              |
| ------------------------------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `app.listen` / `NestFactory` / convention-based boot    | `new WebApp({ logger, language, proxyIP, mount })`                          | [Web app entry](/en/web/)                                               |
| `app.get` / `@Controller` / `router.get`                | `new Router()` + `routers('./src/routers')`                                 | [HTTP routes](/en/web/router)                                          |
| DTO, hand-written parse, Zod, class-validator, JSON Schema | `src/schemas/*.schema.ts` + route mount `query()` / `body()` / `params()` | [schema](/en/validators/schema) · [Validators](/en/validators/)         |
| Global `app.use`, Guard, plugins, Egg middleware list   | `WebApp.mount` / `Router({ mount })` / per-route `mount`                    | [Middleware](/en/core/middleware)                                       |
| Injected Service / Provider / `ctx.service`             | `combineServices` lazy bag; business code `import { services }`             | [Service layer](/en/core/service)                                       |
| `res.json` / `ctx.body =` / `c.json` / `reply.send`     | `ctx.send`; business rejection via `ctx.throw`                              | [Response constraints](/en/web/response)                                |
| Unified error JSON / Exception Filter                   | `formatError` outside routers                                               | [Error format](/en/web/errors)                                          |
| Response envelope `{ code, data }`                      | App-level `envelope`                                                        | [Response envelope](/en/web/envelope)                                   |

The same middleware model also mounts on [Console](/en/console/) (commands, Cron, OpenAPI on disk). HTTP is only one stage—after Web is migrated, turning “flush cache / export data” into commanders is often cleaner than another Express script.

## Suggested layout

After scaffolding, migration-related folders look roughly like:

```text
src/
  web.ts                 # WebApp entry (listen)
  cli.ts                 # Console entry (commands / Cron)
  ws.ts                  # WebSocket entry (if you picked websocket)
  routers/               # *.router.ts, one Router per file (controllers / route modules)
  channels/              # *.channel.ts, one Channel per file (when websocket exists)
  commanders/            # *.cmd.ts, one Commander per file
  schemas/               # reusable query/body field tables, *.schema.ts
  services/              # *.service.ts + combineServices
  middleware/            # *.md.ts, then mount
  configs/               # environment config
  models/                # *.model.ts (Drizzle / Mongoose)
  generated/             # Prisma generated client
```

| Common place in the old project                         | Suggested landing                                          |
| ------------------------------------------------------- | ---------------------------------------------------------- |
| `routes/`, `controllers/`, `*.controller.ts`            | `src/routers/*.router.ts`                                  |
| DTO / `dto/`, Zod schema, class-validator classes       | `src/schemas/*.schema.ts` (then mount `query` / `body`)    |
| `services/`, `providers/`                               | `src/services/*.service.ts`                                |
| Global middleware files                                 | `src/middleware/`, then into `WebApp.mount`               |
| Middleware list in `config/config.default.js`           | Order of the `mount` array in `web.ts`                     |

Prisma / Drizzle / Mongoose clients: keep your existing schemas; wiring is covered in [Prisma](/en/orm/prisma) · [Drizzle](/en/orm/drizzle) · [Mongoose](/en/orm/mongoose). You do not need to rewrite tables just to change frameworks.

## Suggested order (step by step)

Follow this sequence; each step has a runnable checkpoint. Skipping steps often leaves you stuck with “types missing but runtime present” or “validation still inside the action”.

### 1. Scaffold an empty project and start the server

```bash
pnpm create aomex
cd <project>
pnpm start
```

The scaffold fills required logger, language, shutdown, and related fields—fewer omissions than a bare `new WebApp`. Options: [Quick install](/en/starting/installation).

Checkpoint: browser or curl reaches the scaffold health check / sample route.

### 2. Migrate one simplest read-only endpoint

Open the page for your source framework, rewrite one **GET, no auth, no complex body** route as `src/routers/xxx.router.ts`, and confirm `mount: [routers('./src/routers')]` is attached.

Checkpoint: path, status, and JSON match the old API (hard-coded return values are fine; no DB yet).

### 3. Move validation into mount

Attach `query()` / `params()` on that route (and `body()` for POST), and delete `Number(req.query.page)`, `parseInt`, and hand-written ifs from the action.

Checkpoint: missing or wrong types yield **422** and never enter the action; on valid requests `ctx.query.page` is already a number.

### 4. Wire the service layer and write APIs

Move DB access from the action into a `Service`, register with `combineServices`, then migrate POST/PATCH and auth.

Checkpoint: HTTP and one Console command call the same `services.xxx` method.

### 5. Middleware, auth, docs, shutdown

Site-wide CORS / access logs go on `WebApp.mount`; private API groups use `auth.authenticate(...)` from [`@aomex/auth`](/en/web/auth/) (do not hand-roll token-reading middleware); add OpenAPI when you need public docs. In production, re-check `proxyIP`, `shutdown`, and clustering—see [Multi-process and scaling](/en/advanced/cluster).

## Three mount layers—do not hang the wrong one

The classic migration mistake is site-wide auth blocking health checks. Remember three layers:

```typescript
import { routers, WebApp } from '@aomex/web';
import { cors } from '@aomex/cors';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    // [!code focus:4]
    cors(), // 全站
    withRequestId, // 全站
    routers('./src/routers'), // 路由入口，一般靠后
  ],
});
```

| Layer               | What it covers              | Examples                                                                   |
| ------------------- | --------------------------- | -------------------------------------------------------------------------- |
| `WebApp.mount`      | Every HTTP request          | CORS, access log, formatError, requestId                                   |
| `Router({ mount })` | This group of URLs          | `/admin` with `auth.authenticate('bearer')` (`@aomex/auth`)                |
| Per-route `mount`   | This route only             | Route-only `body()`, or `auth.authorize(...)`                              |

Put `routers(...)` after logic that depends on “already in a route”; put `formatError` **outside** routers so it sees each route’s `ctx.throw`. Details: [Middleware](/en/core/middleware) · [Error format](/en/web/errors).

## Input: validate before business logic

Whatever framework you came from, after migration prefer:

1. Declare `query` / `body` / `params` on mount (or `attach` for uploads).
2. In the action, read only `ctx.query` / `ctx.body` / `ctx.params`—do not treat unvalidated `ctx.request.query` as business input.
3. Shared fields across routes go in `src/schemas/*.schema.ts`.

```typescript
import { rule } from '@aomex/common';
import { body, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', {
  // [!code focus:10]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      keyword: rule.string().optional(),
    }),
  ],
  action: async (ctx) => {
    ctx.send({ page: ctx.query.page, items: [] });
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

On misconfiguration: validation failure is **422**; oversized JSON may be **413** (app-level `body.payload.maxSize`). See [Query string](/en/web/query) · [Request body](/en/web/body).

## Responses and errors: write them explicitly

aomex does **not** treat an action’s `return` as the response body (unlike some Nest / Fastify / Hono patterns). Success uses `ctx.send`; business rejection uses `ctx.throw`:

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

const router = new Router();

router.get('/users/:id', {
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

| Scenario                    | How to write                     |
| --------------------------- | -------------------------------- |
| 200 JSON                    | `ctx.send(data)`                 |
| 201 created                 | `ctx.send(201, data)`            |
| 204 no body                 | `ctx.send(204)`                  |
| 4xx / 5xx to the client     | `ctx.throw(status, message)`     |
| Redirect                    | `ctx.redirect(url)`              |

Use `ctx.throw` for public 4xx so a bare `throw new Error` is not logged as an unhandled 5xx. After a throw branch, if more logic like `ctx.send(user)` follows, use `return ctx.throw(...)` so types narrow `user` as present; a bare `ctx.throw` without `return` often still looks possibly empty afterward. Unified error envelopes: [formatError](/en/web/errors).

## What you usually do not rewrite

- Prisma / Drizzle / Mongoose models and migration scripts (re-wire generation and access only)
- Framework-agnostic pure functions, domain math, thin SDK wrappers
- Frontend and mobile clients (touch them only when base URL / error-code contracts change)

## What you must change

- Every HTTP entry and route registration path
- Middleware signatures that depend on `req`/`res`/`@Req()`/`c.set`
- Input parsing scattered inside handlers
- “Return value is the response” → `ctx.send`
- Nest Module graphs and Egg convention loading → explicit files and `mount` order

## Pick a framework page

| You use now | Page                                              | Differences called out especially                                      |
| ----------- | ------------------------------------------------- | ---------------------------------------------------------------------- |
| Express     | [Migrate from Express](/en/migrate/from-express)  | `req`/`res`/`next(err)`, no built-in validation, wrapping third-party MW |
| Koa         | [Migrate from Koa](/en/migrate/from-koa)          | `ctx.body` → `ctx.send`, Props generics, vs `@koa/router`              |
| NestJS      | [Migrate from NestJS](/en/migrate/from-nestjs)    | Module/DI, DTO→`*.schema.ts`, Guard/Interceptor, Swagger               |
| Fastify     | [Migrate from Fastify](/en/migrate/from-fastify)  | JSON Schema, `preHandler`, plugin packaging                            |
| Hono        | [Migrate from Hono](/en/migrate/from-hono)        | Chained API, `c.json`, edge runtime vs Node boundary                   |
| Egg         | [Migrate from Egg](/en/migrate/from-egg)          | Convention dirs, `router.js`+Controller, `ctx.service`, config MW list |

After you pick a page, auth strategy, envelope, cluster, custom validators, and other specialized topics follow in-page links into existing guides. These migration pages map old patterns to new ones—they do not reprint whole feature chapters.
