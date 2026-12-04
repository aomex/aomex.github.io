---
outline: deep
---

# Swagger UI

ローカルや内網に**クリックして試せる** API ドキュメントを載せます。前提は OpenAPI Document（落盤した `openapi.json` か実行時 `generateOpenapi`）。長文閲覧は [Redoc UI](/ja/openapi/redoc-ui)、モダンな試行は [Scalar UI](/ja/openapi/scalar-ui)。複数 UI 併存可ですが、**プレフィックスの衝突**に注意してください。

UI の雰囲気：[公式デモ](https://petstore.swagger.io/)。契約の出所：[OpenAPI の生成](/ja/openapi/)。

```bash
pnpm add @aomex/swagger-ui
```

`WebApp.mount` に `swaggerUI` を載せ、開発者は `/swagger`（または設定した prefix）で閲覧し Try it out できます。

## 落盤ファイルか動的 generateOpenapi

**CI 落盤**（よくある）：

```typescript
import { swaggerUI } from '@aomex/swagger-ui';

mount: [
  swaggerUI({ openapi: './openapi.json' }), // [!code highlight]
  routers('./src/routers'),
],
```

ブラウザ：`/swagger`（または `/swagger/index.html`）。仕様 JSON は同プレフィックス下の `openapi.json` であることが多いです。

**本番ルートと同期**（静的ファイルを維持しない）：

```typescript
import { swaggerUI } from '@aomex/swagger-ui';
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '@/web';

mount: [ // [!code focus:12]
  swaggerUI({
    uriPrefix: '/docs',
    openapi: () => { // [!code highlight]
      return generateOpenapi({
        routers: './src/routers',
        app,
        docs: { openapi: '3.2.1' },
      });
    },
  }),
  routers('./src/routers'),
],
```

`swaggerUI` は mount 上の普通の Web ミドルウェアで、業務ルートの型推論は変えません。`openapi` は**パス文字列**か **`Promise<Document>` を返す関数**；関数のときは **同じ** `WebApp`（`app`）を `generateOpenapi` に渡さないと、ドキュメントの security / envelope が実環境と二重皮になります。

`enable` を関数にすると引数でリクエストコンテキストが取れ、内網ゲートに使えます——戻りが boolean なら型チェックが効きます。

## uriPrefix と本番の enable

| オプション / 書き方 | いつ使う |
| --- | --- |
| `openapi: './openapi.json'` | CI `pnpm aomex openapi` 落盤後に配信 |
| `openapi: () => generateOpenapi(...)` | 契約ファイルをコミットしない；**同じ** `app` を渡す |
| `uriPrefix` | デフォルト `/swagger` を変更；**ランダム文字列**付きを推奨しスキャン後の悪用リスクを下げる |
| `enable` | 本番公網で閉じる、または token / IP 許可リスト |

デフォルトの `/swagger`・`/redoc`・`/scalar` は推測されやすいです。脚手架では `/swagger-7c3e9a1f02b48d6e` のような prefix がよくある——よくあるパスをスキャンしてもページは返りません。ランダム文字列は**認証ではなく**、当たりやすさを下げるだけです。公網では `enable`・内網・ゲートウェイを併用してください。

```typescript
swaggerUI({
  openapi: './openapi.json',
  uriPrefix: '/swagger-7c3e9a1f02b48d6e',
});
```

Swagger をサイト全体でオフにしたい（型上 `enable` は関数必須、`enable: false` は不可）：

```typescript
swaggerUI({
  openapi: './openapi.json',
  enable: () => {
    return false;
  },
});
```

本番でさらに門を置く例：

```typescript
swaggerUI({
  openapi: './openapi.json',
  uriPrefix: '/swagger-7c3e9a1f02b48d6e',
  enable: (ctx) => { // [!code highlight]
    const ipOk = ctx!.request.ip === '127.0.0.1';
    const tokenOk =
      ctx!.request.headers['x-docs-token'] === process.env.DOCS_TOKEN;
    return ipOk || tokenOk;
  },
});
```

載せる位置：一般に routers の前後どちらでも動きますが、**業務 API の prefix と衝突させない**；`redocUI` / `scalarUI` と同時なら各 `uriPrefix` を分け（ランダム文字列推奨）。

::: warning
公網に Swagger を無防備公開するのは、API 地図と Try it out を一緒に渡すことです。ランダム prefix + `enable` / ネットワーク分離を併用してください。
:::

動的 `openapi: () => generateOpenapi(...)` で本番と違う `app` を渡すと、ページは「認証不要」に見え、エンベロープ形状も欠けますが、実際の連携は 401 になり得ます。静的 `openapi.json` だけコードを変えてファイルを更新しないと、UI は古い契約のままです。

Redoc / Scalar との比較・併存・選定は [ドキュメント UI の選び方](/ja/openapi/choose-ui)。

## 関連

- [ドキュメント UI の選び方](/ja/openapi/choose-ui)
- [Scalar UI](/ja/openapi/scalar-ui) · [Redoc UI](/ja/openapi/redoc-ui)
- [OpenAPI の生成](/ja/openapi/)