---
outline: deep
---

# Response constraints

After the API finishes, you write the result back to the client. Success uses `ctx.send`. Business reject uses `ctx.throw`. Redirects use `ctx.redirect`. File downloads use `ctx.download`.

If you also want TypeScript and OpenAPI to spell out “which status codes this API may return, and what the success body looks like”, mount `response()` on the route. It does **not** re-check at runtime what you sent, but it narrows the types of those methods and writes them into the API docs. If you declared only 200 and the action `send(201, ...)`, the compiler errors—that is intentional.

If the server is not up, or you have no routes yet, see [Web app entry](/en/web/) and [HTTP routes](/en/web/router). Import `response()` from `@aomex/web`. Field rules for the success body use `rule` from `@aomex/common`. Input validation: [Query string](/en/web/query), [Path parameters](/en/web/params), [Request body](/en/web/body). Whether error JSON should be unified as `{ code, message }`: [Error format](/en/web/errors). Wrapping the whole site: [Response envelope](/en/web/envelope).

You can `ctx.send` without mounting `response()`. Before you ship, fill in the success status and the common 404 / 422, otherwise OpenAPI and the types have empty responses.

## Write the result back first

If you omit the status code, `ctx.send` defaults to **200**. 201, 204, and similar must be written as the first argument.

Business rejects go through `ctx.throw`. The status code can only be **4xx / 5xx**. Do not use `throw new Error(...)` instead: that is more likely to be treated as an unhandled server error. If you still need `user` after `if (!user)`, write `return ctx.throw(...)`, so later types can treat the user as definitely present.

Redirects use `ctx.redirect`. Permanent redirects use **301**. Temporary redirects commonly use **302** (if you pass only the target URL and no status code, the default is 302).

Register the routes below on `src/routers/demo.router.ts` so you can compare how different status codes are sent. The demo uses in-memory data so you can get running.

```typescript
// src/routers/demo.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router();

router.get('/ping', {
  action: async (ctx) => {
    ctx.send('plain text');
  },
});

router.post('/users', {
  action: async (ctx) => {
    ctx.send(201, { id: 1 });
  },
});

router.delete('/sessions/current', {
  action: async (ctx) => {
    ctx.send(204);
  },
});

router.get('/users/:id', { // [!code focus:10]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    const id = ctx.params.id;
    if (id !== 1) {
      return ctx.throw(404);
    }
    ctx.send({ id, name: 'Ada' });
  },
});

router.get('/old-profile', {
  action: async (ctx) => {
    ctx.redirect(301, '/profile');
  },
});
```

After start:

```bash
curl -i http://localhost:3000/ping
curl -i -X POST http://localhost:3000/users
curl -i -X DELETE http://localhost:3000/sessions/current
curl -i http://localhost:3000/users/1
curl -i http://localhost:3000/users/2
curl -i http://localhost:3000/old-profile
```

Compare: `/ping` is 200 plain text; POST `/users` is **201**; DELETE is **204** with no JSON; `/users/1` is 200; `/users/2` is **404**; `/old-profile` is **301**, with `Location`.

| What you want | How to write it |
| --- | --- |
| 200 + body | `ctx.send(body)` or `ctx.send(200, body)` |
| Other 2xx | `ctx.send(status, body)` |
| 204 and similar with no body | `ctx.send(status)` |
| 3xx redirect | `ctx.redirect(status, url)`. Omitting the status defaults to 302 |
| 4xx / 5xx | `ctx.throw(status, …)` |

Missing resources use `throw(404)`. Success uses `send`. Do not write `send(404, ...)` to mean failure—after `response()` is mounted, 404 should correspond to `throw`.

`ctx.throw` can also carry a message or a business code. Details: [Error format](/en/web/errors). For example `ctx.throw(403, { code: 'FORBIDDEN' })`.

## Hand a disk file to the client

`ctx.download(file path)` streams a file on disk to the client. By default it downloads as an attachment (`Content-Disposition: attachment`). Pass `'inline'` as the second argument, and the browser tries to open the file instead of prompting a download.

The returned Promise finishes only after the transfer ends (sent, or the connection closed). That fits “delete the temporary file after the download”.

Append this route to `src/routers/demo.router.ts`:

```typescript
router.get('/reports/today', {
  action: async (ctx) => {
    await ctx.download('./data/today.csv');
  },
});
```

Put `./data/today.csv` in the project first, otherwise the client sees an error response.

```bash
curl -i http://localhost:3000/reports/today
```

You should see attachment download headers. If the file does not exist, you will not get that CSV. Continuous event streams: [Server-sent events SSE](/en/web/sse). Do not use download to push SSE.

## Declare 200 and 404 on /me

The `/me` route below: if the user is found, return 200 with `{ id, name }`; otherwise 404. Mount both `response()` declarations.

```typescript
// src/routers/me.router.ts
import { rule } from '@aomex/common';
import { response, Router } from '@aomex/web';

export const router = new Router();

let loggedIn = true;

router.get('/me', { // [!code focus:18]
  mount: [
    response({
      statusCode: 200,
      content: {
        id: rule.int(),
        name: rule.string(),
      },
    }),
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    if (!loggedIn) {
      return ctx.throw(404, 'not found');
    }
    ctx.send({ id: 1, name: 'Ada' });
  },
});
```

After start, hit `/me`. You should get 200 and `{ "id": 1, "name": "Ada" }`. Change `loggedIn` in the file to `false` and request again. You should get **404**.

After you mount a 200 `content`, `ctx.send({ id, name })` must match the declaration: missing fields, extra fields, or wrong types make the editor error. After you declare `response({ statusCode: 404 })`, `ctx.throw(404, …)` is the failure exit this route allows in the types.

You can mount `response()` more than once on the same route, for success and failure separately. Do not declare the same status code twice.

**201** and other success statuses that are not 200 must write the status code in `send`. **204** uses `ctx.send(204)`. Do not also send `{}`. **3xx** uses `ctx.redirect`.

## What else you can write on response()

`statusCode` is required. The rest are optional; add them as needed:

| Option | What it does | When to write it |
| --- | --- | --- |
| `content` | Shape of the success body | To narrow `ctx.send` and write into OpenAPI |
| `contentType` | Media type in the docs, such as `'application/json'`, `'pdf'`, `'sse'` | When it is not the inferred JSON / text default; SSE must write it |
| `description` | Description copy for this status in the docs | For people integrating the API |
| `example` | Example value in the docs | When you want Swagger to show a sample |
| `headers` | Shape of response headers (one rule per header) | To declare custom response headers in the docs |
| `skipEnvelope` | When the whole site wraps, write **only this status code** as-is | CSV, PDF downloads, and similar; see below |

If you omit `contentType`: objects or arrays are JSON, ordinary strings are text. Full aliases you can write include `'json'`, `'csv'`, `'pdf'`, and others. Follow the type hints.

With description and example:

```typescript
response({
  statusCode: 200,
  content: { id: rule.int(), name: rule.string() },
  description: 'Currently signed-in user',
  example: { id: 1, name: 'Ada' },
  headers: {
    'X-Request-Id': rule.string(),
  },
}),
```

These fields mainly go into OpenAPI. They do not change how you `send` in the action. To actually write the `X-Request-Id` header, you still set the response header in middleware or the action.

## Declare 201 when creating a resource

A successful create commonly uses **201**, with the new resource id in the body. Declare `statusCode: 201` in mount. The action must `ctx.send(201, body)`.

Create `src/routers/user.router.ts`:

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, response, Router } from '@aomex/web';

export const router = new Router();

router.post('/users', { // [!code focus:15]
  mount: [
    body({
      name: rule.string().trim().length({ min: 1 }),
    }),
    response({
      statusCode: 201,
      content: { id: rule.int(), name: rule.string() },
    }),
    response({ statusCode: 422 }),
  ],
  action: async (ctx) => {
    ctx.send(201, { id: 1, name: ctx.body.name });
  },
});
```

```bash
curl -i -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"name":"Ada"}'

curl -i -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"name":""}'
```

The first success is 201. The second has an empty `name`, so **422**. If you declared 201 but wrote `ctx.send({ id, name })` (default 200), type checking fails.

## Successful delete uses 204

When a delete succeeds and you do not need to return JSON, use **204**. After you declare `response({ statusCode: 204 })`, the correct write is `ctx.send(204)`.

Create or edit `src/routers/user.router.ts`:

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, response, Router } from '@aomex/web';

export const router = new Router();

router.delete('/users/:id', {
  mount: [
    params({ id: rule.int().min(1) }),
    response({ statusCode: 204 }), // [!code highlight]
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    if (ctx.params.id !== 1) {
      return ctx.throw(404);
    }
    ctx.send(204);
  },
});
```

```bash
curl -i -X DELETE http://localhost:3000/users/1
curl -i -X DELETE http://localhost:3000/users/99
```

The first is **204** with no JSON. The second is **404**. Do not also `send` a `{}` on 204.

## Short links and old URLs use 3xx

Short links, post-login redirects, and old URLs moving to new ones use 3xx. Write `ctx.redirect` in business code. Do not assemble the `Location` header yourself. Mount the matching `response({ statusCode: 302 })` (or another 3xx) so the types count redirect as an allowed exit.

Allowed status codes are **300 / 301 / 302 / 303 / 307 / 308**.

Create `src/routers/go.router.ts`:

```typescript
// src/routers/go.router.ts
import { response, Router } from '@aomex/web';

export const router = new Router();

router.get('/go', {
  mount: [
    response({ statusCode: 302 }), // [!code highlight]
  ],
  action: async (ctx) => {
    ctx.redirect(302, 'https://example.com');
  },
});
```

```bash
curl -i http://localhost:3000/go
```

You should see 302 and a `Location` pointing at `https://example.com`.

## Lists return `{ total, items }`

Lists often return `{ total, items }`, not a bare array. Declare that shape with `response()`, and align it with the pagination input on [query()](/en/web/query), so the frontend and OpenAPI see the same structure.

Change the list in `src/routers/user.router.ts` to:

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { query, response, Router } from '@aomex/web';

export const router = new Router();

router.get('/users', { // [!code focus:25]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      size: rule.int().min(1).max(50).default(20),
    }),
    response({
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
    ctx.send({
      total: 1,
      items: [{ id: page, name: `page-${size}` }],
    });
  },
});
```

```bash
curl 'http://localhost:3000/users?page=2&size=10'
curl -i 'http://localhost:3000/users?page=0'
```

The first should be 200, with `total` and `items` in the body. The second, `page=0`, should be **422**.

For an error status to appear in OpenAPI, you must declare it here explicitly. Status code only, no `content`:

```typescript
response({ statusCode: 422 }),
```

If [formatError](/en/web/errors) is mounted globally, **4xx / 5xx** declarations without `content` borrow formatError’s error shape. Success statuses do not borrow the error envelope. formatError itself does not add error statuses to the docs—if the route does not write `response({ statusCode: 422 })`, the generated docs will not invent a 422.

## Push APIs declare an event table

For push APIs, write `contentType` as `'sse'` or `'text/event-stream'`. Write `content` as “event name → rule for this event’s data”. That narrows `ctx.sse().send`. It can only pair with `statusCode: 200`. Full demo: [Server-sent events SSE](/en/web/sse).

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

## When the whole site wraps, one status still returns as-is

When the whole site has [envelope](/en/web/envelope), and one status still must **not** be wrapped (for example returning a PDF directly), add `skipEnvelope: true` on the matching `response()`. It only affects the `statusCode` in that declaration. Other statuses on the same route still wrap. Runtime and OpenAPI both follow this registration.

Create `src/routers/report.router.ts`:

```typescript
// src/routers/report.router.ts
import { rule } from '@aomex/common';
import { response, Router } from '@aomex/web';

export const router = new Router();

router.get('/report.pdf', { // [!code focus:14]
  mount: [
    response({
      statusCode: 200,
      contentType: 'application/pdf',
      content: rule.string(),
      skipEnvelope: true,
    }),
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    await ctx.download('./data/report.pdf', 'inline');
  },
});
```

Put `./data/report.pdf` in the project first.

Docs pages, and returning OpenAPI JSON directly, can also write `ctx.response.skipEnvelope = true` in the action. That response is not wrapped at all. Business routes should prefer the `skipEnvelope` option above, so the docs can record the matching status.

If you declared 200 but the action `send(201)`, types error: either change the send status, or change the `response()` declaration. `response()` does not check the body at runtime, so the action still has to keep queried data consistent with the declaration.

The JSON shape the client gets on failure: [Error format](/en/web/errors).
