---
outline: deep
---

# Mongoose

[Mongoose](https://mongoosejs.com/docs/) は Node.js で [MongoDB](https://www.mongodb.com/docs/) を読み書きするために使います。先に Schema で1つのドキュメントにどのフィールドがあるかを決め、Model にコンパイルしてから増減改查します。`@aomex/mongoose` は mongoose **`^9`** を要求します。Schema、Model、照会の書き方は [Mongoose 公式ドキュメント](https://mongoosejs.com/docs/) を見てください。

MongoDB プロジェクトでよくある困りごとは、HTTP 入力で検証を1つ手書きし、Mongoose Schema でもう1つ手書きすると、フィールドを変えたときに2箇所がずれることです。`defineMongooseModel` はルートと同じ `rule` で Mongoose Schema を作り、ObjectId / Decimal128 のような Mongo 専用の検証も付けます。

下では MongoDB に繋ぎ、`defineMongooseModel` で `article` を書き、`/articles` を掛けます。起動後にこのアドレスを開くと、空の DB なら `[]`、作成成功後の本文には文字列形式の `id` があります。複雑なインデックス、Mongoose ミドルウェア、データベースにだけあるフィールドは、そのままモデルまたはルートの `response()` で自分で補います。このパッケージは「rule → Schema → Model」をつなぐ手伝いで、外向き DTO の切り出しは代わりにしません。

まだ起動できる aomex プロジェクトがないときは、先に [クイックインストール](/ja/starting/installation) を進めてください。ルート、`body()`、`response()` がまだ慣れないときは、先に [HTTP ルート](/ja/web/router) · [リクエストボディ](/ja/web/body) · [レスポンスの制約](/ja/web/response) を見てください。`rule` がまだ慣れないときは、先に [バリデータの概要](/ja/validators/) を見てください。手元または Docker に MongoDB が一台必要で、接続文字列はあとで `.env` の `DATABASE_URL` に書きます。スキャフォールド作成時に Mongoose を選んでいれば、下のファイルはたいていプロジェクトにあります。

## Mongoose を入れる

**プロジェクト根**で実行します：

```bash
pnpm add @aomex/mongoose mongoose
```

mongoose 8 以前を入れると peer が合わず、型も実行時も問題が出ることがあります。

## MongoDB に繋ぐ

`.env` の `DATABASE_URL` を自分の DB に合わせます。例：

```bash
DATABASE_URL=mongodb://root:abcde@localhost:27017/snapshot-demo?authSource=admin
```

`src/services/mongoose.service.ts` を新規作成または開き、アプリ起動時に繋ぎ、停止時に切ります：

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

`src/configs` がなければ、`uri` を一時的に `process.env.DATABASE_URL` と書けます。DB が起きていない、アカウントやパスワードが違うと、`pnpm start` は起動段階で失敗し、インターフェースもデータを取れません。

## 同じ rule でモデルを定義する

`src/models/article.model.ts` を新規作成します。`schemas` にフィールドルールを書きます。入れ子の裸オブジェクトは自動でオブジェクト検証にまとまり、書き方はルートの `body({ ... })` と同じ系統です。`timestamps`、`indexes`、`versionKey` およびほかの Schema オプションは Mongoose に渡されます。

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

`defineMongooseModel` は標準の Mongoose Model を返します。作成、照会でドキュメントフィールドにホバーすると、型はよく上の rule と揃います。`timestamps: true` は既定の `createdAt` / `updatedAt` を使います。下線の列名にしたいときは、上のようなオブジェクトで書きます。

楽観ロックのフィールドは切りたくないが列名は変えたいときは、`versionKey` を文字列にします（例：`'version'`）。`false` にすると、ドキュメントに `__v` はなくなります。既定のままなら、照会結果に `__v` が付くことがあります——外向き JSON の前に、後述の `formatMongoResult` で整えるのがよいです。

ユニークインデックスが必要なとき：

```typescript
indexes: [{ fields: { title: 1 }, unique: true }],
```

このパッケージは**ミドルウェアではない**ので、`WebApp.mount` に掛ける必要はありません。

## ObjectId と Decimal128

ObjectId、Decimal128 は `@aomex/common` 同梱ではありません。使う前に、このファイルは先に `@aomex/mongoose` を import している必要があります（たとえばすでに `import { defineMongooseModel }`）。`import { rule } from '@aomex/common'` だけだと、型も実行時も `rule.mongoObjectId()` が見つかりません。

```typescript
import { rule } from '@aomex/common';
import '@aomex/mongoose';

const ownerId = rule.mongoObjectId();
const amount = rule.mongoDecimal128();
```

モデルのフィールドにも直接書けます：

```typescript
schemas: {
  owner_id: rule.mongoObjectId(),
  price: rule.mongoDecimal128(),
},
```

HTTP 入力でクライアントが文字列を渡すなら、型ヒントを見てさらに `transform` するかを決めます。自前ルールの書き方は [カスタムバリデータ](/ja/advanced/validator) を見てください。

## ルートでも同じフィールドを使う

`@aomex/mongoose` は「作成 body」を自動では作りません。モデルフィールドと HTTP 入力で rule を共有するなら、`src/schemas/` に抜き出し、両側で参照します。モデルだけ定義し、ルートでもう1つの形を手書きすると、フィールドを変えると、やはり2箇所を直すことになります。

`src/schemas/article.schema.ts` を新規作成します：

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

モデルの `title: rule.string()` は格納できるかだけを見ます。HTTP でもっと厳しくする（最短 5 文字）なら、schema の層で足します。外向きの応答では、Mongo ドキュメントをそのまま出さないのが既定です。

## 照会結果を出せる JSON に整える

`formatMongoResult` は `find` / `findOne` で得たドキュメントまたは lean オブジェクトを、`ctx.send` しやすい JSON にまとめます：

- `ObjectId`、`Decimal128` は文字列になる
- `__v` を除く
- 既定で `_id` を `id` に変える

第二引数に `true` を渡すと、さらに `id` および `createdAt` / `updatedAt`（と下線命名）を除きます。業務フィールドだけ返すリスト向けです。パスワードや内部マーカーなどの業務フィールドは**代わりに除きません**。それらはそのまま `response({ content })` か明示的な選び出しに頼ります。

`src/services/article.service.ts` を新規作成します：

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

`src/services/index.ts` を開き、`article` を袋に足します。スキャフォールドにはたいていすでに `passport` と `mongoose.service` の副作用 import があるので、消さないでください：

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';
import './mongoose.service.js';

export const services = await combineServices({
  passport: () => import('./passport.service.js'),
  article: () => import('./article.service.js'), // [!code ++]
});
```

書き方は [サービス層](/ja/core/service) を見てください。見つからないとき `formatMongoResult(null)` は `null` になり、ルートでさらに `ctx.throw(404)` します。

## /articles を掛けてデータを取る

`src/routers/article.router.ts` を新規作成します。Mongo の `_id` は文字列なので、パスパラメータは `rule.string()` を使い、`rule.int()` にはしないでください。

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
    response({ statusCode: 404, description: '記事が存在しない' }),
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
    response({ statusCode: 404, description: '記事が存在しない' }),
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

リストが業務フィールドだけ返したいなら、下のように変えます。`response()` の形は、`formatMongoResult` が実際に返すフィールドと一致している必要があります：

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

`src/web.ts` の `mount` に `routers('./src/routers')` があることを確認します。起動：

```bash
pnpm start
```

端末には `HTTP server is listening` に近い行が見えるはずで、ポートの既定は **3000** です。ブラウザで [http://localhost:3000/articles](http://localhost:3000/articles) を開くと、空の DB なら `[]` が見えます。続けて1件作ります：

```bash
curl -s -X POST http://localhost:3000/articles \
  -H 'content-type: application/json' \
  -d '{"title":"hello mongoose","content":"first article","tags":["aomex"]}'
```

成功時のステータスは **201** です。本文には文字列形式の `id`（`{ "$oid": "..." }` ではない）と、`title`、`tags` が見えるはずです。もう一度 `/articles` を開くと、リストにいま作った1件があるはずです。`title` が 5 文字未満だと **422** を返します。`formatMongoResult` がないと、ブラウザでは `_id`、`__v` がよく見え、フロントが `id` で取ると空になります。

`GET /articles/not-an-id` のとき、`findById` が不正な id で例外を投げると、プロジェクトのエラー処理しだいで 4xx / 5xx になります。もっと早く止めたいときは、`params.id` にもっと厳しいルールを付けます（たとえば `rule.mongoObjectId()` の文字列形と組み合わせる。型ヒントに従う）。

## モデルと外向きフィールドはどこに書くか

| どこに置くか | 何を書くか |
| --- | --- |
| `src/models/*.model.ts` | 格納フィールド、インデックス、timestamps、versionKey |
| `src/schemas/*.schema.ts` | HTTP 入力、外向き DTO |
| ルートの `body()` / `response()` | 上の schema を参照する |
| `formatMongoResult` | ドキュメントを JSON 化できるオブジェクトにまとめる |

[Prisma](/ja/orm/prisma) / [Drizzle](/ja/orm/drizzle) とは違い、ここには「SQL 表から検証を生成する」仕組みはありません。rule は自分でモデルとルートのあいだで共有してください。
