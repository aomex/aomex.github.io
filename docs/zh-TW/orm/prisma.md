---
outline: deep
---

# Prisma

[Prisma](https://www.prisma.io/docs/orm/v7) 是一套 TypeScript ORM。你在 `prisma/schema.prisma` 裡宣告表和關係，跑 `prisma generate` 得到帶型別的 Client，再用這份 Client 查庫、改庫、做遷移。本頁按 Prisma 7 寫。`@aomex/prisma` 要求 `prisma` / `@prisma/client` 為 `>=7.5.0 <8`。建表、遷移、Client 怎麼查，以 [Prisma ORM 7 官方文件](https://www.prisma.io/docs/orm/v7) 為準。

表已經用 Prisma 聲明瞭，HTTP 入參和出參還要再手寫一份校驗的話，列一改兩處就會對不上。`prisma generate` 時，`@aomex/prisma` 會額外生成 `prismaInput` / `prismaOutput` / `prismaEnum`。沒有 Json、也不藏欄位時，路由可以直接按模型名引用生成物；要收緊 Json、藏密碼時，在業務側用 `omit` / `extend` 派生後再給 `body()` / `response()`。

按下面的順序做：裝依賴、宣告 `article` 表、生成 Client、掛上 `/articles`。全部走通後，瀏覽器開啟這個地址能看到 JSON；空庫時是 `[]`，建立成功是 **201**。建立撞到唯一鍵時，客戶端看到 **409** 和固定文案。還沒有能啟動的 aomex 專案時，先走 [快速安裝](/zh-TW/starting/installation)。路由、`body()`、`response()` 還不熟時，先看 [介面路由](/zh-TW/web/router) · [請求實體](/zh-TW/web/body) · [約束響應](/zh-TW/web/response)。腳手架建立時若選了 Prisma，下面這些檔案多半已經在專案裡。本機或 Docker 裡還需要一臺 MySQL，連線串稍後寫進 `.env` 的 `DATABASE_URL`。

## 裝上 Prisma

在**專案根目錄**執行：

```bash
pnpm add @aomex/prisma @prisma/client @prisma/adapter-mariadb
pnpm add -D prisma
```

表裡有 Json 欄位、並且要讓 Prisma Client 認出具體形狀時，再裝 Json 型別生成器（開發依賴）：

```bash
pnpm add -D prisma-json-types-generator
```

`@prisma/adapter-mariadb` 是 Prisma 7 連 MySQL / MariaDB 用的驅動介面卡。換 PostgreSQL 等庫時，按 [Prisma 官方文件](https://www.prisma.io/docs/orm/v7) 換成對應 adapter 和連線寫法。裝錯 adapter 時，啟動會報連不上或找不到驅動。

## 宣告表和生成器

開啟（沒有就新建）`prisma/schema.prisma`。`generator client` 生成 Prisma Client；`generator aomex` 生成 aomex 校驗；有 Json 時再加 `generator json`。`/// [ArticleTags]` 寫在 Json 欄位**上一行**，給 json 生成器看：Client 裡 `tags` 會對應你後面宣告的 `PrismaJson.ArticleTags`。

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

Prisma 7 的連線串不寫在 `schema.prisma` 裡，而寫在專案根的 `prisma.config.ts`。沒有這個檔案就新建：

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

把 `.env` 裡的 `DATABASE_URL` 改成你的庫，例如：

```bash
DATABASE_URL=mysql://root:abcde@localhost:3306/snapshot-demo
```

`generator aomex` 的 `output` 必須和業務側 import 路徑一致。腳手架預設是 `src/generated/aomex/prisma`。改了目錄卻沒改 import，編譯會找不到模組。

## 生成 Client，並在本地建表

仍在專案根目錄：

```bash
npx prisma generate
```

成功後會出現：

- `src/generated/prisma/`：Prisma Client
- `src/generated/aomex/prisma/`：`prismaInput` / `prismaOutput` / `prismaEnum`

不要手改這兩個目錄。改表後重新 `generate`。腳手架 `pnpm start` 通常也會先跑 generate。

本地第一次建表，可以用：

```bash
npx prisma db push
```

或按官方文件走 `prisma migrate`。庫沒起來、`DATABASE_URL` 寫錯時，這一步會失敗，後面的介面也查不到資料。

生成物裡，**可空只看欄位上的 `?`**。例如 `summary String?`、`tags Json?`：即使別的列寫了 `@default`，可空列在 input / output 裡仍是 `.nullable()`。`@default` 只讓**寫入**可以省略（`.optional()`），不會把列變成不可空。必填且有預設的列（如 `published Boolean @default(false)`），寫入時可以不傳，但不能傳 `null`。

## 把 Client 包一層再匯出

新建或開啟 `src/services/prisma.service.ts`。組合根裡 `new PrismaClient`，再用 `withPrismaTransactionContext` 包一層後匯出。這樣後面開事務時，Service 繼續用這份 `prisma` 即可，不必把事務客戶端層層往下傳。用法見後文「事務裡繼續用原客戶端」。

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

`configs.database` 來自 `DATABASE_URL`。沒有 `src/configs` 時，也可以暫時寫成 `process.env.DATABASE_URL`。包裝必須發生在匯出之前：業務裡如果自己 `new PrismaClient`，事務裡再用那份新例項，寫入不會進當前事務。

## 沒有 Json、也不藏欄位時

`prismaInput` / `prismaOutput` 上每個模型都是按名訪問的：第一次讀 `prismaInput.article` 才生成該表的校驗，之後再讀仍是同一份。不要寫成 `{ ...prismaInput }` 把整表攤開——展開會立刻讀遍所有模型。

無 Json、無敏感欄位時，路由可以這樣引用：

```typescript
import { prismaInput, prismaOutput } from "@/generated/aomex/prisma";

body(prismaInput.article);
response({ statusCode: 201, content: prismaOutput.article });
```

本頁後面的文章表示例有 `tags Json?`，所以會在業務側再派生一層。

## 對齊 Json 形狀

Json 列在生成物裡預設很寬鬆（物件或陣列都能過）。要對齊成「字串陣列」，在 `src/schemas/article.schema.ts` 派生。`PrismaJson.ArticleTags` 必須用同一份規則的 `Validator.Infer` 宣告，不要手寫第二份 interface。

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

這時建立接口裡 `ctx.body.title` 已是 trim 後的 string；`tags` 只能是 `string[] | null | undefined`。忘了 `extend` 對齊時，HTTP 幾乎什麼 Json 都能 POST，Client 卻按具名型別用，型別和執行時會對不上。

其它模型繼續 `prismaInput.user` 這樣按名取。鏈式 `pick` / `omit` / `partial` 見 [schema 派生](/zh-TW/validators/schema)。

## 可空 Json 寫入前轉成資料庫空值

可空 Json（如 `tags Json?`）在 HTTP / 校驗側用 JS 的 `null` 表示「清掉這個欄位」。Prisma 寫入可空 Json 時要的是資料庫空值，直接 `create({ data: ctx.body })` 容易對不上。進庫前對列出的欄位調一次 `nullToDbNull`：值為 `null` 時換成 Prisma 的資料庫空值，其它鍵原樣留下。非 Json 的可空標量（如 `String?`）不必放進這個列表。

```typescript
import { nullToDbNull } from "@aomex/prisma";
import { prisma } from "@/services/prisma.service";

const data = nullToDbNull(ctx.body, ["tags"]);
await prisma.article.create({ data });
```

## 掛上 /articles 並查出資料

新建 `src/routers/article.router.ts`。`routers('./src/routers')` 會掃這個目錄；檔名用 `*.router.ts`，並匯出 `router`。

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
    response({ statusCode: 404, description: "文章不存在" }),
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
    response({ statusCode: 404, description: "文章不存在" }),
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

確認 `src/web.ts` 的 `mount` 裡有 `routers('./src/routers')`。啟動：

```bash
pnpm start
```

終端裡應能看到類似 `HTTP server is listening`，埠預設 **3000**。瀏覽器開啟 [http://localhost:3000/articles](http://localhost:3000/articles)，空庫時你會看到 `[]`。再建立一篇：

```bash
curl -s -X POST http://localhost:3000/articles \
  -H 'content-type: application/json' \
  -d '{"title":"hello prisma","content":"first article","tags":["aomex"]}'
```

成功時狀態碼是 **201**，正文裡有 `id`、`title`、`tags` 等欄位。再開啟 `/articles`，列表裡應有剛建立的那一篇。`title` 少於 5 個字元時，介面返回 **422**，不會寫庫。連不上庫時，`pnpm start` 或第一次請求會報錯。

## 藏掉不該進出的欄位

建立時不要讓客戶端傳 `id`、`created_at`，出參不要帶密碼，都在業務側對**按名取出的那一份**做 `omit` / `extend`。同樣不要攤開整表。

假設表上還有 `password` 列，可以這樣派生：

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

路由繼續 `body(userInput)`、`response({ content: userOutput })`。忘了 `omit('password')` 時，列表介面會把密碼雜湊發給瀏覽器。

## 表列舉直接用 prismaEnum

表裡有 Prisma `enum` 時，`prisma generate` 會在 `prismaEnum` 裡匯出同名常量陣列。路由上和手寫 `rule.enum(['a', 'b'])` 一樣用——優先引用生成物，不要再抄一份字面量。

```typescript
// schema.prisma 裡有 enum Language { Typescript Javascript }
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

只改某一個列舉欄位時，也可以 `body(prismaInput.user.pick('lang'))`。改了 schema 裡的 enum 卻忘了 `prisma generate`，`prismaEnum.Language` 仍是舊列表。上面的 `updateUserLang` 換成你自己的寫庫函式。

## 事務裡繼續用原客戶端

Prisma 開事務時，回撥會給你一個事務客戶端。若 Service 仍 `import { prisma }` 去寫庫，卻用的是**沒包裝過**的客戶端，寫入會落到事務外面——一半提交、一半回滾。常見做法是把事務客戶端一路傳進每個 Service。

匯出時已經包了 `withPrismaTransactionContext` 之後：在 `$transaction` 進行期間，再通過模組級的 `prisma` 訪問模型，會自動進入**當前這筆事務**。事務裡繼續用模組級客戶端，不必傳 `tx`。回撥引數裡的客戶端也可以用，但 Service 內部再 `import` 同一份 `prisma` 也會進事務。

```typescript
import { prisma } from "@/services/prisma.service";
import { chargeWallet } from "@/services/wallet.service";

await prisma.$transaction(async () => {
  await prisma.order.create({ data: order }); // [!code highlight]
  await chargeWallet(userId);
});
```

`chargeWallet` 裡面繼續 `import { prisma }` 寫庫即可，函式簽名裡不用再收一個 `tx`。

::: warning
不要在事務回撥裡用 `setTimeout` 把寫庫推到回撥返回之後。回撥已經結束，事務可能已經提交或回滾，延後的寫入時機很難控。寫庫放在回撥裡 `await` 做完。
:::

```typescript
await prisma.$transaction(async () => {
  await prisma.order.create({ data: order });
  await prisma.auditLog.create({ data: { orderId: order.id } });
});
```

已經開啟的事務裡，不要再給 `$transaction` 傳**陣列**。巢狀請繼續用回撥：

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

事務進行中不要去 `$disconnect` 或關掉連線池。每個 `PrismaClient` 各自包裝；業務程式碼始終 `import` 組合根匯出的那一份。

## 唯一鍵衝突收成 409

建立或更新撞到唯一約束時，Prisma 會拋錯，原文常帶欄位名、表名。直接冒到客戶端既難看也不安全。

把 `prismaUniqueConstraint()` 掛在會寫庫的路由上：本頁是 `POST /` 和 `PATCH /:id`。如果更新走 PUT，就掛在 PUT 上。GET 只讀，不會撞唯一鍵，不必掛。掛在 `Router({ mount })` 上會套到這個檔案裡每一條路由，GET 也會經過這一層。下游繼續往外拋的這類衝突會被換成固定錯誤。客戶端看到 HTTP **409**，文案預設是「記錄已存在」（或你傳入的字串）。其它錯誤原樣繼續拋。

開啟本頁前面寫好的 `src/routers/article.router.ts`，按下面改。減號是原來的行，加號是新加上的：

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
    response({ statusCode: 404, description: "文章不存在" }),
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
    response({ statusCode: 404, description: "文章不存在" }),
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

想改對外文案時傳入字串。空串也會按你傳入的用，不會退回預設句。同樣掛在 POST / PATCH（或 PUT）上：

```typescript
router.post("/", {
  mount: [
    prismaUniqueConstraint("標題已被佔用"),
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

只處理**繼續向外拋**的衝突。action / Service 裡 `try/catch` 接住了，這個中介軟體就看不到。

業務裡自己判斷是不是原始的唯一衝突，用 `isDuplicateKey`。中介軟體已經改寫過的錯誤，用 `instanceof PrismaUniqueConstraintError`——`isDuplicateKey` 不會把它當成原始衝突：

```typescript
import { isDuplicateKey, PrismaUniqueConstraintError } from "@aomex/prisma";
import { prisma } from "@/services/prisma.service";

try {
  await prisma.article.create({ data });
} catch (error) {
  if (isDuplicateKey(error)) {
    throw new PrismaUniqueConstraintError("標題已被佔用", error);
  }
  throw error;
}
```

OpenAPI 要露出 409，須像上面一樣用 `response({ statusCode: 409 })` 顯式宣告。錯誤形狀可以借用全域性 [錯誤格式](/zh-TW/web/errors)。沒掛中介軟體時，唯一衝突可能變成 500，並且把資料庫原文帶出去。

生成校驗、`nullToDbNull`、事務包裝都不必掛到 `WebApp.mount`。要把唯一衝突收成 409，把 `prismaUniqueConstraint()` 掛在會寫入的 POST / PATCH（或 PUT）上。

## 改表之後動哪些檔案

| 你改了什麼                    | 接下來做什麼                                            |
| ----------------------------- | ------------------------------------------------------- |
| `prisma/schema.prisma` 增刪列 | `npx prisma generate`，再檢查業務側 `pick` / `extend`   |
| 新增 Json 且要具名型別        | 欄位上一行寫 `/// [TypeName]`，並補 `PrismaJson` + 規則 |
| 生成路徑和腳手架不一致        | 改 `generator aomex` 的 `output`，業務 import 跟著改    |
| 要藏 `password`、收緊標題長度 | 業務側 `omit` / `extend`，路由改引用派生結果            |
| 路由上的 schema 變了          | 再跑一遍 [生成OpenAPI](/zh-TW/openapi/)                 |

改表忘了 generate 時，型別仍是舊的，派生項可能對不上新欄位。路由引用的 schema 會進 OpenAPI。

Json 具名型別見 [prisma-json-types-generator](https://github.com/arthurfiorette/prisma-json-types-generator)。另外兩套 ORM 見 [Drizzle](/zh-TW/orm/drizzle) · [Mongoose](/zh-TW/orm/mongoose)。
