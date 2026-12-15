---
outline: deep
---

# Response constraints

In a route action you write the response with `ctx.send` / `ctx.throw` / `ctx.redirect`. Mount `response()` to declare which status codes may return and what success bodies look like—does not change how data is sent, but narrows those three methods’ types and feeds OpenAPI. Declared 200 but `send(201)`—the compiler errors on purpose.

## Writing the response

Omit the status and `ctx.send` defaults to **200**; for 201, 204, etc. pass the status as the first argument. Business refusals use `ctx.throw` (**4xx / 5xx** only)—do not `throw new Error`, or public 4xx get logged like 5xx. After `if (!user) { … }` when you still need `user`, write `return ctx.throw(...)` so TypeScript narrows; throw without return may still treat it as nullable. Redirects use `ctx.redirect`: permanent **301**, temporary usually **302** (default when status is omitted).

```typescript
router.get('/ping', {
  action: async (ctx) => {
    ctx.send('plain text'); // [!code highlight]
  },
});
```

```typescript
router.post('/users', {
  action: async (ctx) => {
    const user = await createUser(ctx.body);
    ctx.send(201, { id: user.id }); // [!code highlight]
  },
});
```

```typescript
router.delete('/sessions/current', {
  action: async (ctx) => {
    await revokeSession(ctx);
    ctx.send(204); // [!code highlight]
  },
});
```

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

const router = new Router();

router.get('/users/:id', {
  // [!code focus:12]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const user = await findUser(ctx.params.id);
    if (!user) {
      return ctx.throw(404); // [!code highlight]
    }
    if (!canView(ctx, user)) {
      return ctx.throw(403, { code: 'FORBIDDEN' });
    }
    ctx.send(user);
  },
});
```

```typescript
router.get('/old-profile', {
  action: async (ctx) => {
    ctx.redirect(301, '/profile'); // [!code highlight]
  },
});
```

| Status           | How you send                                |
| ---------------- | ------------------------------------------- |
| `200`            | `send(body)` or `send(200, body)`           |
| Other 2xx        | `send(status, body)`                        |
| 204 etc. no body | `send(status)`                              |
| 3xx              | `redirect(status, url)` (omit status → 302) |
| 4xx / 5xx        | `throw(status, …)`                          |

`ctx.download(path)` streams a file to the client; the Promise settles when the stream finishes—handy for delete-after-download temp files. Continuous push: [SSE](/en/web/sse).

## Narrow types with response()

Missing resource → `throw(404)`, success → `send`—do not `send(404)`. `response()` constrains compile time and docs—it does **not** re-validate `send` bodies at runtime.

```typescript
import { rule } from '@aomex/common';
import { response, Router } from '@aomex/web';

export const router = new Router();

router.get('/me', {
  // [!code focus:19]
  mount: [
    response({
      // [!code highlight]
      statusCode: 200,
      content: {
        id: rule.int(),
        name: rule.string(),
      },
    }),
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    const user = await currentUser(ctx);
    if (!user) {
      return ctx.throw(404, 'not found');
    }
    ctx.send({ id: user.id, name: user.name });
  },
});
```

With `200` `content`, `ctx.send({ id, name })` must match validator inference. After `response({ statusCode: 404 })`, `ctx.throw(404, …)` is a legal exit. **201** and other non-200 2xx need an **explicit status** in `send`; **204** use `ctx.send(204)` without `{}`. **3xx** use `ctx.redirect(status, url)`. Multiple `response()` mounts cover success and error exits.

## Create 201

REST “created” often uses **201** with new resource fields in the body. Declare `response({ statusCode: 201, content: ... })` and `ctx.send(201, body)` so types and OpenAPI treat 201 as valid.

```typescript
import { body } from '@aomex/web';

router.post('/users', {
  // [!code focus:15]
  mount: [
    body({
      name: rule.string().trim().length({ min: 1 }),
    }),
    response({
      // [!code highlight]
      statusCode: 201,
      content: { id: rule.int(), name: rule.string() },
    }),
    response({ statusCode: 400 }),
  ],
  action: async (ctx) => {
    const user = await createUser(ctx.body);
    ctx.send(201, { id: user.id, name: user.name });
  },
});
```

## Delete success 204

Successful delete with **no JSON** → **204 No Content**. After `response({ statusCode: 204 })`, `ctx.send(204)` is the narrowed correct call—do not send `{}` with 204.

```typescript
import { params } from '@aomex/web';

router.delete('/users/:id', {
  mount: [
    params({ id: rule.int().min(1) }),
    response({ statusCode: 204 }), // [!code highlight]
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    const ok = await deleteUser(ctx.params.id);
    if (!ok) {
      return ctx.throw(404);
    }
    ctx.send(204);
  },
});
```

## Redirect 3xx

Short links, post-login redirect, legacy URL migration—use **3xx** and `ctx.redirect(status, url)`, not hand-set `Location`. Mount `response({ statusCode: 302 })` (or other 3xx) so `redirect` is a typed legal exit. Allowed codes: **300 / 301 / 302 / 303 / 307 / 308** (deprecated 305 is not included).

```typescript
router.get('/go', {
  mount: [
    response({ statusCode: 302 }), // [!code highlight]
  ],
  action: async (ctx) => {
    ctx.redirect(302, 'https://example.com');
  },
});
```

## Paginated list envelope

List APIs often return `{ total, items }` under 200 instead of a bare array. Align `response({ statusCode: 200, content: { total, items: rule.array(...) } })` with [query()](/en/web/query) so the client and OpenAPI see the same shape.

```typescript
import { query } from '@aomex/web';

router.get('/users', {
  // [!code focus:22]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      size: rule.int().min(1).max(50).default(20),
    }),
    response({
      // [!code highlight]
      statusCode: 200,
      content: {
        total: rule.int(),
        items: rule.array({
          id: rule.int(),
          name: rule.string(),
        }),
      },
    }),
  ],
  action: async (ctx) => {
    const { page, size } = ctx.query;
    const { total, items } = await listUsers({ page, size });
    ctx.send({ total, items });
  },
});
```

Error statuses must be declared here explicitly to appear in OpenAPI. For validation-only 400 without a field shape, the body often matches global `formatError` (`formatError` does not write doc slots itself—this `response()` borrows; only **4xx / 5xx** borrow; success codes without `content` do not pick up the error envelope):

```typescript
response({ statusCode: 400 }),
```

SSE exits use `contentType: 'sse'` (or `text/event-stream`); `content` as **event name → data rule** narrows `ctx.sse().send`. Details: [SSE](/en/web/sse).

```typescript
response({
  statusCode: 200,
  contentType: 'sse', // [!code highlight]
  content: {
    ready: { ok: rule.boolean() },
    tick: rule.object({ n: rule.number() }),
  },
}),
```

## Skip the response envelope

With site-wide [envelope](/en/web/envelope), keep a status **bare** by setting `skipEnvelope: true` on that `response()`. Only that `statusCode` is affected; other statuses on the same route still wrap. Runtime and OpenAPI both register it.

```typescript
router.get('/report.pdf', {
  // [!code focus:12]
  mount: [
    response({
      statusCode: 200,
      contentType: 'application/pdf',
      content: rule.string(),
      skipEnvelope: true, // [!code highlight]
    }),
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    ctx.send(await loadPdf());
  },
});
```

Docs pages and raw OpenAPI JSON can also set `ctx.response.skipEnvelope = true` in the action (unconditional for this write). Prefer the option above on business routes so docs stay accurate.

`ctx.send` works without `response()`; before production, add success and common 400/404 so OpenAPI and types are not empty. Declared 200 but `send(201)` in the action is a type error—change the status or the `response()` declaration.

## Next steps

- [Error format](/en/web/errors) (4xx/5xx JSON with response)
- [Response envelope](/en/web/envelope) (outer HTTP 200, unified body; `skipEnvelope`)
- [Request body](/en/web/body) / [Query](/en/web/query) (symmetric input side)
- [OpenAPI generation](/en/openapi/)
