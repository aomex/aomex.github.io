---
outline: deep
---

# Prisma

[Prisma](https://www.prisma.io/docs/orm/v7) は TypeScript の ORM です。`prisma/schema.prisma` で表と関係を宣言し、`prisma generate` で型付きの Client を得て、その Client で照会、更新、マイグレーションをします。このページは Prisma 7 向けです。`@aomex/prisma` は `prisma` / `@prisma/client` を `>=7.5.0 <8` とします。表の作り方、マイグレーション、Client の照会は [Prisma ORM 7 公式ドキュメント](https://www.prisma.io/docs/orm/v7) に従ってください。

表はすでに Prisma で宣言しているのに、HTTP の入出力でもう1つの検証を手書きすると、列を変えたときに2箇所がずれます。`prisma generate` のとき、`@aomex/prisma` はさらに `prismaInput` / `prismaOutput` / `prismaEnum` を生成します。Json がなく、フィールドも隠さないなら、ルートはモデル名で生成物を直接参照できます。Json を締め、パスワードを隠すときは、業務側で `omit` / `extend` して派生してから `body()` / `response()` に渡します。

下の順で進めます。依存を入れ、`article` 表を宣言し、Client を生成し、`/articles` を掛ける。全部通ったら、ブラウザでこのアドレスを開くと JSON が見えます。空の DB なら `[]`、作成成功は **201** です。作成がユニークキーに当たると、クライアントは **409** と固定文言を見ます。まだ起動できる aomex プロジェクトがないときは、先に [クイックインストール](/ja/starting/installation) を進めてください。ルート、`body()`、`response()` がまだ慣れないときは、先に [HTTP ルート](/ja/web/router) · [リクエストボディ](/ja/web/body) · [レスポンスの制約](/ja/web/response) を見てください。スキャフォールド作成時に Prisma を選んでいれば、下のファイルはたいていプロジェクトにあります。手元または Docker に MySQL が一台必要で、接続文字列はあとで `.env` の `DATABASE_URL` に書きます。

## Prisma を入れる

**プロジェクト根**で実行します：

```bash
pnpm add @aomex/prisma @prisma/client @prisma/adapter-mariadb
pnpm add -D prisma
```

表に Json フィールドがあり、Prisma Client に具体的な形を認識させたいときは、さらに Json 型生成器を入れます（開発依存）：

```bash
pnpm add -D prisma-json-types-generator
```

`@prisma/adapter-mariadb` は Prisma 7 が MySQL / MariaDB に繋ぐためのドライバアダプタです。PostgreSQL などに替えるときは、[Prisma 公式ドキュメント](https://www.prisma.io/docs/orm/v7) に従って対応する adapter と接続の書き方に替えます。adapter を間違えると、起動時に繋がらない、またはドライバが見つからないと出ます。

## 表と生成器を宣言する

`prisma/schema.prisma` を開きます（なければ新規作成）。`generator client` は Prisma Client を、`generator aomex` は aomex の検証を生成します。Json があるときはさらに `generator json` を足します。`/// [ArticleTags]` は Json フィールドの**上一行**に書き、json 生成器に見せます。Client の `tags` は、あとで宣言する `PrismaJson.ArticleTags` に対応します。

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

Prisma 7 の接続文字列は `schema.prisma` ではなく、プロジェクト根の `prisma.config.ts` に書きます。このファイルがなければ新規作成します：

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

`.env` の `DATABASE_URL` を自分の DB に合わせます。例：

```bash
DATABASE_URL=mysql://root:abcde@localhost:3306/snapshot-demo
```

`generator aomex` の `output` は、業務側の import パスと一致させる必要があります。スキャフォールドの既定は `src/generated/aomex/prisma` です。ディレクトリを変えたのに import を変えないと、コンパイルでモジュールが見つかりません。

## Client を生成し、ローカルで表を作る

引き続きプロジェクト根で：

```bash
npx prisma generate
```

成功すると次が出ます：

- `src/generated/prisma/`：Prisma Client
- `src/generated/aomex/prisma/`：`prismaInput` / `prismaOutput` / `prismaEnum`

この二つのディレクトリは手で書き換えないでください。表を変えたらもう一度 `generate` します。スキャフォールドの `pnpm start` も、たいてい先に generate を走らせます。

ローカルで初めて表を作るときは、次が使えます：

```bash
npx prisma db push
```

または公式ドキュメントに従って `prisma migrate` します。DB が起きていない、`DATABASE_URL` を間違えていると、この段階で失敗し、あとのインターフェースもデータを取れません。

生成物では、**空にできるかはフィールド上の `?` だけを見ます**。たとえば `summary String?`、`tags Json?`。ほかの列に `@default` があっても、空にできる列は input / output でそのまま `.nullable()` です。`@default` は**書き込み**を省略できる（`.optional()`）だけで、列を空不可にはしません。必須でデフォルトがある列（例：`published Boolean @default(false)`）は、書き込み時に渡さなくてよいですが、`null` は渡せません。

## Client を一枚包んで export する

`src/services/prisma.service.ts` を新規作成または開きます。組み合わせ根で `new PrismaClient` し、`withPrismaTransactionContext` で一枚包んでから export します。こうすると、あとでトランザクションを開いたとき、Service はこの `prisma` を使い続けられ、トランザクションクライアントを層々と渡す必要がありません。使い方は後述の「トランザクションの中でも元のクライアントを使う」を見てください。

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

`configs.database` は `DATABASE_URL` から来ます。`src/configs` がなければ、一時的に `process.env.DATABASE_URL` と書いても構いません。包むのは export より前でなければなりません。業務で自分で `new PrismaClient` し、トランザクションの中でその新しいインスタンスを使うと、書き込みは今のトランザクションに入りません。

## Json がなく、フィールドも隠さないとき

`prismaInput` / `prismaOutput` の各モデルは名前でアクセスします。初めて `prismaInput.article` を読んだときにその表の検証が作られ、そのあとも同じものです。`{ ...prismaInput }` と書いて表全体を広げないでください——展開するとすぐすべてのモデルを読みます。

Json も機微フィールドもないとき、ルートはこう参照できます：

```typescript
import { prismaInput, prismaOutput } from "@/generated/aomex/prisma";

body(prismaInput.article);
response({ statusCode: 201, content: prismaOutput.article });
```

このページ後半の記事表示例には `tags Json?` があるので、業務側でもう一層派生します。

## Json の形を揃える

Json 列は生成物では既定でゆるく、オブジェクトでも配列でも通ります。「文字列配列」に揃えたいときは、`src/schemas/article.schema.ts` で派生します。`PrismaJson.ArticleTags` は同じルールの `Validator.Infer` で宣言し、第二の interface を手書きしないでください。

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

この時点で、作成インターフェースの `ctx.body.title` は trim 後の string です。`tags` は `string[] | null | undefined` だけです。`extend` で揃え忘れると、HTTP はほとんどどんな Json でも POST でき、Client は名前付き型として使うので、型と実行時がずれます。

ほかのモデルは続けて `prismaInput.user` のように名前で取ります。連鎖の `pick` / `omit` / `partial` は [schema の派生](/ja/validators/schema) を見てください。

## 空にできる Json は書き込み前に DB の空値へ

空にできる Json（例：`tags Json?`）は、HTTP / 検証側では JS の `null` で「このフィールドを消す」を表します。Prisma が空にできる Json を書くときに欲しいのはデータベースの空値で、そのまま `create({ data: ctx.body })` するとずれやすいです。DB に入れる前に、列挙したフィールドへ一度 `nullToDbNull` を呼びます。値が `null` なら Prisma のデータベース空値に替え、ほかのキーはそのまま残します。Json ではない空にできるスカラー（例：`String?`）はこのリストに入れなくて構いません。

```typescript
import { nullToDbNull } from "@aomex/prisma";
import { prisma } from "@/services/prisma.service";

const data = nullToDbNull(ctx.body, ["tags"]);
await prisma.article.create({ data });
```

## /articles を掛けてデータを取る

`src/routers/article.router.ts` を新規作成します。`routers('./src/routers')` はこのディレクトリを走査します。ファイル名は `*.router.ts` にし、`router` を export します。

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
    response({ statusCode: 404, description: "記事が存在しない" }),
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
    response({ statusCode: 404, description: "記事が存在しない" }),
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

`src/web.ts` の `mount` に `routers('./src/routers')` があることを確認します。起動：

```bash
pnpm start
```

端末には `HTTP server is listening` に近い行が見えるはずで、ポートの既定は **3000** です。ブラウザで [http://localhost:3000/articles](http://localhost:3000/articles) を開くと、空の DB なら `[]` が見えます。続けて1件作ります：

```bash
curl -s -X POST http://localhost:3000/articles \
  -H 'content-type: application/json' \
  -d '{"title":"hello prisma","content":"first article","tags":["aomex"]}'
```

成功時のステータスは **201** で、本文に `id`、`title`、`tags` などのフィールドがあります。もう一度 `/articles` を開くと、リストにいま作った1件があるはずです。`title` が 5 文字未満だと、インターフェースは **422** を返し、DB には書きません。DB に繋がらないと、`pnpm start` か最初のリクエストでエラーになります。

## 出入りしてはいけないフィールドを隠す

作成時にクライアントが `id`、`created_at` を渡してはいけない、出力にパスワードを載せてはいけない、といったことは、業務側で**名前で取り出したその schema**に `omit` / `extend` します。同じように表全体を広げないでください。

表に `password` 列もあるとすると、こう派生できます：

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

ルートは続けて `body(userInput)`、`response({ content: userOutput })` します。`omit('password')` を忘れると、一覧インターフェースがパスワードハッシュをブラウザへ送ります。

## 表の列挙は prismaEnum をそのまま使う

表に Prisma の `enum` があると、`prisma generate` は `prismaEnum` に同名の定数配列を export します。ルートでは手書きの `rule.enum(['a', 'b'])` と同じ使い方です——生成物を優先し、リテラルをもう1つ写さないでください。

```typescript
// schema.prisma に enum Language { Typescript Javascript } がある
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

ある列挙フィールドだけ変えるなら、`body(prismaInput.user.pick('lang'))` もできます。schema の enum を変えたのに `prisma generate` を忘れると、`prismaEnum.Language` は古いリストのままです。上の `updateUserLang` は自分の書き込み関数に替えてください。

## トランザクションの中でも元のクライアントを使う

Prisma がトランザクションを開くと、コールバックはトランザクションクライアントを渡します。Service が引き続き `import { prisma }` して書き込むのに、**包んでいない**クライアントを使うと、書き込みはトランザクションの外に落ちます——半分コミット、半分ロールバック。よくあるやり方は、トランザクションクライアントを各 Service へ順に渡すことです。

export 時にすでに `withPrismaTransactionContext` で包んであれば、`$transaction` のあいだにモジュール級の `prisma` でモデルへアクセスすると、自動で**今のこのトランザクション**に入ります。トランザクションの中でもモジュール級クライアントを使い、`tx` を渡す必要はありません。コールバック引数のクライアントも使えますが、Service 内部でも同じ `prisma` を `import` すればトランザクションに入ります。

```typescript
import { prisma } from "@/services/prisma.service";
import { chargeWallet } from "@/services/wallet.service";

await prisma.$transaction(async () => {
  await prisma.order.create({ data: order }); // [!code highlight]
  await chargeWallet(userId);
});
```

`chargeWallet` の中では続けて `import { prisma }` して書き込めばよく、関数シグネチャに `tx` を足す必要はありません。

::: warning
トランザクションのコールバックの中で `setTimeout` を使い、書き込みをコールバックが戻ったあとにずらさないでください。コールバックはすでに終わっており、トランザクションはコミットかロールバック済みかもしれません。遅らせた書き込みのタイミングは制御しにくいです。書き込みはコールバックの中で `await` して終わらせてください。
:::

```typescript
await prisma.$transaction(async () => {
  await prisma.order.create({ data: order });
  await prisma.auditLog.create({ data: { orderId: order.id } });
});
```

すでに開いているトランザクションの中で、`$transaction` に**配列**を渡さないでください。入れ子は続けてコールバックを使います：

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

トランザクション中に `$disconnect` したり、接続プールを閉じたりしないでください。各 `PrismaClient` はそれぞれ包みます。業務コードは常に、組み合わせ根が export した1つを `import` します。

## ユニークキー衝突を 409 にまとめる

作成や更新がユニーク制約に当たると、Prisma は例外を投げ、原文にはよくフィールド名や表名が入ります。そのままクライアントへ出すと見た目も悪く、安全でもありません。

`prismaUniqueConstraint()` は書き込むルートに掛けます。このページでは `POST /` と `PATCH /:id` です。更新が PUT なら PUT に掛けます。GET は読むだけなのでユニークキーには当たらず、掛ける必要はありません。`Router({ mount })` に掛けると、このファイルのすべてのルートに掛かり、GET もこの層を通ります。下流が外へ投げ続けるこの種の衝突は固定エラーに替わります。クライアントは HTTP **409** を見ます。文言の既定は「レコードは既に存在します」（または渡した文字列）です。ほかのエラーはそのまま投げ続けます。

このページで先に書いた `src/routers/article.router.ts` を開き、下のように変えます。マイナスが元の行、プラスが足した行です：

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
    response({ statusCode: 404, description: "記事が存在しない" }),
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
    response({ statusCode: 404, description: "記事が存在しない" }),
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

外向きの文言を変えたいときは文字列を渡します。空文字も渡したとおりに使い、既定の文へは戻りません。同じく POST / PATCH（または PUT）に掛けます：

```typescript
router.post("/", {
  mount: [
    prismaUniqueConstraint("タイトルはすでに使われている"),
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

処理するのは**外へ投げ続ける**衝突だけです。action / Service の `try/catch` が受け止めると、このミドルウェアには見えません。

業務で自分で元のユニーク衝突かどうかを判断するときは `isDuplicateKey` を使います。ミドルウェアがすでに書き換えたエラーは `instanceof PrismaUniqueConstraintError` です——`isDuplicateKey` はそれを元の衝突とはみなしません：

```typescript
import { isDuplicateKey, PrismaUniqueConstraintError } from "@aomex/prisma";
import { prisma } from "@/services/prisma.service";

try {
  await prisma.article.create({ data });
} catch (error) {
  if (isDuplicateKey(error)) {
    throw new PrismaUniqueConstraintError(
      "タイトルはすでに使われている",
      error,
    );
  }
  throw error;
}
```

OpenAPI に 409 を出すには、上のように `response({ statusCode: 409 })` で明示宣言します。エラーの形はグローバルの [エラー形式](/ja/web/errors) を借りられます。ミドルウェアを掛けていないと、ユニーク衝突は 500 になり、データベースの原文が外へ出ることがあります。

検証の生成、`nullToDbNull`、トランザクションの包みは `WebApp.mount` に掛ける必要はありません。ユニーク衝突を 409 にまとめるときは、`prismaUniqueConstraint()` を書き込む POST / PATCH（または PUT）に掛けます。

## 表を変えたあと、どのファイルを触るか

| 何を変えたか                          | 次にすること                                                              |
| ------------------------------------- | ------------------------------------------------------------------------- |
| `prisma/schema.prisma` の列の増減     | `npx prisma generate` し、業務側の `pick` / `extend` を確認する           |
| Json を足し、名前付き型が要る         | フィールドの上一行に `/// [TypeName]` を書き、`PrismaJson` + ルールを補う |
| 生成パスがスキャフォールドと違う      | `generator aomex` の `output` を変え、業務の import も合わせる            |
| `password` を隠す、タイトル長を締める | 業務側で `omit` / `extend` し、ルートは派生結果を参照する                 |
| ルート上の schema が変わった          | もう一度 [OpenAPI を生成](/ja/openapi/) する                              |

表を変えて generate を忘れると、型は古いままで、派生項目が新しいフィールドと合わないことがあります。ルートが参照する schema は OpenAPI に入ります。

Json の名前付き型は [prisma-json-types-generator](https://github.com/arthurfiorette/prisma-json-types-generator) を見てください。ほかの2つの ORM は [Drizzle](/ja/orm/drizzle) · [Mongoose](/ja/orm/mongoose) です。
