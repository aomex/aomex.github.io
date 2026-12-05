---
outline: deep
---

# HTTP routes

Split `src/routers` by domain; use `*.router.ts` filenames (directory scan only picks up that suffix); each file exports one `Router`; register actions with `get` / `post`; mount everything at once on `WebApp` with `routers('./src/routers')`.

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

const users = [
  { id: 1, name: 'Ada' },
  { id: 2, name: 'Bob' },
];

router.get('/users', {
  // [!code focus:5]
  action: async (ctx) => {
    ctx.send(users);
  },
});

router.get('/users/count', {
  action: async (ctx) => {
    ctx.send({ count: users.length });
  },
});
```

Mount on the app:

```typescript
import { routers, WebApp } from '@aomex/web';

new WebApp({
  // logger, language, proxyIP …
  mount: [routers('./src/routers')], // [!code highlight]
});
```

For tests or feature flags, pass concrete instances instead of scanning a directory:

```typescript
import { router as userRouter } from '@/routers/user.router.js';
import { router as postRouter } from '@/routers/post.router.js';

mount: [routers([userRouter, postRouter])],
```

After you mount `query()` / `body()` / `params()` / `response()` on a single route, the action’s `ctx` merges the corresponding field types. **Method-level** mount affects only that endpoint; **router-level** `Router({ mount: [...] })` applies to every method in the file.

```typescript
router.get('/users', {
  // [!code focus:11]
  mount: [
    middleware.web<{ tenant: string }>(async (ctx, next) => {
      // [!code highlight]
      ctx.tenant = ctx.request.headers['x-tenant'] as string;
      await next();
    }),
  ],
  action: (ctx) => {
    ctx.tenant;
  },
});

router.get('/users/:id', {
  action: (ctx) => {
    ctx.tenant; // not on type
  },
});
```

## prefix

`Router({ prefix })` prepends a fixed segment to **every** path registered in the file, so you do not repeat `/users` on each `router.get`. When switching API versions (`/v1` → `/v2`) or splitting URLs by domain, change the constructor once.

```typescript
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' }); // [!code highlight]

router.get('/', {
  // [!code focus:5]
  action: async (ctx) => {
    ctx.send([]);
  },
});

router.get('/:id', {
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

Final path = prefix + uri at registration time (extra slashes are normalized). When debugging 404s, do not look only at `router.get('/:id')`—build the full path with prefix first.

For OpenAPI grouping by domain and marking deprecated endpoints, set `docs` on **Router construction** and on **individual routes** (router-level tags / `deprecated` merge into each operation):

```typescript
export const router = new Router({
  prefix: '/users',
  docs: { tags: ['User'] }, // [!code highlight]
});

router.get('/legacy-list', {
  docs: { deprecated: true, summary: 'Use /users instead' }, // [!code highlight]
  action: async (ctx) => {
    ctx.send([]);
  },
});
```

Per-route `docs.summary` overrides the default title in the same tag group; see [Tags](/en/openapi/tags).

## Router-level mount

Router-level `Router({ mount: [...] })` attaches middleware to every method in the file: use it when the whole group needs login, audit logging, or a shared default `query()`—easier than repeating mount on each `router.get`.

When every route in the file needs auth, audit, or shared pagination defaults, write it once in `Router({ mount })`:

```typescript
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router({
  prefix: '/admin',
  mount: [ // [!code focus:4]
    auth.authenticate('bearer'),
    query({ page: rule.int().min(1).default(1), pageSize: rule.int().min(1).max(100).default(20) }),
  ],
});

router.get('/users', {
  action: async (ctx) => {
    const { page, pageSize } = ctx.query;
    ctx.send(await listUsers(page, pageSize));
  },
});
```

Every action in this file gets `ctx.query.page` / `ctx.query.pageSize` (already `number`). For a different pagination shape on one route, override or stack method-level mount.

Router-level mount applies to **all** methods in the file—do not mix public and authenticated routes in one Router; split files or use method-level mount / skip.

## Per-route mount, docs, disabled

**Method-level mount** applies only to this route: input validation (`query` / `body` / `params` / `response`), per-route auth, and so on. When stacked with router-level mount, router-level runs first, then method-level.

**disabled** means the route is **not registered** at runtime (no match, action never runs). Common for env vars or feature flags on unfinished endpoints—safer than leaving a 501 in production.

**docs** describes this route in OpenAPI (for example `summary`). `Router({ docs: { tags } })` handles grouping; per-route `docs` can override title and description and is scanned into the contract together with [response()](/en/web/response).

```typescript
import { rule } from '@aomex/common';
import { query, response, Router } from '@aomex/web';

router.get('/users', {
  // [!code focus:11]
  disabled: process.env['FEATURE_USERS'] !== '1', // [!code highlight]
  mount: [
    query({ page: rule.int().min(1).default(1) }),
    response({ statusCode: 200, content: rule.array({ id: rule.int() }) }),
  ],
  docs: { summary: 'User list' }, // [!code highlight]
  action: async (ctx) => {
    ctx.send([]);
  },
});
```

OpenAPI metadata: [Generate OpenAPI](/en/openapi/) · [Tags](/en/openapi/tags).

Single path parameter:

```typescript
router.get('/users/:id', {
  mount: [params({ id: rule.int().min(1) })], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

Without `params()` on path params, `ctx.request.params` are all strings—easy to mix up `"1"` and `1` in business logic.

## HTTP methods

Each `router.<method>(uri, { ... })` binds one HTTP verb; registration order does not affect matching; static segments and literal paths still beat `:param`.

| Method | Notes |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `get` | `GET`; **HEAD** shares the same match as the paired `GET` |
| `query` | HTTP **QUERY** ([RFC 10008](https://www.rfc-editor.org/rfc/rfc10008.html)): safe, idempotent query with a request body; ordinary reads still use `get` |
| `post` / `put` / `patch` / `delete` | Matching verbs |
| `all` | All verbs above |
| `customize` | Your own verb array |

When filters are complex, conditions belong in the body, and you still want read-only retryable semantics, use `router.query`—do not cram everything into a GET query string or fake a query with POST:

```typescript
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.query('/search', {
  // [!code focus:14]
  mount: [
    body({
      keyword: rule.string(),
      limit: rule.int().min(1).default(10),
    }),
  ],
  action: async (ctx) => {
    const { keyword, limit } = ctx.body;
    ctx.send({ items: await search(keyword, limit) });
  },
});
```

QUERY requests **must** include `Content-Type` (RFC requirement) or the framework returns **400** immediately; with `body()` mounted, JSON / form parsing works as usual. This is not the same as URL [query string](/en/web/query) (`query()` middleware).

`customize` accepts multiple verbs on one path (GET validation, POST acknowledgement, etc.)—registering standard `get` / `post` separately creates two routes and is harder to maintain. Common for third-party webhooks and health checks that also accept probes:

```typescript
router.customize(['GET', 'POST'], '/webhook', {
  // [!code highlight]
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

`all` accepts **every** verb the framework supports (including `GET` / `HEAD` / `QUERY` / `POST` / `PUT` / `PATCH` / `DELETE`)—one mount / action on one path without registering each verb:

```typescript
router.all('/health', {
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

## Path patterns (rou3)

`router.get` / `post` / … `uri` values are matched with **[rou3](https://www.npmjs.com/package/rou3)** (URLPattern-style). Day to day you need: **static segments, `:name`, optional `?`, multi-segment `+` / `*`, in-segment regex**. Invalid templates throw at **registration** with `rou3: …`, not on the first request.

Named parameter keys are the field names in `ctx.request.params` / `params()`. Mount [params()](/en/web/params) for type and range checks; without it everything stays a string.

### Static segments and named parameters

Fix literal path segments first, then add `:name` where you need a value. **Literal segments beat parameters**, so `/users/count` is not swallowed by `/users/:id`—do not rely on registration order to save you.

```typescript
router.get('/users', {
  action: async (ctx) => {
    ctx.send(users);
  },
});

router.get('/users/:id', { // [!code focus:7]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

Put multiple placeholders on one path; key names must align with `params({ ... })`:

```typescript
router.get('/users/:userId/posts/:postId', {
  // [!code focus:6]
  mount: [
    params({
      userId: rule.int().min(1),
      postId: rule.int().min(1),
    }),
  ],
  action: async (ctx) => {
    const { userId, postId } = ctx.params;
    ctx.send({ userId, postId });
  },
});
```

A trailing `/` on the request path usually still matches (`/users/2/posts/5678/` equals the path without it). Parameter values are passed through `decodeURIComponent`; failed decode keeps the original string. Static segments match `URL.pathname` **literally**: `/%61dmin` does not match `/admin`, and `/a%2Fb` is not treated as `/a/b`.

### Optional segment `:name?`

When you want one action for both detail and list—or “with id fetch one, without id list all”—append `?` after the parameter:

```typescript
router.get('/users/:id?', { // [!code focus:8]
  mount: [params({ id: rule.int().min(1).optional() })],
  action: async (ctx) => {
    if (ctx.params.id == null) {
      ctx.send(await listUsers());
      return;
    }
    ctx.send(await findUser(ctx.params.id));
  },
});
```

`/users` → no `id`; `/users/42` → `id: '42'` (becomes `number` after validation); `/users/42/extra` → **404** (optional consumes only **this one** segment, not the rest of the path).

### Multi-segment wildcards `:name+` / `:name*`

To consume “everything after this point” (object-storage keys, nested document paths), use modifiers—**prefer the named form** so values flow into `params()`:

| Pattern | Matches | `ctx.request.params` |
| --------------- | ---------------------------- | ------------------------- |
| `/files/:path+` | At least one segment: `/files/a/b` | `{ path: 'a/b' }` |
| `/files/:path*` | Zero or more: `/files`, `/files/a/b` | `{}` or `{ path: 'a/b' }` |

```typescript
router.get('/files/:path+', { // [!code focus:6]
  mount: [params({ path: rule.string() })],
  action: async (ctx) => {
    ctx.send({ path: ctx.params.path });
  },
});
```

`/files` is **404** for `:path+`; for “the directory itself should match” use `:path*` and mark the field `optional()` in the schema.

Anonymous `*` / `**` can match multiple segments too, but parameter keys are `"0"` / `"_"`, which do not line up with `params({ path: … })`—prefer `:name+` / `:name*` in application routes. Full syntax: [rou3 docs](https://www.npmjs.com/package/rou3).

### In-segment regex constraints

When only one segment should be digits, a file extension, and so on, put the constraint in parentheses. In JavaScript strings, **double** backslashes:

```typescript
router.get('/users/:id(\\d+)', { // [!code focus:5]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

`/users/12` matches; `/users/ab` → **404** (never reaches the action, so no params **400**). Regex only decides route match; business rules (`min(1)`, UUID shape) still belong in `params()`.

You can split multiple named parameters in one segment—for example file name and extension—**the last parameter eats the remainder** (including inner `.`):

```typescript
router.get('/:file.:ext', {
  // [!code focus:5]
  action: async (ctx) => {
    ctx.send(ctx.request.params);
    // /foo.json.html → { file: 'foo', ext: 'json.html' }
  },
});
```

`/foo` and `/foo.` do not match. OpenAPI generation normalizes `:id`, `:path+`, `:id(\\d+)`, and similar to `{id}` / `{path}` path parameters; see [Generate OpenAPI](/en/openapi/).

### Multiple paths sharing one action

`uri` can be a **string array**: aliases or old and new URLs side by side share the same mount / action.

```typescript
router.get(['/users', '/user'], {
  // [!code highlight]
  action: async (ctx) => {
    ctx.send(users);
  },
});
```

An empty array `[]` registers no routes; with `disabled: true` the whole group is skipped.

### Registration-time validation and debugging

Illegal templates such as `/:` or unclosed parentheses in a segment throw when the route is constructed (messages start with `rou3:`). When debugging 404s, build the full path with `prefix`, check whether a more specific static segment won, or whether an anonymous `*` wildcard makes `params()` keys misalign.

When glob-scanning a directory, keep only Router exports—extra files make “why was this not registered?” harder to debug.

## Next steps

- [Web app entry](/en/web/): `WebApp` and site-wide mount
- [Query string](/en/web/query): GET filters and pagination
- [Path params](/en/web/params), [Request body](/en/web/body)
