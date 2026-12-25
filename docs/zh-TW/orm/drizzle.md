---
outline: deep
---

# Drizzle

[Drizzle](https://orm.drizzle.team/docs/overview) 是一套 TypeScript ORM：你用程式碼寫出 SQL 表，再按這些表查詢、插入、更新。寫法貼近 SQL，支援 MySQL、PostgreSQL、SQLite 等。表怎麼定義、查詢怎麼寫、遷移怎麼跑，看 [Drizzle 官方文件](https://orm.drizzle.team/docs/overview)。

表已經用 Drizzle 定義了，HTTP 入參和出參還要再手寫一份校驗的話，列一改兩處就會對不上。`@aomex/drizzle` 按表物件生成寫入用的 `drizzleInput(table)`、讀出用的 `drizzleOutput(table | view)`，並提供事務包裝和唯一鍵衝突處理。

本頁用 MySQL 把 `article` 表建起來，再掛 `/articles`。推庫、啟動之後，開啟這個地址應能看到 JSON；空庫時是 `[]`。建立撞到唯一鍵時，客戶端看到 **409** 和固定文案。`@aomex/drizzle` 要求 `drizzle-orm` 為 **`>=0.45.0 <1`**。低於 0.45 或升到 1.x 會對不上 peer，安裝或型別會報錯。

還沒有能啟動的 aomex 專案時，先走 [快速安裝](/zh-TW/starting/installation)。路由、`body()`、`response()` 還不熟時，先看 [介面路由](/zh-TW/web/router) · [請求實體](/zh-TW/web/body) · [約束響應](/zh-TW/web/response)。本頁示例跟腳手架的 MySQL 專案一致，完整可對照 `create-aomex` 生成的 Drizzle + MySQL 模板。本機或 Docker 裡還需要一臺 MySQL，連線串稍後寫進 `.env` 的 `DATABASE_URL`。腳手架建立時若選了 Drizzle，下面這些檔案多半已經在專案裡。

## 安裝 Drizzle

在**專案根目錄**執行（MySQL 示例）：

```bash
pnpm add @aomex/drizzle drizzle-orm mysql2
pnpm add -D drizzle-kit
```

`drizzle-kit` 用來把表推到資料庫。換 PostgreSQL 時裝 `postgres`，換 SQLite 時裝 `better-sqlite3`，並改後面的表定義 import。版本請落在 `drizzle-orm` `>=0.45.0 <1`。

## 配好連線和 drizzle.config.ts

把 `.env` 裡的 `DATABASE_URL` 改成你的庫：

```bash
DATABASE_URL=mysql://root:abcde@localhost:3306/snapshot-demo
```

專案根如果還沒有 `drizzle.config.ts`，新建一份。它告訴 drizzle-kit：表文件在 `src/models/*.model.ts`。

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

`schema` 路徑和真實檔案對不上時，後面 `push` 會找不到表。方言寫成 `postgresql` / `sqlite` 時，要和實際資料庫一致。

## 定義 article 表

表文件放在 `src/models/`，檔名 `xxx.model.ts`。自增主鍵、帶預設值的列，寫入時可以省略。`json` 列預設很寬鬆；要把形狀釘死，用 `withValidator`。

**先**把 `.notNull()`、`.default()`、`.array()` 寫在列上，**再**包 `withValidator`。順序反了，列配置可能掛不上。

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

## 把表推到本地庫

在專案根目錄執行：

```bash
npx drizzle-kit push
```

成功後 MySQL 裡會出現 `article` 表。連不上庫、或 `DATABASE_URL` 寫錯時，這一步會失敗，後面的介面也查不到資料。

## 從模型生成校驗

新建 `src/schemas/article.schema.ts`。`drizzleInput(articleModel)` 生成寫入規則，`drizzleOutput(articleModel)` 生成讀出規則。返回的是普通 schema，鏈式方法和 [schema](/zh-TW/validators/schema) 相同。檢視只能交給 `drizzleOutput`；`drizzleInput` 只收表。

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

寫入行（`drizzleInput`）：

- 有預設值，或列可空：欄位 optional，客戶端可以不傳。
- 列可空：再加 nullable，可以顯式傳 `null`。
- 資料庫始終生成的列（例如 identity always）：**不進寫入 schema**，客戶端傳了也不會出現在推斷裡。

讀出行（`drizzleOutput`）：列都在；可空列是 `T | null`，型別上不能缺成 `undefined`。

這時建立介面的 `ctx.body.title` 已是 trim 後的 string；PATCH 用 `articleUpdateBody` 後各欄位變成可選。`pick` 漏了新列時，建立介面不會收這個欄位。

## 匯出資料庫客戶端

新建或開啟 `src/services/drizzle.service.ts`。組合根裡建好 Drizzle 客戶端，再用 `withDrizzleTransactionContext` 包一層後匯出。這樣後面開事務時，Service 繼續用這份 `db` 即可，不必把事務客戶端層層往下傳。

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

沒有 `src/configs` 時，可以把連線串暫時寫成 `process.env.DATABASE_URL`。包裝必須發生在匯出之前：業務裡如果自己再 `drizzle(...)` 一份，事務裡用那份新例項，寫入不會進當前事務。

## 查庫放到 Service

業務 SQL 不要堆在路由 `action` 裡。新建 `src/services/article.service.ts`：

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

若專案用 `combineServices`，開啟 `src/services/index.ts`，把 `article` 加進袋裡。腳手架裡通常已經有 `passport`，不要刪：

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';

export const services = await combineServices({
  passport: () => import('./passport.service.js'),
  article: () => import('./article.service.js'), // [!code ++]
});
```

袋裡已有別的服務時，只追加 `article` 這一項。寫法見 [服務層](/zh-TW/core/service)。下面路由按「已掛進 services 袋」來寫，和腳手架一致。

## 掛上 /articles 並查出資料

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

確認 `src/web.ts` 的 `mount` 裡有 `routers('./src/routers')`。啟動：

```bash
pnpm start
```

終端裡應能看到類似 `HTTP server is listening`，埠預設 **3000**。瀏覽器開啟 [http://localhost:3000/articles](http://localhost:3000/articles)，空庫時你會看到 `[]`。再建立一篇：

```bash
curl -s -X POST http://localhost:3000/articles \
  -H 'content-type: application/json' \
  -d '{"title":"hello drizzle","content":"first article","tags":["aomex"]}'
```

成功時狀態碼是 **201**，正文裡有 `id`、`title`、`tags` 等欄位。再開啟 `/articles`，列表裡應有剛建立的那一篇。`title` 少於 5 個字元時，介面返回 **422**，不會寫庫。

## Json 列釘死形狀

沒掛校驗器的普通 `json` 列只接受物件或陣列；空串 `''` 算型別錯誤。`withValidator` 把 aomex 規則掛到列上。掛上之後，建立 / 查詢時懸停 `tags`，你會看到 `string[]`。

校驗器推斷出的型別必須能放進該列當前允許的值，並且頂層是非空值。可空、能不能省略，仍由 `.notNull()` / 預設可空決定。不要在校驗器上再疊 `optional()` / `nullable()` 去假裝列可空。

普通 json 列：掛上的規則**替換**預設的「物件或陣列」。其它列型別：掛上的規則和列自帶規則一起生效——例如 `text` 仍先當字串，再過你的 enum。

PostgreSQL 示例（檔案仍放 `src/models/`）：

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

不要先 `withValidator(json(), …)` 再在外面補 `.notNull()`。改完模型後，重新看 `drizzleInput` / `drizzleOutput` 的推斷；只改表、不改 schema 派生時，HTTP 校驗仍是舊的。

## 列舉收成 drizzleEnum

表上的 `pgEnum`、MySQL / SingleStore 的 enum builder，或帶 `enumValues` 的物件，可以收成單欄位 `rule.enum`，不必再抄一份字面量：

```typescript
import { drizzleEnum } from '@aomex/drizzle';
import { pgEnum } from 'drizzle-orm/pg-core';

export const mood = pgEnum('mood', ['sad', 'ok', 'happy']);
export const moodRule = drizzleEnum(mood);
```

這時 `moodRule` 只接受 `'sad' | 'ok' | 'happy'`。列已經是 enum 時，`drizzleInput` / `drizzleOutput` 裡該欄位本來就會按列舉校驗；`drizzleEnum` 用在「只要這一個欄位、不想整表 pick」的路由上。

## 事務裡繼續用原客戶端

Drizzle 開事務時，回撥會給你一個事務客戶端。若 Service 仍 `import { db }` 去寫庫，卻用的是**沒包裝過**的客戶端，寫入會落到事務外面——一半提交、一半回滾。常見做法是把事務客戶端一路傳進每個 Service。

匯出時已經包了 `withDrizzleTransactionContext` 之後：在 `transaction` 進行期間，再通過模組級的 `db` 查詢，會自動進入**當前這筆事務**。事務裡繼續用模組級客戶端，不必傳 `tx`。

```typescript
import { db } from '@/services/drizzle.service';
import { articleModel } from '@/models/article.model';
import { writeAudit } from '@/services/audit.service';

await db.transaction(async () => {
  await db.insert(articleModel).values(row); // [!code highlight]
  await writeAudit(row.title);
});
```

`writeAudit` 裡面繼續 `import { db }` 寫庫即可，函式簽名裡不用再收一個 `tx`。`row` 換成你自己要插入的那一行。

::: warning
不要在事務回撥裡用 `setTimeout` 把寫庫推到回撥返回之後。回撥已經結束，事務可能已經提交或回滾，延後的寫入時機很難控。寫庫放在回撥裡 `await` 做完。
:::

已經開啟的事務裡，`transaction` 的引數必須是**回撥函式**；巢狀也用回撥：

```typescript
await db.transaction(async () => {
  await db.transaction(async () => { // [!code highlight]
    await db.insert(articleModel).values(row);
  });
});
```

事務進行中不要去 `pool.end()`，也不要關掉資料庫連線。SQLite 同步驅動的 `transaction` 可能直接返回值而不是 Promise，包裝後仍按該驅動原來的同步 / 非同步用法來。業務程式碼始終 `import` 組合根匯出的那一份客戶端。

## 唯一鍵衝突收成 409

建立或更新撞到唯一約束或主鍵衝突時，驅動原文常帶 SQL、引數。直接冒到客戶端既難看也不安全。

把 `drizzleUniqueConstraint()` 掛在會寫庫的路由上：本頁是 `POST /` 和 `PATCH /:id`。如果更新走 PUT，就掛在 PUT 上。GET 只讀，不會撞唯一鍵，不必掛。掛在 `Router({ mount })` 上會套到這個檔案裡每一條路由，GET 也會經過這一層。下游繼續往外拋的這類衝突會被換成固定錯誤。客戶端看到 HTTP **409**，文案預設是「記錄已存在」（或你傳入的字串）。其它錯誤原樣繼續拋。

開啟本頁前面寫好的 `src/routers/article.router.ts`，按下面改。減號是原來的行，加號是新加上的：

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

想改對外文案時傳入字串。空串也會按你傳入的用，不會退回預設句。同樣掛在 POST / PATCH（或 PUT）上：

```typescript
router.post('/', {
  mount: [
    drizzleUniqueConstraint('標題已被佔用'),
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

只處理**繼續向外拋**的衝突。action / Service 裡 `try/catch` 接住了，這個中介軟體就看不到。

業務裡自己判斷是不是原始的唯一衝突，用 `isDuplicateKey`。中介軟體已經改寫過的錯誤，用 `instanceof DrizzleUniqueConstraintError`——`isDuplicateKey` 不會把它當成原始衝突：

```typescript
import { isDuplicateKey, DrizzleUniqueConstraintError } from '@aomex/drizzle';
import { services } from '@/services';

try {
  await services.article.createArticle(data);
} catch (error) {
  if (isDuplicateKey(error)) {
    throw new DrizzleUniqueConstraintError('標題已被佔用', error);
  }
  throw error;
}
```

OpenAPI 要露出 409，須像上面一樣用 `response({ statusCode: 409 })` 顯式宣告。錯誤形狀可以借用全域性 [錯誤格式](/zh-TW/web/errors)。沒掛中介軟體時，唯一衝突可能變成 500，並且把資料庫原文帶出去。

事務包裝不必掛到 `WebApp.mount`。要把唯一衝突收成 409，把 `drizzleUniqueConstraint()` 掛在會寫入的 POST / PATCH（或 PUT）上。

## 改表之後動哪些檔案

| 你改了什麼                         | 接下來做什麼                                                                |
| ---------------------------------- | --------------------------------------------------------------------------- |
| `src/models/*.model.ts` 增刪列     | `npx drizzle-kit push`，再改 `src/schemas/*.schema.ts` 的 `pick` / `extend` |
| Json 要釘形狀                      | 先配好列，再 `withValidator`                                                |
| `drizzle-orm` 升到 1.x 或低於 0.45 | 停下來，peer 要求 `>=0.45.0 <1`                                             |
| 路由上的 schema 變了               | 再跑一遍 [生成OpenAPI](/zh-TW/openapi/)                                        |

另外兩套 ORM 見 [Prisma](/zh-TW/orm/prisma) · [Mongoose](/zh-TW/orm/mongoose)。欄位怎麼從 schema 派生，見 [schema 派生](/zh-TW/validators/schema)。
