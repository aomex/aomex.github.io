---
outline: deep
---

# Mongoose

[Mongoose](https://mongoosejs.com/docs/) 用來在 Node.js 裡讀寫 [MongoDB](https://www.mongodb.com/docs/)：你先用 Schema 規定一份文件有哪些欄位，編譯成 Model 後再增刪改查。`@aomex/mongoose` 要求 mongoose **`^9`**。Schema、Model、查詢怎麼寫，看 [Mongoose 官方文件](https://mongoosejs.com/docs/)。

MongoDB 專案裡常見的麻煩是：HTTP 入參手寫一套校驗，Mongoose Schema 再手寫一套，欄位一改兩處對不上。`defineMongooseModel` 用和路由相同的 `rule` 生成 Mongoose Schema，並帶上 ObjectId / Decimal128 這類 Mongo 專用校驗。

下面會連上 MongoDB、用 `defineMongooseModel` 寫出 `article`，再掛 `/articles`。啟動後開啟這個地址，空庫時看到 `[]`，建立成功後正文裡是字串形式的 `id`。複雜索引、Mongoose 中介軟體、只存在於資料庫裡的欄位，仍要在模型或路由的 `response()` 裡自己補。這個包幫你把「rule → Schema → Model」接起來，不會替你裁剪對外 DTO。

還沒有能啟動的 aomex 專案時，先走 [快速安裝](/zh-TW/starting/installation)。路由、`body()`、`response()` 還不熟時，先看 [介面路由](/zh-TW/web/router) · [請求實體](/zh-TW/web/body) · [約束響應](/zh-TW/web/response)。`rule` 還不熟時，先看 [驗證器總覽](/zh-TW/validators/)。本機或 Docker 裡還需要一臺 MongoDB，連線串稍後寫進 `.env` 的 `DATABASE_URL`。腳手架建立時若選了 Mongoose，下面這些檔案多半已經在專案裡。

## 裝上 Mongoose

在**專案根目錄**執行：

```bash
pnpm add @aomex/mongoose mongoose
```

裝到 mongoose 8 或更早時，peer 對不上，型別和執行時都可能出問題。

## 連上 MongoDB

把 `.env` 裡的 `DATABASE_URL` 改成你的庫，例如：

```bash
DATABASE_URL=mongodb://root:abcde@localhost:27017/snapshot-demo?authSource=admin
```

新建或開啟 `src/services/mongoose.service.ts`，在應用啟動時連線、關停時斷開：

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

沒有 `src/configs` 時，可以把 `uri` 暫時寫成 `process.env.DATABASE_URL`。庫沒起來、賬號密碼不對時，`pnpm start` 會在啟動階段失敗，介面也查不到資料。

## 用同一套 rule 定義模型

新建 `src/models/article.model.ts`。`schemas` 裡寫欄位規則；巢狀的裸物件會自動收成物件校驗，寫法與路由 `body({ ... })` 同款。`timestamps`、`indexes`、`versionKey` 以及其它 Schema 選項會交給 Mongoose。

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

`defineMongooseModel` 返回標準 Mongoose Model。建立、查詢時懸停文件欄位，型別往往能和上面的 rule 對齊。`timestamps: true` 會使用預設的 `createdAt` / `updatedAt`；要改成下劃線列名，就寫成上面這種物件。

不想關掉樂觀鎖欄位、但要改列名時，把 `versionKey` 寫成字串（例如 `'version'`）。寫成 `false` 後，文件裡不再有 `__v`。保持預設時，查詢結果裡仍可能帶著 `__v`——對外 JSON 前建議用後文的 `formatMongoResult` 整理。

需要唯一索引時：

```typescript
indexes: [{ fields: { title: 1 }, unique: true }],
```

這個包**不是**中介軟體，不用掛到 `WebApp.mount`。

## ObjectId 和 Decimal128

ObjectId、Decimal128 不是 `@aomex/common` 自帶的。用之前，這份檔案必須先 import 過 `@aomex/mongoose`（例如已經 `import { defineMongooseModel }`）。只 `import { rule } from '@aomex/common'` 時，型別和執行時都找不到 `rule.mongoObjectId()`。

```typescript
import { rule } from '@aomex/common';
import '@aomex/mongoose';

const ownerId = rule.mongoObjectId();
const amount = rule.mongoDecimal128();
```

模型欄位裡也可以直接寫：

```typescript
schemas: {
  owner_id: rule.mongoObjectId(),
  price: rule.mongoDecimal128(),
},
```

HTTP 入參裡如果客戶端傳的是字串，按型別提示決定要不要再 `transform`。自定義規則的寫法見 [自定義驗證器](/zh-TW/advanced/validator)。

## 路由上繼續用同一套欄位

`@aomex/mongoose` 不會自動替你生成「建立 body」。模型欄位和 HTTP 入參要共用 rule，就抽到 `src/schemas/`，兩邊一起引用。只定義模型、路由再手寫另一套形狀時，改欄位仍要改兩處。

新建 `src/schemas/article.schema.ts`：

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

模型裡的 `title: rule.string()` 只管能不能入庫；HTTP 上要更嚴（最短 5 個字元），在 schema 這一層加。對外響應不要預設把 Mongo 文件原樣發出去。

## 把查詢結果整理成可發出的 JSON

`formatMongoResult` 把 `find` / `findOne` 得到的文件或 lean 物件收成更適合 `ctx.send` 的 JSON：

- `ObjectId`、`Decimal128` 變成字串
- 去掉 `__v`
- 預設把 `_id` 改成 `id`

第二個引數傳 `true` 時，還會去掉 `id` 以及 `createdAt` / `updatedAt`（及下劃線命名），適合只返回業務欄位的列表。它**不會**替你去掉密碼、內部標記等業務欄位；那些仍靠 `response({ content })` 或顯式挑選。

新建 `src/services/article.service.ts`：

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

開啟 `src/services/index.ts`，把 `article` 加進袋裡。腳手架裡通常已經有 `passport` 和 `mongoose.service` 的副作用 import，不要刪：

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';
import './mongoose.service.js';

export const services = await combineServices({
  passport: () => import('./passport.service.js'),
  article: () => import('./article.service.js'), // [!code ++]
});
```

寫法見 [服務層](/zh-TW/core/service)。查不到時 `formatMongoResult(null)` 得到 `null`，路由裡再 `ctx.throw(404)`。

## 掛上 /articles 並查出資料

新建 `src/routers/article.router.ts`。Mongo 的 `_id` 是字串，路徑引數用 `rule.string()`，不要寫成 `rule.int()`。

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
    params({ id: rule.string() }),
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

若列表只想返回業務欄位，按下面改。`response()` 的形狀必須和 `formatMongoResult` 實際返回的欄位一致：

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

確認 `src/web.ts` 的 `mount` 裡有 `routers('./src/routers')`。啟動：

```bash
pnpm start
```

終端裡應能看到類似 `HTTP server is listening`，埠預設 **3000**。瀏覽器開啟 [http://localhost:3000/articles](http://localhost:3000/articles)，空庫時你會看到 `[]`。再建立一篇：

```bash
curl -s -X POST http://localhost:3000/articles \
  -H 'content-type: application/json' \
  -d '{"title":"hello mongoose","content":"first article","tags":["aomex"]}'
```

成功時狀態碼是 **201**。正文裡應看到字串形式的 `id`（不是 `{ "$oid": "..." }`），以及 `title`、`tags`。再開啟 `/articles`，列表裡應有剛建立的那一篇。`title` 少於 5 個字元時返回 **422**。沒有 `formatMongoResult` 時，瀏覽器裡常見到 `_id`、`__v`，前端按 `id` 取值就會空。

`GET /articles/not-an-id` 時，若 `findById` 因非法 id 拋錯，按你專案的錯誤處理會變成 4xx / 5xx；需要更早攔住時，給 `params.id` 加上更嚴的規則（例如配合 `rule.mongoObjectId()` 的字串形態，以型別提示為準）。

## 模型和對外欄位各寫在哪

| 放哪裡 | 寫什麼 |
| --- | --- |
| `src/models/*.model.ts` | 入庫欄位、索引、timestamps、versionKey |
| `src/schemas/*.schema.ts` | HTTP 入參、對外 DTO |
| 路由 `body()` / `response()` | 引用上面的 schema |
| `formatMongoResult` | 把文件收成可 JSON 化的物件 |

和 [Prisma](/zh-TW/orm/prisma) / [Drizzle](/zh-TW/orm/drizzle) 不同：這裡沒有「從 SQL 表生成校驗」那一套。rule 要你自己在模型和路由之間共用。
