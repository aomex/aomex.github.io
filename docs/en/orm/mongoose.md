---
outline: deep
---

# Mongoose

[Mongoose](https://mongoosejs.com/docs/) is how you read and write [MongoDB](https://www.mongodb.com/docs/) from Node.js: you first describe a document’s fields in a Schema, compile it into a Model, then create, read, update, and delete. `@aomex/mongoose` requires mongoose **`^9`**. How to write Schema, Model, and queries: [Mongoose docs](https://mongoosejs.com/docs/).

A common MongoDB pain: HTTP input has one hand-written validator, the Mongoose Schema has another, and a field change drifts in two places. `defineMongooseModel` builds a Mongoose Schema from the same `rule` as routes, and adds Mongo-only checks such as ObjectId / Decimal128.

Below you will connect to MongoDB, write `article` with `defineMongooseModel`, then hang `/articles`. After start, open that address: an empty database shows `[]`; a successful create returns `id` as a string. Complex indexes, Mongoose middleware, and fields that exist only in the database still need to be filled in on the model or on the route’s `response()`. This package connects “rule → Schema → Model”; it does not trim the public DTO for you.

If you do not yet have a startable aomex project, go through [Quick start](/en/starting/installation) first. If routes, `body()`, and `response()` are still new, see [Routes](/en/web/router) · [Request body](/en/web/body) · [Constrain responses](/en/web/response). If `rule` is still new, see [Validators overview](/en/validators/). You also need a MongoDB instance locally or in Docker; the connection string later goes into `.env` as `DATABASE_URL`. If you picked Mongoose when creating the project, the files below are often already in the repo.

## Install Mongoose

Run from the **project root**:

```bash
pnpm add @aomex/mongoose mongoose
```

If mongoose 8 or earlier is installed, the peer does not match, and types and runtime can both break.

## Connect to MongoDB

Change `DATABASE_URL` in `.env` to your database, for example:

```bash
DATABASE_URL=mongodb://root:abcde@localhost:27017/snapshot-demo?authSource=admin
```

Create or open `src/services/mongoose.service.ts`; connect when the app starts, disconnect on shutdown:

```typescript
// src/services/mongoose.service.ts
import { registerLifecycle } from '@aomex/common';
import mongoose from 'mongoose';
import { configs } from '@/configs';

await registerLifecycle({
  onInit: async () => {
    const uri = configs.database;
    if (!uri) {
      throw new Error('DATABASE_URL is required');
    }
    await mongoose.connect(uri);
  },
  onDestroy: () => {
    return mongoose.disconnect();
  },
});

export { mongoose };
```

Without `src/configs`, you can temporarily write `uri` as `process.env.DATABASE_URL`. If the database is down, or the user/password is wrong, `pnpm start` fails at startup, and the API cannot read data either.

## Define the model with the same rules

Create `src/models/article.model.ts`. Field rules go in `schemas`; a nested bare object becomes an object validator automatically, the same style as route `body({ ... })`. `timestamps`, `indexes`, `versionKey`, and other Schema options are passed through to Mongoose.

```typescript
// src/models/article.model.ts
import { rule } from '@aomex/common';
import { defineMongooseModel } from '@aomex/mongoose';

export const ArticleModel = defineMongooseModel('article', {
  schemas: { // [!code focus:7]
    title: rule.string(),
    content: rule.string(),
    summary: rule.string().optional().nullable(),
    published: rule.boolean().default(false),
    tags: rule.array(rule.string()).optional().nullable(),
  },
  timestamps: {
    createdAt: 'created_at',
    updatedAt: 'updated_at',
  },
  indexes: [{ fields: { title: 1 } }],
});
```

`defineMongooseModel` returns a standard Mongoose Model. When you hover document fields on create or query, types often line up with the rules above. `timestamps: true` uses the default `createdAt` / `updatedAt`; to use underscore column names, write the object form above.

If you want to keep the optimistic-lock field but rename the column, set `versionKey` to a string (for example `'version'`). Set it to `false` and documents no longer have `__v`. With the default, query results may still include `__v`—before sending public JSON, use `formatMongoResult` below.

When you need a unique index:

```typescript
indexes: [{ fields: { title: 1 }, unique: true }],
```

This package is **not** middleware; do not hang it on `WebApp.mount`.

## ObjectId and Decimal128

ObjectId and Decimal128 are not built into `@aomex/common`. Before you use them, this file must already import `@aomex/mongoose` (for example it already `import { defineMongooseModel }`). With only `import { rule } from '@aomex/common'`, types and runtime cannot find `rule.mongoObjectId()`.

```typescript
import { rule } from '@aomex/common';
import '@aomex/mongoose';

const ownerId = rule.mongoObjectId();
const amount = rule.mongoDecimal128();
```

You can also write them on model fields:

```typescript
schemas: {
  owner_id: rule.mongoObjectId(),
  price: rule.mongoDecimal128(),
},
```

If the HTTP client sends a string, follow the type hints to decide whether you still need `transform`. Custom rules: [Custom validators](/en/advanced/validator).

## Reuse the same fields on routes

`@aomex/mongoose` does not auto-generate a “create body”. To share rules between model fields and HTTP input, extract them to `src/schemas/` and import from both sides. If you only define the model and then hand-write another shape on the route, a field change still means two edits.

Create `src/schemas/article.schema.ts`:

```typescript
// src/schemas/article.schema.ts
import { rule } from '@aomex/common';

export const articleCreateBody = {
  title: rule.string().trim().length({ min: 5, max: 50 }),
  content: rule.string(),
  summary: rule.string().trim().length({ max: 200 }).optional().nullable(),
  published: rule.boolean().optional(),
  tags: rule.array(rule.string()).optional().nullable(),
};

export const articleUpdateBody = {
  title: rule.string().trim().length({ min: 5, max: 50 }).optional(),
  content: rule.string().optional(),
  summary: rule.string().trim().length({ max: 200 }).optional().nullable(),
  published: rule.boolean().optional(),
  tags: rule.array(rule.string()).optional().nullable(),
};

export const articleResponse = rule.object({
  id: rule.string(),
  title: rule.string(),
  content: rule.string(),
  summary: rule.string().nullable(),
  published: rule.boolean(),
  tags: rule.array(rule.string()).nullable(),
  created_at: rule.date(),
  updated_at: rule.date(),
});
```

`title: rule.string()` on the model only decides whether it can be stored; if HTTP should be stricter (at least 5 characters), add that on the schema layer. Do not send the Mongo document as-is in the public response by default.

## Turn query results into sendable JSON

`formatMongoResult` turns documents from `find` / `findOne`, or lean objects, into JSON that is easier to `ctx.send`:

- `ObjectId` and `Decimal128` become strings
- drop `__v`
- by default rename `_id` to `id`

Pass `true` as the second argument to also drop `id` and `createdAt` / `updatedAt` (and underscore names), useful for lists that should return only business fields. It does **not** strip passwords, internal flags, or other business fields; those still rely on `response({ content })` or an explicit pick.

Create `src/services/article.service.ts`:

```typescript
// src/services/article.service.ts
import { Service } from '@aomex/common';
import { formatMongoResult } from '@aomex/mongoose';
import { ArticleModel } from '@/models/article.model';

type ArticleInput = {
  title: string;
  content: string;
  summary?: string | null;
  published?: boolean;
  tags?: string[] | null;
};

export default class ArticleService extends Service {
  async findArticles() {
    const docs = await ArticleModel.find().sort({ created_at: -1 }).lean();
    return formatMongoResult(docs); // [!code highlight]
  }

  async findArticleById(id: string) {
    const doc = await ArticleModel.findById(id).lean();
    return formatMongoResult(doc);
  }

  async createArticle(data: ArticleInput) {
    const doc = await ArticleModel.create(data);
    return formatMongoResult(doc);
  }

  async updateArticle(id: string, data: Partial<ArticleInput>) {
    const doc = await ArticleModel.findByIdAndUpdate(id, data, {
      new: true,
    }).lean();
    return formatMongoResult(doc);
  }
}
```

Open `src/services/index.ts` and add `article` to the bag. The scaffold usually already has `passport` and the side-effect import of `mongoose.service`; do not delete them:

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';
import './mongoose.service.js';

export const services = await combineServices({
  passport: () => import('./passport.service.js'),
  article: () => import('./article.service.js'), // [!code ++]
});
```

How to write this: [Service layer](/en/core/service). On a miss, `formatMongoResult(null)` is `null`; the route then `ctx.throw(404)`.

## Hang /articles and read data

Create `src/routers/article.router.ts`. Mongo `_id` is a string; use `rule.string()` for the path param, not `rule.int()`.

```typescript
// src/routers/article.router.ts
import { rule } from '@aomex/common';
import { body, params, response, Router } from '@aomex/web';
import { services } from '@/services';
import {
  articleCreateBody,
  articleResponse,
  articleUpdateBody,
} from '@/schemas/article.schema';

export const router = new Router({
  prefix: '/articles',
});

router.get('/', {
  mount: [
    response({
      statusCode: 200,
      content: rule.array(articleResponse),
    }),
  ],
  action: async (ctx) => {
    const articles = await services.article.findArticles();
    ctx.send(articles);
  },
});

router.post('/', { // [!code focus:13]
  mount: [
    body(articleCreateBody),
    response({
      statusCode: 201,
      content: articleResponse,
    }),
  ],
  action: async (ctx) => {
    const article = await services.article.createArticle(ctx.body);
    ctx.send(201, article);
  },
});

router.get('/:id', {
  mount: [
    params({ id: rule.string() }),
    response({ statusCode: 200, content: articleResponse }),
    response({ statusCode: 404, description: 'Article not found' }),
  ],
  action: async (ctx) => {
    const article = await services.article.findArticleById(ctx.params.id);
    if (!article) {
      return ctx.throw(404);
    }
    ctx.send(article);
  },
});

router.patch('/:id', {
  mount: [
    params({ id: rule.string() }),
    body(articleUpdateBody),
    response({ statusCode: 200, content: articleResponse }),
    response({ statusCode: 404, description: 'Article not found' }),
  ],
  action: async (ctx) => {
    const article = await services.article.updateArticle(
      ctx.params.id,
      ctx.body,
    );
    if (!article) {
      return ctx.throw(404);
    }
    ctx.send(article);
  },
});
```

If the list should return only business fields, change it as below. The `response()` shape must match the fields `formatMongoResult` actually returns:

```typescript
// src/services/article.service.ts
async findArticles() {
  const docs = await ArticleModel.find().sort({ created_at: -1 }).lean();
  return formatMongoResult(docs); // [!code --]
  return formatMongoResult(docs, true); // [!code ++]
}
```

```typescript
// src/schemas/article.schema.ts
export const articleResponse = rule.object({
  id: rule.string(), // [!code --]
  title: rule.string(),
  content: rule.string(),
  summary: rule.string().nullable(),
  published: rule.boolean(),
  tags: rule.array(rule.string()).nullable(),
  created_at: rule.date(), // [!code --]
  updated_at: rule.date(), // [!code --]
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
  -d '{"title":"hello mongoose","content":"first article","tags":["aomex"]}'
```

On success the status is **201**. The body should show `id` as a string (not `{ "$oid": "..." }`), plus `title` and `tags`. Open `/articles` again; the list should include the article you just created. A `title` shorter than 5 characters returns **422**. Without `formatMongoResult`, the browser often shows `_id` and `__v`, and a frontend that reads `id` gets empty.

On `GET /articles/not-an-id`, if `findById` throws because the id is invalid, your error handling may turn that into 4xx / 5xx. To reject earlier, tighten `params.id` (for example the string form of `rule.mongoObjectId()`, following the type hints).

## Where models and public fields live

| Where | What to write |
| --- | --- |
| `src/models/*.model.ts` | stored fields, indexes, timestamps, versionKey |
| `src/schemas/*.schema.ts` | HTTP input, public DTO |
| route `body()` / `response()` | reference the schemas above |
| `formatMongoResult` | turn a document into a JSON-ready object |

Unlike [Prisma](/en/orm/prisma) / [Drizzle](/en/orm/drizzle): there is no “generate validators from a SQL table” path here. You share `rule` between the model and the route yourself.
