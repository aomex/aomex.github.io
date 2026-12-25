---
outline: deep
---

# Drizzle

Drizzle is a TypeScript ORM: you define SQL tables in code, then query, insert, and update against those tables. The API stays close to SQL, and it supports MySQL, PostgreSQL, SQLite, and more. How to define tables, write queries, and run migrations: [Drizzle docs](https://orm.drizzle.team/docs/overview).

A common SQL pain: **the table is already defined in Drizzle, but HTTP input / output still needs a second hand-written schema**—one column change drifts in two places. `@aomex/drizzle` builds `drizzleInput` / `drizzleOutput` from the table object, plus transaction context and unique-constraint handling. This page walks from the table, through routes, to Json tightening, transactions, and 409.

Needs `drizzle-orm` **0.45.0 or later, below 1**. Pick a driver for your database: `mysql2`, `postgres`, `better-sqlite3`, and so on.

```bash
pnpm add @aomex/drizzle drizzle-orm
# MySQL example also needs a driver:
pnpm add mysql2
```

## Define the table

Write the table the usual Drizzle way, in `src/models/` as `xxx.model.ts`. The scaffold’s root `drizzle.config.ts` scans those files. A `json` column is loose by default (objects or arrays pass); to pin a shape, use [`withValidator`](#pin-the-json-column-shape) below. Auto-increment keys and columns with defaults may be omitted on insert—the generated rules are in the next section.

```typescript
// src/models/article.model.ts
import { rule } from '@aomex/common';
import { withValidator } from '@aomex/drizzle';
import { boolean, int, json, mysqlTable, text, timestamp, varchar } from 'drizzle-orm/mysql-core';

export const articleModel = mysqlTable('article', {
  id: int().autoincrement().primaryKey(),
  title: varchar({ length: 191 }).notNull(),
  content: text().notNull(),
  summary: varchar({ length: 191 }),
  published: boolean().notNull().default(false),
  tags: withValidator(json(), rule.array(rule.string())),
  created_at: timestamp().notNull().defaultNow(),
  updated_at: timestamp().notNull().defaultNow().onUpdateNow(),
});
```

Put `.notNull()`, `.default()`, `.array()` on the column first, then wrap with `withValidator`. Reverse that order and the column config may not stick.

## Generate validators from the model

In `src/schemas/article.schema.ts`, generate insert / select schemas from the table, then `pick` / `extend` / `partial` per endpoint. `drizzleInput` / `drizzleOutput` return ordinary schemas; chain methods match [schema](/en/validators/schema).

```typescript
import { drizzleInput, drizzleOutput } from '@aomex/drizzle';
import { articleModel } from '@/models/article.model';

const input = drizzleInput(articleModel)
  .extend('title', (v) => {
    return v.trim().length({ min: 5, max: 50 }); // [!code highlight]
  })
  .extend('summary', (v) => {
    return v.trim().length({ max: 200 });
  });
const output = drizzleOutput(articleModel);

export const articleResponse = output;

export const articleCreateBody = input.pick(
  'title',
  'content',
  'summary',
  'published',
  'tags',
);

export const articleUpdateBody = articleCreateBody.partial();
```

Insert rows (`drizzleInput`):

- Column has a default, or is nullable: the field is optional; the client may omit it.
- Column is nullable: also `nullable`, so `null` is allowed.
- `generatedAlways` / identity always columns: **left out of the insert schema**; they do not appear in inference even if the client sends them.

Select rows (`drizzleOutput`): every column is present; nullable columns are `T | null` and cannot be missing as `undefined` in the type. Views work with `drizzleOutput`; `drizzleInput` accepts tables only.

After this, create `ctx.body.title` is a trimmed string; PATCH with `articleUpdateBody` makes fields optional.

## Mount on routes

```typescript
import { body, params, response, Router } from '@aomex/web';
import { rule } from '@aomex/common';
import {
  articleCreateBody,
  articleResponse,
  articleUpdateBody,
} from '@/schemas/article.schema';
import { createArticle, updateArticle } from '@/services/article.service';

export const router = new Router({ prefix: '/articles' });

router.post('/', { // [!code focus:12]
  mount: [
    body(articleCreateBody),
    response({
      statusCode: 201,
      content: articleResponse,
    }),
  ],
  action: async (ctx) => {
    const article = await createArticle(ctx.body);
    ctx.send(201, article);
  },
});

router.patch('/:id', {
  mount: [
    params({ id: rule.int() }),
    body(articleUpdateBody),
    response({ statusCode: 200, content: articleResponse }),
    response({ statusCode: 404 }),
  ],
  action: async (ctx) => {
    const article = await updateArticle(ctx.params.id, ctx.body);
    if (!article) return ctx.throw(404);
    ctx.send(article);
  },
});
```

After a table change, update the model and derived schemas; routes do not need to recopy column types. If you forget `withValidator` or the `pick` list, a new column will not appear on the create body by itself.

## Pin the Json column shape

A plain `json` / `jsonb` column without a validator accepts only objects or arrays; empty string `''` is a type error and is not treated as missing by `optional`. `withValidator` attaches an aomex rule to the column and injects inference with `$type`: hover `tags` on create / query and you see `string[]`, not `unknown`.

```typescript
import { rule, schema } from '@aomex/common';
import { withValidator } from '@aomex/drizzle';
import { json, pgTable, text } from 'drizzle-orm/pg-core';

const details = rule.object({
  a: rule.int(),
});

export const rows = pgTable('json_rows', {
  details: withValidator(json().notNull(), details), // [!code highlight]
  tags: withValidator(json().notNull(), rule.array(rule.string())),
  fields: withValidator(json().notNull(), { a: rule.int() }),
  fromSchema: withValidator(json().notNull(), schema({ a: rule.int() })),
  flag: withValidator(text().notNull(), rule.enum(['on', 'off'])),
});
```

The validator’s inference must be assignable to the column’s current data, and the top level must be non-null. Nullability and whether a field can be omitted still come from `.notNull()` / default nullability—do not stack `optional()` / `nullable()` on the validator to pretend the column is nullable.

On a plain json column, the attached rule **replaces** the default “object or array”. On other column types, the attached rule is combined with the column’s own rule via allOf—for example text still checks string first, then your enum.

Call `.notNull()` before `withValidator`:

```typescript
// [!code --]
tags: withValidator(json(), rule.array(rule.string())).notNull(),
// [!code ++]
tags: withValidator(json().notNull(), rule.array(rule.string())),
```

## Enums: drizzleEnum

`pgEnum`, MySQL / SingleStore enum builders, or an object with `enumValues` can become a single-field `rule.enum`—no second copy of the literals:

```typescript
import { drizzleEnum } from '@aomex/drizzle';
import { pgEnum } from 'drizzle-orm/pg-core';

export const mood = pgEnum('mood', ['sad', 'ok', 'happy']);
export const moodRule = drizzleEnum(mood); // [!code highlight]
// infers 'sad' | 'ok' | 'happy'
```

When the column is already an enum, `drizzleInput` / `drizzleOutput` already validate that field as an enum. Use `drizzleEnum` on a route that needs only that field and does not want to `pick` the whole table.

## Keep using the same client inside a transaction: withDrizzleTransactionContext

A Drizzle interactive transaction callback gives you a `tx`. If a Service still `import { db }` to write, queries land on a connection **outside** the transaction—half committed, half rolled back. You would normally thread `tx` all the way down.

Wrap the client at the composition root with `withDrizzleTransactionContext`: while `transaction` is running, query methods on this proxy automatically use the **current transaction client**, so you do not pass `tx` layer by layer.

```typescript
// src/services/drizzle.service.ts
import { registerLifecycle } from '@aomex/common';
import { withDrizzleTransactionContext } from '@aomex/drizzle';
import { drizzle } from 'drizzle-orm/mysql2';
import mysql from 'mysql2/promise';
import { configs } from '@/configs';

const pool = mysql.createPool(configs.database);
const client = drizzle({ client: pool });

export const db = withDrizzleTransactionContext(client); // [!code highlight]

await registerLifecycle({
  onInit: async () => {
    await pool.query('SELECT 1');
  },
  onDestroy: () => {
    return pool.end();
  },
});
```

Open the transaction as usual. Before wrapping you had to pass `tx` into Services; after wrapping, keep using the module-level `db` inside the callback (another import of the same client also joins the transaction):

```typescript
import { db } from '@/services/drizzle.service';
import { articleModel } from '@/models/article.model';
import { writeAudit } from '@/services/audit.service';

await db.transaction(async (tx) => {
  await tx.insert(articleModel).values(row); // [!code --]
  await writeAudit(tx, row.title); // [!code --]
  await db.insert(articleModel).values(row); // [!code ++]
  await writeAudit(row.title); // [!code ++]
});
```

The callback’s proxy is pinned to this transaction: `transaction` on it enters a nested transaction (savepoint). If the inner failure is caught by the outer callback, later queries still use the outer transaction client. If the transaction client has no `transaction` method, the call fails instead of quietly running outside the transaction.

⚠️ Do not delay writes with `setTimeout` inside the transaction callback: the job is registered in the async context, and after the callback returns it still sits on **that** transaction—commit timing and error boundaries become hard to control. Finish writes with `await` inside the callback:

```typescript
await db.transaction(async () => {
  await db.insert(articleModel).values(row);
  // [!code --]
  setTimeout(() => {
    void db.insert(articleModel).values(row); // [!code --]
  }, 0); // [!code --]
  await db.insert(articleModel).values(auditRow); // [!code ++]
});
```

⚠️ Once a transaction is open, `transaction` must receive a **callback**; nest with callbacks too, not other shapes.

During a transaction, methods that exist only on the root client (for example the underlying connection’s `end` / `close`) fail immediately and do not fall through to a client outside the transaction. Each client has its own context; wrapping the same client again returns the same proxy.

SQLite sync drivers may return a value from `transaction` instead of a Promise; wrapping keeps that behavior—keep using the driver’s original sync / async style.

## Unique conflicts: drizzleUniqueConstraint

When create / update hits a unique or primary-key conflict, the driver error often sits on Drizzle’s `cause`, and the raw text may include SQL, params, or secrets. Letting that reach the client is both ugly and unsafe.

Mount `drizzleUniqueConstraint()`: unique conflicts that keep bubbling out become `DrizzleUniqueConstraintError`—HTTP **409**, `expose: true`, a fixed message (default “The record already exists”, or the string you pass), original error kept on `cause`. Other errors continue unchanged.

```typescript
import { drizzleUniqueConstraint } from '@aomex/drizzle';
import { body, response, Router } from '@aomex/web';
import { articleCreateBody, articleResponse } from '@/schemas/article.schema';
import { createArticle } from '@/services/article.service';

export const router = new Router({
  prefix: '/articles',
  mount: [drizzleUniqueConstraint()], // [!code highlight]
});

router.post('/', {
  mount: [
    body(articleCreateBody),
    response({
      statusCode: 201,
      content: articleResponse,
    }),
    response({ statusCode: 409 }), // [!code highlight]
  ],
  action: async (ctx) => {
    const article = await createArticle(ctx.body);
    ctx.send(201, article);
  },
});
```

Pass a string to change the public message; an empty string is used as given and does not fall back to the default:

```typescript
mount: [drizzleUniqueConstraint('Title already taken')],
```

Only conflicts that **keep throwing outward** are handled. A `try/catch` in the action / Service swallows the error before this middleware. Detection covers PostgreSQL (`23505`), MySQL (`ER_DUP_ENTRY` / `errno` 1062), and SQLite unique / primary-key constraints; from 0.45 the driver error on `cause` is recognized too.

To test a unique conflict in business code, use `isDuplicateKey` (walks `cause` to a limited depth by error code, not `instanceof`). After the middleware rewrites the error, use `instanceof DrizzleUniqueConstraintError`—`isDuplicateKey` does **not** match that:

```typescript
import { isDuplicateKey, DrizzleUniqueConstraintError } from '@aomex/drizzle';

try {
  await createArticle(data);
} catch (error) {
  if (isDuplicateKey(error)) {
    // swap the message / return a business result; catching hides this conflict from the middleware
    throw new DrizzleUniqueConstraintError('Title already taken', error);
  }
  throw error;
}
```

To expose 409 in OpenAPI, declare `response({ statusCode: 409 })` as above (you can borrow the error shape from global [formatError](/en/web/errors)).

Transaction wrapping does not need `WebApp.mount`. To turn unique conflicts into 409, mount `drizzleUniqueConstraint()` on the router or app as above.

## Exports

| Export | Typical use on routes |
| --- | --- |
| `drizzleInput` | Insert schema from a table, then `pick` / `extend` |
| `drizzleOutput` | `response({ content })`; table or view |
| `drizzleEnum` | Single-field rule aligned with a table enum |
| `withValidator` | Pin an aomex rule and inference on Json / a column |
| `withDrizzleTransactionContext` | Wrap the client so later access inside `transaction` joins the current transaction |
| `drizzleUniqueConstraint` | Mount on router / app; rewrite bubbling unique conflicts to a fixed 409 message |
| `isDuplicateKey` | Detect the original unique conflict in business code (does not match the rewritten error) |
| `DrizzleUniqueConstraintError` | The 409 error from the middleware; identify rewritten errors with `instanceof` |

## Related

- [Drizzle docs](https://orm.drizzle.team/docs/overview)
- [Validators overview](/en/validators/)
- [schema derivation](/en/validators/schema)
- [Prisma](/en/orm/prisma) (the same problem with Prisma)
- [Mongoose](/en/orm/mongoose)
- [Error handling](/en/web/errors)
- [Generate OpenAPI](/en/openapi/)
