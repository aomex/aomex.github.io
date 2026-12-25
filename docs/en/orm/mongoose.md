---
outline: deep
---

# Mongoose

Mongoose is how you read and write MongoDB from Node.js: you describe a document’s fields in a Schema, compile it into a Model, then create, read, update, and delete. This package requires mongoose `^9`. Schema, Model, and queries: [Mongoose docs](https://mongoosejs.com/docs/).

Mongo projects often duplicate validation: HTTP rules vs hand-written Mongoose schemas. `defineMongooseModel` builds Mongoose Schema from the same `rule` chains as routes, with ObjectId / Decimal128 helpers—this page ties model, HTTP, and types together.

Indexes, middleware, DB-only fields still belong in the model or route `response`; the bridge does not replace all of Mongoose.

## defineMongooseModel

```bash
pnpm add @aomex/mongoose mongoose
```

```typescript
import { rule } from '@aomex/common';
import { defineMongooseModel } from '@aomex/mongoose';

export const User = defineMongooseModel('users', {
  schemas: { // [!code focus:8]
    name: rule.string(),
    email: rule.email(),
    profile: {
      bio: rule.string().optional(),
    },
  },
  timestamps: true,
  versionKey: false,
  indexes: [{ fields: { email: 1 }, unique: true }],
});
```

Keep optimistic lock but rename column: `versionKey: 'version'` maps `__v` semantics.

With `versionKey: false`, no `__v`; with default, strip in JSON via `formatMongoResult` below.

Register Mongo rules (adjust import path):

```typescript
import { rule } from '@aomex/common';
import '@aomex/mongoose';

rule.mongoObjectId();
rule.mongoDecimal128();
```

Typical layout (not middleware):

1. `src/models/user.model.ts` — `defineMongooseModel`
2. `src/schemas/user.schema.ts` — shared in/out
3. `src/routers/user.router.ts` — `body` / `response`
4. `src/web.ts` — `WebApp` + routers

```typescript
import { body, response } from '@aomex/web';
import { userBodySchema } from '@/schemas/user.schema';

router.post('/users', {
  mount: [body(userBodySchema)], // [!code highlight]
  response: { content: {/* public DTO—hide DB-only fields */} },
  action: async (ctx) => {
    await User.create(ctx.body);
    ctx.send({ ok: true });
  },
});
```

Returns a standard Mongoose Model with input/output inference aligned to rules. Nested plain objects become object validators like route `body({ ... })`. Import `@aomex/mongoose` **before** `rule.mongoObjectId()` or types/runtime miss registration.

### Output with `formatMongoResult`

`formatMongoResult` shapes `find` / `findOne` docs or lean rows for `ctx.send`: `ObjectId` / `Decimal128` → strings, drops `__v`; default renames `_id` → `id`. Second arg `true` also drops `id` and timestamp fields—good for list APIs.

```typescript
import { Router } from '@aomex/web';
import { formatMongoResult } from '@aomex/mongoose';
import { User } from '@/models/user';

export const router = new Router();

router.get('/users/:id', {
  action: async (ctx) => {
    const doc = await User.findById(ctx.params.id);
    if (!doc) {
      return ctx.throw(404, 'User not found');
    }
    const row = formatMongoResult(doc); // [!code highlight]
    ctx.send(row);
  },
});

router.get('/users', {
  action: async (ctx) => {
    const list = await User.find().limit(20).lean();
    const rows = formatMongoResult(list, true); // [!code highlight]
    ctx.send({ items: rows });
  },
});
```

Sensitive fields still need `response({ content })` or explicit pick—not a business DTO by itself.

## Model fields vs public DTO

`schemas` → Validator; nested objects auto-wrap. `indexes`, `timestamps`, `versionKey`, other `SchemaOptions` pass through.

Do not `ctx.send` raw documents—use `response({ content })` or pick.

Unlike [Prisma](/en/orm/prisma) / [Drizzle](/en/orm/drizzle)—no SQL-table validator generation. Model-only + hand-written route shapes defeat shared `rule`.

## Related

- [Mongoose docs](https://mongoosejs.com/docs/)
- [Prisma](/en/orm/prisma) / [Drizzle](/en/orm/drizzle)
- Custom Mongo rules: [Custom validator](/en/advanced/validator)
- HTTP body: [Request body](/en/web/body)
- Builtins: [builtins](/en/validators/builtins)