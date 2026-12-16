---
outline: deep
---

# Error format

Turn site-wide (or per-module) `ctx.throw` into a unified JSON envelope instead of default plain text: mount `formatError`, use `handler` for the final body, `content` for types and OpenAPI. Change shape here—not by mutating body in `app.on('error')` (too late, fights an already-written response).

```typescript
import { rule } from '@aomex/common';
import { formatError, routers, WebApp } from '@aomex/web';

new WebApp({
  // services / logger / language / proxyIP — see [App entry](/en/web/)
  mount: [
    formatError({ // [!code focus:13]
      content: { // [!code highlight]
        code: rule.string(),
        message: rule.string(),
      },
      handler(err) {
        return {
          code: err.code ?? 'ERROR',
          message: err.message,
        };
      },
    }),
    routers('./src/routers'),
  ],
});
```

Mount `formatError` **outside and before** `routers` so throws from any route hit this handler unless caught deeper.

Handler return shape must match `content`; `ctx.throw(403, { code: 'FORBIDDEN' })` puts business code on `err.code`, message on sanitized `err.message`. Without `statusCodes`, this layer handles **all** 4xx / 5xx.

For OpenAPI, `formatError` does **not** write `responses` slots itself—it only hangs temporary convention keys so route `response({ statusCode: 4xx/5xx })` (and auth middleware’s declared 401 / 403) can borrow the full error shape when `content` is omitted. **Error status codes must be declared explicitly** via `response()` (or auth) to appear in the doc; with only `formatError` and no route declaration for 422, the generated operation won’t get error responses out of thin air. **2xx / 3xx** (e.g. 204) do not borrow. With nested `formatError` layers, the inner layer restores outer keys after its `postMethod`—no permanent overwrite. Without `formatError`, clients still get framework default plain-text errors.

The handler typically clears existing response headers, sets status from the error code, and `send`s the new body. Do not put `err.raw`, stacks, or SQL in the handler return—only sanitized fields outward.

## Inner envelope per module

Global `formatError` sets the default; **/admin** or public API subsets with different field names (`error` / `detail` vs `code` / `message`) mount another layer on `Router({ mount: [formatError(...)] })`. Inner onion catches first—routes under that prefix use the inner envelope, others use the outer.

```typescript
import { formatError, Router } from '@aomex/web';

const adminRouter = new Router({ // [!code focus:18]
  prefix: '/admin',
  mount: [
    formatError({ // [!code highlight]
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
    auth.authenticate('bearer'),
  ],
});
```

**Inner catches first**: `/admin/*` uses inner shape; other routes keep the global fallback.

## Partial takeover with statusCodes

`statusCodes` limits **this** `formatError` to listed HTTP statuses (often only **422** and other validation statuses; business-thrown **400** can be listed too). Other 4xx / 5xx bubble to the outer handler—good for “validation JSON here, business 403 still global envelope”.

```typescript
formatError({ // [!code highlight]
  statusCodes: [422],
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

## Working with route throws

Use `ctx.throw(status, …)` to end the request and enter the error chain: missing resource **404**, business validation **400**, forbidden **403**, etc. Second arg may be string or object with `code`; `formatError` handler reads codes and messages into `content`.

```typescript
ctx.throw(404);
ctx.throw(400, 'name required');
ctx.throw(403, { code: 'FORBIDDEN' });
```

To expose a 5xx `message` to the client (hidden by default):

```typescript
ctx.throw(500, 'payment gateway timeout', { expose: true });
```

With `expose: true` the response body shows `message`—never put SQL or internal paths there. If headers or body were written before throwing, let `formatError` replace the whole response—do not half-build error JSON in the action.

Uncaught errors in actions / middleware `app.emit('error', err, ctx)`, and by default go to the [logger](/en/core/logger) based on `expose`—day-to-day reporting via log transports is enough; you do not need an `error` listener just for that. **Do not mutate the response body in `app.on('error')`**—too late, fights an already-written response. See [App entry · app.on('error')](/en/web/#apponerror).

To wrap success and errors in `{ success, data, statusCode }` with outer HTTP 200, see [Response envelope](/en/web/envelope) (often paired with `formatError`).

## Next steps

- [Response envelope](/en/web/envelope) (unified wrapper and HTTP 200)
- [Response constraints](/en/web/response) (how to send / throw / redirect, and per-route status declarations)
- [App entry](/en/web/) (global services / logger / language)
- [WebApp.language](/en/web/#language) (validation and error message locale)
