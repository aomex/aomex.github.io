---
outline: deep
---

# Query string

The part after `?` in the URL, for example `page` and `keyword` in `/users?page=1&keyword=ada`, is the query string. List filters, pagination, and sorting usually live here.

On the route mount, attach `query()` and use [validators](/en/validators/) to spell out each parameter’s type and range. After the check passes, business code uses `ctx.query`. If it fails, the framework returns **422** automatically and the action does not run.

The `query()` on this page is the **query-string middleware**, not an HTTP verb. When complex conditions belong in the body and must stay read-only and retryable, use [`router.query` on the route](/en/web/router#http-methods) (HTTP QUERY). If the server is not up yet, see [Web app entry](/en/web/) and [HTTP routes](/en/web/router). Import `query()` from `@aomex/web` and `rule` from `@aomex/common`. You do not install another package. Full notes on `min`, `default`, and `optional` are on [Validator chain methods](/en/validators/chain).

## Mount pagination on /users

Paste the whole block into `src/routers/user.router.ts`. Create the file if it does not exist:

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router();

router.get('/users', { // [!code focus:13]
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

`page` and `size` must be integers. `page` is at least 1. If the client omits them, they fall back to `1` and `10`. `keyword` may be omitted; when it is, it is `undefined`. After query() is mounted, use `ctx.query` in the action. Do not treat `ctx.request.query` as already-validated data.

Start the server (scaffold projects use `pnpm start`), then:

```bash
curl 'http://localhost:3000/users?page=2&size=20&keyword=ada'
curl 'http://localhost:3000/users'
curl 'http://localhost:3000/users?page=0'
```

The first should show `"page": 2`, `"size": 20` (numbers, not strings). The second omits parameters, so `page` is `1` and `size` is `10`. The third, `page=0`, fails `min(1)`. HTTP status is **422**, and the action does not run.

After query() is mounted, `ctx.query` only contains the keys you declared. After `default()`, missing parameters are required numbers or strings in the type. Fields with `optional()` include `undefined` in the type. Without query(), you only have the wider `ctx.request.query`. Do not treat that as trusted input.

::: warning
Do not hand-write `Number(ctx.request.query.page)` in the action. That gives you neither 422 nor narrowed types, and OpenAPI will not list these parameters.
:::

Query strings almost always arrive as text. `rule.int()` by default turns `'2'` into the number `2`. If you turn on `strict()` for query, `'2'` often fails validation. In general, do **not** turn on strict for query strings. See [Common chain methods](/en/validators/chain).

## Several lists share one pagination rule

When several list APIs all need `page` / `size` / `q`, collect the fields into `src/schemas/*.schema.ts`, and write `query(listQuerySchema)` on the route. Changing the pagination cap or default then happens in one place, and OpenAPI follows the same description. What a schema is: [schema](/en/validators/schema).

Create `src/schemas/list-query.schema.ts`:

```typescript
// src/schemas/list-query.schema.ts
import { schema, rule } from '@aomex/common';

export const listQuerySchema = schema({
  page: rule.int().min(1).default(1), // [!code highlight]
  size: rule.int().max(100).default(20),
  q: rule.string().trim().optional(),
});
```

Then reference it on the route:

```typescript
// src/routers/user.router.ts
import { query, Router } from '@aomex/web';
import { listQuerySchema } from '@/schemas/list-query.schema';

export const router = new Router();

router.get('/users', { // [!code focus:7]
  mount: [query(listQuerySchema)],
  action: async (ctx) => {
    const { page, size, q } = ctx.query;
    ctx.send({ page, size, q, items: [] });
  },
});
```

After start:

```bash
curl 'http://localhost:3000/users?page=3&q=ada'
curl 'http://localhost:3000/users?page=0'
```

The first should show `page` as `3`, and `q` as `ada` with leading and trailing spaces trimmed. The second, `page=0`, fails `min(1)` in the schema and should be **422**.

When a sort field only allows a few fixed values, use an enum and give it a default:

```typescript
query({
  sort: rule.enum(['name', 'createdAt'] as const).default('createdAt'),
}),
```

Hitting `/users?sort=email` returns 422. If you omit `sort`, `ctx.query.sort` is `'createdAt'`.

To add a description for a parameter in OpenAPI, write it on the rule:

```typescript
query({
  page: rule.int().min(1).default(1).docs({ description: 'Page number, starting from 1' }),
}),
```

## How query, path parameters, and body split the work

Do not mix the three input sources: **query** is for filters and pagination (fits read-only GET), **params** identifies the one resource in the path, **body** carries what you submit to create or update. Put them in the wrong place, and cache, logs, and OpenAPI will not match the real meaning.

| Source | Typical use | Page |
| --- | --- | --- |
| query | Filter, paginate, sort | This page |
| params | Resource ID in the path, such as `/users/:id` | [Path parameters](/en/web/params) |
| body | JSON or form submitted with POST / PUT / PATCH | [Request body](/en/web/body) |

If you stuff a long JSON filter into query, the URL gets very long and caching is harder. Those cases can switch to POST + `body()`, but then you should not promise that clients can cache it as GET. Creating a resource by passing a large JSON blob in query also does not match common conventions.

Frontends on list pages often send extra tracking parameters. Do not require a pile of mandatory query fields without a reason, or integrators will easily get 422. `default()` makes the type have a default, but the raw URL in the access log may not include `?page=1`.

The language of validation failure messages follows [WebApp.language](/en/web/#language). To collect errors into unified JSON, see [Error format](/en/web/errors). How to validate the id in the path: [Path parameters](/en/web/params).
