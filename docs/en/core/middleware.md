# Middleware

An HTTP request usually does not jump straight into your business function. You may want to stamp a requestId, handle CORS, write an access log, then record duration after the handler finishes. That layer of functions that “does work as the request comes in, and can still clean up after later logic runs” is **middleware**.

In aomex, middleware is a function. Its arguments are the current request’s `ctx` and `next`. `next` means “hand off to the rest of the middleware and routes.” You must call it for the request to continue. You can run your own code before and after the call. Later business code can still read fields you attached to `ctx`, such as `ctx.requestId`.

You already have a running [Web app](/en/web/). The entry is `src/web.ts`, and you have at least one route, such as `/users` from [API routes](/en/web/router). Scaffolded projects already depend on `@aomex/common`. If you started from scratch, run this in the project root:

```bash
pnpm add @aomex/common
```

Middleware on Console commands works the same way; only the stage changes to the [Console app](/en/console/). This page walks through Web.

## Write a requestId middleware

Create `src/middleware/request-id.md.ts` in the project (the scaffold keeps middleware in `src/middleware/`, and the file name ends with `.md.ts`). `middleware.mixin` means “not tied to one kind of app”; both Web and Console can mount it. Declare the fields you will add to `ctx` in the generic:

```typescript
// src/middleware/request-id.md.ts
import { middleware } from '@aomex/common';

export const withRequestId = middleware.mixin<{ // [!code focus:6]
  readonly requestId: string;
}>(async (ctx, next) => {
  ctx.requestId = crypto.randomUUID();
  await next();
});
```

`crypto.randomUUID()` ships with Node; you do not need another package. Each request gets a new id.

Later middleware and business code only run after `await next()`. You may skip `next` when auth fails and you want to stop the request, but do not forget it by accident. Always **`await next()`**: without `await`, later async errors easily become unhandled Promises, and the request becomes hard to debug.

If you only assign `ctx.requestId` at runtime and skip the `middleware.mixin<{ ... }>` generic, the program may still run, but TypeScript thinks `ctx.requestId` does not exist, and the editor will not autocomplete it. Renames are easier to miss.

## Mount it on the whole app

Open `src/web.ts`. `mount` is the ordered list of middleware and routes. Entries closer to the front see the request first; they wrap everything after them around `await next()`. CORS, a site-wide requestId, and access logs — work that “every request needs” — go in `WebApp`’s `mount`.

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { withRequestId } from '@/middleware/request-id.md';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [
    withRequestId, // [!code focus:2]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

After global `mount` middleware attaches fields to `ctx`, run the type inference from [app entry](/en/web/) so business code keeps autocomplete:

```typescript
declare module '@aomex/web' {
  namespace WebApp {
    type T = WebApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

Then read the field in a route action. Open any GET in your `src/routers`, for example:

```typescript
// src/routers/user.router.ts (excerpt)
import { logger } from '@/services/logger.service';

router.get('/users', { // [!code focus:6]
  action: async (ctx) => {
    logger.info(`request ${ctx.requestId}`);
    ctx.send({ ok: true });
  },
});
```

Start the app and request `/users`. The terminal running `src/web.ts` should show a log line with a UUID. Request again; the UUID should be new. If `ctx.requestId` is a type error, check: is the middleware in `mount`, and did you write the `declare module` above?

Fields declared by several middleware functions merge onto the same `ctx`. Order still matters: later middleware can only read fields attached earlier. If you put `withRequestId` **after** `routers`, the route runs before the field exists.

`WebApp.mount` can also take ready-made pieces such as [CORS](/en/web/middleware/cors) and [access log](/en/web/middleware/access-log). They are middleware too; you just do not write the function yourself.

## Share across a URL group: `Router.mount`

When every `/admin` API must log in first, you do not repeat auth on each route, and you do not force the whole site’s public APIs through login. Give this `Router` a `prefix` and `mount`; it only affects paths registered in **this file**.

The snippet below assumes you already built an `auth` instance from [Authentication](/en/web/auth/) and exported it from `@/middleware/auth.md` (use the path in your project):

```typescript
// src/routers/admin.router.ts
import { Router } from '@aomex/web';
import { auth } from '@/middleware/auth.md';

export const router = new Router({ // [!code focus:4]
  prefix: '/admin',
  mount: [auth.authenticate('bearer')],
});

router.get('/stats', {
  action: async (ctx) => {
    ctx.send({ users: 0 });
  },
});
```

Request `GET /admin/stats` without a token: you should get 401. With a valid token, the action should run. Put public APIs in the same project on **another** Router that has no auth `mount`. Do not hang a row of skips on the auth chain inside one Router.

`prefix` is added in front of every path in this file, so the full path above is `/admin/stats`.

## Apply to a single route

A route’s own `mount` runs only before that action. Use it when: only this route needs to validate body / query, only this route needs stricter permission, or an exception sits next to public APIs on the same Router.

For everyday validation, prefer the built-in `query()` / `body()`. Full `body()` notes are in [Request body](/en/web/body).

```typescript
// src/routers/auth.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/login', { // [!code focus:11]
  mount: [
    body({
      email: rule.email(),
      password: rule.string(),
    }),
  ],
  action: async (ctx) => {
    ctx.send({ token: 'demo-token', email: ctx.body.email });
  },
});
```

Submit the wrong JSON and you should get 422; the action never runs. When fields are valid, `ctx.body.email` in the action is already a string. If you skip the route `mount` and only read `ctx.body` in the action, types and runtime both fail to match.

The three layers can stack: first `WebApp.mount`, then this Router’s `mount`, then this route’s `mount`, then `action`. If any layer forgets `await next()`, later layers never run.

## Skip some requests

Health checks should skip auth; tests may want the access log off. You do not copy a whole `mount` list. On an **already created middleware**, chain `.skip(...)`. When the condition is true, that middleware’s own logic does not run, and the request goes straight to what follows.

You can pass a function (computed per request) or `true` / `false` (fixed at startup).

```typescript
// src/web.ts (excerpt)
import { httpAccessLog } from '@aomex/access-log';
import { auth } from '@/middleware/auth.md';

const authMaybe = auth.authenticate('bearer').skip((ctx) => { // [!code focus:6]
  return ctx.request.pathname === '/health';
});

const accessLogMaybe = httpAccessLog().skip(process.env['NODE_ENV'] === 'test');

mount: [
  accessLogMaybe,
  authMaybe,
  routers('./src/routers'),
],
```

A request to `/health` skips auth in `authMaybe`. When `NODE_ENV` is `test`, the access log layer writes nothing. To disable a layer temporarily, `.skip(true)` is close to removing it from `mount`, but the line stays in the code so you can turn it back on.

`.skip()` **does not** change types. After auth is skipped, `ctx.auth` still looks “logged in” in the type checker; the action must handle the logged-out branch itself. When public APIs are many, splitting a Router without auth is harder to miss than hanging a row of `skip` on the auth chain.

If the `skip` function forgets `return`, the condition is always empty, the middleware still runs, and the health check may still return 401.

## Assume upstream already ran: `dependsOn`

Some middleware does not log anyone in, but the function needs `ctx.userId`, and `userId` was attached by **another** middleware. You want the editor to autocomplete those fields, without running the upstream middleware again inside this one. Use `middleware.dependsOn(upstream)`.

`dependsOn` **only affects types**. At runtime it **does not** call the middleware you pass in. Upstream still runs because you listed it earlier in the `mount` array.

First prepare upstream that writes `userId` (the demo uses a header; in a real project, use the auth result):

```typescript
// src/middleware/with-user.md.ts
import { middleware } from '@aomex/common';

export const withUser = middleware.mixin<{ userId: number }>(async (ctx, next) => {
  ctx.userId = Number(ctx.request.headers['x-user-id']);
  await next();
});
```

Then write the dependent middleware:

```typescript
// src/middleware/load-profile.md.ts
import { middleware } from '@aomex/common';
import { withUser } from '@/middleware/with-user.md';

export const loadProfile = middleware // [!code focus:7]
  .dependsOn(withUser)
  .mixin(async (ctx, next) => {
    const userId = ctx.userId;
    ctx.send({ userId, name: 'Ada' });
    await next();
  });
```

Inside `loadProfile`, autocomplete should show `ctx.userId`. When you mount, still put upstream first, or at runtime `ctx.userId` is empty while types think it exists:

```typescript
router.get('/me', {
  mount: [withUser, loadProfile], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

Send `x-user-id: 1` with the request. If `loadProfile` already called `ctx.send`, the later action may not send again the way you expect; this demo only shows types and order. In real business code, middleware prepares data and the action writes the final response.

`dependsOn` can also take a factory, or a factory that returns a Promise. The factory still **does not** run at runtime to mount upstream; it only tells TypeScript what upstream looks like. You can chain it more than once; the fields stack:

```typescript
middleware
  .dependsOn(() => {
    return withUser;
  })
  .dependsOn(async () => {
    return withRequestId;
  })
  .mixin(async (ctx, next) => {
    await next();
  });
```

`Middleware.Infer<typeof loadProfile>` **does not** include fields borrowed from `dependsOn`. From the outside, this middleware still looks like “it added no fields to `ctx`.” Borrowed types only affect the function you write for this middleware, and the `ctx` you see in the immediately following `.skip((ctx) => { ... })`. Chain another `skip` and those borrowed fields are gone.

If you forget to mount upstream and only write `dependsOn`, compile succeeds, but at runtime the field is `undefined`. Check `mount` order first, then types.

Day to day, prefer the built-in query, body, cors, and auth pieces. When you need runtime work and also need to change the contract for OpenAPI or CLI help, see [Custom middleware](/en/advanced/middleware). Validation 422 messages are in [Request body](/en/web/body) and [Query string](/en/web/query).
