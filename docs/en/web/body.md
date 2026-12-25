---
outline: deep
---

# Request body

The content submitted with POST / PUT / PATCH, commonly JSON or a form, is the request body (also called body). HTTP [QUERY](/en/web/router#http-methods) with a request body uses the same path.

On the route mount, attach `body()` and describe fields with [validators](/en/validators/). After the check passes, the type of `ctx.body` narrows. A wrong field shape returns **422**. A package that is too large returns **413** (change the limit in `body.payload` / `body.formData` on the [Web app entry](/en/web/#body); the default JSON limit is `'2mb'`). When upload parsing fails, the status is commonly **400** or **413**, separate from field-validation 422. A QUERY request missing `Content-Type` is also **400**.

If the server is not up yet, see [Web app entry](/en/web/) and [HTTP routes](/en/web/router). Import `body()` from `@aomex/web` and `rule` from `@aomex/common`. File uploads: [File upload](/en/web/attach). This page starts with JSON. You do not need a `body-parser`-style package to parse JSON. Do not read the raw request stream and `JSON.parse` yourself—it easily conflicts with content that is already parsed, and size limits will not stay consistent.

Common Content-Types: `application/json`, `application/x-www-form-urlencoded`, `text/*`. When a field uses `rule.file()`, the request is parsed as `multipart/form-data`.

## Create a user with JSON

Create `src/routers/user.router.ts`:

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/users', { // [!code focus:12]
  mount: [
    body({
      username: rule.string().length({ min: 2, max: 32 }),
      age: rule.int().min(0).max(150).optional(),
    }),
  ],
  action: async (ctx) => {
    const { username, age } = ctx.body;
    ctx.send(201, { username, age });
  },
});
```

`username` is required, length 2 to 32. `age` may be omitted. If it is present, it must be an integer from 0 to 150. After the check passes, `ctx.body.username` is string, and `age` is `number | undefined`.

After start:

```bash
curl -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"username":"ada","age":20}'

curl -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"username":"a"}'
```

The first has HTTP status **201**, and the body looks like `{ "username": "ada", "age": 20 }`. The second has a `username` that is too short, so **422**.

Without body(), do not treat `ctx.body` as already-checked input. If the client forgets `Content-Type: application/json`, the framework may not parse JSON fields. Required fields then 422, or the body looks like an empty object.

When the whole JSON package exceeds app-level `payload.maxSize`, you get **413** before field validation. Field rules check “is the shape right”. They cannot stop “the package is too large to finish parsing”.

## Lower the site-wide JSON limit to 1mb

For public APIs and webhooks, if you worry that oversized JSON will fill memory, tighten the site-wide limit in `src/web.ts`:

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
  body: { // [!code focus:3]
    payload: { maxSize: '1mb' },
  },
  mount: [routers('./src/routers')],
});
```

JSON over 1mb is **413**. Defaults for each nested property, and formData limits: [Web app entry · body](/en/web/#body). You can prepare a `too-big.json` over 1mb, then:

```bash
curl -i -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d @./too-big.json
```

You should see **413**. Short, valid JSON still follows the field rules from the previous section.

## Submit an array at the root

Some clients build the JSON root as an array (a batch of ids, an event list), not `{ items: [...] }`. Pass `rule.array(...)` into `body()`. After the check passes, `ctx.body` is the array.

Append this route to `src/routers/user.router.ts`:

```typescript
router.post('/batch-delete', {
  mount: [body(rule.array(rule.int()))], // [!code highlight]
  action: async (ctx) => {
    ctx.send({ deleted: ctx.body.length });
  },
});
```

```bash
curl -X POST http://localhost:3000/batch-delete \
  -H 'Content-Type: application/json' \
  -d '[1,2,3]'

curl -i -X POST http://localhost:3000/batch-delete \
  -H 'Content-Type: application/json' \
  -d '{"ids":[1,2,3]}'
```

The first should show `{ "deleted": 3 }`. The second has an object at the root, not an array, so **422**.

## The same URL accepts only one shape

The same URL may receive JSON that branches on `type`, but one request can only be one of those shapes. `rule.oneOf([...])` requires **exactly one** to pass. If two pass, or none pass, you get **422**. oneOf details: [rule.oneOf](/en/validators/rules/one-of).

Create `src/routers/event.router.ts`:

```typescript
// src/routers/event.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/events', {
  mount: [ // [!code focus:8]
    body(
      rule.oneOf([
        rule.object({ type: rule.literal('a'), a: rule.int() }),
        rule.object({ type: rule.literal('b'), b: rule.string() }),
      ]),
    ),
  ],
  action: async (ctx) => {
    ctx.send({ ok: true, body: ctx.body });
  },
});
```

```bash
curl -X POST http://localhost:3000/events \
  -H 'Content-Type: application/json' \
  -d '{"type":"a","a":1}'

curl -i -X POST http://localhost:3000/events \
  -H 'Content-Type: application/json' \
  -d '{"type":"a","b":"x"}'
```

The first should be 200. The second matches neither shape, so **422**.

## Full fields on create, optional fields on PATCH

Create often requires every field. Partial update often sends only the keys to change. Collect the fields into `src/schemas/post.schema.ts`. POST uses the full schema. PATCH uses `.partial()`: each field becomes optional, and the rules stay shared.

```typescript
// src/schemas/post.schema.ts
import { schema, rule } from '@aomex/common';

export const createPostSchema = schema({
  title: rule.string(),
  content: rule.string(),
});
```

```typescript
// src/routers/post.router.ts
import { body, Router } from '@aomex/web';
import { createPostSchema } from '@/schemas/post.schema';

export const router = new Router();

router.post('/posts', { // [!code focus:13]
  mount: [body(createPostSchema)],
  action: async (ctx) => {
    ctx.send(201, ctx.body);
  },
});

router.patch('/posts/:id', {
  mount: [body(createPostSchema.partial())],
  action: async (ctx) => {
    ctx.send({ id: ctx.request.params['id'], patch: ctx.body });
  },
});
```

When you actually write to the database, the id in the path should also mount [params()](/en/web/params). The snippet above reads the string from `ctx.request.params` just to get running.

```bash
curl -X POST http://localhost:3000/posts \
  -H 'Content-Type: application/json' \
  -d '{"title":"hello","content":"world"}'

curl -X PATCH http://localhost:3000/posts/1 \
  -H 'Content-Type: application/json' \
  -d '{"title":"new"}'

curl -i -X POST http://localhost:3000/posts \
  -H 'Content-Type: application/json' \
  -d '{"title":"hello"}'
```

The first two should be 201 and 200. The third is missing `content`, so POST should be **422**.

::: warning
After `partial()`, an empty object `{}` also passes validation. If the business requires “change at least one field”, check again in the action. If the client forgets Content-Type, an empty body may be treated as `{}`. If every field is optional, it can look like “nothing changed” and still return success.
:::

## The request includes a file

For avatars and attachments, mark the field as `rule.file()` in body(). After the check passes, read the temporary file info from `ctx.body`. Full steps, size, and type limits: [File upload](/en/web/attach).

Create `src/routers/avatar.router.ts`:

```typescript
// src/routers/avatar.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/avatar', {
  mount: [ // [!code focus:6]
    body({
      name: rule.string(),
      avatar: rule.file().maxSize('2mb').mimeTypes('image/*'),
    }),
  ],
  action: async (ctx) => {
    const { name, avatar } = ctx.body;
    ctx.send({ name, size: avatar.size });
  },
});
```

```bash
curl -i -X POST http://localhost:3000/avatar \
  -F 'name=Ada' \
  -F 'avatar=@./logo.png'

curl -i -X POST http://localhost:3000/avatar \
  -F 'name=Ada'
```

The first should be 200, with `name` and `size` in the JSON. The second omits `avatar`, so **422**.

| How you write it | Result |
| --- | --- |
| `{ avatar: rule.file() }` | One file. The field name equals the form name |
| `{ photos: rule.array(rule.file()).length({ max: 5 }) }` | Several files under the same field name, at most 5 |
| Nesting `rule.file()` inside an object | Usually does not match multipart’s flat field names. Do not write it this way |

Field-level `maxSize` and app-level `formData.maxFileSize` take the **stricter** of the two. When you see 413, check both layers.

If you move a long filter into POST + body(), write the docs and cache policy clearly. Do not keep promising it as GET.

The language of validation failure messages follows [WebApp.language](/en/web/#language). If the success response shape should appear in OpenAPI, mount [response()](/en/web/response) as well.
