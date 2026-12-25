---
outline: deep
---

# Mongoose

[Mongoose](https://mongoosejs.com/docs/) 用来在 Node.js 里读写 [MongoDB](https://www.mongodb.com/docs/)：你先用 Schema 规定一份文档有哪些字段，编译成 Model 后再增删改查。`@aomex/mongoose` 要求 mongoose **`^9`**。Schema、Model、查询怎么写，看 [Mongoose 官方文档](https://mongoosejs.com/docs/)。

MongoDB 项目里常见的麻烦是：HTTP 入参手写一套校验，Mongoose Schema 再手写一套，字段一改两处对不上。`defineMongooseModel` 用和路由相同的 `rule` 生成 Mongoose Schema，并带上 ObjectId / Decimal128 这类 Mongo 专用校验。

下面会连上 MongoDB、用 `defineMongooseModel` 写出 `article`，再挂 `/articles`。启动后打开这个地址，空库时看到 `[]`，创建成功后正文里是字符串形式的 `id`。复杂索引、Mongoose 中间件、只存在于数据库里的字段，仍要在模型或路由的 `response()` 里自己补。这个包帮你把「rule → Schema → Model」接起来，不会替你裁剪对外 DTO。

还没有能启动的 aomex 项目时，先走 [快速安装](/zh/starting/installation)。路由、`body()`、`response()` 还不熟时，先看 [接口路由](/zh/web/router) · [请求实体](/zh/web/body) · [约束响应](/zh/web/response)。`rule` 还不熟时，先看 [验证器总览](/zh/validators/)。本机或 Docker 里还需要一台 MongoDB，连接串稍后写进 `.env` 的 `DATABASE_URL`。脚手架创建时若选了 Mongoose，下面这些文件多半已经在项目里。

## 装上 Mongoose

在**项目根目录**执行：

```bash
pnpm add @aomex/mongoose mongoose
```

装到 mongoose 8 或更早时，peer 对不上，类型和运行时都可能出问题。

## 连上 MongoDB

把 `.env` 里的 `DATABASE_URL` 改成你的库，例如：

```bash
DATABASE_URL=mongodb://root:abcde@localhost:27017/snapshot-demo?authSource=admin
```

新建或打开 `src/services/mongoose.service.ts`，在应用启动时连接、关停时断开：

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

没有 `src/configs` 时，可以把 `uri` 暂时写成 `process.env.DATABASE_URL`。库没起来、账号密码不对时，`pnpm start` 会在启动阶段失败，接口也查不到数据。

## 用同一套 rule 定义模型

新建 `src/models/article.model.ts`。`schemas` 里写字段规则；嵌套的裸对象会自动收成对象校验，写法与路由 `body({ ... })` 同款。`timestamps`、`indexes`、`versionKey` 以及其它 Schema 选项会交给 Mongoose。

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

`defineMongooseModel` 返回标准 Mongoose Model。创建、查询时悬停文档字段，类型往往能和上面的 rule 对齐。`timestamps: true` 会使用默认的 `createdAt` / `updatedAt`；要改成下划线列名，就写成上面这种对象。

不想关掉乐观锁字段、但要改列名时，把 `versionKey` 写成字符串（例如 `'version'`）。写成 `false` 后，文档里不再有 `__v`。保持默认时，查询结果里仍可能带着 `__v`——对外 JSON 前建议用后文的 `formatMongoResult` 整理。

需要唯一索引时：

```typescript
indexes: [{ fields: { title: 1 }, unique: true }],
```

这个包**不是**中间件，不用挂到 `WebApp.mount`。

## ObjectId 和 Decimal128

ObjectId、Decimal128 不是 `@aomex/common` 自带的。用之前，这份文件必须先 import 过 `@aomex/mongoose`（例如已经 `import { defineMongooseModel }`）。只 `import { rule } from '@aomex/common'` 时，类型和运行时都找不到 `rule.mongoObjectId()`。

```typescript
import { rule } from '@aomex/common';
import '@aomex/mongoose';

const ownerId = rule.mongoObjectId();
const amount = rule.mongoDecimal128();
```

模型字段里也可以直接写：

```typescript
schemas: {
  owner_id: rule.mongoObjectId(),
  price: rule.mongoDecimal128(),
},
```

HTTP 入参里如果客户端传的是字符串，按类型提示决定要不要再 `transform`。自定义规则的写法见 [自定义验证器](/zh/advanced/validator)。

## 路由上继续用同一套字段

`@aomex/mongoose` 不会自动替你生成「创建 body」。模型字段和 HTTP 入参要共用 rule，就抽到 `src/schemas/`，两边一起引用。只定义模型、路由再手写另一套形状时，改字段仍要改两处。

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

模型里的 `title: rule.string()` 只管能不能入库；HTTP 上要更严（最短 5 个字符），在 schema 这一层加。对外响应不要默认把 Mongo 文档原样发出去。

## 把查询结果整理成可发出的 JSON

`formatMongoResult` 把 `find` / `findOne` 得到的文档或 lean 对象收成更适合 `ctx.send` 的 JSON：

- `ObjectId`、`Decimal128` 变成字符串
- 去掉 `__v`
- 默认把 `_id` 改成 `id`

第二个参数传 `true` 时，还会去掉 `id` 以及 `createdAt` / `updatedAt`（及下划线命名），适合只返回业务字段的列表。它**不会**替你去掉密码、内部标记等业务字段；那些仍靠 `response({ content })` 或显式挑选。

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

打开 `src/services/index.ts`，把 `article` 加进袋里。脚手架里通常已经有 `passport` 和 `mongoose.service` 的副作用 import，不要删：

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';
import './mongoose.service.js';

export const services = await combineServices({
  passport: () => import('./passport.service.js'),
  article: () => import('./article.service.js'), // [!code ++]
});
```

写法见 [服务层](/zh/core/service)。查不到时 `formatMongoResult(null)` 得到 `null`，路由里再 `ctx.throw(404)`。

## 挂上 /articles 并查出数据

新建 `src/routers/article.router.ts`。Mongo 的 `_id` 是字符串，路径参数用 `rule.string()`，不要写成 `rule.int()`。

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

若列表只想返回业务字段，按下面改。`response()` 的形状必须和 `formatMongoResult` 实际返回的字段一致：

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

确认 `src/web.ts` 的 `mount` 里有 `routers('./src/routers')`。启动：

```bash
pnpm start
```

终端里应能看到类似 `HTTP server is listening`，端口默认 **3000**。浏览器打开 [http://localhost:3000/articles](http://localhost:3000/articles)，空库时你会看到 `[]`。再创建一篇：

```bash
curl -s -X POST http://localhost:3000/articles \
  -H 'content-type: application/json' \
  -d '{"title":"hello mongoose","content":"first article","tags":["aomex"]}'
```

成功时状态码是 **201**。正文里应看到字符串形式的 `id`（不是 `{ "$oid": "..." }`），以及 `title`、`tags`。再打开 `/articles`，列表里应有刚创建的那一篇。`title` 少于 5 个字符时返回 **422**。没有 `formatMongoResult` 时，浏览器里常见到 `_id`、`__v`，前端按 `id` 取值就会空。

`GET /articles/not-an-id` 时，若 `findById` 因非法 id 抛错，按你项目的错误处理会变成 4xx / 5xx；需要更早拦住时，给 `params.id` 加上更严的规则（例如配合 `rule.mongoObjectId()` 的字符串形态，以类型提示为准）。

## 模型和对外字段各写在哪

| 放哪里                       | 写什么                                 |
| ---------------------------- | -------------------------------------- |
| `src/models/*.model.ts`      | 入库字段、索引、timestamps、versionKey |
| `src/schemas/*.schema.ts`    | HTTP 入参、对外 DTO                    |
| 路由 `body()` / `response()` | 引用上面的 schema                      |
| `formatMongoResult`          | 把文档收成可 JSON 化的对象             |

和 [Prisma](/zh/orm/prisma) / [Drizzle](/zh/orm/drizzle) 不同：这里没有「从 SQL 表生成校验」那一套。rule 要你自己在模型和路由之间共用。
