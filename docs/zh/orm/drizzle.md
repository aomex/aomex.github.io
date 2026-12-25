---
outline: deep
---

# Drizzle

[Drizzle](https://orm.drizzle.team/docs/overview) 是一套 TypeScript ORM：你用代码写出 SQL 表，再按这些表查询、插入、更新。写法贴近 SQL，支持 MySQL、PostgreSQL、SQLite 等。表怎么定义、查询怎么写、迁移怎么跑，看 [Drizzle 官方文档](https://orm.drizzle.team/docs/overview)。

表已经用 Drizzle 定义了，HTTP 入参和出参还要再手写一份校验的话，列一改两处就会对不上。`@aomex/drizzle` 按表对象生成写入用的 `drizzleInput(table)`、读出用的 `drizzleOutput(table | view)`，并提供事务包装和唯一键冲突处理。

本页用 MySQL 把 `article` 表建起来，再挂 `/articles`。推库、启动之后，打开这个地址应能看到 JSON；空库时是 `[]`。创建撞到唯一键时，客户端看到 **409** 和固定文案。`@aomex/drizzle` 要求 `drizzle-orm` 为 **`>=0.45.0 <1`**。低于 0.45 或升到 1.x 会对不上 peer，安装或类型会报错。

还没有能启动的 aomex 项目时，先走 [快速安装](/zh/starting/installation)。路由、`body()`、`response()` 还不熟时，先看 [接口路由](/zh/web/router) · [请求实体](/zh/web/body) · [约束响应](/zh/web/response)。本页示例跟脚手架的 MySQL 项目一致，完整可对照 `create-aomex` 生成的 Drizzle + MySQL 模板。本机或 Docker 里还需要一台 MySQL，连接串稍后写进 `.env` 的 `DATABASE_URL`。脚手架创建时若选了 Drizzle，下面这些文件多半已经在项目里。

## 安装 Drizzle

在**项目根目录**执行（MySQL 示例）：

```bash
pnpm add @aomex/drizzle drizzle-orm mysql2
pnpm add -D drizzle-kit
```

`drizzle-kit` 用来把表推到数据库。换 PostgreSQL 时装 `postgres`，换 SQLite 时装 `better-sqlite3`，并改后面的表定义 import。版本请落在 `drizzle-orm` `>=0.45.0 <1`。

## 配好连接和 drizzle.config.ts

把 `.env` 里的 `DATABASE_URL` 改成你的库：

```bash
DATABASE_URL=mysql://root:abcde@localhost:3306/snapshot-demo
```

项目根如果还没有 `drizzle.config.ts`，新建一份。它告诉 drizzle-kit：表文件在 `src/models/*.model.ts`。

```typescript
import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  out: './drizzle',
  schema: './src/models/*.model.ts',
  dialect: 'mysql',
  dbCredentials: {
    url: process.env['DATABASE_URL']!,
  },
});
```

`schema` 路径和真实文件对不上时，后面 `push` 会找不到表。方言写成 `postgresql` / `sqlite` 时，要和实际数据库一致。

## 定义 article 表

表文件放在 `src/models/`，文件名 `xxx.model.ts`。自增主键、带默认值的列，写入时可以省略。`json` 列默认很宽松；要把形状钉死，用 `withValidator`。

**先**把 `.notNull()`、`.default()`、`.array()` 写在列上，**再**包 `withValidator`。顺序反了，列配置可能挂不上。

新建 `src/models/article.model.ts`：

```typescript
// src/models/article.model.ts
import { rule } from '@aomex/common';
import { withValidator } from '@aomex/drizzle';
import {
  boolean,
  int,
  json,
  mysqlTable,
  text,
  timestamp,
  varchar,
} from 'drizzle-orm/mysql-core';

export const articleModel = mysqlTable('article', {
  id: int().autoincrement().primaryKey(),
  title: varchar({ length: 191 }).notNull(),
  content: text().notNull(),
  summary: varchar({ length: 191 }),
  published: boolean().notNull().default(false),
  tags: withValidator(json(), rule.array(rule.string())), // [!code highlight]
  created_at: timestamp().notNull().defaultNow(),
  updated_at: timestamp().notNull().defaultNow().onUpdateNow(),
});
```

## 把表推到本地库

在项目根目录执行：

```bash
npx drizzle-kit push
```

成功后 MySQL 里会出现 `article` 表。连不上库、或 `DATABASE_URL` 写错时，这一步会失败，后面的接口也查不到数据。

## 从模型生成校验

新建 `src/schemas/article.schema.ts`。`drizzleInput(articleModel)` 生成写入规则，`drizzleOutput(articleModel)` 生成读出规则。返回的是普通 schema，链式方法和 [schema](/zh/validators/schema) 相同。视图只能交给 `drizzleOutput`；`drizzleInput` 只收表。

```typescript
// src/schemas/article.schema.ts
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

写入行（`drizzleInput`）：

- 有默认值，或列可空：字段 optional，客户端可以不传。
- 列可空：再加 nullable，可以显式传 `null`。
- 数据库始终生成的列（例如 identity always）：**不进写入 schema**，客户端传了也不会出现在推断里。

读出行（`drizzleOutput`）：列都在；可空列是 `T | null`，类型上不能缺成 `undefined`。

这时创建接口的 `ctx.body.title` 已是 trim 后的 string；PATCH 用 `articleUpdateBody` 后各字段变成可选。`pick` 漏了新列时，创建接口不会收这个字段。

## 导出数据库客户端

新建或打开 `src/services/drizzle.service.ts`。组合根里建好 Drizzle 客户端，再用 `withDrizzleTransactionContext` 包一层后导出。这样后面开事务时，Service 继续用这份 `db` 即可，不必把事务客户端层层往下传。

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

没有 `src/configs` 时，可以把连接串暂时写成 `process.env.DATABASE_URL`。包装必须发生在导出之前：业务里如果自己再 `drizzle(...)` 一份，事务里用那份新实例，写入不会进当前事务。

## 查库放到 Service

业务 SQL 不要堆在路由 `action` 里。新建 `src/services/article.service.ts`：

```typescript
// src/services/article.service.ts
import { Service } from '@aomex/common';
import { desc, eq } from 'drizzle-orm';
import { articleModel } from '@/models/article.model';
import { db } from '@/services/drizzle.service';

export default class ArticleService extends Service {
  async findArticles() {
    return await db.select().from(articleModel).orderBy(desc(articleModel.id));
  }

  async findArticleById(id: number) {
    const [row] = await db
      .select()
      .from(articleModel)
      .where(eq(articleModel.id, id))
      .limit(1);
    return row ?? null;
  }

  async createArticle(data: typeof articleModel.$inferInsert) {
    const [created] = await db.insert(articleModel).values(data).$returningId();
    const row = await this.findArticleById(created!.id);
    if (!row) {
      throw new Error('创建文章失败');
    }
    return row;
  }

  async updateArticle(
    id: number,
    data: Partial<typeof articleModel.$inferInsert>,
  ) {
    await db.update(articleModel).set(data).where(eq(articleModel.id, id));
    return await this.findArticleById(id);
  }
}
```

若项目用 `combineServices`，打开 `src/services/index.ts`，把 `article` 加进袋里。脚手架里通常已经有 `passport`，不要删：

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';

export const services = await combineServices({
  passport: () => import('./passport.service.js'),
  article: () => import('./article.service.js'), // [!code ++]
});
```

袋里已有别的服务时，只追加 `article` 这一项。写法见 [服务层](/zh/core/service)。下面路由按「已挂进 services 袋」来写，和脚手架一致。

## 挂上 /articles 并查出数据

新建 `src/routers/article.router.ts`：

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
    params({ id: rule.int() }),
    response({ statusCode: 200, content: articleResponse }),
    response({ statusCode: 404, description: '文章不存在' }),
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
    params({ id: rule.int() }),
    body(articleUpdateBody),
    response({ statusCode: 200, content: articleResponse }),
    response({ statusCode: 404, description: '文章不存在' }),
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

确认 `src/web.ts` 的 `mount` 里有 `routers('./src/routers')`。启动：

```bash
pnpm start
```

终端里应能看到类似 `HTTP server is listening`，端口默认 **3000**。浏览器打开 [http://localhost:3000/articles](http://localhost:3000/articles)，空库时你会看到 `[]`。再创建一篇：

```bash
curl -s -X POST http://localhost:3000/articles \
  -H 'content-type: application/json' \
  -d '{"title":"hello drizzle","content":"first article","tags":["aomex"]}'
```

成功时状态码是 **201**，正文里有 `id`、`title`、`tags` 等字段。再打开 `/articles`，列表里应有刚创建的那一篇。`title` 少于 5 个字符时，接口返回 **422**，不会写库。

## Json 列钉死形状

没挂校验器的普通 `json` 列只接受对象或数组；空串 `''` 算类型错误。`withValidator` 把 aomex 规则挂到列上。挂上之后，创建 / 查询时悬停 `tags`，你会看到 `string[]`。

校验器推断出的类型必须能放进该列当前允许的值，并且顶层是非空值。可空、能不能省略，仍由 `.notNull()` / 默认可空决定。不要在校验器上再叠 `optional()` / `nullable()` 去假装列可空。

普通 json 列：挂上的规则**替换**默认的「对象或数组」。其它列类型：挂上的规则和列自带规则一起生效——例如 `text` 仍先当字符串，再过你的 enum。

PostgreSQL 示例（文件仍放 `src/models/`）：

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

先配好列再包：

```typescript
tags: withValidator(json().notNull(), rule.array(rule.string())),
```

不要先 `withValidator(json(), …)` 再在外面补 `.notNull()`。改完模型后，重新看 `drizzleInput` / `drizzleOutput` 的推断；只改表、不改 schema 派生时，HTTP 校验仍是旧的。

## 枚举收成 drizzleEnum

表上的 `pgEnum`、MySQL / SingleStore 的 enum builder，或带 `enumValues` 的对象，可以收成单字段 `rule.enum`，不必再抄一份字面量：

```typescript
import { drizzleEnum } from '@aomex/drizzle';
import { pgEnum } from 'drizzle-orm/pg-core';

export const mood = pgEnum('mood', ['sad', 'ok', 'happy']);
export const moodRule = drizzleEnum(mood);
```

这时 `moodRule` 只接受 `'sad' | 'ok' | 'happy'`。列已经是 enum 时，`drizzleInput` / `drizzleOutput` 里该字段本来就会按枚举校验；`drizzleEnum` 用在「只要这一个字段、不想整表 pick」的路由上。

## 事务里继续用原客户端

Drizzle 开事务时，回调会给你一个事务客户端。若 Service 仍 `import { db }` 去写库，却用的是**没包装过**的客户端，写入会落到事务外面——一半提交、一半回滚。常见做法是把事务客户端一路传进每个 Service。

导出时已经包了 `withDrizzleTransactionContext` 之后：在 `transaction` 进行期间，再通过模块级的 `db` 查询，会自动进入**当前这笔事务**。事务里继续用模块级客户端，不必传 `tx`。

```typescript
import { db } from '@/services/drizzle.service';
import { articleModel } from '@/models/article.model';
import { writeAudit } from '@/services/audit.service';

await db.transaction(async () => {
  await db.insert(articleModel).values(row); // [!code highlight]
  await writeAudit(row.title);
});
```

`writeAudit` 里面继续 `import { db }` 写库即可，函数签名里不用再收一个 `tx`。`row` 换成你自己要插入的那一行。

::: warning
不要在事务回调里用 `setTimeout` 把写库推到回调返回之后。回调已经结束，事务可能已经提交或回滚，延后的写入时机很难控。写库放在回调里 `await` 做完。
:::

已经打开的事务里，`transaction` 的参数必须是**回调函数**；嵌套也用回调：

```typescript
await db.transaction(async () => {
  await db.transaction(async () => { // [!code highlight]
    await db.insert(articleModel).values(row);
  });
});
```

事务进行中不要去 `pool.end()`，也不要关掉数据库连接。SQLite 同步驱动的 `transaction` 可能直接返回值而不是 Promise，包装后仍按该驱动原来的同步 / 异步用法来。业务代码始终 `import` 组合根导出的那一份客户端。

## 唯一键冲突收成 409

创建或更新撞到唯一约束或主键冲突时，驱动原文常带 SQL、参数。直接冒到客户端既难看也不安全。

把 `drizzleUniqueConstraint()` 挂在会写库的路由上：本页是 `POST /` 和 `PATCH /:id`。如果更新走 PUT，就挂在 PUT 上。GET 只读，不会撞唯一键，不必挂。挂在 `Router({ mount })` 上会套到这个文件里每一条路由，GET 也会经过这一层。下游继续往外抛的这类冲突会被换成固定错误。客户端看到 HTTP **409**，文案默认是「记录已存在」（或你传入的字符串）。其它错误原样继续抛。

打开本页前面写好的 `src/routers/article.router.ts`，按下面改。减号是原来的行，加号是新加上的：

```typescript
// src/routers/article.router.ts
import { rule } from '@aomex/common';
import { drizzleUniqueConstraint } from '@aomex/drizzle'; // [!code ++]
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

router.post('/', {
  mount: [
    drizzleUniqueConstraint(), // [!code ++]
    body(articleCreateBody),
    response({
      statusCode: 201,
      content: articleResponse,
    }),
    response({ statusCode: 409 }), // [!code ++]
  ],
  action: async (ctx) => {
    const article = await services.article.createArticle(ctx.body);
    ctx.send(201, article);
  },
});

router.get('/:id', {
  mount: [
    params({ id: rule.int() }),
    response({ statusCode: 200, content: articleResponse }),
    response({ statusCode: 404, description: '文章不存在' }),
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
    drizzleUniqueConstraint(), // [!code ++]
    params({ id: rule.int() }),
    body(articleUpdateBody),
    response({ statusCode: 200, content: articleResponse }),
    response({ statusCode: 404, description: '文章不存在' }),
    response({ statusCode: 409 }), // [!code ++]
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

想改对外文案时传入字符串。空串也会按你传入的用，不会退回默认句。同样挂在 POST / PATCH（或 PUT）上：

```typescript
router.post('/', {
  mount: [
    drizzleUniqueConstraint('标题已被占用'),
    body(articleCreateBody),
    response({
      statusCode: 201,
      content: articleResponse,
    }),
    response({ statusCode: 409 }),
  ],
  action: async (ctx) => {
    const article = await services.article.createArticle(ctx.body);
    ctx.send(201, article);
  },
});
```

只处理**继续向外抛**的冲突。action / Service 里 `try/catch` 接住了，这个中间件就看不到。

业务里自己判断是不是原始的唯一冲突，用 `isDuplicateKey`。中间件已经改写过的错误，用 `instanceof DrizzleUniqueConstraintError`——`isDuplicateKey` 不会把它当成原始冲突：

```typescript
import { isDuplicateKey, DrizzleUniqueConstraintError } from '@aomex/drizzle';
import { services } from '@/services';

try {
  await services.article.createArticle(data);
} catch (error) {
  if (isDuplicateKey(error)) {
    throw new DrizzleUniqueConstraintError('标题已被占用', error);
  }
  throw error;
}
```

OpenAPI 要露出 409，须像上面一样用 `response({ statusCode: 409 })` 显式声明。错误形状可以借用全局 [错误格式](/zh/web/errors)。没挂中间件时，唯一冲突可能变成 500，并且把数据库原文带出去。

事务包装不必挂到 `WebApp.mount`。要把唯一冲突收成 409，把 `drizzleUniqueConstraint()` 挂在会写入的 POST / PATCH（或 PUT）上。

## 改表之后动哪些文件

| 你改了什么                         | 接下来做什么                                                                |
| ---------------------------------- | --------------------------------------------------------------------------- |
| `src/models/*.model.ts` 增删列     | `npx drizzle-kit push`，再改 `src/schemas/*.schema.ts` 的 `pick` / `extend` |
| Json 要钉形状                      | 先配好列，再 `withValidator`                                                |
| `drizzle-orm` 升到 1.x 或低于 0.45 | 停下来，peer 要求 `>=0.45.0 <1`                                             |
| 路由上的 schema 变了               | 再跑一遍 [生成OpenAPI](/zh/openapi/)                                        |

另外两套 ORM 见 [Prisma](/zh/orm/prisma) · [Mongoose](/zh/orm/mongoose)。字段怎么从 schema 派生，见 [schema 派生](/zh/validators/schema)。
