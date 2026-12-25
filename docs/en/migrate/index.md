---
outline: deep
---

# Migration overview

If the project is written in Express, Koa, NestJS, Fastify, Hono, or Egg, this page helps you move it to aomex. Pure business such as database queries, pricing, and third-party calls can usually move over as-is. What you change is how the app starts, how routes are registered, how input is checked first, and how responses are written out.

You do not have to take the whole repo down and rewrite it in one go. A common path is to create a new project with the scaffold, migrate one read-only API first, then login and write APIs, then cut traffic over. The old service can stay up for a while. Line-by-line notes for each source framework are in the sub-pages below. If you do not have an aomex project yet, create one with [Quick install](/en/starting/installation) and confirm the browser can open `Hello World`. You need Node.js `>=26.13.0` on this machine, and Docker must be running.

## Map old names to new names

When you migrate, do not look for Module, `app.use(express.json())`, and similar old entry points. Start with this table:

| What you are used to | In aomex | Read more |
| --- | --- | --- |
| `app.listen` / `NestFactory` / convention-based boot | `new WebApp({ logger, language, proxyIP, mount })` then `listen` | [Web app entry](/en/web/) |
| `app.get` / `@Controller` / `router.get` | `new Router()`, then mount with `routers('./src/routers')` | [HTTP routes](/en/web/router) |
| DTO, handwritten parse, Zod, JSON Schema | `src/schemas/*.schema.ts`, then mount `query()` / `body()` / `params()` | [schema](/en/validators/schema) · [Validators](/en/validators/) |
| Global `app.use`, Guard, plugins | `WebApp` `mount`, `Router({ mount })`, per-route `mount` | [Middleware](/en/core/middleware) |
| Inject Service / `ctx.service` | Register with `combineServices`, then `import { services }` in business code | [Service layer](/en/core/service) |
| `res.json` / `ctx.body =` / `c.json` | Success: `ctx.send`. Business reject: `ctx.throw` | [Response constraints](/en/web/response) |
| Unified error JSON | `formatError` mounted outside routers | [Error format](/en/web/errors) |
| Wrap responses as `{ code, data }` | App-level `envelope` | [Response envelope](/en/web/envelope) |

Words you may be seeing for the first time:

- **mount**: attach middleware or routes to the app. Items earlier in the array see the request first.
- **Router**: where a group of HTTP paths is registered. Each domain usually gets one `*.router.ts` file.
- **action**: the function that actually handles this request.
- **ctx**: the context for this request. You read parameters and write the response through it.

The same middleware can also mount on [Console](/en/console/). After HTTP is migrated, turning “flush cache, export data” into commands is often clearer than keeping a separate script. After a route mounts validation, field types in business code narrow. If you skip the mount, you do not get a trustworthy `ctx.query`. The same rules both reject dirty data and feed [Generate OpenAPI](/en/openapi/).

## How directories are laid out

After the scaffold runs, the directories that matter for a migration look roughly like this:

```text
src/
  web.ts                 # WebApp entry (listen)
  cli.ts                 # Console entry (commands / Cron)
  ws.ts                  # WebSocket entry (if websocket was selected)
  routers/               # *.router.ts, one Router per file
  channels/              # *.channel.ts (if websocket is present)
  commanders/            # *.cmd.ts
  schemas/               # reusable query/body field tables
  services/              # *.service.ts + combineServices
  middleware/            # *.md.ts, then mount them
  configs/               # environment config
  models/                # *.model.ts (Drizzle / Mongoose)
  generated/             # Prisma generated output
```

| Common place in the old project | Suggested destination |
| --- | --- |
| `routes/`, `controllers/` | `src/routers/*.router.ts` |
| DTOs, Zod schema, validation classes | `src/schemas/*.schema.ts`, then mount `query` / `body` |
| `services/`, `providers/` | `src/services/*.service.ts` |
| Global middleware files | `src/middleware/`, then mount into `WebApp` `mount` |
| Middleware list in config | Order of the `mount` array in `src/web.ts` |

Prisma / Drizzle / Mongoose can keep the existing table structure. How to connect: [Prisma](/en/orm/prisma) · [Drizzle](/en/orm/drizzle) · [Mongoose](/en/orm/mongoose). You do not need to rewrite the database just to change frameworks.

## Migrate in this order

Each step has a check you can see with your own eyes. When you skip a step, a common stall is types that are missing a field while runtime still has it, or dirty data that already entered the action.

### 1. Create an empty project and start the server

```bash
pnpm create aomex
cd <project>
pnpm start
```

Open `http://localhost:3000` in a browser. You should see `Hello World`. Flag details: [Quick install](/en/starting/installation).

### 2. Migrate the simplest read-only API

Open the sub-page for your old framework. Write one GET that needs no login and no complex body as `src/routers/xxx.router.ts`. A hardcoded return value is fine for now; you do not have to connect the database yet.

Confirm `src/web.ts` `mount` already contains:

```typescript
mount: [routers('./src/routers')],
```

Path, status code, and JSON should match the old API.

### 3. Move validation into mount

Mount `query()` / `params()` on this route (and `body()` once there is a POST). Delete `Number(...)`, `parseInt`, and handwritten ifs from the action.

Create or edit a route file, for example:

```typescript
// src/routers/users.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:10]
  mount: [
    query({
      page: rule.int().min(1).default(1),
    }),
  ],
  action: async (ctx) => {
    ctx.send({ page: ctx.query.page, items: [] });
  },
});
```

Hitting `/users` returns JSON where `page` is the number `1`. Hitting `/users?page=abc` should return **422**, and the action should not run.

### 4. Connect the service layer and write APIs

Move database access from the action into a Service, register it with `combineServices`, then migrate POST / PATCH and login. One HTTP API and one Console command should be able to call the same `services.xxx` method.

### 5. Middleware, auth, docs, shutdown

Put site-wide CORS and access log in `WebApp` `mount`. For a group of APIs that need login, use `auth.authenticate(...)` from [`@aomex/auth`](/en/web/auth/). Do not hand-write middleware that reads tokens. Hook OpenAPI when you need public docs. Before production, check `proxyIP`, shutdown, and multi-process. See [Multi-process and scaling](/en/advanced/cluster).

## Which layer middleware belongs on

The easiest mistake when migrating middleware is putting health checks behind login. Remember three layers:

```typescript
// src/web.ts (only demonstrates mount order; logger / language / proxyIP are already filled by the scaffold)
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

| Layer | What it is for | Example |
| --- | --- | --- |
| `WebApp` `mount` | Every HTTP request goes through | CORS, access log, formatError, requestId |
| `Router({ mount })` | Every URL in this group goes through | `/admin` mounts `auth.authenticate('bearer')` |
| Per-route `mount` | Only this route | A `body()` unique to this route, or `auth.authorize(...)` |

Put `routers(...)` after logic that depends on “already entered a route”. `formatError` must sit outside routers so it can catch `ctx.throw` from each route. Details: [Middleware](/en/core/middleware) · [Error format](/en/web/errors). If you put login at the front of the site-wide `mount`, `/` and health checks also become 401.

## Validate input before business code

Whichever framework you come from, after the migration: declare `query` / `body` / `params` in mount (`attach` for uploads); in the action only read `ctx.query` / `ctx.body` / `ctx.params`, and do not treat unvalidated `ctx.request.query` as business input; pull fields shared by several APIs into `src/schemas/*.schema.ts`.

```typescript
// src/routers/users.router.ts
import { rule } from '@aomex/common';
import { body, query, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

router.get('/', { // [!code focus:11]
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

After start, check yourself:

```bash
curl "http://localhost:3000/users?page=2"
curl -X POST http://localhost:3000/users \
  -H 'content-type: application/json' \
  -d '{"username":"ada"}'
```

Field validation failure is **422**. An oversized JSON body may be **413** (tune `body.payload.maxSize` on `WebApp`). See [Query string](/en/web/query) · [Request body](/en/web/body).

## Write the response explicitly

aomex does not treat an action’s `return` as the response body. Success uses `ctx.send`. Business reject uses `ctx.throw`.

First put a pasteable lookup function in the same file so you can verify locally (swap in a real query after the database is connected):

```typescript
// src/routers/users.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' });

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

Check:

```bash
curl -i http://localhost:3000/users/1
curl -i http://localhost:3000/users/99
curl -i http://localhost:3000/users/abc
```

You should see 200 + JSON, 404, and 422 respectively.

| Situation | How to write it |
| --- | --- |
| 200 JSON | `ctx.send(data)` |
| 201 created | `ctx.send(201, data)` |
| 204 no body | `ctx.send(204)` |
| 4xx / 5xx to the client | `ctx.throw(status, message)` |
| Redirect | `ctx.redirect(url)`. Omitting the status code defaults to 302 |

Public 4xx uses `ctx.throw`. If you still need `user` after `if (!user)`, write `return ctx.throw(...)` so the type can narrow. Unified error envelope: [formatError](/en/web/errors). If you only `return` data and never call `ctx.send`, the client does not get the JSON you thought you returned.

## What you keep, what you must change

Database models and migration scripts can stay; change the connection and generation flow. Pure functions, domain math, and thin wrappers around third-party SDKs that do not depend on the framework can stay too. Frontends and mobile apps only change when the base URL or error-code contract changes.

What you must change: every HTTP entry and how routes are registered; middleware that depends on the old framework’s `req` / `res` / Context; input parsing scattered through handlers; “return value is the response” becomes `ctx.send`; Nest Modules and Egg convention loading become explicit files and `mount` order.

## Pick the page for the framework you use now

| You currently use | Sub-page | Differences it spends time on |
| --- | --- | --- |
| Express | [Migrate from Express](/en/migrate/from-express) | `req` / `res` / `next(err)`, no built-in validation, how to rewrite third-party middleware |
| Koa | [Migrate from Koa](/en/migrate/from-koa) | `ctx.body` becomes `ctx.send`, comparison with `@koa/router` |
| NestJS | [Migrate from NestJS](/en/migrate/from-nestjs) | Module / DI, DTOs become `*.schema.ts`, Guards |
| Fastify | [Migrate from Fastify](/en/migrate/from-fastify) | JSON Schema, `preHandler`, plugins |
| Hono | [Migrate from Hono](/en/migrate/from-hono) | Chained API, `c.json`, Node-only runtime |
| Egg | [Migrate from Egg](/en/migrate/from-egg) | Convention directories, `router.js` + Controller, `ctx.service` |

After you pick a sub-page, follow in-page links for auth, envelope, cluster, and other aomex-specific topics.
