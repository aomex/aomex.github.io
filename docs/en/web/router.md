---
outline: deep
---

# HTTP routes

When a URL and an HTTP method come in, the route decides which piece of business code runs. You split files by domain under `src/routers`. File names use `*.router.ts`. Each file exports one `Router`, then you register APIs with `get` / `post`. Finally, in the `mount` of the [Web app entry](/en/web/), you write `routers('./src/routers')`. The framework scans that directory and mounts the exported Routers.

If the server is not up yet, follow [Web app entry](/en/web/) and get `src/web.ts` running first. The entry `mount` must include `routers('./src/routers')`, otherwise newly created route files are not loaded. `@aomex/web` already includes `Router` and `routers`. You do not install another package. Demos on this page use in-memory arrays. Put database access in the [service layer](/en/core/service).

## Write /users and hit it

Open `src/web.ts` and confirm `mount` contains this line (add it if it is missing):

```typescript
mount: [routers('./src/routers')],
```

Create `src/routers/user.router.ts`. You must `export const router`, otherwise the directory scan will not treat this as a route.

```typescript
// src/routers/user.router.ts
import { Router } from '@aomex/web';

export const router = new Router();

const users = [
  { id: 1, name: 'Ada' },
  { id: 2, name: 'Bob' },
];

router.get('/users', { // [!code focus:5]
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

`action` is “what this API does”. `ctx.send` writes JSON back to the client. Default HTTP status is **200**.

Scaffold projects use `pnpm start`. A from-scratch project can use `node --import tsx/esm --watch src/web.ts`. Then:

```bash
curl http://localhost:3000/users
curl http://localhost:3000/users/count
```

You should see the user array, and `{ "count": 2 }`. If you get 404, check: is the file name `*.router.ts`, did you export `router`, does the entry use `routers('./src/routers')`, has the process restarted.

For tests or feature flags, you can skip the directory scan and pass Router instances to `routers`:

```typescript
import { router as userRouter } from '@/routers/user.router.js';
import { router as postRouter } from '@/routers/post.router.js';

mount: [routers([userRouter, postRouter])],
```

If the directory has files you do not want loaded, write an object with `ignore`:

```typescript
mount: [
  routers({
    pattern: ['./src/routers'],
    ignore: ['**/*.test.ts'],
  }),
],
```

By default, files that start with `.` are not scanned. To mount those files too, set `dot` to `true`:

```typescript
mount: [
  routers({
    pattern: ['./src/routers'],
    dot: true,
  }),
],
```

If the file lives outside `src/routers`, or the export name is not a `router` instance, the scan skips it and the request is 404.

## Mount validation only on this API

**mount** means “middleware that runs before the action”. Mount on a single route only affects that API. For example, first turn the id in the path into a number, then look up the user. query / body / params / response all mount here. After you mount them, ctx in the action gains the matching fields.

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router();

router.get('/users/:id', { // [!code focus:6]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

Hitting `/users/1`, `ctx.params.id` is already a number. Hitting `/users/ab` gets **422** during validation and never enters the action. Path parameter details: [Path parameters](/en/web/params).

Another route in the same file that does not mount this piece cannot see the fields you just attached.

## Add a prefix to a whole group of paths

`Router({ prefix })` adds a fixed prefix to **every** path in this file, so you do not write `/users` on every `router.get`. Later, if you switch from `/v1` to `/v2`, you only change the constructor argument.

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router({ prefix: '/users' }); // [!code highlight]

router.get('/', {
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

The final path = prefix + the path you registered (extra slashes collapse into one). The two routes above are actually `/users` and `/users/:id`. When debugging a 404, do not look only at `router.get('/:id')`. Join the prefix into the full path first.

## Grouping for the docs

When OpenAPI groups by domain, or you mark an API as deprecated, write `docs` on the **Router constructor** and on the **single route**. `tags` / `deprecated` on the Router merge into every API in that file.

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

`docs.summary` on a single route overrides the group default title. If an API should not appear in the docs, write `docs: { showInOpenapi: false }`. Grouping details: [Tags](/en/openapi/tags). How to generate the whole document: [Generate OpenAPI](/en/openapi/).

## Share login and pagination across a group of APIs

`Router({ mount: [...] })` mounts middleware on **every method in this file**. Use this when the whole group needs login, audit, or a shared pagination default. You do not repeat it on every `router.get`.

The request walks router-level mount first, then per-route mount, then the action.

```typescript
// src/routers/admin.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';
import { auth } from '@/middleware/auth.md';

export const router = new Router({
  prefix: '/admin',
  mount: [ // [!code focus:7]
    auth.authenticate('bearer'),
    query({
      page: rule.int().min(1).default(1),
      pageSize: rule.int().min(1).max(100).default(20),
    }),
  ],
});

router.get('/users', {
  action: async (ctx) => {
    const { page, pageSize } = ctx.query;
    ctx.send({ page, pageSize, items: [] });
  },
});
```

The `auth` above assumes you already set up Bearer as on [Authentication](/en/web/auth/). If you have not built login yet, drop the `auth.authenticate('bearer')` line and keep only `query(...)`. You can still verify pagination: open `/admin/users?page=2`, and `page` in the response is `2`.

Every route action in this file carries `ctx.query.page` / `ctx.query.pageSize` (already numbers). If one route needs a different pagination shape, mount another query on that method.

::: warning
Router-level mount applies to **every** method in this file. Do not put public APIs and login-required APIs in the same Router—move public APIs to another file, or switch to method-level mount.
:::

## Turn unfinished APIs off with an env var

When **disabled** is `true`, this route **is not registered** (it will not match, and the action will not run). Turning unfinished APIs off with an env var is more reliable than leaving a half-finished implementation in production. The default is `false`.

**docs** is this route’s description in OpenAPI, for example `summary`.

Paste the whole block into `src/routers/user.router.ts`:

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { query, response, Router } from '@aomex/web';

export const router = new Router();

router.get('/users', { // [!code focus:11]
  disabled: process.env['FEATURE_USERS'] !== '1',
  mount: [
    query({ page: rule.int().min(1).default(1) }),
    response({ statusCode: 200, content: rule.array({ id: rule.int() }) }),
  ],
  docs: { summary: 'User list' },
  action: async (ctx) => {
    ctx.send([]);
  },
});
```

Set the env var `FEATURE_USERS` to `1` before start, and `/users` exists. If you leave it unset or set another value, the request is 404. How to write `response()`: [Response constraints](/en/web/response).

Path parameters can mount on the same route:

```typescript
router.get('/users/:id', {
  mount: [params({ id: rule.int().min(1) })], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

Without params(), values on the path are strings. `"1"` and `1` are easy to mix up in business checks.

## HTTP methods

Each `router.<method>(path, { ... })` binds one HTTP verb. Registration order does not affect matching. A static path such as `/users/count` still wins over a parameterized path such as `/users/:id`.

| Method | Notes |
| --- | --- |
| `get` | `GET`. When a browser or client sends **HEAD**, it uses the same GET route |
| `query` | HTTP **QUERY** ([RFC 10008](https://www.rfc-editor.org/rfc/rfc10008.html)): a safe, idempotent query with a request body. Ordinary reads still use `get` |
| `post` / `put` / `patch` / `delete` | POST / PUT / PATCH / DELETE |
| `all` | Every verb the framework supports |
| `customize` | You list the verbs to accept |

When complex filters belong in the body and you still want “read-only, retryable”, use `router.query`. Do not stuff a long condition into a GET query string, and do not fake a query with POST. This is not the same as the URL [query string](/en/web/query) (`query()` middleware).

```typescript
// src/routers/search.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.query('/search', { // [!code focus:12]
  mount: [
    body({
      keyword: rule.string(),
      limit: rule.int().min(1).default(10),
    }),
  ],
  action: async (ctx) => {
    const { keyword, limit } = ctx.body;
    ctx.send({ keyword, limit, items: [] });
  },
});
```

A QUERY request **must** include `Content-Type`, otherwise it is **400** immediately. Check:

```bash
curl -X QUERY http://localhost:3000/search \
  -H 'Content-Type: application/json' \
  -d '{"keyword":"ada"}'

curl -i -X QUERY http://localhost:3000/search \
  -d '{"keyword":"ada"}'
```

The first should be 200, with `keyword` `ada` and `limit` `10` in the JSON. The second has no `Content-Type` and should be **400**.

`customize` lets the same path accept several verbs (for example GET to verify, POST to receive a callback). Writing `get` and `post` separately becomes two routes and is harder to maintain. Third-party webhooks, and health checks that also probe, often use it:

```typescript
router.customize(['GET', 'POST'], '/webhook', {
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

`all` accepts every verb the framework supports (`GET` / `HEAD` / `QUERY` / `POST` / `PUT` / `PATCH` / `DELETE`). When the same path shares the same mount / action, you do not register each verb:

```typescript
router.all('/health', {
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

## Path patterns (rou3) {#path-patterns-rou3}

Paths on `router.get` / `post` and similar methods match with **[rou3](https://www.npmjs.com/package/rou3)**. Day to day these are enough: a static segment, a `:name` placeholder, an optional `?`, `+` / `*` that consume several segments, and a regex on one segment. If a path is invalid, it **errors at route registration** (the message starts with `rou3:`), not on the first request.

The placeholder name is the field name in later `ctx.request.params` and [params()](/en/web/params). Mount params() for type and range checks. Without it, those values are strings.

### Static paths and named parameters

Write static paths first, then add `:name` on the segment that needs a value. **A static segment wins over a parameter**, so `/users/count` is not stolen by `/users/:id`.

```typescript
router.get('/users', {
  action: async (ctx) => {
    ctx.send(users);
  },
});

router.get('/users/:id', { // [!code focus:6]
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

A path can have several placeholders. Keep the keys aligned with `params({ ... })`. Append this route to the route file (add the `params` import first):

```typescript
router.get('/users/:userId/posts/:postId', {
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

```bash
curl http://localhost:3000/users/1/posts/9
curl -i http://localhost:3000/users/ab/posts/9
```

The first request has both fields as numbers. The second is **422**.

An extra `/` at the end usually still matches (`/users/2/posts/5678/` is the same as without the trailing slash). Parameter values are URL-decoded. If decoding fails, the original string is kept. Static segments match the path **as written** in the URL: encoding `admin` as `/%61dmin` does not match `/admin`.

### Optional segment `:name?`

When “with an id, look up one; without it, list all”, add `?` after the parameter:

```typescript
router.get('/users/:id?', {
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

Replace `listUsers` / `findUser` with your own query functions. `/users` has no `id`. `/users/42` has an id. `/users/42/extra` is **404** (optional only means “this segment may be missing”; it does not swallow later path). The matching field in the schema must be `.optional()`, otherwise a valid request without that segment becomes 422 during validation.

### Multi-segment wildcards `:name+` / `:name*`

To catch “the rest of the path” (object-storage keys, nested document paths), use these forms. **Prefer the named form**, so you can hand them to params():

| Pattern | Matches | Parameter that is captured |
| --- | --- | --- |
| `/files/:path+` | At least one segment, such as `/files/a/b` | `{ path: 'a/b' }` |
| `/files/:path*` | Zero or more segments, such as `/files`, `/files/a/b` | Missing key, or `{ path: 'a/b' }` |

```typescript
router.get('/files/:path+', {
  mount: [params({ path: rule.string() })],
  action: async (ctx) => {
    ctx.send({ path: ctx.params.path });
  },
});
```

```bash
curl http://localhost:3000/files/a/b
curl -i http://localhost:3000/files
```

The first `path` is `a/b`. `/files` against `:path+` is **404**. If “the directory itself should also match”, switch to `:path*`, and mark the field `optional()` in the schema.

Writing only `*` / `**` can also match several segments, but the parameter name will not line up with `params({ path: ... })`. Business routes should use `:name+` / `:name*`. Fuller syntax: [rou3 docs](https://www.npmjs.com/package/rou3).

### Add a regex to one segment

When you only want a segment to be digits, or to carry a certain extension, write the constraint in parentheses. In a JavaScript string, backslashes must be written twice:

```typescript
router.get('/users/:id(\\d+)', {
  mount: [params({ id: rule.int().min(1) })],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

```bash
curl http://localhost:3000/users/12
curl -i http://localhost:3000/users/ab
```

`/users/12` can enter this route. `/users/ab` is **404** (it never matched, so there is no params 422). The regex only decides “can this route match”. Business ranges such as `min(1)` and UUID still go to params().

One segment can also split into several names, for example file name and extension. **The last parameter consumes the rest** (including the `.` in the middle):

```typescript
router.get('/:file.:ext', {
  action: async (ctx) => {
    ctx.send(ctx.request.params);
  },
});
```

Hitting `/foo.json.html`, you see `{ "file": "foo", "ext": "json.html" }`. `/foo` and `/foo.` do not match. When OpenAPI is generated, `:id`, `:path+`, `:id(\\d+)` become path parameters such as `{id}` / `{path}`. See [Generate OpenAPI](/en/openapi/).

### Several paths share one handler

A path can be a **string array**: when old and new URLs coexist, or aliases coexist, the same mount / action hangs on several paths.

```typescript
router.get(['/users', '/user'], {
  action: async (ctx) => {
    ctx.send(users);
  },
});
```

An empty array `[]` registers no routes. When `disabled: true`, none of the group is mounted.

### How to debug a 404

Illegal templates such as `/:` or parentheses that do not close in the same segment throw when routes load at startup. When a request is 404, check in this order:

1. Did you join `prefix` to get the full path.
2. Did a more specific static path steal the match.
3. Did you write a nameless `*`, so params() keys do not line up.
4. Was the file scanned by `routers('./src/routers')`.

When you scan a directory, keep Router files there if you can. Extra files in the directory make it harder to see why a route was not mounted.

List filters and pagination usually live in the parameters after `?` in the URL. See [Query string](/en/web/query).
