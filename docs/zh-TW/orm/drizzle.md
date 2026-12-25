---
outline: deep
---

# Drizzle

Drizzle 是一套 TypeScript ORM：你用程式碼寫出 SQL 表，再按這些表查詢、插入、更新。寫法貼近 SQL，支援 MySQL、PostgreSQL、SQLite 等。表怎麼定義、查詢怎麼寫、遷移怎麼跑，看 [Drizzle 官方文件](https://orm.drizzle.team/docs/overview)。

SQL 專案裡常見痛點是：**表已經用 Drizzle 定義了，HTTP 入參 / 出參還要再手寫一份 schema**，列一改兩處飄。`@aomex/drizzle` 按表物件生成 `drizzleInput` / `drizzleOutput`，並提供事務上下文和唯一鍵衝突處理——本頁從建表、掛路由，一直帶到 Json 收緊、事務和 409。

需要 `drizzle-orm` **0.45.0 及以上、小於 1**。驅動按庫選：`mysql2`、`postgres`、`better-sqlite3` 等。

```bash
pnpm add @aomex/drizzle drizzle-orm
# MySQL 示例再加驅動：
pnpm add mysql2
```

## 定義表

先按 Drizzle 慣例寫出表，檔案放在 `src/models/`，檔名 `xxx.model.ts`。腳手架根目錄的 `drizzle.config.ts` 會掃這些檔案。`json` 列預設很寬鬆（物件或陣列都能過）；要把形狀釘死，用下面的 [`withValidator`](#json-列釘死形狀)。自增主鍵、帶預設值的列，寫入時可以省略——生成規則見下一節。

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

`.notNull()`、`.default()`、`.array()` 都寫在列上，再包 `withValidator`。順序反了，列配置可能掛不上。

## 從模型生成校驗

在 `src/schemas/article.schema.ts` 裡按表生成寫入 / 讀出兩份 schema，再按介面 `pick` / `extend` / `partial`。`drizzleInput` / `drizzleOutput` 返回的是普通 schema，鏈式方法和 [schema](/zh-TW/validators/schema) 相同。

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

寫入行（`drizzleInput`）：

- 有預設值，或列可空：欄位 optional，客戶端可以不傳。
- 列可空：再加 nullable，可以顯式傳 `null`。
- `generatedAlways` / identity always 的列：**不進寫入 schema**，客戶端傳了也不會出現在推斷裡。

讀出行（`drizzleOutput`）：列都在；可空列是 `T | null`，型別上不能缺成 `undefined`。檢視也可以交給 `drizzleOutput`；`drizzleInput` 只收表。

這時建立介面的 `ctx.body.title` 已是 trim 後的 string；PATCH 用 `articleUpdateBody` 後各欄位變成可選。

## 掛到路由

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

改表之後改模型、再派生 schema，路由引用不必手抄列型別。忘了改 `withValidator` 或 `pick` 列表時，新列不會自動出現在建立 body 裡。

## Json 列釘死形狀

未掛校驗器的普通 `json` / `jsonb` 只接受物件或陣列；空串 `''` 算型別錯誤，不會被 optional 收成「沒傳」。`withValidator` 把 aomex 規則掛到列上，並用 `$type` 注入推斷：建立 / 查詢時懸停 `tags`，會看到 `string[]` 而不是 `unknown`。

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

校驗器的推斷必須能賦給該列當前的 data，頂層是非空值。可空、能不能省略，仍由 `.notNull()` / 預設可空決定，不要在校驗器上再疊 `optional()` / `nullable()` 去「假裝」列可空。

普通 json 列：掛上的規則**替換**預設的「物件或陣列」。其它列型別：掛上的規則和列自帶規則疊成 allOf——例如 text 仍先當字串，再過你的 enum。

先 `.notNull()` 再 `withValidator`：

```typescript
// [!code --]
tags: withValidator(json(), rule.array(rule.string())).notNull(),
// [!code ++]
tags: withValidator(json().notNull(), rule.array(rule.string())),
```

## 列舉：drizzleEnum

表上的 `pgEnum`、MySQL / SingleStore 的 enum builder，或帶 `enumValues` 的物件，可以收成單欄位 `rule.enum`，不必再抄一份字面量：

```typescript
import { drizzleEnum } from '@aomex/drizzle';
import { pgEnum } from 'drizzle-orm/pg-core';

export const mood = pgEnum('mood', ['sad', 'ok', 'happy']);
export const moodRule = drizzleEnum(mood); // [!code highlight]
// 推斷為 'sad' | 'ok' | 'happy'
```

列已經是 enum 時，`drizzleInput` / `drizzleOutput` 裡該欄位本來就會按列舉校驗；`drizzleEnum` 用在「只要這一個欄位、不想整表 pick」的路由上。

## 事務裡繼續用原客戶端：withDrizzleTransactionContext

Drizzle 互動式事務的回撥會給你一個 `tx`。若 Service 仍 `import { db }` 去寫庫，查詢會落到**事務外**的連線上——半截已提交、半截回滾。通常要把 `tx` 一路傳下去。

組合根匯出客戶端時包一層 `withDrizzleTransactionContext`：之後在 `transaction` 進行期間，再通過這份代理訪問查詢方法，會自動進**當前事務客戶端**，不必把 `tx` 層層下傳。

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

業務裡照常開事務。以前要把 `tx` 一路傳進 Service；包過後回撥裡繼續用模組級 `db` 即可（內部再 import 同一份也會進事務）：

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

回撥拿到的代理釘在這次事務上：上面的 `transaction` 會進巢狀事務（savepoint）。內層失敗被外層接住後，後續查詢仍走外層事務。事務客戶端沒有 `transaction` 方法時直接失敗，不會悄悄跑到事務外。

⚠️ 不要在事務回撥裡用 `setTimeout` 延後寫庫：登記時進了非同步上下文，回撥返回後跑起來仍綁在**當時**那筆事務上，提交時機和錯誤邊界都難控。寫庫在回撥裡 `await` 做完：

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

⚠️ 已開啟的事務裡，`transaction` 的引數必須是**回撥函式**；巢狀也用回撥，不要傳別的形態。

事務進行中，只有根客戶端才有的方法（例如底層連線的 `end` / `close`）會直接失敗，不會改走事務外的客戶端。每個客戶端各自一份上下文；同一份客戶端重複包裝，返回的仍是同一個代理。

SQLite 同步驅動的 `transaction` 可能直接返回值而不是 Promise，包裝後保持原樣，按該驅動原來的同步 / 非同步用法來。

## 唯一鍵衝突：drizzleUniqueConstraint

建立 / 更新撞到唯一約束或主鍵衝突時，驅動錯誤往往包在 Drizzle 的 `cause` 上，原文常帶 SQL、引數甚至敏感片段。直接冒到客戶端既難看也不安全。

掛上 `drizzleUniqueConstraint()`：下游繼續往外拋的唯一衝突會被換成 `DrizzleUniqueConstraintError`——HTTP **409**、`expose: true`、文案固定（預設「記錄已存在」，或你傳入的字串），原來的錯誤留在 `cause`。其它錯誤原樣繼續拋。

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

想改對外文案時傳字串；空串也會按你傳入的用，不會回落到預設句：

```typescript
mount: [drizzleUniqueConstraint('標題已被佔用')],
```

只處理**繼續向外拋**的衝突。action / Service 裡 `try/catch` 接住了就不會進這個中介軟體。識別範圍覆蓋 PostgreSQL（`23505`）、MySQL（`ER_DUP_ENTRY` / `errno` 1062）、SQLite 唯一 / 主鍵約束；0.45 起驅動錯誤在 `cause` 上也能認到。

業務側自己判斷是否唯一衝突時用 `isDuplicateKey`（沿 `cause` 有限深度看錯誤碼，不用 `instanceof`）。中介軟體改寫後的錯誤請用 `instanceof DrizzleUniqueConstraintError`——`isDuplicateKey` **不會**認它：

```typescript
import { isDuplicateKey, DrizzleUniqueConstraintError } from '@aomex/drizzle';

try {
  await createArticle(data);
} catch (error) {
  if (isDuplicateKey(error)) {
    // 自行換文案 / 返回業務結果；接住後中介軟體看不到這次衝突
    throw new DrizzleUniqueConstraintError('標題已被佔用', error);
  }
  throw error;
}
```

OpenAPI 要露出 409，須像上面一樣用 `response({ statusCode: 409 })` 顯式宣告（可與全域性 [formatError](/zh-TW/web/errors) 借用錯誤形狀）。

事務包裝不必掛 `WebApp.mount`。要把唯一鍵衝突收成 409，用上面的 `drizzleUniqueConstraint()` 掛在路由或應用上。

## 匯出一覽

| 匯出 | 路由裡常見用法 |
| --- | --- |
| `drizzleInput` | 按表生成寫入 schema，再 `pick` / `extend` |
| `drizzleOutput` | `response({ content })`；表或檢視 |
| `drizzleEnum` | 和表列舉對齊的單欄位規則 |
| `withValidator` | Json / 列上釘 aomex 規則與推斷 |
| `withDrizzleTransactionContext` | 包裝客戶端，事務內再訪問原客戶端會自動進當前事務 |
| `drizzleUniqueConstraint` | 掛在路由 / 應用上，把冒出的唯一衝突換成 409 固定文案 |
| `isDuplicateKey` | 業務側判斷原始唯一鍵衝突（不認中介軟體改寫後的錯誤） |
| `DrizzleUniqueConstraintError` | 中介軟體丟擲的 409 錯誤；改寫後用 `instanceof` 識別 |

## 相關

- [Drizzle 官方文件](https://orm.drizzle.team/docs/overview)
- [驗證器總覽](/zh-TW/validators/)
- [schema 派生](/zh-TW/validators/schema)
- [Prisma](/zh-TW/orm/prisma)（同一類問題的 Prisma 接法）
- [Mongoose](/zh-TW/orm/mongoose)
- [錯誤處理](/zh-TW/web/errors)
- [生成OpenAPI](/zh-TW/openapi/)
