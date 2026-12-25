---
outline: deep
---

# Redoc UI

[Redoc](https://redocly.com/docs/redoc) は OpenAPI の契約を、長文の閲覧に向いた説明ページに描画します。左にナビ、折りたためるフィールド説明があり、インターフェースの説明書のように見えます。**ページ内で直接試すことはできません**。ブラウザでリクエストを送りたいときは、[Swagger UI](/ja/openapi/swagger-ui)、[Scalar UI](/ja/openapi/scalar-ui)、または自分のクライアントを使ってください。

先に画面を見たいときは、[公式デモ](https://redocly.github.io/redoc/) を開いてください。契約の出所は [OpenAPI を生成](/ja/openapi/) を見てください。複数の UI は同じサイトに共存できます。パス接頭辞は重ねないでください。

`src/web.ts` に `redocUI` を掛けたあと、`/redoc`（または設定した接頭辞）を開くと、左にグループ順のインターフェース説明が見えるはずです。まだ起動できるプロジェクトがないときは、先に [クイックインストール](/ja/starting/installation) を進めてください。まだ OpenAPI を生成していないなら、先に [OpenAPI を生成](/ja/openapi/) を済ませてください。動的生成のとき、Web 入口は `app` を `export` し、`import.meta.main` で `app.listen()` を包みます。

## Redoc を入れる

**プロジェクト根**で実行します：

```bash
pnpm add @aomex/redoc-ui
```

動的生成にはさらに：

```bash
pnpm add @aomex/openapi-generator
```

## Redoc を掛け、書き出したファイルを読む

`src/web.ts` を開き、`mount` に `redocUI` を掛けます。`openapi` は JSON または YAML のパスにできます。先にプロジェクト根にこのファイルがあることを確認します。

```typescript
// src/web.ts
import { redocUI } from '@aomex/redoc-ui';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [
    redocUI({ openapi: './openapi.json' }), // [!code highlight]
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  app.listen(3000);
}
```

起動：

```bash
pnpm start
```

ブラウザで [http://localhost:3000/redoc](http://localhost:3000/redoc) を開きます。Redoc のページが見えるはずです。左はインターフェースのグループ、右は説明です。ページに Try it out は**ありません**。同じ接頭辞で [http://localhost:3000/redoc/openapi.json](http://localhost:3000/redoc/openapi.json) を開き、規範を照合できます。

`openapi.yaml` のパスを間違える、またはビルド時にファイルを実行ディレクトリへコピーしていないと、オンラインでは開けません。契約が書き出しなら、ルートを変えたあともう一度 [OpenAPI を生成](/ja/openapi/) してください。

## 実行時に契約を生成する

静的ファイルを保守したくないときは、`openapi` を関数にします。`generateOpenapi` は本番と同じ `app` を渡さなければなりません。

```typescript
// src/web.ts
import { redocUI } from '@aomex/redoc-ui';
import { generateOpenapi } from '@aomex/openapi-generator'; // [!code ++]
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [
    redocUI({ openapi: './openapi.json' }), // [!code --]
    redocUI({ // [!code ++]
      openapi: () => { // [!code ++]
        return generateOpenapi({ // [!code ++]
          routers: './src/routers', // [!code ++]
          app, // [!code ++]
          docs: { // [!code ++]
            openapi: '3.2.1', // [!code ++]
            info: { title: 'My API', version: '1.0.0' }, // [!code ++]
          }, // [!code ++]
        }); // [!code ++]
      }, // [!code ++]
    }), // [!code ++]
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  app.listen(3000);
}
```

`pnpm start` のあと [http://localhost:3000/redoc](http://localhost:3000/redoc) を開きます。`app` を渡し忘れると、ドキュメント上の認証とエンベロープが実環境と合いません。

`redocUI` は普通の Web ミドルウェアで、業務ルート上の `ctx` の型は変えません。サイト全体で [レスポンスのエンベロープ](/ja/web/envelope) を開いているとき、ドキュメントページはエンベロープを飛ばします。

## Swagger と接頭辞を分けて共存する

プロダクトは Redoc、開発は Swagger で試すとき、2つを同じアプリに掛け、同じファイルを読めます：

```typescript
import { swaggerUI } from '@aomex/swagger-ui';
import { redocUI } from '@aomex/redoc-ui';

mount: [
  swaggerUI({
    openapi: './openapi.json',
    uriPrefix: '/swagger-7c3e9a1f02b48d6e',
  }),
  redocUI({
    openapi: './openapi.json',
    uriPrefix: '/redoc-a1b2c3d4e5f60718', // [!code highlight]
  }),
  routers('./src/routers'),
],
```

二つの接頭辞を同じにすると、あとから掛けた1つがルートを奪い、先に掛けたページは開けないか、内容が乱れます。

::: warning
Redoc はページ内で試せません。連携したい同僚に Redoc のリンクを渡すと、相手は読むだけで、押してリクエストを送れません。インターフェースが壊れたと誤解しやすいです。試す用には Swagger / Scalar のアドレスを別に渡してください。
:::

## ドキュメントのアドレスを変える

既定の接頭辞は `/redoc` です。ランダムな文字列付きのパスに変え、走査される確率を下げるのがおすすめです。ランダムな文字列は認証ではありません。

```typescript
redocUI({
  openapi: './openapi.json',
  uriPrefix: '/redoc-7c3e9a1f02b48d6e',
});
```

変えたあと、新しいアドレスを開きます。まだ `/redoc` にアクセスすると、このドキュメントは開けません。

## ドキュメントページを公開するかどうか

`enable` は関数で、GET のたびに聞きます。`false` を返すと Redoc は描画しません。`enable: false` とは書けません。

本番でドキュメントページを閉じる：

```typescript
redocUI({
  openapi: './openapi.json',
  uriPrefix: '/redoc-7c3e9a1f02b48d6e',
  enable: () => { // [!code highlight]
    return process.env.NODE_ENV !== 'production';
  },
});
```

リクエスト単位で門を付ける：

```typescript
redocUI({
  openapi: './openapi.json',
  uriPrefix: '/redoc-7c3e9a1f02b48d6e',
  enable: (ctx) => { // [!code highlight]
    const ipOk = ctx!.request.ip === '127.0.0.1';
    const tokenOk =
      ctx!.request.headers['x-docs-token'] === process.env.DOCS_TOKEN;
    return ipOk || tokenOk;
  },
});
```

## ドキュメントページにアイコンを付ける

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

`selfClosing` の既定は `true` です。構造は [Scalar UI](/ja/openapi/scalar-ui) と同じです。

選び方と3つの対照は [ドキュメント UI の選び方](/ja/openapi/choose-ui) を見てください。
