---
outline: deep
---

# schema

The same group of fields (user, order, pagination) often shows up in register, login, PATCH, and tests. `schema` collects those fields into one reusable unit. The convention is `src/schemas/xxx.schema.ts`. Routes write `body(schema)` / `query(schema)`, tests write `validate(input, schema)`, and you keep the rules and the `Validator.Infer` type in one place.

How to write a single `rule.xxx()` is on [Validators](./). Field-level `optional` / `default` still live on [Common chains](./chain). This page covers methods that belong to schema itself.

## Collect a user schema first

Create `src/schemas/user.schema.ts`:

```typescript
// src/schemas/user.schema.ts
import { schema, rule, type Validator } from '@aomex/common';

export const userSchema = schema({ // [!code focus:6]
  id: rule.int(),
  name: rule.string().trim().length({ min: 1 }),
  email: rule.email(),
  password: rule.string().length({ min: 8 }),
});

export type User = Validator.Infer<typeof userSchema>;
```

The argument of `schema({ ... })` is a field table. A nested bare object is collected too, as if you wrapped the inner table with `rule.object(...)`:

```typescript
import { schema, rule } from '@aomex/common';

export const userWithProfileSchema = schema({
  name: rule.string(),
  profile: { // [!code highlight]
    bio: rule.string().optional(),
  },
});
```

`Validator.Infer<typeof userSchema>` is the object type after a successful check. After a route mounts the same schema, `ctx.body` should match that type.

Confirm it with a script. Create `src/scripts/check-user-schema.ts` (full details are on [Manual validation](./validate)):

```typescript
import { validate } from '@aomex/common';
import { userSchema } from '@/schemas/user.schema';

const user = await validate(
  {
    id: 1,
    name: ' Ada ',
    email: 'ada@example.com',
    password: 'correct-horse',
  },
  userSchema,
);

console.log(user);
```

Run this in the project root:

```bash
node --import tsx/esm src/scripts/check-user-schema.ts
```

On success `name` is `'Ada'` with the spaces trimmed.

## Mount it on register

Clients should not send the primary key `id` on register. Derive a shape with `omit('id')` first, then mount it on `body()`. Open or create `src/routers/users.router.ts`:

```typescript
// src/routers/users.router.ts
import { body, Router } from '@aomex/web';
import { userSchema } from '@/schemas/user.schema';

export const router = new Router();

router.post('/register', {
  mount: [body(userSchema.omit('id'))], // [!code highlight]
  action: async (ctx) => {
    ctx.send(201, {
      name: ctx.body.name,
      email: ctx.body.email,
    });
  },
});
```

After the service is running:

```bash
curl -i -X POST http://localhost:3000/register \
  -H 'Content-Type: application/json' \
  -d '{"name":"Ada","email":"ada@example.com","password":"correct-horse"}'
```

On success the status is **201**. A missing `email` or a password that is too short returns **422**.

If register mounts `body(userSchema)` directly, the client also has to send `id`, or you drop it in business code, and the contract drifts from the implementation. Derive a separate shape for create.

On Web routes, mount `body` / `query` middleware when you can. Error message language follows the app `language`; see [Web](/en/web/#language) · [Console](/en/console/#language).

## Methods on schema

`pick` / `omit` / `extend` / `partial` / `required` all produce a **new** schema. The original stays the same. OpenAPI component names do not carry over to derived results automatically. To enter the component library, each shape calls `asName(...)` itself.

| Method | When to use |
| --- | --- |
| `schema({ ... })` | Collect fields into a unit the first time |
| `asName('User')` | OpenAPI `components.schemas` needs a `$ref` |
| `pick('email', 'password')` | Login only needs two fields |
| `omit('password')` | Public profile, or register must not send `id` |
| `extend({ nickname: rule.string() })` / `extend(otherSchema)` | Add fields on an existing shape |
| `extend('name', (v) => { return v.trim(); })` | Change an existing field’s chain (trim, optional, or swap the validator) |
| `partial()` / `partial('name')` | PATCH, drafts |
| `required()` / `required('name')` | Turn a draft back into a real submit |

You can pass keys one by one, or as an array: `pick('id', 'name')` and `pick(['id', 'name'])` are equivalent. `omit` / `partial` / `required` accept both forms too.

### asName(name)

Give this schema an OpenAPI component name. If you skip it, generated docs often inline the shape. The name does not carry over to later `pick` / `omit` / `extend` / `partial` / `required` results.

Change `src/schemas/user.schema.ts` to:

```typescript
// src/schemas/user.schema.ts
import { schema, rule, type Validator } from '@aomex/common';

export const userSchema = schema({
  id: rule.int(),
  name: rule.string().trim().length({ min: 1 }),
  email: rule.email(),
  password: rule.string().length({ min: 8 }),
}); // [!code --]
}).asName('User'); // [!code ++]

export const publicUserSchema = userSchema.omit('password').asName('PublicUser'); // [!code ++]

export type User = Validator.Infer<typeof userSchema>;
```

After you generate OpenAPI (see [Generate OpenAPI](/en/openapi/)), the document should include components named `User` and `PublicUser`. If you name only `userSchema` and leave the derived result unnamed, `PublicUser` will not appear on its own.

### pick / omit

`pick` keeps only the named fields. `omit` removes the named fields.

```typescript
import { userSchema } from '@/schemas/user.schema';

userSchema.pick('email', 'password');
userSchema.omit('password');
```

A login route can mount it like this:

```typescript
import { body, Router } from '@aomex/web';
import { userSchema } from '@/schemas/user.schema';

export const router = new Router();

router.post('/login', { // [!code focus:8]
  mount: [body(userSchema.pick('email', 'password'))],
  action: async (ctx) => {
    ctx.send({
      email: ctx.body.email,
    });
  },
});
```

At this point `ctx.body` only has `email` and `password`.

### extend

Add or override fields on an existing schema. When names collide, the value you pass in this call wins. You can pass a field table, another schema, or “field name + callback” to rewrite an existing field.

Add a field first. Create `src/schemas/account.schema.ts`:

```typescript
// src/schemas/account.schema.ts
import { schema, rule } from '@aomex/common';

export const accountSchema = schema({
  email: rule.email(),
  password: rule.string().length({ min: 8, max: 128 }),
}).asName('Account');

export const registerSchema = accountSchema.extend({
  nickname: rule.string().trim().length({ min: 1, max: 32 }), // [!code highlight]
});
```

Pass another schema:

```typescript
import { schema, rule } from '@aomex/common';
import { accountSchema } from '@/schemas/account.schema';

const profileSchema = schema({ // [!code focus:5]
  nickname: rule.string().trim().length({ min: 1, max: 32 }),
});

export const registerSchema = accountSchema.extend(profileSchema);
```

When an existing field only needs `trim`, `optional`, or a full swap to another validator, use the field name plus a callback. The callback still receives the original validator for that field. The return value decides the new type:

```typescript
import { userSchema } from '@/schemas/user.schema';

export const trimmedUserSchema = userSchema.extend('name', (v) => { // [!code highlight]
  return v.trim();
});

export const softNameSchema = userSchema.extend('name', (v) => {
  return v.optional();
});
```

You can only map keys that already exist on the schema. The callback must return a validator. After the change, call `asName(...)` again if this shape should enter the OpenAPI component library.

### partial / required

`partial()` makes fields optional, which fits PATCH: keys that were omitted are `undefined` in the result, and business code can skip them. No arguments means every field. You can also name only some of them.

`required()` is the reverse. If a field already has a `default`, tightening it still uses the default when the value is missing. Fields that include `transform` can still use `partial()` / `required()`.

```typescript
import { userSchema } from '@/schemas/user.schema';

userSchema.pick('name', 'email').partial();
```

PATCH route:

```typescript
import { body, Router } from '@aomex/web';
import { userSchema } from '@/schemas/user.schema';

export const router = new Router();

router.patch('/users', { // [!code focus:9]
  mount: [body(userSchema.pick('name', 'email').partial())],
  action: async (ctx) => {
    ctx.send({
      name: ctx.body.name,
      email: ctx.body.email,
    });
  },
});
```

On `PATCH /users` with body `{ "name": "Bea" }`, `ctx.body.email` is `undefined`.

Turn a draft back into a real submit:

```typescript
import { userSchema } from '@/schemas/user.schema';

const draftSchema = userSchema.partial();
draftSchema.required();
draftSchema.required('name', 'email');
```

If PATCH still uses the fully required `userSchema`, the client has to resend every field even when it only changes one.

## List example: pagination query

When several list endpoints share pagination, collect the query fields into a schema. Create `src/schemas/list-query.schema.ts`:

```typescript
// src/schemas/list-query.schema.ts
import { schema, rule } from '@aomex/common';

export const listQuerySchema = schema({
  page: rule.int().min(1).default(1), // [!code highlight]
  pageSize: rule.int().min(1).max(100).default(20),
  q: rule.string().trim().optional(),
});
```

On the route:

```typescript
import { query, Router } from '@aomex/web';
import { listQuerySchema } from '@/schemas/list-query.schema';

export const router = new Router();

router.get('/users', { // [!code focus:10]
  mount: [query(listQuerySchema)],
  action: async (ctx) => {
    ctx.send({
      page: ctx.query.page,
      pageSize: ctx.query.pageSize,
      q: ctx.query.q,
    });
  },
});
```

`page` / `pageSize` have defaults, so the client can omit them. In logs, “not sent” shows up as the default. Running the same schema in scripts and tests is covered on [Manual validation](./validate). Objects, arrays, tuples, and exclusive unions are on [object](./rules/object) / [array](./rules/array) / [tuple](./rules/tuple) / [oneOf](./rules/one-of).
