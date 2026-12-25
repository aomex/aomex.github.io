---
outline: deep
---

# Prisma

[Prisma](https://www.prisma.io/docs/orm/v7) is a TypeScript ORM. You declare tables and relations in `prisma/schema.prisma`, run `prisma generate` to get a typed Client, then query, write, and migrate with that Client. This page follows Prisma 7. `@aomex/prisma` requires `prisma` / `@prisma/client` `>=7.5.0 <8`. How to create tables, migrate, and query with the Client: [Prisma ORM 7 docs](https://www.prisma.io/docs/orm/v7).

If tables are already declared in Prisma, but HTTP input and output still need a second hand-written validator, a column change drifts in two places. During `prisma generate`, `@aomex/prisma` also generates `prismaInput` / `prismaOutput` / `prismaEnum`. With no Json and no hidden fields, routes can import the generated file by model name; to tighten Json or hide a password, `omit` / `extend` on the business side, then pass those shapes to `body()` / `response()`.

Follow the order below: install dependencies, declare the `article` table, generate the Client, hang `/articles`. When it all works, the browser can open that address and see JSON; an empty database is `[]`, a successful create is **201**. A create that hits a unique key shows **409** and a fixed message. If you do not yet have a startable aomex project, go through [Quick start](/en/starting/installation) first. If routes, `body()`, and `response()` are still new, see [Routes](/en/web/router) · [Request body](/en/web/body) · [Constrain responses](/en/web/response). If you picked Prisma when creating the project, the files below are often already there. You also need a MySQL instance locally or in Docker; the connection string later goes into `.env` as `DATABASE_URL`.

## Install Prisma

Run from the **project root**:

```bash
pnpm add @aomex/prisma @prisma/client @prisma/adapter-mariadb
pnpm add -D prisma
```

If the table has Json fields and you want Prisma Client to see the real shape, also install the Json type generator (dev dependency):

```bash
pnpm add -D prisma-json-types-generator
```

`@prisma/adapter-mariadb` is the driver adapter Prisma 7 uses for MySQL / MariaDB. For PostgreSQL and other databases, switch to the matching adapter and connection style from the [Prisma docs](https://www.prisma.io/docs/orm/v7). The wrong adapter makes start fail to connect or fail to find the driver.

## Declare tables and generators

Open (or create) `prisma/schema.prisma`. `generator client` generates Prisma Client; `generator aomex` generates aomex validators; add `generator json` when you have Json. Write `/// [ArticleTags]` on the line **above** the Json field, for the json generator: in the Client, `tags` maps to the `PrismaJson.ArticleTags` you declare later.

```prisma
datasource db {
  provider     = "mysql"
  relationMode = "prisma"
}

generator client {
  provider = "prisma-client"
  output   = "../src/generated/prisma"
}

generator json {
  provider  = "prisma-json-types-generator"
  namespace = "PrismaJson"
}

generator aomex {
  provider = "aomex-prisma"
  output   = "../src/generated/aomex/prisma" // [!code highlight]
}

model article {
  id         Int      @id @default(autoincrement())
  title      String
  content    String   @db.Text
  summary    String?
  published  Boolean  @default(false)
  /// [ArticleTags] // [!code highlight]
  tags       Json?
  created_at DateTime @default(now())
  updated_at DateTime @default(now()) @updatedAt()
}
```

Prisma 7 does not put the connection string in `schema.prisma`; it lives in `prisma.config.ts` at the project root. Create the file if it is missing:

```typescript
import "dotenv/config";
import { defineConfig, env } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: env("DATABASE_URL"),
  },
});
```

Change `DATABASE_URL` in `.env` to your database, for example:

```bash
DATABASE_URL=mysql://root:abcde@localhost:3306/snapshot-demo
```

`generator aomex` `output` must match the import path on the business side. The scaffold default is `src/generated/aomex/prisma`. If you change the directory but not the import, compile cannot find the module.

## Generate the Client and create tables locally

Still from the project root:

```bash
npx prisma generate
```

On success you get:

- `src/generated/prisma/`: Prisma Client
- `src/generated/aomex/prisma/`: `prismaInput` / `prismaOutput` / `prismaEnum`

Do not edit these two directories by hand. After a table change, run `generate` again. Scaffold `pnpm start` usually runs generate first.

For the first local table create, you can use:

```bash
npx prisma db push
```

Or follow the official docs and run `prisma migrate`. If the database is down, or `DATABASE_URL` is wrong, this step fails, and later APIs cannot read data either.

In generated output, **nullability only looks at `?` on the field**. For example `summary String?` and `tags Json?`: even if other columns have `@default`, nullable columns in input / output are still `.nullable()`. `@default` only lets **writes** omit the field (`.optional()`); it does not make the column non-nullable. A required column with a default (such as `published Boolean @default(false)`) can be omitted on write, but cannot be sent as `null`.

## Wrap the Client, then export

Create or open `src/services/prisma.service.ts`. `new PrismaClient` at the composition root, wrap with `withPrismaTransactionContext`, then export. Later when you open a transaction, Services keep using this `prisma`; you do not pass the transaction client down layer by layer. Usage is in “Keep using the original client inside a transaction” below.

```typescript
// src/services/prisma.service.ts
import { registerLifecycle } from "@aomex/common";
import { withPrismaTransactionContext } from "@aomex/prisma";
import { PrismaClient } from "@/generated/prisma/client";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { configs } from "@/configs";

const parsed = new URL(configs.database);
const adapter = new PrismaMariaDb({
  host: parsed.hostname,
  port: parseInt(parsed.port || "3306", 10),
  user: decodeURIComponent(parsed.username),
  password: decodeURIComponent(parsed.password),
  database: decodeURIComponent(parsed.pathname.slice(1)),
  connectionLimit: configs.runtime === "cli" ? 10 : 40,
  acquireTimeout: 10_000,
  allowPublicKeyRetrieval: true,
});

const client = new PrismaClient({
  adapter,
  log: ["warn", "error"],
});

export const prisma = withPrismaTransactionContext(client); // [!code highlight]

await registerLifecycle({
  onInit: () => {
    return prisma.$connect();
  },
  onDestroy: () => {
    return prisma.$disconnect();
  },
});
```

`configs.database` comes from `DATABASE_URL`. Without `src/configs`, you can temporarily write `process.env.DATABASE_URL`. Wrapping must happen before export: if business code `new PrismaClient`s itself, writes in a transaction that use that new instance do not join the current transaction.

## When there is no Json and nothing to hide

Each model on `prismaInput` / `prismaOutput` is accessed by name: the first read of `prismaInput.article` generates that table’s validators; later reads return the same object. Do not write `{ ...prismaInput }` to spread the whole map—spreading reads every model immediately.

With no Json and no sensitive fields, a route can reference:

```typescript
import { prismaInput, prismaOutput } from "@/generated/aomex/prisma";

body(prismaInput.article);
response({ statusCode: 201, content: prismaOutput.article });
```

The article example later on this page has `tags Json?`, so it derives another layer on the business side.

## Align Json shape

Json columns in generated output are loose by default (object or array both pass). To pin them to “string array”, derive in `src/schemas/article.schema.ts`. `PrismaJson.ArticleTags` must be declared with `Validator.Infer` of the same rule; do not hand-write a second interface.

```typescript
// src/schemas/article.schema.ts
import {
  prismaInput,
  prismaOutput,
  prismaEnum,
} from "@/generated/aomex/prisma";
import { rule, type Validator } from "@aomex/common";

const tags = rule.array(rule.string());

const input = prismaInput.article
  .extend("tags", () => {
    // [!code highlight]
    return tags.nullable();
  })
  .extend("title", (v) => {
    return v.trim().length({ min: 5, max: 50 });
  })
  .extend("summary", (v) => {
    return v.trim().length({ max: 200 });
  });

const output = prismaOutput.article.extend("tags", () => {
  return tags.nullable();
});

export const articleResponse = output;

export const articleCreateBody = input.pick(
  "title",
  "content",
  "summary",
  "published",
  "tags",
);

export const articleUpdateBody = articleCreateBody.partial();

export { prismaInput, prismaOutput, prismaEnum };

declare global {
  namespace PrismaJson {
    type ArticleTags = Validator.Infer<typeof tags>; // [!code highlight]
  }
}
```

On the create API, `ctx.body.title` is already a trimmed string; `tags` can only be `string[] | null | undefined`. If you forget `extend` to align, HTTP can POST almost any Json, while the Client uses the named type, and types and runtime drift.

Other models keep accessing by name, such as `prismaInput.user`. Chain `pick` / `omit` / `partial`: [schema derivation](/en/validators/schema).

## Convert nullable Json to a database null before write

Nullable Json (such as `tags Json?`) uses JS `null` on the HTTP / validation side to mean “clear this field”. Prisma writes nullable Json as a database null; `create({ data: ctx.body })` as-is often does not match. Before insert, call `nullToDbNull` on the listed fields: a `null` value becomes Prisma’s database null; other keys stay as-is. Nullable non-Json scalars (such as `String?`) do not belong in this list.

```typescript
import { nullToDbNull } from "@aomex/prisma";
import { prisma } from "@/services/prisma.service";

const data = nullToDbNull(ctx.body, ["tags"]);
await prisma.article.create({ data });
```

## Hang /articles and read data

Create `src/routers/article.router.ts`. `routers('./src/routers')` scans this directory; name files `*.router.ts` and export `router`.

```typescript
// src/routers/article.router.ts
import { rule } from "@aomex/common";
import { nullToDbNull } from "@aomex/prisma";
import { body, params, response, Router } from "@aomex/web";
import {
  articleCreateBody,
  articleResponse,
  articleUpdateBody,
} from "@/schemas/article.schema";
import { prisma } from "@/services/prisma.service";

export const router = new Router({
  prefix: "/articles",
});

router.get("/", {
  mount: [
    response({
      statusCode: 200,
      content: rule.array(articleResponse),
    }),
  ],
  action: async (ctx) => {
    const articles = await prisma.article.findMany({
      orderBy: { id: "desc" },
    });
    ctx.send(articles);
  },
});

router.post("/", {
  // [!code focus:15]
  mount: [
    body(articleCreateBody),
    response({
      statusCode: 201,
      content: articleResponse,
    }),
  ],
  action: async (ctx) => {
    const article = await prisma.article.create({
      data: nullToDbNull(ctx.body, ["tags"]),
    });
    ctx.send(201, article);
  },
});

router.get("/:id", {
  mount: [
    params({ id: rule.int() }),
    response({ statusCode: 200, content: articleResponse }),
    response({ statusCode: 404, description: "Article not found" }),
  ],
  action: async (ctx) => {
    const article = await prisma.article.findUnique({
      where: { id: ctx.params.id },
    });
    if (!article) {
      return ctx.throw(404);
    }
    ctx.send(article);
  },
});

router.patch("/:id", {
  mount: [
    params({ id: rule.int() }),
    body(articleUpdateBody),
    response({ statusCode: 200, content: articleResponse }),
    response({ statusCode: 404, description: "Article not found" }),
  ],
  action: async (ctx) => {
    const exists = await prisma.article.findUnique({
      where: { id: ctx.params.id },
    });
    if (!exists) {
      return ctx.throw(404);
    }
    const article = await prisma.article.update({
      where: { id: ctx.params.id },
      data: nullToDbNull(ctx.body, ["tags"]),
    });
    ctx.send(article);
  },
});
```

Confirm `src/web.ts` `mount` has `routers('./src/routers')`. Start:

```bash
pnpm start
```

The terminal should print something like `HTTP server is listening`; the default port is **3000**. Open [http://localhost:3000/articles](http://localhost:3000/articles) in the browser; an empty database shows `[]`. Then create one:

```bash
curl -s -X POST http://localhost:3000/articles \
  -H 'content-type: application/json' \
  -d '{"title":"hello prisma","content":"first article","tags":["aomex"]}'
```

On success the status is **201**, and the body has `id`, `title`, `tags`, and so on. Open `/articles` again; the list should include the article you just created. A `title` shorter than 5 characters returns **422** and does not write to the database. If the database is unreachable, `pnpm start` or the first request errors.

## Hide fields that should not go in or out

Do not let the client send `id` or `created_at` on create; do not send a password on output. On the business side, `omit` / `extend` the **named** object. Again, do not spread the whole table.

Suppose the table also has a `password` column; you can derive:

```typescript
import { prismaInput, prismaOutput } from "@/generated/aomex/prisma";
import { rule } from "@aomex/common";

export const userInput = prismaInput.user // [!code focus:5]
  .omit("id", "created_at", "updated_at")
  .extend({
    password: rule.string().length({ min: 8 }),
  });

export const userOutput = prismaOutput.user.omit("password");
```

The route keeps `body(userInput)` and `response({ content: userOutput })`. If you forget `omit('password')`, the list API sends password hashes to the browser.

## Use prismaEnum for table enums

When the table has a Prisma `enum`, `prisma generate` exports a same-named constant array on `prismaEnum`. Use it on the route the same way as a hand-written `rule.enum(['a', 'b'])`—prefer the generated value; do not copy the literals again.

```typescript
// schema.prisma has enum Language { Typescript Javascript }
import { body, Router } from "@aomex/web";
import { prismaEnum } from "@/generated/aomex/prisma";
import { rule } from "@aomex/common";

export const router = new Router({ prefix: "/users" });

router.patch("/:id/lang", {
  mount: [
    body({
      lang: rule.enum(prismaEnum.Language), // [!code highlight]
    }),
  ],
  action: async (ctx) => {
    await updateUserLang(ctx.params.id, ctx.body.lang);
    ctx.send({ ok: true });
  },
});
```

When you only change one enum field, you can also `body(prismaInput.user.pick('lang'))`. If you change the enum in the schema but forget `prisma generate`, `prismaEnum.Language` is still the old list. Replace `updateUserLang` above with your own write function.

## Keep using the original client inside a transaction

When Prisma opens a transaction, the callback gives you a transaction client. If a Service still `import { prisma }` to write, but uses an **unwrapped** client, writes land outside the transaction—one half commits, the other rolls back. The usual approach is to pass the transaction client down into every Service.

After export is already wrapped with `withPrismaTransactionContext`: while `$transaction` is running, model access through the module-level `prisma` automatically enters the **current transaction**. Keep using the module-level client inside the transaction; you do not pass `tx`. You can also use the client in the callback argument, but a Service that `import`s the same `prisma` still joins the transaction.

```typescript
import { prisma } from "@/services/prisma.service";
import { chargeWallet } from "@/services/wallet.service";

await prisma.$transaction(async () => {
  await prisma.order.create({ data: order }); // [!code highlight]
  await chargeWallet(userId);
});
```

Inside `chargeWallet`, keep `import { prisma }` to write; the function signature does not take a `tx`.

::: warning
Do not use `setTimeout` in a transaction callback to push writes until after the callback returns. The callback has already finished; the transaction may already have committed or rolled back, and the delayed write is hard to control. `await` the writes inside the callback.
:::

```typescript
await prisma.$transaction(async () => {
  await prisma.order.create({ data: order });
  await prisma.auditLog.create({ data: { orderId: order.id } });
});
```

Inside an already open transaction, do not pass an **array** to `$transaction`. Nested calls keep using a callback:

```typescript
await prisma.$transaction(async () => {
  await prisma.$transaction(async () => {
    // [!code highlight]
    await prisma.order.update({
      where: { id: orderId },
      data: { paid: true },
    });
    await prisma.wallet.update({
      where: { userId },
      data: { balance: nextBalance },
    });
  });
});
```

While a transaction is running, do not `$disconnect` or close the connection pool. Wrap each `PrismaClient` separately; business code always `import`s the one exported from the composition root.

## Turn unique-key conflicts into 409

When create or update hits a unique constraint, Prisma throws, and the text often includes field and table names. Letting that reach the client is both ugly and unsafe.

Hang `prismaUniqueConstraint()` on the routes that write: on this page that is `POST /` and `PATCH /:id`. If updates go through PUT, hang it on PUT. GET only reads, so it will not hit a unique key and does not need this. Hanging it on `Router({ mount })` wraps every route in the file, including GET. Conflicts of this kind that still propagate become a fixed error. The client sees HTTP **409**, with the default message “The record already exists” (or the string you pass). Other errors keep propagating as-is.

Open the `src/routers/article.router.ts` you wrote earlier on this page and change it as below. Minus marks the old lines; plus marks the new ones:

```typescript
// src/routers/article.router.ts
import { rule } from "@aomex/common";
import { nullToDbNull } from "@aomex/prisma"; // [!code --]
import { nullToDbNull, prismaUniqueConstraint } from "@aomex/prisma"; // [!code ++]
import { body, params, response, Router } from "@aomex/web";
import {
  articleCreateBody,
  articleResponse,
  articleUpdateBody,
} from "@/schemas/article.schema";
import { prisma } from "@/services/prisma.service";

export const router = new Router({
  prefix: "/articles",
});

router.get("/", {
  mount: [
    response({
      statusCode: 200,
      content: rule.array(articleResponse),
    }),
  ],
  action: async (ctx) => {
    const articles = await prisma.article.findMany({
      orderBy: { id: "desc" },
    });
    ctx.send(articles);
  },
});

router.post("/", {
  mount: [
    prismaUniqueConstraint(), // [!code ++]
    body(articleCreateBody),
    response({
      statusCode: 201,
      content: articleResponse,
    }),
    response({ statusCode: 409 }), // [!code ++]
  ],
  action: async (ctx) => {
    const article = await prisma.article.create({
      data: nullToDbNull(ctx.body, ["tags"]),
    });
    ctx.send(201, article);
  },
});

router.get("/:id", {
  mount: [
    params({ id: rule.int() }),
    response({ statusCode: 200, content: articleResponse }),
    response({ statusCode: 404, description: "Article not found" }),
  ],
  action: async (ctx) => {
    const article = await prisma.article.findUnique({
      where: { id: ctx.params.id },
    });
    if (!article) {
      return ctx.throw(404);
    }
    ctx.send(article);
  },
});

router.patch("/:id", {
  mount: [
    prismaUniqueConstraint(), // [!code ++]
    params({ id: rule.int() }),
    body(articleUpdateBody),
    response({ statusCode: 200, content: articleResponse }),
    response({ statusCode: 404, description: "Article not found" }),
    response({ statusCode: 409 }), // [!code ++]
  ],
  action: async (ctx) => {
    const exists = await prisma.article.findUnique({
      where: { id: ctx.params.id },
    });
    if (!exists) {
      return ctx.throw(404);
    }
    const article = await prisma.article.update({
      where: { id: ctx.params.id },
      data: nullToDbNull(ctx.body, ["tags"]),
    });
    ctx.send(article);
  },
});
```

To change the public message, pass a string. An empty string is used as you passed it; it does not fall back to the default sentence. Hang it on POST / PATCH (or PUT) the same way:

```typescript
router.post("/", {
  mount: [
    prismaUniqueConstraint("Title already taken"),
    body(articleCreateBody),
    response({
      statusCode: 201,
      content: articleResponse,
    }),
    response({ statusCode: 409 }),
  ],
  action: async (ctx) => {
    const article = await prisma.article.create({
      data: nullToDbNull(ctx.body, ["tags"]),
    });
    ctx.send(201, article);
  },
});
```

It only handles conflicts that **keep propagating**. If action / Service catch them with `try/catch`, this middleware never sees them.

To check in business code whether an error is a raw unique conflict, use `isDuplicateKey`. After the middleware has rewritten the error, use `instanceof PrismaUniqueConstraintError`—`isDuplicateKey` will not treat it as a raw conflict:

```typescript
import { isDuplicateKey, PrismaUniqueConstraintError } from "@aomex/prisma";
import { prisma } from "@/services/prisma.service";

try {
  await prisma.article.create({ data });
} catch (error) {
  if (isDuplicateKey(error)) {
    throw new PrismaUniqueConstraintError("Title already taken", error);
  }
  throw error;
}
```

For OpenAPI to show 409, declare `response({ statusCode: 409 })` explicitly as above. Error shape can reuse the global [error format](/en/web/errors). Without the middleware, a unique conflict may become 500 and leak the database text.

Generated validators, `nullToDbNull`, and transaction wrapping do not need to hang on `WebApp.mount`. To turn unique conflicts into 409, hang `prismaUniqueConstraint()` on the POST / PATCH (or PUT) routes that write.

## Which files change after a table change

| What you changed                              | What to do next                                                                     |
| --------------------------------------------- | ----------------------------------------------------------------------------------- |
| add or drop columns in `prisma/schema.prisma` | `npx prisma generate`, then check business-side `pick` / `extend`                   |
| add Json and want a named type                | write `/// [TypeName]` on the line above the field, and add `PrismaJson` + the rule |
| generated path differs from the scaffold      | change `generator aomex` `output`, and change business imports to match             |
| hide `password`, tighten title length         | `omit` / `extend` on the business side; routes import the derived result            |
| route schema changed                          | run [Generate OpenAPI](/en/openapi/) again                                          |

If you change the table and forget generate, types are still old, and derived items may not match the new fields. Schemas referenced by routes go into OpenAPI.

Named Json types: [prisma-json-types-generator](https://github.com/arthurfiorette/prisma-json-types-generator). The other two ORMs: [Drizzle](/en/orm/drizzle) · [Mongoose](/en/orm/mongoose).
