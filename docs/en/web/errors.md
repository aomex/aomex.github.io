---
outline: deep
---

# Error format

When an API rejects a request with `ctx.throw` and you configure nothing, the client gets a piece of **plain text** (for example `Not Found`). Many frontends want failures to be JSON too, for example `{ "code": "NOT_FOUND", "message": "..." }`.

`formatError` is the middleware that does this: mount it, use `handler` to decide the final JSON, use `content` to lock the field shape, and let OpenAPI borrow it. Change the error shape here. Do not change the response body in `app.on('error')`—by then it is often too late.

If the server is not up, or routes do not `ctx.throw` yet, see [Web app entry](/en/web/), [HTTP routes](/en/web/router), [Response constraints](/en/web/response). Import `formatError` from `@aomex/web` and `rule` from `@aomex/common`. The language of validation failure messages follows [WebApp.language](/en/web/#language). If success and failure also need the same `{ success, data }` wrapper with outer HTTP fixed at 200, see [Response envelope](/en/web/envelope). Before wrapping, you usually use this page to collect errors into JSON.

Scaffold projects often already have `src/middleware/format-error.md.ts`. You can edit that file against this page, or mount from scratch on `src/web.ts` as below.

## See what it looks like with nothing configured

Any route that fails, for example:

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

router.get('/users/0', {
  action: async (ctx) => {
    ctx.throw(404, 'user not found');
  },
});
```

After start:

```bash
curl -i http://localhost:3000/users/0
```

**Before** formatError is mounted, the status is 404 and the body is plain text. After you mount it, the same request becomes JSON.

## Change the whole site to `{ code, message }`

Open `src/web.ts` and put `formatError` **before** `routers(...)`. Then a throw from any route goes through this layer first.

```typescript
// src/web.ts
import { rule } from '@aomex/common'; // [!code ++]
import { routers, WebApp } from '@aomex/web'; // [!code --]
import { formatError, routers, WebApp } from '@aomex/web'; // [!code ++]
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  mount: [
    formatError({ // [!code ++]
      content: { // [!code ++]
        code: rule.string(), // [!code ++]
        message: rule.string(), // [!code ++]
      }, // [!code ++]
      handler(err) { // [!code ++]
        return { // [!code ++]
          code: err.code ?? 'ERROR', // [!code ++]
          message: err.message, // [!code ++]
        }; // [!code ++]
      }, // [!code ++]
    }), // [!code ++]
    routers('./src/routers'),
  ],
});

app.listen(3000);
```

Request `/users/0` again:

```bash
curl -i http://localhost:3000/users/0
```

The status is still 404. The body looks like `{ "code": "ERROR", "message": "user not found" }`. `ctx.throw(404, 'user not found')` did not pass a business code, so `err.code` is empty and falls through to the `'ERROR'` you wrote.

`handler` receives `err` with these common fields:

| Field | Meaning |
| --- | --- |
| `err.statusCode` | HTTP status code, such as 404, 422 |
| `err.code` | Business code. Readable after `ctx.throw(403, { code: 'FORBIDDEN' })` |
| `err.message` | Message already processed by the rules: if it is allowed to be public, your description; otherwise the standard short phrase for that status |
| `err.expose` | Whether details may go to the client. 4xx defaults to allowed, 5xx defaults to not allowed |

The return value of `handler` must match `content`. Extra fields or missing fields make TypeScript error.

::: warning
Do not put stacks, SQL, or internal paths in the `handler` return value. When you need to log, use the [logger](/en/core/logger). Do not send internal details back to the client.
:::

## What else you can configure besides handler

All of it lives in `formatError({ ... })`.

| Option | Required | What it does |
| --- | --- | --- |
| `handler` | Yes | Build the response body from the error |
| `content` | No | Field shape of the body. After you write it, the handler return value must match. OpenAPI can also borrow this shape |
| `statusCodes` | No | Handle only the listed 4xx / 5xx. Omit to handle every error status |
| `contentType` | No | Media type in the docs. If omitted, an object `content` is treated as JSON |
| `description` | No | Description written into the docs |
| `example` | No | Example in the docs |
| `headers` | No | Response header shapes declared in the docs |

`handler` is required, so the minimal example above already includes it. Write `content` as well if you can; otherwise types and docs cannot lock the shape.

To handle only validation failures (422) and leave other errors to an outer layer, use `statusCodes`:

```typescript
formatError({
  statusCodes: [422], // [!code highlight]
  content: {
    code: rule.string(),
    message: rule.string(),
  },
  handler(err) {
    return {
      code: err.code ?? 'VALIDATION',
      message: err.message,
    };
  },
}),
```

Statuses not in the list (for example `ctx.throw(403)` in business code) continue to an outer formatError. If there is no outer one either, the client may still see the default plain text. You can compare: make a route 422 on validation failure and `ctx.throw(403)` in business code, then request each. 422 should use this JSON. 403, if there is no outer formatError, is still plain text.

Add description and example for the docs:

```typescript
formatError({
  content: {
    code: rule.string(),
    message: rule.string(),
  },
  description: 'Unified error body',
  example: { code: 'ERROR', message: 'user not found' },
  contentType: 'json',
  handler(err) {
    return {
      code: err.code ?? 'ERROR',
      message: err.message,
    };
  },
}),
```

For an error status to appear in OpenAPI, the route must still write [response()](/en/web/response), for example `response({ statusCode: 422 })`. Mounting only formatError, without declaring 422 on the route, does not invent that error response in the generated docs. Success statuses (2xx) and 204 do not borrow the error shape. 401 / 403 declared by auth middleware can also borrow this shape when you did not write content by hand. See [Authentication](/en/web/auth/).

## Change field names only under /admin

Global formatError owns the site-wide default shape. If `/admin` should use `error` / `detail`, mount another layer on that Router’s mount. The layer closer to the route sees the throw first, so `/admin` uses the inner shape and other paths still use the outer one.

```typescript
// src/routers/admin.router.ts
import { rule } from '@aomex/common';
import { formatError, Router } from '@aomex/web';

export const router = new Router({
  prefix: '/admin',
  mount: [
    formatError({ // [!code focus:12]
      content: {
        error: rule.string(),
        detail: rule.string().optional(),
      },
      handler(err) {
        return {
          error: err.code ?? 'ADMIN_ERROR',
          detail: err.message,
        };
      },
    }),
  ],
});

router.get('/ping', {
  action: async (ctx) => {
    ctx.throw(403, { code: 'FORBIDDEN' });
  },
});
```

Hit `/admin/ping`. You should see `{ "error": "FORBIDDEN", "detail": "..." }`. Throws on other paths still use the global `{ code, message }`.

Mounting the inner formatError **after** global `routers` does nothing: the request never enters that layer. Group-specific shapes belong on that Router.

## How to throw in a route

`ctx.throw` ends the current request and enters error handling. Common forms:

```typescript
ctx.throw(404);
ctx.throw(400, 'name required');
ctx.throw(403, { code: 'FORBIDDEN' });
```

The third form puts the business code in an object. formatError’s handler reads `err.code`.

By default, 5xx does not send the description you wrote to the client (to avoid leaking internal information). If this 5xx message can be public:

```typescript
ctx.throw(500, 'payment gateway timeout', { expose: true });
```

With `expose: true`, the response includes the message you wrote. Do not put SQL or disk paths in it.

To also send response headers, put them in `headers` on the third argument. When the client should retry later, include `Retry-After`:

```typescript
ctx.throw(429, 'too many requests', {
  headers: { 'Retry-After': '30' },
});
```

Only `Set-Cookie` may be a string array. Other headers use a string or a number.

Writing `if (!user) { return ctx.throw(404); }` lets later code treat `user` as definitely present.

If formatError is mounted after `routers`, throws in routes never reach it, and the client still sees plain text. If `handler` returns fields that do not match `content`, type checking fails. Business failure with `ctx.send(404, ...)`: after response() is mounted, types do not match, and it also disagrees with “failures go through throw”.

Uncaught exceptions go to the logger passed at the entry. You usually do not need to listen to `app.on('error')` just to log. **Do not change the response body there.** See [App entry · app.on('error')](/en/web/#apponerror).

When success and failure also need the same wrapper, with outer HTTP fixed at 200, continue to [Response envelope](/en/web/envelope).
