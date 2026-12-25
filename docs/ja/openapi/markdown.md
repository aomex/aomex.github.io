---
outline: deep
---

# Markdown 記述

OpenAPI の多くの **description** フィールドは [CommonMark](https://spec.commonmark.org/) として描画されます。Swagger UI、Redoc、Scalar はどれもこれらの説明を解析します。aomex は別の文法を発明しません。文字列の中に Markdown を書き、契約へ生成したあと、ドキュメントページが表示します。

書くのに向くもの：インターフェースの背景、認証の説明、ページングの約束、エラーの説明。`summary` は**一行の短いタイトル**のままにします——サイドバーと一覧は主にこれを見ます。

サイト全体の説明は `docs.info.description`、グループの説明は `docs.tags[].description`、1件のインターフェースはメソッド級の `docs.description` に書きます。変えたらもう一度生成し、ドキュメント UI を開くと、タイトルとリストが描画されているはずです。生成手順は [OpenAPI を生成](/ja/openapi/) を見てください。生成時は本番と同じ `app` を渡し、`mount` を手書きしないでください。グループ名の出所は [Tags によるグループ分け](/ja/openapi/tags) です。描画の効果を見るため、すでに1つのドキュメント UI を開けるとよいです。選び方は [ドキュメント UI の選び方](/ja/openapi/choose-ui) を見てください。

本文に `` `Bearer <token>` `` のような山括弧が出るとき、**ドキュメントサイト自身の Markdown** ではバッククォートに包む必要があります。OpenAPI の description 文字列に書くときは、普通のテキストとして書けば足ります。

## generateOpenapi でサイト全体の説明を書く

サイト全体の説明は `docs.info.description` に置きます。グループの説明は `docs.tags[].description` に置き、名前はルート上の tag と一致させます。

生成スクリプトを新規作成するか変えます（同じ `docs` を Console の `openapi()` に渡しても構いません）：

```typescript
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '@/web';

await generateOpenapi({
  routers: './src/routers',
  app,
  docs: {
    openapi: '3.2.1',
    info: { // [!code focus:18]
      title: 'My API',
      version: '1.0.0',
      description: `
内部サービス向けの HTTP API。

## 認証

公開と明記したインターフェース以外は、\`Authorization: Bearer <token>\` を付けてください。

## 約束

| 項目 | 説明 |
| --- | --- |
| ページング | \`page\` は **1** から |
| 時刻 | ISO-8601、UTC |
`,
    },
    tags: [
      {
        name: 'User',
        description:
          'ユーザードメイン。\n\n詳しくは [ユーザーモデル](https://wiki.example.com/user)。',
      },
    ],
  },
});
```

テンプレート文字列の改行は契約に入ります。表、見出し、太字、インラインコードは、Redoc では Swagger より読みやすいことが多いです。リンクは普通の Markdown リンクで足ります。

Console の書き出しも `docs` を受け、フィールドはここと同じで、結果をファイルに書くだけです。[OpenAPI を生成](/ja/openapi/) の Console 書き出しの節を見てください。

生成したあとドキュメント UI を開くと、ページ先頭に「認証」「約束」これらの説明が出るはずです。スクリプトだけ変え、もう一度生成せず、ドキュメント UI が古い `openapi.json` を読んでいると、ページは変わりません。

## ルートで1件インターフェースの長い説明を書く

1件インターフェースの長い説明は、メソッド級の `docs.description` に書きます。`summary` は一覧用の短い文です。Router 級には `deprecated` などを書け、メソッド級と浅くマージされます。

ファイル全体を下げたいときは、`new Router` 上で一度印を付けます。そのファイルのインターフェースはドキュメント UI で取り消し線になります：

```typescript
// src/routers/legacy.router.ts
import { Router } from '@aomex/web';

export const router = new Router({
  prefix: '/legacy',
  docs: {
    tags: ['Legacy'],
    deprecated: true, // [!code highlight]
  },
});

router.get('/ping', {
  docs: { summary: '旧版のハートビート（/v2/ping を使ってください）' },
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

ユーザー詳細に一段の説明を書き、成功 / 失敗の出口を宣言する：

```typescript
// src/routers/user.router.ts
import { params, response, Router } from '@aomex/web';
import { rule } from '@aomex/common';

export const router = new Router({
  prefix: '/users',
  docs: { tags: ['User'] },
});

router.get('/:id', { // [!code focus:27]
  docs: {
    summary: 'ユーザー詳細',
    description: `
主キーでユーザーを取る。

- 存在する → **200** + ユーザーオブジェクト
- 存在しない → **404**（グローバルのエラー形式を参照）

\`\`\`
GET /users/42
\`\`\`
`,
  },
  mount: [
    params({ id: rule.int() }),
    response({
      statusCode: 200,
      description: 'ユーザーが見つかった。body はプロフィールのフィールド',
      content: { id: rule.int(), name: rule.string() },
    }),
    response({ statusCode: 404, description: 'ユーザーが存在しない' }),
  ],
  action: async (ctx) => {
    ctx.send({ id: ctx.params.id, name: 'Ada' });
  },
});
```

もう一度生成してドキュメント UI を再読み込みし、「ユーザー詳細」を開くと、上のリストと例のリクエストが見えるはずです。`summary` に改行を入れると、サイドバーのタイトルが団子になります。

## パラメータと応答に短い説明を書く

`response({ description })`、および検証器上の `.docs({ description })` にも、短い Markdown を書けます。パラメータ説明では複雑な表を控え、サイドバーの余白は限られています。

```typescript
import { query } from '@aomex/web';
import { rule } from '@aomex/common';

query({
  page: rule.int().min(1).default(1).docs({
    description: 'ページ番号。**1** から', // [!code highlight]
  }),
});
```

この塊を一覧ルートに掛け、生成したあとドキュメント UI のパラメータ欄に「**1** から」が見えるはずです。

## どこに書くか

| 場面 | どこに書くか |
| --- | --- |
| サイドバーのタイトル | `docs.summary`。改行を入れない |
| 1件インターフェースの操作説明、例のリクエスト | メソッド級の `docs.description` |
| サイト全体の約束 | `generateOpenapi` / `openapi()` の `docs.info.description` |
| グループの導入 | `docs.tags[].description` |
| コードフェンス | テンプレート文字列の中に \`\`\` を書く。外側の TypeScript コードブロックとぶつかるなら、インデント付きコードブロックに替える |

文言を変えたら、もう一度 `generateOpenapi` するか `pnpm aomex openapi` し、ドキュメント UI を再読み込みします。静的な `openapi.json` モードでは、もう一度書き出さないとページは更新されません。

Markdown の効果を見るときは、[Swagger UI](/ja/openapi/swagger-ui) · [Redoc UI](/ja/openapi/redoc-ui) · [Scalar UI](/ja/openapi/scalar-ui) を開きます。
