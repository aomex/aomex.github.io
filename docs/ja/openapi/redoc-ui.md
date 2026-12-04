---
outline: deep
---

# Redoc UI

プロダクトや連携先向けに**長文向け**の API 説明を載せます。左ナビと折りたたみ schema で Swagger よりすっきり読めます。Redoc **はページ内 Try it out 不可**——手元検証は [Swagger UI](/ja/openapi/swagger-ui)、[Scalar UI](/ja/openapi/scalar-ui)、または自前クライアントを使います。複数 UI を同サイトに並べてもよいですが、**ルートプレフィックスの重複**に注意してください。

UI の雰囲気：[公式デモ](https://redocly.github.io/redoc/)。契約の出所：[OpenAPI の生成](/ja/openapi/)。

```bash
pnpm add @aomex/redoc-ui
```

mount に `redocUI` を載せ、チームは `/redoc`（デフォルト）で同じ OpenAPI（JSON / YAML パスどちらも可）を読めます。

## Swagger とプレフィックスを分けて併存

```typescript
import { redocUI } from '@aomex/redoc-ui';
import { generateOpenapi } from '@aomex/openapi-generator';
import { app } from '@/web';

mount: [ // [!code focus:13]
  redocUI({
    openapi: './openapi.yaml', // [!code highlight]
    // 或与 Swagger 一样用函数：
    // openapi: () => {
    //   return generateOpenapi({
    //     routers: './src/routers',
    //     app,
    //     docs: { openapi: '3.2.1' },
    //   });
    // },
  }),
  routers('./src/routers'),
],
```

Swagger と併用する例：

```typescript
mount: [
  swaggerUI({ openapi: './openapi.json', uriPrefix: '/swagger' }),
  redocUI({ openapi: './openapi.json', uriPrefix: '/redoc' }), // [!code highlight]
  routers('./src/routers'),
],
```

::: warning
Redoc **はページ内で試せません**。QA に Swagger 代替と誤解されないよう注意。他 UI と併存するときは `uriPrefix` を分け、**ランダム文字列**付き（例 `/redoc-7c3e9a1f02b48d6e`）を推奨し、スキャン後の悪用リスクを下げます——詳細は [Swagger UI](/ja/openapi/swagger-ui)。
:::

Swagger UI と同様、`redocUI` は Web ミドルウェア設定であり、業務ルート上の ctx の型は変えません。`openapi` は文字列パスか Document を返す非同期関数；関数のとき `generateOpenapi` のオプション型は [OpenAPI の生成](/ja/openapi/) と同じです。

アクセス制御・`uriPrefix`（ランダム文字列含む）・`enable` などは Swagger / Scalar **と同じ考え方**——具体フィールドはパッケージの型ヒントに従ってください。

```typescript
redocUI({
  openapi: './openapi.json',
  uriPrefix: '/redoc-7c3e9a1f02b48d6e',
});
```

本番でドキュメントページを出したくない：`enable` は**関数型**（GET のたびに問い合わせ）で、`false` を返すと業務ルート側に流れ Redoc は描画されません（`enable: false` と書けません）：

```typescript
redocUI({
  openapi: './openapi.json',
  uriPrefix: '/redoc-7c3e9a1f02b48d6e',
  enable: () => {
    return process.env.NODE_ENV !== 'production';
  },
});
```

サイトアイコンや追加 `<head>` は `headTags`（[Scalar UI](/ja/openapi/scalar-ui) と同構造）：

```typescript
redocUI({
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

Swagger / Scalar との比較・併存・選定は [ドキュメント UI の選び方](/ja/openapi/choose-ui)。静的 `openapi.yaml` のパス誤りやビルド未コピーで本番 404 になります。落盤運用ならルート変更後に [OpenAPI の生成](/ja/openapi/) を再実行してください。

## 関連

- [ドキュメント UI の選び方](/ja/openapi/choose-ui)
- [Swagger UI](/ja/openapi/swagger-ui) · [Scalar UI](/ja/openapi/scalar-ui)
- [OpenAPI の生成](/ja/openapi/)