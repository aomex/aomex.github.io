---
outline: deep
---

# クエリ文字列

URL の `?` の後ろ、たとえば `/users?page=1&keyword=ada` の `page` と `keyword` がクエリ文字列です。一覧の絞り込み、ページング、並び替えは、たいていここに置きます。

ルートの mount に `query()` を載せ、[バリデータ](/ja/validators/) で各パラメータの型と範囲を書きます。通れば業務ではそのまま `ctx.query` を使います。通らなければ自動で **422** を返し、action には入りません。

このページの `query()` は**クエリ文字列のミドルウェア**であり、HTTP の動詞ではありません。複雑な条件をリクエストボディに入れ、それでも読み取り専用で再試行できる状態を保ちたいときは、[ルート上の `router.query`](/ja/web/router#http-メソッド)（HTTP QUERY）を使います。サービスがまだ上がっていないときは、先に [Web アプリのエントリ](/ja/web/) と [API ルート](/ja/web/router) を見てください。`query()` は `@aomex/web` から、`rule` は `@aomex/common` から import します。追加のパッケージは不要です。`min`、`default`、`optional` の詳しい説明は [バリデータのチェーンメソッド](/ja/validators/chain) にあります。

## /users にページングを載せる

次の全文を `src/routers/user.router.ts` に貼ります。ファイルがなければ新しく作ってください。

```typescript
// src/routers/user.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router();

router.get('/users', { // [!code focus:13]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      size: rule.int().min(5).max(50).default(10),
      keyword: rule.string().optional(),
    }),
  ],
  action: async (ctx) => {
    const { page, size, keyword } = ctx.query;
    ctx.send({ page, size, keyword, items: [] });
  },
});
```

`page`、`size` は整数でなければなりません。`page` は少なくとも 1 です。クライアントが送らなければ、それぞれ `1` と `10` になります。`keyword` は省略でき、省略すると `undefined` です。query() を載せたら、action では `ctx.query` を使い、検証済みのデータとして `ctx.request.query` は使わないでください。

サービスを起動し（スキャフォールドなら `pnpm start`）、続けて:

```bash
curl 'http://localhost:3000/users?page=2&size=20&keyword=ada'
curl 'http://localhost:3000/users'
curl 'http://localhost:3000/users?page=0'
```

1 本目では `"page": 2`、`"size": 20`（文字列ではなく数字）が見えるはずです。2 本目はパラメータなしで、`page` が `1`、`size` が `10` です。3 本目の `page=0` は `min(1)` を満たさず、HTTP ステータスは **422** で、action には入りません。

query() を載せたあと、`ctx.query` には宣言したキーだけが入ります。`default()` のあと、省略されたパラメータは型のうえでは必ずある数字か文字列です。`optional()` のフィールドの型には `undefined` が付きます。query() を載せていないときは、`ctx.request.query` のような広い型しかなく、そのまま信頼できる入力としては使わないでください。

::: warning
action の中で `Number(ctx.request.query.page)` を手書きしないでください。422 もなく、型も絞られず、OpenAPI にもこれらのパラメータは出ません。
:::

クエリ文字列は、ほぼいつもテキストとして入ってきます。`rule.int()` は既定で `'2'` を数字の `2` にします。query に `strict()` を開けると、`'2'` は検証に落ちることが多いです。クエリ文字列では、普通は **strict を開けない**でください。[共通チェーン](/ja/validators/chain) を参照してください。

## 複数の一覧で同じページング規則を使う

複数の一覧 API がどれも `page` / `size` / `q` を必要とするときは、フィールドを `src/schemas/*.schema.ts` にまとめ、ルートでは `query(listQuerySchema)` と書きます。ページングの上限や既定値を変えるときは一箇所だけ直し、OpenAPI も同じ説明に従います。schema とは何かは [schema](/ja/validators/schema) を見てください。

`src/schemas/list-query.schema.ts` を新しく作ります。

```typescript
// src/schemas/list-query.schema.ts
import { schema, rule } from '@aomex/common';

export const listQuerySchema = schema({
  page: rule.int().min(1).default(1), // [!code highlight]
  size: rule.int().max(100).default(20),
  q: rule.string().trim().optional(),
});
```

ルートで参照します。

```typescript
// src/routers/user.router.ts
import { query, Router } from '@aomex/web';
import { listQuerySchema } from '@/schemas/list-query.schema';

export const router = new Router();

router.get('/users', { // [!code focus:7]
  mount: [query(listQuerySchema)],
  action: async (ctx) => {
    const { page, size, q } = ctx.query;
    ctx.send({ page, size, q, items: [] });
  },
});
```

起動したあと:

```bash
curl 'http://localhost:3000/users?page=3&q=ada'
curl 'http://localhost:3000/users?page=0'
```

1 本目では `page` が `3`、`q` が前後の空白を除いた `ada` になるはずです。2 本目の `page=0` は schema の `min(1)` を満たさず、**422** になるはずです。

並び替えのフィールドが決まったいくつかの値だけなら、列挙を使い、既定値を付けます。

```typescript
query({
  sort: rule.enum(['name', 'createdAt'] as const).default('createdAt'),
}),
```

`/users?sort=email` にアクセスすると 422 になります。`sort` を送らなければ、`ctx.query.sort` は `'createdAt'` です。

OpenAPI でパラメータに説明を付けたいときは、rule に書きます。

```typescript
query({
  page: rule.int().min(1).default(1).docs({ description: 'ページ番号。1 から始まる' }),
}),
```

## パスパラメータ、リクエストボディとの分担

三種の入力の出どころは混ぜないでください。**query** は絞り込みとページング（読み取り専用の GET 向き）、**params** はパス上の一つのリソース、**body** は作成や更新で送る内容です。置き場所を間違えると、キャッシュ、ログ、OpenAPI が実際の意味と食い違います。

| 出どころ | よくある用途 | 専用ページ |
| --- | --- | --- |
| query | 絞り込み、ページング、並び替え | このページ |
| params | パス上のリソース ID。例: `/users/:id` | [パスパラメータ](/ja/web/params) |
| body | POST / PUT / PATCH で送る JSON やフォーム | [リクエストボディ](/ja/web/body) |

とても長い JSON の絞り込み条件を query に押し込むと、URL が極端に長くなり、キャッシュもしにくくなります。そういう場合は POST + `body()` に切り替えられますが、外向けには「GET としてキャッシュしてよい」とは約束しないでください。リソースを作るのに query で長い JSON を送るのも、よくある約束とは合いません。

一覧ページのフロントは、追跡用のパラメータを余分に付けることがよくあります。query に必須項目をむやみに増やさないでください。連携する側が 422 を受け取りやすくなります。`default()` は型のうえで既定値を持たせますが、アクセスログに残る元の URL に `?page=1` が付いているとは限りません。

検証失敗時の案内文の言語は [WebApp.language](/ja/web/#language) に従います。エラーを揃った JSON にまとめたいときは [エラー形式](/ja/web/errors) を見てください。パス上の id の検証は [パスパラメータ](/ja/web/params) です。
