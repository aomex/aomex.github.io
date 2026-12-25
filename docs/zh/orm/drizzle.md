---
outline: deep
---

# Drizzle

Drizzle 是一套 TypeScript ORM：你用代码写出 SQL 表，再按这些表查询、插入、更新。写法贴近 SQL，支持 MySQL、PostgreSQL、SQLite 等。表怎么定义、查询怎么写、迁移怎么跑，看 [Drizzle 官方文档](https://orm.drizzle.team/docs/overview)。

SQL 项目里常见痛点是：**表已经用 Drizzle 定义了，HTTP 入参 / 出参还要再手写一份 schema**，列一改两处飘。`@aomex/drizzle` 按表对象生成 `drizzleInput` / `drizzleOutput`，并提供事务上下文和唯一键冲突处理——本页从建表、挂路由，一直带到 Json 收紧、事务和 409。

需要 `drizzle-orm` **0.45.0 及以上、小于 1**。驱动按库选：`mysql2`、`postgres`、`better-sqlite3` 等。

```bash
pnpm add @aomex/drizzle drizzle-orm
# MySQL 示例再加驱动：
pnpm add mysql2
```

## 定义表

先按 Drizzle 惯例写出表，文件放在 `src/models/`，文件名 `xxx.model.ts`。脚手架根目录的 `drizzle.config.ts` 会扫这些文件。`json` 列默认很宽松（对象或数组都能过）；要把形状钉死，用下面的 [`withValidator`](#json-列钉死形状)。自增主键、带默认值的列，写入时可以省略——生成规则见下一节。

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

`.notNull()`、`.default()`、`.array()` 都写在列上，再包 `withValidator`。顺序反了，列配置可能挂不上。

## 从模型生成校验

在 `src/schemas/article.schema.ts` 里按表生成写入 / 读出两份 schema，再按接口 `pick` / `extend` / `partial`。`drizzleInput` / `drizzleOutput` 返回的是普通 schema，链式方法和 [schema](/zh/validators/schema) 相同。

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

写入行（`drizzleInput`）：

- 有默认值，或列可空：字段 optional，客户端可以不传。
- 列可空：再加 nullable，可以显式传 `null`。
- `generatedAlways` / identity always 的列：**不进写入 schema**，客户端传了也不会出现在推断里。

读出行（`drizzleOutput`）：列都在；可空列是 `T | null`，类型上不能缺成 `undefined`。视图也可以交给 `drizzleOutput`；`drizzleInput` 只收表。

这时创建接口的 `ctx.body.title` 已是 trim 后的 string；PATCH 用 `articleUpdateBody` 后各字段变成可选。

## 挂到路由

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

改表之后改模型、再派生 schema，路由引用不必手抄列类型。忘了改 `withValidator` 或 `pick` 列表时，新列不会自动出现在创建 body 里。

## Json 列钉死形状

未挂校验器的普通 `json` / `jsonb` 只接受对象或数组；空串 `''` 算类型错误，不会被 optional 收成「没传」。`withValidator` 把 aomex 规则挂到列上，并用 `$type` 注入推断：创建 / 查询时悬停 `tags`，会看到 `string[]` 而不是 `unknown`。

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

校验器的推断必须能赋给该列当前的 data，顶层是非空值。可空、能不能省略，仍由 `.notNull()` / 默认可空决定，不要在校验器上再叠 `optional()` / `nullable()` 去「假装」列可空。

普通 json 列：挂上的规则**替换**默认的「对象或数组」。其它列类型：挂上的规则和列自带规则叠成 allOf——例如 text 仍先当字符串，再过你的 enum。

先 `.notNull()` 再 `withValidator`：

```typescript
// [!code --]
tags: withValidator(json(), rule.array(rule.string())).notNull(),
// [!code ++]
tags: withValidator(json().notNull(), rule.array(rule.string())),
```

## 枚举：drizzleEnum

表上的 `pgEnum`、MySQL / SingleStore 的 enum builder，或带 `enumValues` 的对象，可以收成单字段 `rule.enum`，不必再抄一份字面量：

```typescript
import { drizzleEnum } from '@aomex/drizzle';
import { pgEnum } from 'drizzle-orm/pg-core';

export const mood = pgEnum('mood', ['sad', 'ok', 'happy']);
export const moodRule = drizzleEnum(mood); // [!code highlight]
// 推断为 'sad' | 'ok' | 'happy'
```

列已经是 enum 时，`drizzleInput` / `drizzleOutput` 里该字段本来就会按枚举校验；`drizzleEnum` 用在「只要这一个字段、不想整表 pick」的路由上。

## 事务里继续用原客户端：withDrizzleTransactionContext

Drizzle 交互式事务的回调会给你一个 `tx`。若 Service 仍 `import { db }` 去写库，查询会落到**事务外**的连接上——半截已提交、半截回滚。通常要把 `tx` 一路传下去。

组合根导出客户端时包一层 `withDrizzleTransactionContext`：之后在 `transaction` 进行期间，再通过这份代理访问查询方法，会自动进**当前事务客户端**，不必把 `tx` 层层下传。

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

业务里照常开事务。以前要把 `tx` 一路传进 Service；包过后回调里继续用模块级 `db` 即可（内部再 import 同一份也会进事务）：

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

回调拿到的代理钉在这次事务上：上面的 `transaction` 会进嵌套事务（savepoint）。内层失败被外层接住后，后续查询仍走外层事务。事务客户端没有 `transaction` 方法时直接失败，不会悄悄跑到事务外。

⚠️ 不要在事务回调里用 `setTimeout` 延后写库：登记时进了异步上下文，回调返回后跑起来仍绑在**当时**那笔事务上，提交时机和错误边界都难控。写库在回调里 `await` 做完：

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

⚠️ 已打开的事务里，`transaction` 的参数必须是**回调函数**；嵌套也用回调，不要传别的形态。

事务进行中，只有根客户端才有的方法（例如底层连接的 `end` / `close`）会直接失败，不会改走事务外的客户端。每个客户端各自一份上下文；同一份客户端重复包装，返回的仍是同一个代理。

SQLite 同步驱动的 `transaction` 可能直接返回值而不是 Promise，包装后保持原样，按该驱动原来的同步 / 异步用法来。

## 唯一键冲突：drizzleUniqueConstraint

创建 / 更新撞到唯一约束或主键冲突时，驱动错误往往包在 Drizzle 的 `cause` 上，原文常带 SQL、参数甚至敏感片段。直接冒到客户端既难看也不安全。

挂上 `drizzleUniqueConstraint()`：下游继续往外抛的唯一冲突会被换成 `DrizzleUniqueConstraintError`——HTTP **409**、`expose: true`、文案固定（默认「记录已存在」，或你传入的字符串），原来的错误留在 `cause`。其它错误原样继续抛。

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

想改对外文案时传字符串；空串也会按你传入的用，不会回落到默认句：

```typescript
mount: [drizzleUniqueConstraint('标题已被占用')],
```

只处理**继续向外抛**的冲突。action / Service 里 `try/catch` 接住了就不会进这个中间件。识别范围覆盖 PostgreSQL（`23505`）、MySQL（`ER_DUP_ENTRY` / `errno` 1062）、SQLite 唯一 / 主键约束；0.45 起驱动错误在 `cause` 上也能认到。

业务侧自己判断是否唯一冲突时用 `isDuplicateKey`（沿 `cause` 有限深度看错误码，不用 `instanceof`）。中间件改写后的错误请用 `instanceof DrizzleUniqueConstraintError`——`isDuplicateKey` **不会**认它：

```typescript
import { isDuplicateKey, DrizzleUniqueConstraintError } from '@aomex/drizzle';

try {
  await createArticle(data);
} catch (error) {
  if (isDuplicateKey(error)) {
    // 自行换文案 / 返回业务结果；接住后中间件看不到这次冲突
    throw new DrizzleUniqueConstraintError('标题已被占用', error);
  }
  throw error;
}
```

OpenAPI 要露出 409，须像上面一样用 `response({ statusCode: 409 })` 显式声明（可与全局 [formatError](/zh/web/errors) 借用错误形状）。

事务包装不必挂 `WebApp.mount`。要把唯一键冲突收成 409，用上面的 `drizzleUniqueConstraint()` 挂在路由或应用上。

## 导出一览

| 导出 | 路由里常见用法 |
| --- | --- |
| `drizzleInput` | 按表生成写入 schema，再 `pick` / `extend` |
| `drizzleOutput` | `response({ content })`；表或视图 |
| `drizzleEnum` | 和表枚举对齐的单字段规则 |
| `withValidator` | Json / 列上钉 aomex 规则与推断 |
| `withDrizzleTransactionContext` | 包装客户端，事务内再访问原客户端会自动进当前事务 |
| `drizzleUniqueConstraint` | 挂在路由 / 应用上，把冒出的唯一冲突换成 409 固定文案 |
| `isDuplicateKey` | 业务侧判断原始唯一键冲突（不认中间件改写后的错误） |
| `DrizzleUniqueConstraintError` | 中间件抛出的 409 错误；改写后用 `instanceof` 识别 |

## 相关

- [Drizzle 官方文档](https://orm.drizzle.team/docs/overview)
- [验证器总览](/zh/validators/)
- [schema 派生](/zh/validators/schema)
- [Prisma](/zh/orm/prisma)（同一类问题的 Prisma 接法）
- [Mongoose](/zh/orm/mongoose)
- [错误处理](/zh/web/errors)
- [生成OpenAPI](/zh/openapi/)
