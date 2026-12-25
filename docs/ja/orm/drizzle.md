---
outline: deep
---

# Drizzle

Drizzle は TypeScript の ORM です。コードで SQL の表を書き、その表に対して照会・挿入・更新します。書き方は SQL に近く、MySQL、PostgreSQL、SQLite などに対応します。表の定義、クエリ、マイグレーションは [Drizzle 公式ドキュメント](https://orm.drizzle.team/docs/overview) を見てください。

SQL プロジェクトでよくある困りごとは、**表はすでに Drizzle で定義済みなのに、HTTP の入出力用 schema をもう一式手書きする**こと。列を変えると二箇所がずれる。`@aomex/drizzle` は表オブジェクトから `drizzleInput` / `drizzleOutput` を作り、トランザクションコンテキストと一意制約の扱いも用意する。このページでは表の定義からルート、Json の締め、トランザクション、409 まで進める。

`drizzle-orm` は **0.45.0 以上、1 未満**。ドライバは DB に合わせて `mysql2`、`postgres`、`better-sqlite3` などを選ぶ。

```bash
pnpm add @aomex/drizzle drizzle-orm
# MySQL の例ではドライバも入れる：
pnpm add mysql2
```

## 表を定義する

Drizzle のいつもの書き方で表を出す。ファイルは `src/models/`、名前は `xxx.model.ts`。スキャフォールド根の `drizzle.config.ts` がこれらのファイルを読みます。`json` 列はデフォルトで緩い（オブジェクトも配列も通る）。形を固定するなら下の [`withValidator`](#json-列の形を固定する) を使う。自動採番の主キーやデフォルト付きの列は、書き込み時に省略できる——生成規則は次の節。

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

`.notNull()`、`.default()`、`.array()` は列側に書いてから `withValidator` で包む。順序が逆だと列設定が乗らないことがある。

## モデルから検証を生成する

`src/schemas/article.schema.ts` で表から書き込み / 読み出しの schema を作り、API ごとに `pick` / `extend` / `partial` する。`drizzleInput` / `drizzleOutput` の戻りは普通の schema で、チェーンは [schema](/ja/validators/schema) と同じ。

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

書き込み行（`drizzleInput`）：

- デフォルトがある、または列が nullable：フィールドは optional。クライアントは渡さなくてよい。
- 列が nullable：さらに nullable。明示的に `null` を渡せる。
- `generatedAlways` / identity always の列：**書き込み schema に入らない**。クライアントが送っても推論に現れない。

読み出し行（`drizzleOutput`）：列はすべて残る。nullable 列は `T | null` で、型上 `undefined` として欠けられない。ビューも `drizzleOutput` に渡せる。`drizzleInput` は表だけ。

この時点で作成 API の `ctx.body.title` は trim 済みの string。PATCH で `articleUpdateBody` を使うと各フィールドは optional になる。

## ルートに載せる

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

表を変えたらモデルと派生 schema を直し、ルート側で列型を手コピーしなくてよい。`withValidator` や `pick` の一覧を忘れると、新しい列は作成 body に自動では出てこない。

## Json 列の形を固定する

検証器を付けていない普通の `json` / `jsonb` はオブジェクトか配列だけを受け付ける。空文字 `''` は型エラーで、optional が「未送信」にはしない。`withValidator` は aomex のルールを列に載せ、`$type` で推論を注入する。作成 / 照会で `tags` にホバーすると `unknown` ではなく `string[]` が見える。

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

検証器の推論はその列の現在の data に代入でき、トップレベルは非 null であること。nullable か、省略できるかは `.notNull()` / デフォルトの nullable が決める。検証器側に `optional()` / `nullable()` を重ねて列を nullable に見せない。

普通の json 列では、載せたルールがデフォルトの「オブジェクトまたは配列」を**置き換える**。ほかの列型では、載せたルールと列自身のルールが allOf になる——たとえば text は先に文字列として見て、そのあと enum を通す。

先に `.notNull()`、そのあと `withValidator`：

```typescript
// [!code --]
tags: withValidator(json(), rule.array(rule.string())).notNull(),
// [!code ++]
tags: withValidator(json().notNull(), rule.array(rule.string())),
```

## 列挙：drizzleEnum

表の `pgEnum`、MySQL / SingleStore の enum builder、または `enumValues` を持つオブジェクトを、単一フィールドの `rule.enum` にできる。リテラルを二重に書かなくてよい：

```typescript
import { drizzleEnum } from '@aomex/drizzle';
import { pgEnum } from 'drizzle-orm/pg-core';

export const mood = pgEnum('mood', ['sad', 'ok', 'happy']);
export const moodRule = drizzleEnum(mood); // [!code highlight]
// 推論は 'sad' | 'ok' | 'happy'
```

列がすでに enum なら、`drizzleInput` / `drizzleOutput` のそのフィールドはもともと列挙として検証される。`drizzleEnum` は「このフィールドだけ欲しい、表全体を pick したくない」ルート向け。

## トランザクション内でも元のクライアントを使う：withDrizzleTransactionContext

Drizzle の対話的トランザクションのコールバックは `tx` を渡す。Service がまだ `import { db }` で書くと、問い合わせは**トランザクション外**の接続に落ちる——半分コミット、半分ロールバック。普通は `tx` を下まで渡す。

組み立てルートでクライアントを `withDrizzleTransactionContext` で包む。以降 `transaction` の実行中にこのプロキシ経由で問い合わせると、自動で**現在のトランザクションクライアント**に入り、`tx` を層ごとに渡さなくてよい。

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

業務ではいつもどおりトランザクションを開く。以前は `tx` を Service まで渡していた。包んだあとはコールバック内でモジュール級の `db` を使い続けてよい（同じクライアントを再度 import してもトランザクションに入る）：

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

コールバックが受け取るプロキシはこのトランザクションに固定される。その上の `transaction` はネストしたトランザクション（savepoint）に入る。内側の失敗を外側が捕まえたあと、続く問い合わせは外側のトランザクションクライアントを使う。トランザクションクライアントに `transaction` が無いときは、トランザクション外へ黙って走らず失敗する。

⚠️ トランザクションのコールバック内で `setTimeout` して書き込みを遅らせない。登録時点で非同期コンテキストに入り、コールバックが戻ったあとも**その**トランザクションに乗ったまま。コミット時期とエラー境界が制御しにくい。書き込みはコールバック内で `await` して終わらせる：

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

⚠️ すでに開いているトランザクションでは、`transaction` の引数は**コールバック関数**でなければならない。ネストもコールバックを使い、ほかの形は渡さない。

トランザクション中、ルートクライアントにしか無いメソッド（下位接続の `end` / `close` など）はすぐ失敗し、トランザクション外のクライアントには回らない。クライアントごとにコンテキストは別。同じクライアントを再度包んでも、返るのは同じプロキシ。

SQLite の同期ドライバでは `transaction` が Promise ではなく値を返すことがある。包んだあともその挙動は変わらない。ドライバ本来の同期 / 非同期の使い方に従う。

## 一意制約衝突：drizzleUniqueConstraint

create / update が一意制約や主キー衝突に当たると、ドライバエラーはしばしば Drizzle の `cause` に包まれ、文言に SQL、パラメータ、機微な断片が混ざることがある。そのままクライアントへ出すのは見栄えも安全面もよくない。

`drizzleUniqueConstraint()` を掛けると、下流から外へ投げ続けられた一意衝突が `DrizzleUniqueConstraintError` に差し替わる——HTTP **409**、`expose: true`、文言は固定（既定「レコードは既に存在します」、または渡した文字列）。元のエラーは `cause` に残る。ほかのエラーはそのまま再 throw。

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

外向け文言を変えるときは文字列を渡す。空文字も渡したとおり使い、既定文には戻らない：

```typescript
mount: [drizzleUniqueConstraint('タイトルはすでに使われています')],
```

扱うのは**外へ投げ続けられた**衝突だけ。action / Service で `try/catch` して捕まえると、このミドルウェアには届かない。検出範囲は PostgreSQL（`23505`）、MySQL（`ER_DUP_ENTRY` / `errno` 1062）、SQLite の一意 / 主キー制約。0.45 以降、`cause` 上のドライバエラーも認識する。

業務側で一意衝突かどうか見るときは `isDuplicateKey`（`cause` を有限深度まで辿ってエラーコードを見る。`instanceof` は使わない）。ミドルウェアが書き換えたエラーは `instanceof DrizzleUniqueConstraintError` で見る——`isDuplicateKey` は**それを認めない**：

```typescript
import { isDuplicateKey, DrizzleUniqueConstraintError } from '@aomex/drizzle';

try {
  await createArticle(data);
} catch (error) {
  if (isDuplicateKey(error)) {
    // 文言を差し替える / 業務結果を返す。捕まえるとミドルウェアはこの衝突を見ない
    throw new DrizzleUniqueConstraintError('タイトルはすでに使われています', error);
  }
  throw error;
}
```

OpenAPI に 409 を出すなら、上のように `response({ statusCode: 409 })` を明示する（グローバルな [formatError](/ja/web/errors) からエラー形を借りてもよい）。

トランザクション包装は `WebApp.mount` 不要。一意衝突を 409 にまとめるなら、上の `drizzleUniqueConstraint()` をルートまたはアプリに掛ける。

## エクスポート一覧

| エクスポート | ルートでのよくある使い方 |
| --- | --- |
| `drizzleInput` | 表から書き込み schema を作り、`pick` / `extend` |
| `drizzleOutput` | `response({ content })`。表またはビュー |
| `drizzleEnum` | 表の列挙に揃えた単一フィールド規則 |
| `withValidator` | Json / 列に aomex ルールと推論を固定 |
| `withDrizzleTransactionContext` | クライアントを包み、トランザクション内で元クライアントへ再アクセスすると現在のトランザクションに入る |
| `drizzleUniqueConstraint` | ルート / アプリに掛け、外へ出た一意衝突を 409 の固定文言に差し替える |
| `isDuplicateKey` | 業務側で元の一意衝突を判定（ミドルウェア書き換え後のエラーは認めない） |
| `DrizzleUniqueConstraintError` | ミドルウェアが投げる 409 エラー。書き換え後は `instanceof` で識別 |

## 関連

- [Drizzle 公式ドキュメント](https://orm.drizzle.team/docs/overview)
- [バリデータ概要](/ja/validators/)
- [schema の派生](/ja/validators/schema)
- [Prisma](/ja/orm/prisma)（同じ問題の Prisma 側）
- [Mongoose](/ja/orm/mongoose)
- [エラー処理](/ja/web/errors)
- [OpenAPI の生成](/ja/openapi/)
