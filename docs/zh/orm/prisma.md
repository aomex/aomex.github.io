---
outline: deep
---

# Prisma

[Prisma](https://www.prisma.io/docs/orm/v7) 是一套 TypeScript ORM。你在 `prisma/schema.prisma` 里声明表和关系，跑 `prisma generate` 得到带类型的 Client，再用这份 Client 查库、改库、做迁移。本页按 Prisma 7 写。`@aomex/prisma` 要求 `prisma` / `@prisma/client` 为 `>=7.5.0 <8`。建表、迁移、Client 怎么查，以 [Prisma ORM 7 官方文档](https://www.prisma.io/docs/orm/v7) 为准。

表已经用 Prisma 声明了，HTTP 入参和出参还要再手写一份校验的话，列一改两处就会对不上。`prisma generate` 时，`@aomex/prisma` 会额外生成 `prismaInput` / `prismaOutput` / `prismaEnum`。没有 Json、也不藏字段时，路由可以直接按模型名引用生成物；要收紧 Json、藏密码时，在业务侧用 `omit` / `extend` 派生后再给 `body()` / `response()`。

按下面的顺序做：装依赖、声明 `article` 表、生成 Client、挂上 `/articles`。全部走通后，浏览器打开这个地址能看到 JSON；空库时是 `[]`，创建成功是 **201**。创建撞到唯一键时，客户端看到 **409** 和固定文案。还没有能启动的 aomex 项目时，先走 [快速安装](/zh/starting/installation)。路由、`body()`、`response()` 还不熟时，先看 [接口路由](/zh/web/router) · [请求实体](/zh/web/body) · [约束响应](/zh/web/response)。脚手架创建时若选了 Prisma，下面这些文件多半已经在项目里。本机或 Docker 里还需要一台 MySQL，连接串稍后写进 `.env` 的 `DATABASE_URL`。

## 装上 Prisma

在**项目根目录**执行：

```bash
pnpm add @aomex/prisma @prisma/client @prisma/adapter-mariadb
pnpm add -D prisma
```

表里有 Json 字段、并且要让 Prisma Client 认出具体形状时，再装 Json 类型生成器（开发依赖）：

```bash
pnpm add -D prisma-json-types-generator
```

`@prisma/adapter-mariadb` 是 Prisma 7 连 MySQL / MariaDB 用的驱动适配器。换 PostgreSQL 等库时，按 [Prisma 官方文档](https://www.prisma.io/docs/orm/v7) 换成对应 adapter 和连接写法。装错 adapter 时，启动会报连不上或找不到驱动。

## 声明表和生成器

打开（没有就新建）`prisma/schema.prisma`。`generator client` 生成 Prisma Client；`generator aomex` 生成 aomex 校验；有 Json 时再加 `generator json`。`/// [ArticleTags]` 写在 Json 字段**上一行**，给 json 生成器看：Client 里 `tags` 会对应你后面声明的 `PrismaJson.ArticleTags`。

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

Prisma 7 的连接串不写在 `schema.prisma` 里，而写在项目根的 `prisma.config.ts`。没有这个文件就新建：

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

把 `.env` 里的 `DATABASE_URL` 改成你的库，例如：

```bash
DATABASE_URL=mysql://root:abcde@localhost:3306/snapshot-demo
```

`generator aomex` 的 `output` 必须和业务侧 import 路径一致。脚手架默认是 `src/generated/aomex/prisma`。改了目录却没改 import，编译会找不到模块。

## 生成 Client，并在本地建表

仍在项目根目录：

```bash
npx prisma generate
```

成功后会出现：

- `src/generated/prisma/`：Prisma Client
- `src/generated/aomex/prisma/`：`prismaInput` / `prismaOutput` / `prismaEnum`

不要手改这两个目录。改表后重新 `generate`。脚手架 `pnpm start` 通常也会先跑 generate。

本地第一次建表，可以用：

```bash
npx prisma db push
```

或按官方文档走 `prisma migrate`。库没起来、`DATABASE_URL` 写错时，这一步会失败，后面的接口也查不到数据。

生成物里，**可空只看字段上的 `?`**。例如 `summary String?`、`tags Json?`：即使别的列写了 `@default`，可空列在 input / output 里仍是 `.nullable()`。`@default` 只让**写入**可以省略（`.optional()`），不会把列变成不可空。必填且有默认的列（如 `published Boolean @default(false)`），写入时可以不传，但不能传 `null`。

## 把 Client 包一层再导出

新建或打开 `src/services/prisma.service.ts`。组合根里 `new PrismaClient`，再用 `withPrismaTransactionContext` 包一层后导出。这样后面开事务时，Service 继续用这份 `prisma` 即可，不必把事务客户端层层往下传。用法见后文「事务里继续用原客户端」。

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

`configs.database` 来自 `DATABASE_URL`。没有 `src/configs` 时，也可以暂时写成 `process.env.DATABASE_URL`。包装必须发生在导出之前：业务里如果自己 `new PrismaClient`，事务里再用那份新实例，写入不会进当前事务。

## 没有 Json、也不藏字段时

`prismaInput` / `prismaOutput` 上每个模型都是按名访问的：第一次读 `prismaInput.article` 才生成该表的校验，之后再读仍是同一份。不要写成 `{ ...prismaInput }` 把整表摊开——展开会立刻读遍所有模型。

无 Json、无敏感字段时，路由可以这样引用：

```typescript
import { prismaInput, prismaOutput } from "@/generated/aomex/prisma";

body(prismaInput.article);
response({ statusCode: 201, content: prismaOutput.article });
```

本页后面的文章表示例有 `tags Json?`，所以会在业务侧再派生一层。

## 对齐 Json 形状

Json 列在生成物里默认很宽松（对象或数组都能过）。要对齐成「字符串数组」，在 `src/schemas/article.schema.ts` 派生。`PrismaJson.ArticleTags` 必须用同一份规则的 `Validator.Infer` 声明，不要手写第二份 interface。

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

这时创建接口里 `ctx.body.title` 已是 trim 后的 string；`tags` 只能是 `string[] | null | undefined`。忘了 `extend` 对齐时，HTTP 几乎什么 Json 都能 POST，Client 却按具名类型用，类型和运行时会对不上。

其它模型继续 `prismaInput.user` 这样按名取。链式 `pick` / `omit` / `partial` 见 [schema 派生](/zh/validators/schema)。

## 可空 Json 写入前转成数据库空值

可空 Json（如 `tags Json?`）在 HTTP / 校验侧用 JS 的 `null` 表示「清掉这个字段」。Prisma 写入可空 Json 时要的是数据库空值，直接 `create({ data: ctx.body })` 容易对不上。进库前对列出的字段调一次 `nullToDbNull`：值为 `null` 时换成 Prisma 的数据库空值，其它键原样留下。非 Json 的可空标量（如 `String?`）不必放进这个列表。

```typescript
import { nullToDbNull } from "@aomex/prisma";
import { prisma } from "@/services/prisma.service";

const data = nullToDbNull(ctx.body, ["tags"]);
await prisma.article.create({ data });
```

## 挂上 /articles 并查出数据

新建 `src/routers/article.router.ts`。`routers('./src/routers')` 会扫这个目录；文件名用 `*.router.ts`，并导出 `router`。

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

确认 `src/web.ts` 的 `mount` 里有 `routers('./src/routers')`。启动：

```bash
pnpm start
```

终端里应能看到类似 `HTTP server is listening`，端口默认 **3000**。浏览器打开 [http://localhost:3000/articles](http://localhost:3000/articles)，空库时你会看到 `[]`。再创建一篇：

```bash
curl -s -X POST http://localhost:3000/articles \
  -H 'content-type: application/json' \
  -d '{"title":"hello prisma","content":"first article","tags":["aomex"]}'
```

成功时状态码是 **201**，正文里有 `id`、`title`、`tags` 等字段。再打开 `/articles`，列表里应有刚创建的那一篇。`title` 少于 5 个字符时，接口返回 **422**，不会写库。连不上库时，`pnpm start` 或第一次请求会报错。

## 藏掉不该进出的字段

创建时不要让客户端传 `id`、`created_at`，出参不要带密码，都在业务侧对**按名取出的那一份**做 `omit` / `extend`。同样不要摊开整表。

假设表上还有 `password` 列，可以这样派生：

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

路由继续 `body(userInput)`、`response({ content: userOutput })`。忘了 `omit('password')` 时，列表接口会把密码哈希发给浏览器。

## 表枚举直接用 prismaEnum

表里有 Prisma `enum` 时，`prisma generate` 会在 `prismaEnum` 里导出同名常量数组。路由上和手写 `rule.enum(['a', 'b'])` 一样用——优先引用生成物，不要再抄一份字面量。

```typescript
// schema.prisma 里有 enum Language { Typescript Javascript }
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

只改某一个枚举字段时，也可以 `body(prismaInput.user.pick('lang'))`。改了 schema 里的 enum 却忘了 `prisma generate`，`prismaEnum.Language` 仍是旧列表。上面的 `updateUserLang` 换成你自己的写库函数。

## 事务里继续用原客户端

Prisma 开事务时，回调会给你一个事务客户端。若 Service 仍 `import { prisma }` 去写库，却用的是**没包装过**的客户端，写入会落到事务外面——一半提交、一半回滚。常见做法是把事务客户端一路传进每个 Service。

导出时已经包了 `withPrismaTransactionContext` 之后：在 `$transaction` 进行期间，再通过模块级的 `prisma` 访问模型，会自动进入**当前这笔事务**。事务里继续用模块级客户端，不必传 `tx`。回调参数里的客户端也可以用，但 Service 内部再 `import` 同一份 `prisma` 也会进事务。

```typescript
import { prisma } from "@/services/prisma.service";
import { chargeWallet } from "@/services/wallet.service";

await prisma.$transaction(async () => {
  await prisma.order.create({ data: order }); // [!code highlight]
  await chargeWallet(userId);
});
```

`chargeWallet` 里面继续 `import { prisma }` 写库即可，函数签名里不用再收一个 `tx`。

::: warning
不要在事务回调里用 `setTimeout` 把写库推到回调返回之后。回调已经结束，事务可能已经提交或回滚，延后的写入时机很难控。写库放在回调里 `await` 做完。
:::

```typescript
await prisma.$transaction(async () => {
  await prisma.order.create({ data: order });
  await prisma.auditLog.create({ data: { orderId: order.id } });
});
```

已经打开的事务里，不要再给 `$transaction` 传**数组**。嵌套请继续用回调：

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

事务进行中不要去 `$disconnect` 或关掉连接池。每个 `PrismaClient` 各自包装；业务代码始终 `import` 组合根导出的那一份。

## 唯一键冲突收成 409

创建或更新撞到唯一约束时，Prisma 会抛错，原文常带字段名、表名。直接冒到客户端既难看也不安全。

把 `prismaUniqueConstraint()` 挂在会写库的路由上：本页是 `POST /` 和 `PATCH /:id`。如果更新走 PUT，就挂在 PUT 上。GET 只读，不会撞唯一键，不必挂。挂在 `Router({ mount })` 上会套到这个文件里每一条路由，GET 也会经过这一层。下游继续往外抛的这类冲突会被换成固定错误。客户端看到 HTTP **409**，文案默认是「记录已存在」（或你传入的字符串）。其它错误原样继续抛。

打开本页前面写好的 `src/routers/article.router.ts`，按下面改。减号是原来的行，加号是新加上的：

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

想改对外文案时传入字符串。空串也会按你传入的用，不会退回默认句。同样挂在 POST / PATCH（或 PUT）上：

```typescript
router.post("/", {
  mount: [
    prismaUniqueConstraint("标题已被占用"),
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

只处理**继续向外抛**的冲突。action / Service 里 `try/catch` 接住了，这个中间件就看不到。

业务里自己判断是不是原始的唯一冲突，用 `isDuplicateKey`。中间件已经改写过的错误，用 `instanceof PrismaUniqueConstraintError`——`isDuplicateKey` 不会把它当成原始冲突：

```typescript
import { isDuplicateKey, PrismaUniqueConstraintError } from "@aomex/prisma";
import { prisma } from "@/services/prisma.service";

try {
  await prisma.article.create({ data });
} catch (error) {
  if (isDuplicateKey(error)) {
    throw new PrismaUniqueConstraintError("标题已被占用", error);
  }
  throw error;
}
```

OpenAPI 要露出 409，须像上面一样用 `response({ statusCode: 409 })` 显式声明。错误形状可以借用全局 [错误格式](/zh/web/errors)。没挂中间件时，唯一冲突可能变成 500，并且把数据库原文带出去。

生成校验、`nullToDbNull`、事务包装都不必挂到 `WebApp.mount`。要把唯一冲突收成 409，把 `prismaUniqueConstraint()` 挂在会写入的 POST / PATCH（或 PUT）上。

## 改表之后动哪些文件

| 你改了什么                    | 接下来做什么                                            |
| ----------------------------- | ------------------------------------------------------- |
| `prisma/schema.prisma` 增删列 | `npx prisma generate`，再检查业务侧 `pick` / `extend`   |
| 新增 Json 且要具名类型        | 字段上一行写 `/// [TypeName]`，并补 `PrismaJson` + 规则 |
| 生成路径和脚手架不一致        | 改 `generator aomex` 的 `output`，业务 import 跟着改    |
| 要藏 `password`、收紧标题长度 | 业务侧 `omit` / `extend`，路由改引用派生结果            |
| 路由上的 schema 变了          | 再跑一遍 [生成OpenAPI](/zh/openapi/)                    |

改表忘了 generate 时，类型仍是旧的，派生项可能对不上新字段。路由引用的 schema 会进 OpenAPI。

Json 具名类型见 [prisma-json-types-generator](https://github.com/arthurfiorette/prisma-json-types-generator)。另外两套 ORM 见 [Drizzle](/zh/orm/drizzle) · [Mongoose](/zh/orm/mongoose)。
