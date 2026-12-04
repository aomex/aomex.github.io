---
outline: deep
---

# Markdown 文案

OpenAPI の多くの **description** フィールドは **CommonMark** でレンダリングされます（Swagger UI / Redoc とも）。aomex は独自構文を増やしません——文字列に Markdown を書き、Document に入れたあとドキュメントサイトが表示します。

向いている内容：API の背景、認証の説明、ページングの約束、エラーコード表。`summary` は**一行の短いタイトル**のままがよい——サイドバーと一覧は主にこれを見ます。

## generateOpenapi で書く

サイト全体の説明は `docs.info.description`；グループ説明は `docs.tags[].description`（ルートの tag 名と対応。 [Tags グループ分け](/ja/openapi/tags) 参照）。

```typescript
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '@/web';

await generateOpenapi({
  routers: './src/routers',
  app,
  docs: { // [!code focus:18]
    openapi: '3.2.1',
    info: {
      title: 'My API',
      version: '1.0.0',
      description: `
面向内部服务的 HTTP API。

## 鉴权

除标注为公开的接口外，请带 \`Authorization: Bearer <token>\`。

## 约定

| 项 | 说明 |
| --- | --- |
| 分页 | \`page\` 从 **1** 起 |
| 时间 | ISO-8601，UTC |
`, // [!code highlight]
    },
    tags: [
      {
        name: 'User',
        description: '用户域。\n\n详见 [用户模型](https://wiki.example.com/user)。',
      },
    ],
  },
});
```

テンプレート文字列の改行は Document に入ります。表・見出し・太字・行内コードは Redoc のほうが Swagger より読みやすいことが多いです。リンクは普通の Markdown リンクで構いません。

::: tip
Console 落盤（`openapi()` / `pnpm aomex openapi`）も同じ `docs` フィールドを受け取り、違いは結果をファイルに書くことだけです。
:::

## ルートで書く

単一 operation の長い説明はメソッド級 `docs.description`；一覧用の短句は `summary`。Router 級でも `deprecated` などが書け、メソッド級と浅いマージです。ファイルごと廃止するときは `new Router` に一度付ければ、そのファイルの全 operation が UI で取り消し線になります：

```typescript
export const router = new Router({
  prefix: '/legacy',
  docs: {
    tags: ['Legacy'],
    deprecated: true,
  },
});

router.get('/ping', {
  docs: { summary: '旧版心跳（请改用 /v2/ping）' },
  action: async (ctx) => {
    ctx.send({ ok: true });
  },
});
```

```typescript
import { response, Router } from '@aomex/web';
import { rule } from '@aomex/common';

export const router = new Router({
  prefix: '/users',
  docs: { tags: ['User'] },
});

router.get('/:id', { // [!code focus:22]
  docs: {
    summary: '用户详情',
    description: `
按主键取用户。

- 存在 → **200** + 用户对象
- 不存在 → **404**（见全局错误格式）

\`\`\`
GET /users/42
\`\`\`
`, // [!code highlight]
  },
  mount: [
    response({
      statusCode: 200,
      description: '找到用户；body 为资料字段',
      content: { id: rule.int(), name: rule.string() },
    }),
    response({ statusCode: 404, description: '用户不存在' }),
  ],
  action: async (ctx) => {
    // …
  },
});
```

`response({ description })` や検証子の `rule.*.docs({ description })` にも短い Markdown が書けます（パラメータ説明に複雑な表は避け、サイドバー幅に注意）。

```typescript
query({
  page: rule.int().min(1).default(1).docs({
    description: '页码，从 **1** 起', // [!code highlight]
  }),
}),
```

## 書くときの注意

| 場面 | 推奨 |
| --- | --- |
| サイドバータイトル | `summary` を使い、改行を入れない |
| 操作説明 / サンプルリクエスト | `docs.description` |
| サイト全体の約束 | `generateOpenapi` → `docs.info.description` |
| グループの導入 | `docs.tags[].description` |
| コードフェンス | テンプレート文字列内に \`\`\`；外側 TS fence と衝突するならインデントコードブロック |

文案を変えたら `generateOpenapi` を再実行するか、動的 Swagger / Redoc を再読込しないとレンダ結果は変わりません。静的 `openapi.json` 運用では [OpenAPI の生成](/ja/openapi/) もう一度走らせてください。

## 次のステップ

- [Tags グループ分け](/ja/openapi/tags)：名前の出所と上書き
- [OpenAPI の生成](/ja/openapi/)：ルートスキャンと `app`
- [Swagger UI](/ja/openapi/swagger-ui) · [Redoc UI](/ja/openapi/redoc-ui)：Markdown のプレビュー