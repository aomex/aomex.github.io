---
outline: deep
---

# Path parameters

The `42` in `/users/42` is a path parameter: it sits in the URL path and points at “this one” resource. After you write the route as `/users/:id`, the matched segment first appears as a **string** on `ctx.request.params`.

On the route mount, attach `params()` and use [validators](/en/validators/) for type and range checks. After the check passes, business code uses `ctx.params`. An illegal shape returns **422**. A legal shape with no such person in the database is then **404** from you in the action. How to write path templates (`:id`, optional segments, wildcards): [HTTP routes · Path patterns](/en/web/router#path-patterns-rou3). If the server is not up yet, see [Web app entry](/en/web/) and [HTTP routes](/en/web/router). Import `params()` from `@aomex/web` and `rule` from `@aomex/common`. You do not install another package.

## Turn /users/:id into a number

Create `src/routers/user.router.ts` (if the file already exists, append this route):

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router();

const users = [
  { id: 1, name: 'Ada' },
  { id: 2, name: 'Bob' },
];

function findUser(id: number) {
  return users.find((item) => {
    return item.id === id;
  });
}

router.get('/users/:id', { // [!code focus:15]
  mount: [
    params({
      id: rule.int().min(1),
    }),
  ],
  action: async (ctx) => {
    const { id } = ctx.params;
    const user = findUser(id);
    if (!user) {
      return ctx.throw(404, 'user not found');
    }
    ctx.send(user);
  },
});
```

`:id` can match any text segment, but that does not mean it is a legal id. Range and whether it is an integer go to the validator. A bad shape is **422**. A missing person is **404**. Otherwise monitoring will count “the id was written wrong” as “the resource does not exist”.

If you still need `user` after `if (!user)`, write `return ctx.throw(...)`. If you only throw without return, later code may still treat `user` as possibly empty in the types.

After the server starts:

```bash
curl http://localhost:3000/users/1
curl http://localhost:3000/users/ab
curl http://localhost:3000/users/99
```

The first returns Ada’s JSON. The second, `ab`, is not an integer, so **422**. The third has a legal shape but is not in the list, so **404**. If you wrote the path as `/user/1` (missing the s), the route never matches, which is also 404, but that is “there is no such route”, and params() does not run.

After you mount `params({ id: rule.int().min(1) })`, `ctx.params.id` is a number. The name in the route template and the schema key must match: if the route writes `:userId`, the schema must write `userId`. Without params(), values stay strings, and `"42"` vs `42` are easy to mix up in comparisons.

::: warning
Do not also send the id in query and treat query as the source of truth. When path and query disagree, cache, permissions, and logs will not line up.
:::

## UUID, and several parameters on one path

When public ids are UUIDs, use `rule.uuid()`, so an arbitrary string is not treated as a legal primary key. What a UUID is, and other forms: [rule.uuid()](/en/validators/rules/uuid).

Paste the whole block into `src/routers/user.router.ts` (you can replace the first `/users/:id` on this page):

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { params, Router } from '@aomex/web';

export const router = new Router();

const users = [
  { id: '550e8400-e29b-41d4-a716-446655440000', name: 'Ada' },
];

router.get('/users/:id', { // [!code focus:16]
  mount: [
    params({
      id: rule.uuid(),
    }),
  ],
  action: async (ctx) => {
    const user = users.find((item) => {
      return item.id === ctx.params.id;
    });
    if (!user) {
      return ctx.throw(404, 'user not found');
    }
    ctx.send(user);
  },
});
```

```bash
curl http://localhost:3000/users/550e8400-e29b-41d4-a716-446655440000
curl http://localhost:3000/users/1
```

The first should return Ada’s JSON. The second, `1`, is not a UUID, so **422**.

When one path has several placeholders, declare every key in the **same** `params({ ... })`. Key names must match the route template:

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

Hit `/users/1/posts/9`. Both fields in the response are numbers. `/users/ab/posts/9` is **422**. If you omit one key, that value does not appear on `ctx.params`.

## Several routes share one id rule

When `:id` repeats across routes, pull the params shape into a schema file. Reuse works the same way as body / query. Later, changing int to uuid is one schema change.

```typescript
// src/schemas/user-id-param.schema.ts
import { schema, rule } from '@aomex/common';

export const userIdParamSchema = schema({
  id: rule.uuid(),
});
```

```typescript
// src/routers/user.router.ts
import { params, Router } from '@aomex/web';
import { userIdParamSchema } from '@/schemas/user-id-param.schema';

export const router = new Router();

router.get('/users/:id', { // [!code focus:6]
  mount: [params(userIdParamSchema)],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id });
  },
});
```

Hit a real UUID, for example `/users/550e8400-e29b-41d4-a716-446655440000`. You should get 200. `/users/1` is 422.

After params() is mounted, generating OpenAPI marks these fields as path parameters, and they are required (if a field writes `optional()`, it is treated as optional).

## What to do when an optional segment has no id

When the route is `:id?` or `:path*`, the match **may not include this key**. The matching field in the schema must be `.optional()` (or have a `default`), otherwise a valid request without that segment becomes 422 during validation.

Append this route to the first demo’s `src/routers/user.router.ts` on this page. Keep `users` and `findUser` in the file:

```typescript
router.get('/users/:id?', {
  mount: [params({ id: rule.int().min(1).optional() })], // [!code highlight]
  action: async (ctx) => {
    if (ctx.params.id == null) {
      ctx.send(users);
      return;
    }
    const user = findUser(ctx.params.id);
    if (!user) {
      return ctx.throw(404, 'user not found');
    }
    ctx.send(user);
  },
});
```

`/users` lists everyone. `/users/1` returns one person. `/users/ab` is still 422.

`:path+` means at least one segment; the field is usually required. `:path*` allows zero segments; the field also uses `optional()`. How to write path templates, and who wins against a static path: [HTTP routes · Path patterns](/en/web/router#path-patterns-rou3).

The language of validation failure messages follows [WebApp.language](/en/web/#language). How to declare the success body and 404: [Response constraints](/en/web/response).
