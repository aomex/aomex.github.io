---
outline: deep
---

# Drizzle

[Drizzle](https://orm.drizzle.team/docs/overview) は TypeScript の ORM です。コードで SQL の表を書き、その表に対して照会、挿入、更新をします。書き方は SQL に近く、MySQL、PostgreSQL、SQLite などに対応します。表の定義、照会の書き方、マイグレーションの走らせ方は [Drizzle 公式ドキュメント](https://orm.drizzle.team/docs/overview) を見てください。

表はすでに Drizzle で定義しているのに、HTTP の入出力でもう1つの検証を手書きすると、列を変えたときに2箇所がずれます。`@aomex/drizzle` は表オブジェクトから書き込み用の `drizzleInput(table)`、読み出し用の `drizzleOutput(table | view)` を生成し、トランザクションの包みとユニークキー衝突の処理も提供します。

このページでは MySQL で `article` 表を作り、`/articles` を掛けます。DB へ push して起動したあと、このアドレスを開くと JSON が見えるはずです。空の DB なら `[]` です。作成がユニークキーに当たると、クライアントは **409** と固定文言を見ます。`@aomex/drizzle` は `drizzle-orm` を **`>=0.45.0 <1`** とします。0.45 未満、または 1.x に上げると peer が合わず、インストールや型でエラーになります。

まだ起動できる aomex プロジェクトがないときは、先に [クイックインストール](/ja/starting/installation) を進めてください。ルート、`body()`、`response()` がまだ慣れないときは、先に [HTTP ルート](/ja/web/router) · [リクエストボディ](/ja/web/body) · [レスポンスの制約](/ja/web/response) を見てください。このページの例はスキャフォールドの MySQL プロジェクトに揃えてあり、`create-aomex` が生成する Drizzle + MySQL テンプレートと突き合わせできます。手元または Docker に MySQL が一台必要で、接続文字列はあとで `.env` の `DATABASE_URL` に書きます。スキャフォールド作成時に Drizzle を選んでいれば、下のファイルはたいていプロジェクトにあります。

## Drizzle を入れる

**プロジェクト根**で実行します（MySQL の例）：

```bash
pnpm add @aomex/drizzle drizzle-orm mysql2
pnpm add -D drizzle-kit
```

`drizzle-kit` は表をデータベースへ push するために使います。PostgreSQL に替えるときは `postgres`、SQLite に替えるときは `better-sqlite3` を入れ、あとの表定義の import も変えます。バージョンは `drizzle-orm` の `>=0.45.0 <1` に収めてください。

## 接続と drizzle.config.ts を整える

`.env` の `DATABASE_URL` を自分の DB に合わせます：

```bash
DATABASE_URL=mysql://root:abcde@localhost:3306/snapshot-demo
```

プロジェクト根にまだ `drizzle.config.ts` がなければ、1つ作ります。drizzle-kit に、表ファイルが `src/models/*.model.ts` にあることを伝えます。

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

`schema` パスと実ファイルが合わないと、あとの `push` は表を見つけられません。方言を `postgresql` / `sqlite` と書いたときは、実際のデータベースと一致させてください。

## article 表を定義する

表ファイルは `src/models/` に置き、ファイル名は `xxx.model.ts` です。自動増分の主キーやデフォルト付きの列は、書き込み時に省略できます。`json` 列の既定はゆるいです。形を固定したいときは `withValidator` を使います。

**先に**列へ `.notNull()`、`.default()`、`.array()` を書き、**それから** `withValidator` で包みます。順番が逆だと、列の設定が載らないことがあります。

`src/models/article.model.ts` を新規作成します：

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

## 表をローカル DB へ push する

プロジェクト根で実行します：

```bash
npx drizzle-kit push
```

成功すると MySQL に `article` 表が現れます。DB に繋がらない、または `DATABASE_URL` を間違えると、この段階で失敗し、あとのインターフェースもデータを取れません。

## モデルから検証を生成する

`src/schemas/article.schema.ts` を新規作成します。`drizzleInput(articleModel)` は書き込みルール、`drizzleOutput(articleModel)` は読み出しルールを生成します。返すのは普通の schema で、連鎖メソッドは [schema](/ja/validators/schema) と同じです。ビューは `drizzleOutput` にだけ渡せます。`drizzleInput` は表だけを受けます。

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

書き込み行（`drizzleInput`）：

- デフォルトがある、または列が空にできる：フィールドは optional で、クライアントは渡さなくてよい。
- 列が空にできる：さらに nullable が付き、明示的に `null` を渡せる。
- データベースが常に生成する列（たとえば identity always）：**書き込み schema には入らない**。クライアントが渡しても推論には現れない。

読み出し行（`drizzleOutput`）：列はすべて載る。空にできる列は `T | null` で、型上 `undefined` には欠けられない。

この時点で、作成インターフェースの `ctx.body.title` は trim 後の string です。PATCH で `articleUpdateBody` を使うと、各フィールドは任意になります。`pick` で新しい列を漏らすと、作成インターフェースはそのフィールドを受けません。

## データベースクライアントを export する

`src/services/drizzle.service.ts` を新規作成または開きます。組み合わせ根で Drizzle クライアントを作り、`withDrizzleTransactionContext` で一枚包んでから export します。こうすると、あとでトランザクションを開いたとき、Service はこの `db` を使い続けられ、トランザクションクライアントを層々と渡す必要がありません。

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

`src/configs` がなければ、接続文字列を一時的に `process.env.DATABASE_URL` と書けます。包むのは export より前でなければなりません。業務で自分でもう1つ `drizzle(...)` し、トランザクションの中でその新しいインスタンスを使うと、書き込みは今のトランザクションに入りません。

## 照会は Service に置く

業務 SQL をルートの `action` に積まないでください。`src/services/article.service.ts` を新規作成します：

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
      throw new Error('記事の作成に失敗した');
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

プロジェクトが `combineServices` を使うなら、`src/services/index.ts` を開き、`article` を袋に足します。スキャフォールドにはたいていすでに `passport` があるので、消さないでください：

```typescript
// src/services/index.ts
import { combineServices } from '@aomex/common';

export const services = await combineServices({
  passport: () => import('./passport.service.js'),
  article: () => import('./article.service.js'), // [!code ++]
});
```

袋にすでにほかのサービスがあるときは、`article` の1項目だけ足します。書き方は [サービス層](/ja/core/service) を見てください。下のルートは「すでに services 袋に入っている」前提で書き、スキャフォールドと揃えます。

## /articles を掛けてデータを取る

`src/routers/article.router.ts` を新規作成します：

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
    params({ id: rule.int() }),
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

`src/web.ts` の `mount` に `routers('./src/routers')` があることを確認します。起動：

```bash
pnpm start
```

端末には `HTTP server is listening` に近い行が見えるはずで、ポートの既定は **3000** です。ブラウザで [http://localhost:3000/articles](http://localhost:3000/articles) を開くと、空の DB なら `[]` が見えます。続けて1件作ります：

```bash
curl -s -X POST http://localhost:3000/articles \
  -H 'content-type: application/json' \
  -d '{"title":"hello drizzle","content":"first article","tags":["aomex"]}'
```

成功時のステータスは **201** で、本文に `id`、`title`、`tags` などのフィールドがあります。もう一度 `/articles` を開くと、リストにいま作った1件があるはずです。`title` が 5 文字未満だと、インターフェースは **422** を返し、DB には書きません。

## Json 列の形を固定する

検証器を掛けていない普通の `json` 列は、オブジェクトまたは配列だけを受け、空文字 `''` は型エラーです。`withValidator` は aomex のルールを列に掛けます。掛けたあと、作成 / 照会で `tags` にホバーすると `string[]` が見えます。

検証器が推論する型は、その列が今許す値に入り、かつ最上位が空でない値でなければなりません。空にできるか、省略できるかは、そのまま `.notNull()` / 既定の空可否が決めます。検証器の上にさらに `optional()` / `nullable()` を重ねて、列が空にできるふりをしないでください。

普通の json 列：掛けたルールは既定の「オブジェクトまたは配列」を**置き換えます**。ほかの列型：掛けたルールと列自身のルールが一緒に効きます——たとえば `text` はそのまま先に文字列として扱い、それからあなたの enum を通します。

PostgreSQL の例（ファイルは `src/models/` のまま）：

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

先に列を整えてから包む：

```typescript
tags: withValidator(json().notNull(), rule.array(rule.string())),
```

先に `withValidator(json(), …)` してから外側で `.notNull()` を足さないでください。モデルを変えたら、`drizzleInput` / `drizzleOutput` の推論をもう一度見てください。表だけ変えて schema の派生を変えないと、HTTP の検証は古いままです。

## 列挙を drizzleEnum にまとめる

表上の `pgEnum`、MySQL / SingleStore の enum builder、または `enumValues` を持つオブジェクトは、単一フィールドの `rule.enum` にまとめられ、リテラルをもう1つ写す必要はありません：

```typescript
import { drizzleEnum } from '@aomex/drizzle';
import { pgEnum } from 'drizzle-orm/pg-core';

export const mood = pgEnum('mood', ['sad', 'ok', 'happy']);
export const moodRule = drizzleEnum(mood);
```

この時点で `moodRule` は `'sad' | 'ok' | 'happy'` だけを受けます。列がすでに enum なら、`drizzleInput` / `drizzleOutput` のそのフィールドはもともと列挙として検証されます。`drizzleEnum` は「このフィールドだけ欲しく、表全体を pick したくない」ルートで使います。

## トランザクションの中でも元のクライアントを使う

Drizzle がトランザクションを開くと、コールバックはトランザクションクライアントを渡します。Service が引き続き `import { db }` して書き込むのに、**包んでいない**クライアントを使うと、書き込みはトランザクションの外に落ちます——半分コミット、半分ロールバック。よくあるやり方は、トランザクションクライアントを各 Service へ順に渡すことです。

export 時にすでに `withDrizzleTransactionContext` で包んであれば、`transaction` のあいだにモジュール級の `db` で照会すると、自動で**今のこのトランザクション**に入ります。トランザクションの中でもモジュール級クライアントを使い、`tx` を渡す必要はありません。

```typescript
import { db } from '@/services/drizzle.service';
import { articleModel } from '@/models/article.model';
import { writeAudit } from '@/services/audit.service';

await db.transaction(async () => {
  await db.insert(articleModel).values(row); // [!code highlight]
  await writeAudit(row.title);
});
```

`writeAudit` の中では続けて `import { db }` して書き込めばよく、関数シグネチャに `tx` を足す必要はありません。`row` は自分で挿入する行に替えてください。

::: warning
トランザクションのコールバックの中で `setTimeout` を使い、書き込みをコールバックが戻ったあとにずらさないでください。コールバックはすでに終わっており、トランザクションはコミットかロールバック済みかもしれません。遅らせた書き込みのタイミングは制御しにくいです。書き込みはコールバックの中で `await` して終わらせてください。
:::

すでに開いているトランザクションの中で、`transaction` の引数は**コールバック関数**でなければなりません。入れ子もコールバックを使います：

```typescript
await db.transaction(async () => {
  await db.transaction(async () => { // [!code highlight]
    await db.insert(articleModel).values(row);
  });
});
```

トランザクション中に `pool.end()` したり、データベース接続を閉じたりしないでください。SQLite の同期ドライバの `transaction` は Promise ではなく値を直接返すことがあり、包んだあともそのドライバ本来の同期 / 非同期の使い方に従います。業務コードは常に、組み合わせ根が export した1つのクライアントを `import` します。

## ユニークキー衝突を 409 にまとめる

作成や更新がユニーク制約または主キー衝突に当たると、ドライバの原文にはよく SQL や引数が入ります。そのままクライアントへ出すと見た目も悪く、安全でもありません。

`drizzleUniqueConstraint()` は書き込むルートに掛けます。このページでは `POST /` と `PATCH /:id` です。更新が PUT なら PUT に掛けます。GET は読むだけなのでユニークキーには当たらず、掛ける必要はありません。`Router({ mount })` に掛けると、このファイルのすべてのルートに掛かり、GET もこの層を通ります。下流が外へ投げ続けるこの種の衝突は固定エラーに替わります。クライアントは HTTP **409** を見ます。文言の既定は「レコードは既に存在します」（または渡した文字列）です。ほかのエラーはそのまま投げ続けます。

このページで先に書いた `src/routers/article.router.ts` を開き、下のように変えます。マイナスが元の行、プラスが足した行です：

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
    drizzleUniqueConstraint(), // [!code ++]
    params({ id: rule.int() }),
    body(articleUpdateBody),
    response({ statusCode: 200, content: articleResponse }),
    response({ statusCode: 404, description: '記事が存在しない' }),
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

外向きの文言を変えたいときは文字列を渡します。空文字も渡したとおりに使い、既定の文へは戻りません。同じく POST / PATCH（または PUT）に掛けます：

```typescript
router.post('/', {
  mount: [
    drizzleUniqueConstraint('タイトルはすでに使われている'),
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

処理するのは**外へ投げ続ける**衝突だけです。action / Service の `try/catch` が受け止めると、このミドルウェアには見えません。

業務で自分で元のユニーク衝突かどうかを判断するときは `isDuplicateKey` を使います。ミドルウェアがすでに書き換えたエラーは `instanceof DrizzleUniqueConstraintError` です——`isDuplicateKey` はそれを元の衝突とはみなしません：

```typescript
import {
  isDuplicateKey,
  DrizzleUniqueConstraintError,
} from '@aomex/drizzle';
import { services } from '@/services';

try {
  await services.article.createArticle(data);
} catch (error) {
  if (isDuplicateKey(error)) {
    throw new DrizzleUniqueConstraintError('タイトルはすでに使われている', error);
  }
  throw error;
}
```

OpenAPI に 409 を出すには、上のように `response({ statusCode: 409 })` で明示宣言します。エラーの形はグローバルの [エラー形式](/ja/web/errors) を借りられます。ミドルウェアを掛けていないと、ユニーク衝突は 500 になり、データベースの原文が外へ出ることがあります。

トランザクションの包みは `WebApp.mount` に掛ける必要はありません。ユニーク衝突を 409 にまとめるときは、`drizzleUniqueConstraint()` を書き込む POST / PATCH（または PUT）に掛けます。

## 表を変えたあと、どのファイルを触るか

| 何を変えたか | 次にすること |
| --- | --- |
| `src/models/*.model.ts` の列の増減 | `npx drizzle-kit push` し、`src/schemas/*.schema.ts` の `pick` / `extend` を変える |
| Json の形を固定したい | 先に列を整え、それから `withValidator` |
| `drizzle-orm` を 1.x に上げた、または 0.45 未満 | 止める。peer の要求は `>=0.45.0 <1` |
| ルート上の schema が変わった | もう一度 [OpenAPI を生成](/ja/openapi/) する |

ほかの2つの ORM は [Prisma](/ja/orm/prisma) · [Mongoose](/ja/orm/mongoose) です。フィールドを schema から派生する方法は [schema の派生](/ja/validators/schema) を見てください。
