---
outline: deep
---

# Swagger UI

[Swagger UI](https://swagger.io/tools/swagger-ui/) は、ブラウザで開ける API ドキュメントページです。OpenAPI の契約を読み、インターフェース、パラメータ、応答を並べ、**Try it out** を押してページ内から実リクエストを送れます。手元や社内ネットワークでの連携に向きます。

先に画面の見た目を確認したいときは、[公式デモ](https://petstore.swagger.io/) を開いてください。契約の出所は [OpenAPI を生成](/ja/openapi/) を見てください。長文の閲覧は [Redoc UI](/ja/openapi/redoc-ui)、もう1つの試せる画面は [Scalar UI](/ja/openapi/scalar-ui) です。複数の UI を同時に掛けられます。パス接頭辞は重ねないでください。

掛けたあと、ブラウザで `/swagger`（または変えた接頭辞）を開くとインターフェース一覧が見え、ページが契約を取れているか確認できます。まだ起動できる aomex Web プロジェクトがないときは、先に [クイックインストール](/ja/starting/installation) を進めてください。まだ契約を生成していないなら、先に [OpenAPI を生成](/ja/openapi/) を済ませてください。ディスクに `openapi.json` があるか、実行時に `generateOpenapi` を呼べるかのどちらかです。動的生成のとき、Web 入口は `app` を `export` し、`import.meta.main` で `app.listen()` を包み、ほかのスクリプトが import したときに副作用で起動しないようにします。

## Swagger UI を入れる

**プロジェクト根**で実行します：

```bash
pnpm add @aomex/swagger-ui
```

動的生成にはさらに：

```bash
pnpm add @aomex/openapi-generator
```

## すでに書き出した openapi.json を使う

CI が先に `pnpm aomex openapi` し、ドキュメントページがファイルを読む、よくあるやり方です。先にプロジェクト根にすでに `openapi.json` があることを確認します。なければ、[OpenAPI を生成](/ja/openapi/) に従って一度書き出します。

`src/web.ts` を開き、`mount` の中で `routers(...)` の前かあとに `swaggerUI` を掛けます。接頭辞は業務インターフェースとぶつからないようにします。

```typescript
// src/web.ts
import { swaggerUI } from '@aomex/swagger-ui';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [
    swaggerUI({ openapi: './openapi.json' }), // [!code highlight]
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

ブラウザで [http://localhost:3000/swagger](http://localhost:3000/swagger) を開きます。Swagger UI のページが見え、タイトルは契約の `info.title` から来て、その下にインターフェース一覧があるはずです。同じ接頭辞の [http://localhost:3000/swagger/openapi.json](http://localhost:3000/swagger/openapi.json) は、ページ自身が取る規範です。

パスを間違える、またはファイルがまだ生成されていないと、ドキュメントページは開けません。ルートだけ変え、もう一度書き出していないときは、ページは古い契約のままです。

`openapi` は `.yaml` / `.yml` も指せます。

## 書き出さない：実行時 generateOpenapi

静的ファイルを保守したくないときは、`openapi` を関数にし、中で `generateOpenapi` を呼びます。**本番と同じ** `app` を渡さなければなりません。認証とエンベロープが実環境と一致するためです。

```typescript
// src/web.ts
import { swaggerUI } from '@aomex/swagger-ui';
import { generateOpenapi } from '@aomex/openapi-generator'; // [!code ++]
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [
    swaggerUI({ openapi: './openapi.json' }), // [!code --]
    swaggerUI({ // [!code ++]
      uriPrefix: '/docs', // [!code ++]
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

`pnpm start` のあと [http://localhost:3000/docs](http://localhost:3000/docs) を開きます。あるルートの `summary` を変えて再読み込みすると、ページ上のタイトルも変わるはずです。`app` を渡し忘れる、またはもう1つの簡略 `WebApp` を作ると、ページ上は「認証不要」に見え、連携では 401 になることがあります。

サイト全体で [レスポンスのエンベロープ](/ja/web/envelope) を開いているとき、ドキュメントページはエンベロープを飛ばし、業務 JSON には包まれません。

`swaggerUI` は普通の Web ミドルウェアで、業務ルート上の `ctx` の型は変えません。

## ドキュメントのアドレスを変える

既定の接頭辞は `/swagger` です。このアドレスは推測しやすいです。スキャフォールドは `/swagger-7c3e9a1f02b48d6e` のような接頭辞を書き、外の人がよくあるパスを走査してもドキュメントページに届きにくくします。ランダムな文字列は**認証ではありません**。当たるコストを上げるだけです。公開網では、下の `enable`、社内ネットワーク、またはゲートウェイと組み合わせてください。

```typescript
swaggerUI({
  openapi: './openapi.json',
  uriPrefix: '/swagger-7c3e9a1f02b48d6e',
});
```

変えたあと、ブラウザは新しいアドレスを開きます。例：[http://localhost:3000/swagger-7c3e9a1f02b48d6e](http://localhost:3000/swagger-7c3e9a1f02b48d6e)。まだ `/swagger` にアクセスすると 404 になるか、別のルートに落ちます。

Redoc / Scalar と同時に開くときは、3つの接頭辞をすべて分けてください。

## ドキュメントページを公開するかどうか

`enable` は関数で、誰かがドキュメントページを GET するたびに一度聞きます。`true` を返したときだけページを描画します。`false` を返すとリクエストは後ろへ進み、たいてい業務の 404 になります。型上は関数でなければならず、`enable: false` とは書けません。

サイト全体で閉じる：

```typescript
swaggerUI({
  openapi: './openapi.json',
  enable: () => { // [!code highlight]
    return false;
  },
});
```

非本番環境だけで開く：

```typescript
swaggerUI({
  openapi: './openapi.json',
  enable: () => { // [!code highlight]
    return process.env.NODE_ENV !== 'production';
  },
});
```

本番ではさらに手元、またはリクエストヘッダの門を足す：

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

`enable` が false を返すと、ブラウザはドキュメントページを開けません。これは想定どおりの動きです。公開網に Swagger をむき出しにすると、API の地図と Try it out を一緒に渡すのと同じです。

## ドキュメントページにアイコンを付ける

ドキュメント HTML の `` `<head>` `` にタグを差し込みます。たとえばサイトアイコン。`selfClosing` の既定は `true` です。

```typescript
swaggerUI({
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

ドキュメントページを再読み込みすると、タブのアイコンは自分の `/favicon.ico` に変わるはずです。`href` を間違えるとアイコンは割れますが、ドキュメント自体は開けます。

## ほかの2つの UI と一緒に使う

選び方と共存の仕方は [ドキュメント UI の選び方](/ja/openapi/choose-ui) を見てください。

::: warning
公開網では、推測しにくい `uriPrefix` と `enable`（またはネットワーク隔離）を同時に使ってください。接頭辞だけ変えても、専門に走査してくる人は防げません。
:::
