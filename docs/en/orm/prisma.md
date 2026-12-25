---
outline: deep
---

# Prisma

Prisma is a TypeScript ORM: you declare models and relations in `prisma/schema.prisma`, run `prisma generate`, and get a typed Client for queries, writes, and migrations. This page follows Prisma 7 (`@aomex/prisma` requires `prisma` / `@prisma/client` `>=7.5.0 <8`). Schema, migrations, and Client usage: [Prisma ORM 7 docs](https://www.prisma.io/docs/orm/v7).

Block bad data at the HTTP boundary without maintaining a hand-written schema duplicate of the DB. `@aomex/prisma` exports `prismaInput` / `prismaOutput` / `prismaEnum` directly from `prisma generate`. With no overrides, routes may import the generated file; to tighten Json or hide passwords, `omit` / `extend` on the business side, then pass those shapes to body() / response().

Json columns stay loose in the generated defaults; for Client types and request validation to match, follow the **full Json alignment** below.

```bash
pnpm add @aomex/prisma
# Named Json types on Prisma Client (dev dependency):
pnpm add -D prisma-json-types-generator
```

1. Add generator aomex in `prisma/schema.prisma` (and optional generator json)
2. Run prisma generate
3. When you have Json / sensitive fields, derive schemas on the business side + declare PrismaJson
4. On the route: body(prismaInput.user), response({ content: prismaOutput.user })

## Full Json alignment

**1. `prisma/schema.prisma`**

```prisma
generator client {
  provider = "prisma-client-js"
}

generator aomex {
  provider = "aomex-prisma"
  // Generated output; set explicitly if your scaffold path differs—update business imports to match
  output   = "../src/generated/aomex/prisma"
}

generator json {
  provider  = "prisma-json-types-generator"
  namespace = "PrismaJson"
}

model user {
  id         Int      @id @default(autoincrement())
  name       String
  /// [UserProfile] // [!code highlight]
  profile    Json?
  created_at DateTime @default(now())
  updated_at DateTime @default(now()) @updatedAt
}
```

`/// [UserProfile]` tells the json generator—Client `profile` maps to `PrismaJson.UserProfile` below.

**2. Generate**

```bash
npx prisma generate
```

Do not hand-edit `src/generated/aomex/prisma*`. The file header comment also shows how to import.

In generated schemas, **nullability follows the field’s `?` only**: a nullable column still gets `.nullable()` on input / output even when it has `@default`. `@default` only makes insert omit-able (`.optional()`); it does not make the column required. A required column with a default is omit-able on input and cannot be `null`.

**3. `src/schemas/prisma.schema.ts`**

Each model on `prismaInput` / `prismaOutput` is a getter: the first read of `prismaInput.user` builds that table’s validators; later reads return the same instance. Do not spread `{ ...prismaInput }`—spreading reads every model immediately and defeats lazy loading.

With no Json and no sensitive fields, skip this file and import on the route:

```typescript
import { prismaInput, prismaOutput } from '@/generated/aomex/prisma';
```

To align Json shapes, derive per model from the generated exports and re-export for routes. Other models stay accessed by name on the generated object—do not spread the whole table:

```typescript
import { rule, type Validator } from '@aomex/common';
import {
  prismaInput as generatedInput,
  prismaOutput as generatedOutput,
  prismaEnum,
} from '@/generated/aomex/prisma';

const userProfile = rule.object({
  theme: rule.enum(['dark', 'light']).optional(),
  bio: rule.string().optional(),
});

declare global {
  namespace PrismaJson {
    type UserProfile = Validator.Infer<typeof userProfile>; // [!code highlight]
  }
}

export const userInput = generatedInput.user.extend({
  profile: userProfile.optional().nullable(),
});

export const userOutput = generatedOutput.user.extend({
  profile: userProfile.nullable(),
});

export { generatedInput as prismaInput, generatedOutput as prismaOutput, prismaEnum };
```

**4. Route**

```typescript
import { nullToDbNull } from '@aomex/prisma';
import { body, response, Router } from '@aomex/web';
import { userInput, userOutput } from '@/schemas/prisma.schema';

export const router = new Router({ prefix: '/users' });

router.post('/', {
  mount: [
    body(userInput), // [!code highlight]
    response({
      statusCode: 201,
      content: userOutput,
    }),
  ],
  action: async (ctx) => {
    const data = nullToDbNull(ctx.body, ['profile']); // [!code highlight]
    const user = await createUser(data);
    ctx.send(201, user);
  },
});
```

Nullable Json (e.g. `profile Json?`) on write: JS `null` from HTTP/validation means “clear the field”, but Prisma expects `Prisma.DbNull`—passing `ctx.body` straight into `create` often mismatches. Call `nullToDbNull` on those fields before the DB:

```typescript
import { nullToDbNull } from '@aomex/prisma';

const data = nullToDbNull(ctx.body, ['profile']);
await prisma.user.create({ data });
```

Only listed fields change: `null` becomes `DbNull`; other keys stay as-is. Non-Json nullable scalars (e.g. `String?`) do not belong in that list.

## Keep using the root client inside a transaction: `withPrismaTransactionContext`

Prisma interactive transactions hand you a `tx`. If a Service still `import { prisma }` and writes through it, those queries hit a connection **outside** the transaction—part committed, part rolled back. The usual fix is to thread `tx` through every layer.

Wrap the client once at the composition root with `withPrismaTransactionContext`. While `$transaction` is active, model access / `$queryRaw` through that proxy automatically use the **current transaction client**—no need to pass `tx` down.

```typescript
// src/services/prisma.service.ts
import { withPrismaTransactionContext } from '@aomex/prisma';
import { PrismaClient } from '@/generated/prisma/client';

const raw = new PrismaClient({/* adapter… */});
export const prisma = withPrismaTransactionContext(raw); // [!code highlight]
```

Open transactions as usual. Before, you threaded `tx` into every Service; after wrapping, keep using module-level `prisma` in the callback (nested imports of the same export join the same transaction):

```typescript
import { prisma } from '@/services/prisma.service';
import { chargeWallet } from '@/services/wallet.service';

await prisma.$transaction(async (tx) => {
  await tx.order.create({ data: order }); // [!code --]
  await chargeWallet(tx, userId); // [!code --]
  await prisma.order.create({ data: order }); // [!code ++]
  await chargeWallet(userId); // [!code ++]
});
```

⚠️ Do not defer DB writes with `setTimeout` inside a transaction callback: the work was registered in the async context, so when it runs after the callback returns it is still bound to **that** transaction—commit timing and error boundaries get hard to reason about. `await` the writes inside the callback:

```typescript
await prisma.$transaction(async () => {
  await prisma.order.create({ data: order });
  // [!code --]
  setTimeout(() => {
    void prisma.auditLog.create({ data: { orderId: order.id } }); // [!code --]
  }, 0); // [!code --]
  await prisma.auditLog.create({ data: { orderId: order.id } }); // [!code ++]
});
```

⚠️ Inside an open transaction you cannot pass the **array form**; nest with a callback:

```typescript
await prisma.$transaction(async () => {
  // [!code --]
  await prisma.$transaction([
    prisma.order.update({ ... }), // [!code --]
    prisma.wallet.update({ ... }), // [!code --]
  ]); // [!code --]
  // [!code ++]
  await prisma.$transaction(async () => {
    await prisma.order.update({ ... }); // [!code ++]
    await prisma.wallet.update({ ... }); // [!code ++]
  }); // [!code ++]
});
```

## Unique conflicts: `prismaUniqueConstraint`

When create / update hits a unique constraint, Prisma throws `P2002`. The message often includes field names, table names, or even sensitive fragments—unsafe to surface as-is.

Mount `prismaUniqueConstraint()`: a bubbling `P2002` becomes `PrismaUniqueConstraintError`—HTTP **409**, `expose: true`, a fixed message (default “The record already exists”, or the string you pass). The original Prisma error stays in `cause`. Other errors rethrow unchanged.

```typescript
import { prismaUniqueConstraint } from '@aomex/prisma';
import { body, response, Router } from '@aomex/web';
import { userInput, userOutput } from '@/schemas/prisma.schema';

export const router = new Router({
  prefix: '/users',
  mount: [prismaUniqueConstraint()], // [!code highlight]
});

router.post('/', {
  mount: [
    body(userInput),
    response({
      statusCode: 201,
      content: userOutput,
    }),
    response({ statusCode: 409 }), // [!code highlight]
  ],
  action: async (ctx) => {
    const user = await prisma.user.create({ data: ctx.body });
    ctx.send(201, user);
  },
});
```

Pass a string to customize the public message; an empty string is used as-is (no fallback to the default):

```typescript
mount: [prismaUniqueConstraint('Email already taken')],
```

Only **bubbling** `P2002` is rewritten. If action / Service `try/catch` swallows it, this middleware never sees it.

To detect a unique conflict yourself, use `isDuplicateKey` (matches `name` + `code === 'P2002'`, not `instanceof`, so multiple `@prisma/client` copies still work). After the middleware rewrites the error, use `instanceof PrismaUniqueConstraintError`—`isDuplicateKey` will **not** match it:

```typescript
import { isDuplicateKey, PrismaUniqueConstraintError } from '@aomex/prisma';

try {
  await prisma.user.create({ data });
} catch (error) {
  if (isDuplicateKey(error)) {
    // custom message / business result; catching hides it from the middleware
    throw new PrismaUniqueConstraintError('Email already taken', error);
  }
  throw error;
}
```

To show 409 in OpenAPI, declare `response({ statusCode: 409 })` as above (it can borrow the global [formatError](/en/web/errors) shape).

## Route types and omit / extend

- After body(userInput), profile should be `{ theme?, bio? } | null | undefined`, not bare JsonValue.
- `PrismaJson.UserProfile` and `userProfile` rules must be the **same** `rule.object`—declare with `Validator.Infer<typeof userProfile>`, not duplicate interfaces.
- Chain helpers like `generatedInput.user.pick('name', 'profile')` and `partial()` narrow field subsets for PATCH-style updates.

Hide fields and validate password length by deriving from the generated model. Again, do not spread the whole table:

```typescript
export const userInput = generatedInput.user // [!code focus:6]
  .omit('id', 'created_at', 'updated_at')
  .extend({
    password: rule.string().length({ min: 8 }),
    profile: userProfile.optional().nullable(),
  });

export const userOutput = generatedOutput.user.omit('password').extend({
  profile: userProfile.nullable(),
});
```

## After schema changes and exports

| Step                         | When you usually touch it                |
| ---------------------------- | ---------------------------------------- |
| `generator aomex` output     | Generated path differs from the scaffold |
| `/// [TypeName]`             | New Json field needs a named Client type |
| `userProfile` + `PrismaJson` | One pair per Json shape                  |
| Business `omit` / `extend`   | Generated too wide / hide `password`     |
| `prisma generate`            | After every `schema.prisma` change       |

| Export                         | Typical route use                                                 |
| ------------------------------ | ----------------------------------------------------------------- |
| `prismaInput`                  | Access by model getter, e.g. `prismaInput.user`; do not spread    |
| `prismaOutput`                 | `response({ content })`; also access by model                     |
| `prismaEnum`                   | `rule.enum` aligned with table enums                              |
| `nullToDbNull`                 | Before writing nullable Json: JS `null` → `DbNull`                |
| `withPrismaTransactionContext` | Wrap `PrismaClient` so in-transaction access joins the current tx |
| `prismaUniqueConstraint`       | Mount on router / app; rewrite bubbling `P2002` to a fixed 409    |
| `isDuplicateKey`               | Detect raw Prisma unique conflicts (not post-middleware errors)   |
| `PrismaUniqueConstraintError`  | The 409 thrown by the middleware; use `instanceof` after rewrite  |

Table enums export in `prismaEnum` after `prisma generate`. Use like hand-written `rule.enum(['a','b'])`—**prefer the generated constant**:

```typescript
// enum Language { Typescript Javascript … } in schema.prisma
import { body, Router } from '@aomex/web';
import { prismaInput, prismaEnum } from '@/generated/aomex/prisma';
import { rule } from '@aomex/common';

export const router = new Router({ prefix: '/users' });

router.patch('/:id/lang', {
  mount: [
    body({
      lang: rule.enum(prismaEnum.Language),
    }),
    // Or whole generated row: body(prismaInput.user.pick('lang')),
  ],
  action: async (ctx) => {
    await updateUserLang(ctx.params.id, ctx.body.lang);
    ctx.send({ ok: true });
  },
});
```

Prisma schemas used on routes feed into [OpenAPI](/en/openapi/); after table or Json changes: prisma generate → check derivations → [Generate OpenAPI](/en/openapi/). Skipping generate leaves stale types; derivations may miss new fields.

Generators and `nullToDbNull` / transaction wrapping do not need `WebApp.mount`. To turn unique conflicts into 409, mount `prismaUniqueConstraint()` on the router or app as above.

## Related

- [Prisma ORM 7 docs](https://www.prisma.io/docs/orm/v7)
- [Validators overview](/en/validators/)
- [Drizzle](/en/orm/drizzle)
- [Mongoose](/en/orm/mongoose)
- [Error handling](/en/web/errors)
- [Generate OpenAPI](/en/openapi/)
