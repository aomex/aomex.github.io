---
outline: deep
---

# Scalar UI

[Scalar](https://github.com/scalar/scalar) は API ドキュメントページです。閲覧画面は新しく、ページ内で試せます。読むのは OpenAPI の契約で、出所は書き出した `openapi.json` / YAML、または実行時の `generateOpenapi` です。

先に画面を見たいときは [公式デモ](https://galaxy.scalar.com/) を開き、製品紹介は [Scalar のドキュメント](https://docs.scalar.com/) を見てください。契約の出所は [OpenAPI を生成](/ja/openapi/) です。[Swagger UI](/ja/openapi/swagger-ui) / [Redoc UI](/ja/openapi/redoc-ui) と同じサイトに共存でき、`uriPrefix` はぶつけないでください（既定は `/scalar`）。

掛けたあと、手元で `/scalar`（または設定した接頭辞）を開くとインターフェース文書が見え、ページが契約を取れているか確認できます。まだ起動できるプロジェクトがないときは、先に [クイックインストール](/ja/starting/installation) を進めてください。まだ OpenAPI を生成していないなら、先に [OpenAPI を生成](/ja/openapi/) を済ませてください。動的生成のとき、Web 入口は `app` を `export` し、`import.meta.main` で `app.listen()` を包みます。スキャフォールドの既定は Scalar で、パスにはよくランダムな文字列が付きます。

## Scalar を入れる

**プロジェクト根**で実行します：

```bash
pnpm add @aomex/scalar-ui
```

動的生成にはさらに：

```bash
pnpm add @aomex/openapi-generator
```

## すでに書き出した契約を使う

`src/web.ts` を開き、`mount` に `scalarUI` を掛けます：

```typescript
// src/web.ts
import { scalarUI } from '@aomex/scalar-ui';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [
    scalarUI({ openapi: './openapi.json' }), // [!code highlight]
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  app.listen(3000);
}
```

`.yaml` / `.yml` のパスにも対応します。

起動：

```bash
pnpm start
```

ブラウザで [http://localhost:3000/scalar](http://localhost:3000/scalar) を開きます。Scalar のドキュメントページが見え、ページの案内に従って試せるはずです。同じ接頭辞の [http://localhost:3000/scalar/openapi.json](http://localhost:3000/scalar/openapi.json) は、ページが取る規範です。

ファイルがない、またはパスを間違えると、ドキュメントページは開けません。コードだけ変え、もう一度書き出さないと、ページは古い契約のままです。

## 実行時 generateOpenapi

スキャフォールドでより多いやり方は、書き出さず、`openapi` 関数の中で直接生成することです。本番と同じ `app` を渡さなければなりません：

```typescript
// src/web.ts
import { scalarUI } from '@aomex/scalar-ui';
import { generateOpenapi } from '@aomex/openapi-generator'; // [!code ++]
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [
    scalarUI({ openapi: './openapi.json' }), // [!code --]
    scalarUI({ // [!code ++]
      uriPrefix: '/api-docs', // [!code ++]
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

`pnpm start` のあと [http://localhost:3000/api-docs](http://localhost:3000/api-docs) を開きます。`generateOpenapi` は本番と同じ `app` を渡さなければなりません。でないと、ページ上の認証とエンベロープが実環境と合いません。

`scalarUI` は普通の Web ミドルウェアです。サイト全体で [レスポンスのエンベロープ](/ja/web/envelope) を開いているとき、ドキュメントページはエンベロープを飛ばします。

## ドキュメントのアドレスを変える

既定の `/scalar` は推測しやすいです。ランダムな文字列付きのパスに変えるのがおすすめです。ランダムな文字列は認証ではありません。

```typescript
scalarUI({
  openapi: './openapi.json',
  uriPrefix: '/scalar-7c3e9a1f02b48d6e',
});
```

変えたあと、新しいアドレスを開きます。Swagger / Redoc と同時に開くときは、三つの接頭辞をすべて分けてください。

## ドキュメントページを公開するかどうか

`enable` は関数でなければならず、`enable: false` とは書けません。`false` を返すとドキュメントページは描画しません。

開発環境だけで開く：

```typescript
scalarUI({
  openapi: './openapi.json',
  enable: () => { // [!code highlight]
    return process.env.ENABLE_API_DOCS === '1';
  },
});
```

リクエスト単位で門を付ける：

```typescript
scalarUI({
  openapi: './openapi.json',
  uriPrefix: '/scalar-7c3e9a1f02b48d6e',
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

`selfClosing` の既定は `true` です。

::: warning
公開網にドキュメント UI をむき出しにすると、API の地図と試す入口を一緒に渡すのと同じです。推測しにくい接頭辞と、`enable` またはネットワーク隔離を同時に使ってください。
:::

選び方と3つの対照は [ドキュメント UI の選び方](/ja/openapi/choose-ui) を見てください。
