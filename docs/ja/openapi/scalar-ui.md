---
outline: deep
---

# Scalar UI

[Scalar](https://github.com/scalar/scalar) ベースの API ドキュメントページです。読みやすさはモダンで、ページ内試行もできます。契約は落盤した `openapi.json` / yaml、または実行時 `generateOpenapi`。 [Swagger UI](/ja/openapi/swagger-ui) / [Redoc UI](/ja/openapi/redoc-ui) と併存可ですが、**`uriPrefix` の衝突**に注意（デフォルト `/scalar`）。

UI の雰囲気：[公式デモ](https://galaxy.scalar.com/)。契約の出所：[OpenAPI の生成](/ja/openapi/)。

```bash
pnpm add @aomex/scalar-ui
```

`WebApp.mount` に `scalarUI` を載せ、`/scalar`（または設定した prefix）で閲覧します。

## 落盤ファイルか動的 generateOpenapi

**CI 落盤済み**（一般的）：

```typescript
import { scalarUI } from '@aomex/scalar-ui';

mount: [
  scalarUI({ openapi: './openapi.json' }), // [!code highlight]
  routers('./src/routers'),
],
```

yaml / yml パスも可。ブラウザ：`/scalar`；同プレフィックス下に `openapi.json` があることが多いです。

**本番ルートと同期**：

```typescript
import { scalarUI } from '@aomex/scalar-ui';
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '@/web';

mount: [ // [!code focus:12]
  scalarUI({
    uriPrefix: '/api-docs',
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

`scalarUI` は普通の Web ミドルウェアです。`openapi` はパス文字列か Document（非同期可）を返す関数；関数のときは **同じ** `WebApp`（`app`）を渡し、security / envelope が実環境と二重にならないようにします。全站 [envelope](/ja/web/envelope) があるとき、ドキュメントページは自動 `skipEnvelope` されエンベロープで包まれません。

## uriPrefix、enable、headTags

| オプション / 書き方 | いつ使う |
| --- | --- |
| `openapi: './openapi.json'` / `.yaml` | CI `pnpm aomex openapi` 落盤後 |
| `openapi: () => generateOpenapi(...)` | 契約をコミットしない；**同じ** `app` |
| `uriPrefix` | デフォルト `/scalar`；**ランダム文字列**付き paths を推奨 |
| `enable` | 本番公網で閉じる、token / IP 許可 |
| `headTags` | ドキュメントページ `<head>` に favicon、追加 meta / link |

`/scalar`・`/swagger` はスキャンされやすいです。プレフィックスにランダム一段（例 `/scalar-7c3e9a1f02b48d6e`）を付けるのは当たりにくくするだけで、**`enable` / 内網分離の代わりにはなりません**——[Swagger UI](/ja/openapi/swagger-ui) と同じ発想です。

開発だけ開くとき、`enable` は単に boolean を返せます（オプション自体は関数のまま、`enable: false` と書けません）：

```typescript
scalarUI({
  openapi: './openapi.json',
  enable: () => {
    return process.env.ENABLE_API_DOCS === '1';
  },
});
```

リクエスト単位の門：

```typescript
scalarUI({
  openapi: './openapi.json',
  uriPrefix: '/scalar-7c3e9a1f02b48d6e', // [!code highlight]
  enable: (ctx) => { // [!code highlight]
    const ipOk = ctx!.request.ip === '127.0.0.1';
    const tokenOk =
      ctx!.request.headers['x-docs-token'] === process.env.DOCS_TOKEN;
    return ipOk || tokenOk;
  },
});
```

favicon など：

```typescript
scalarUI({
  openapi: './openapi.json',
  headTags: [
    {
      tag: 'link',
      props: {
        rel: 'shortcut icon',
        type: 'image/x-icon',
        href: '/favicon.ico',
      },
    },
  ],
});
```

載せる位置：業務 API prefix と衝突させない；`swaggerUI` / `redocUI` と同時なら三つの `uriPrefix` をすべて分ける（ランダム文字列推奨）。

::: warning
公網にドキュメント UI を晒すのは API 地図と試行能力を一緒に渡すことです。ランダム prefix + `enable` / ネットワーク分離を併用してください。
:::

動的 `openapi` で `app` が本番と違うと、ページの認証・エンベロープ形状が連携とズレます。静的ファイル運用ではルート変更後に [OpenAPI の生成](/ja/openapi/) で再落盤してください。

Swagger / Redoc との比較・併存は [ドキュメント UI の選び方](/ja/openapi/choose-ui)。

## 関連

- [ドキュメント UI の選び方](/ja/openapi/choose-ui)
- [Swagger UI](/ja/openapi/swagger-ui) · [Redoc UI](/ja/openapi/redoc-ui)
- [OpenAPI の生成](/ja/openapi/)