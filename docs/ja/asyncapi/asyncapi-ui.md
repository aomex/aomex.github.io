---
outline: deep
---

# AsyncAPI UI

[AsyncAPI](https://www.asyncapi.com/docs) の契約を生成したあと、人が見る画面がまだ要ります。イベント、受信ペイロード、サーバーが押し出すメッセージを並べます。`@aomex/asyncapi-ui` は公式の [`@asyncapi/react-component`](https://github.com/asyncapi/asyncapi-react) を基に、この契約をブラウザのドキュメントページとして描きます。

先に画面の見た目を見たいなら、[公式デモ](https://asyncapi.github.io/asyncapi-react/) を開いてください。契約の出所は [AsyncAPI を生成](/ja/asyncapi/) です。HTTP の API ドキュメントの選び方は [ドキュメント UI の選び方](/ja/openapi/choose-ui) です。

ドキュメントページは普通の HTTP を通ります。ミドルウェアは **WebApp** に載せ、`WebsocketApp` には載せないでください。リアルタイム接続は、これまでどおり `src/ws.ts` から export し、HTTP 入口で `attach` します。Console は `ws` を import してメッセージを送るだけで、attach しないでください。

プロジェクトには、すでに起動できる Web アプリケーションがあり、`src/web.ts` に `new WebApp` がある必要があります。まだなら、先に [Web アプリケーション入口](/ja/web/) を進めてください。手元には AsyncAPI も一つある必要があります。ディスク上の `asyncapi.json` / YAML、または実行時に `generateAsyncapi` を呼べること。まだ生成していないなら、先に [AsyncAPI を生成](/ja/asyncapi/) を終わらせてください。

## インストール

プロジェクトルートで実行します。

```bash
pnpm add @aomex/asyncapi-ui
```

ページを開くたびに契約をその場で生成するなら、生成器も入れます。

```bash
pnpm add @aomex/asyncapi-generator
```

## すでに落としたファイルを読む

これは、CI が先に `pnpm aomex asyncapi` し、そのあとドキュメントページがファイルを読む、よくあるやり方です。先にプロジェクトルートに `asyncapi.json` があることを確認してください。無ければ、[AsyncAPI を生成](/ja/asyncapi/) に沿って一度落としてください。

`src/web.ts` を開き、`mount` に `asyncapiUI` を載せます。プレフィックスは業務の API とぶつからないようにします。元の `routers(...)` は残します。

```typescript
// src/web.ts
import { asyncapiUI } from '@aomex/asyncapi-ui';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';
import { ws } from '@/ws';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [
    asyncapiUI({ asyncapi: './asyncapi.json' }), // [!code highlight]
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  const server = app.http({});
  ws.attach(app, server);
  server.listen(3000);
}
```

`asyncapi` は `.yaml` / `.yml` も指せます。パスは**プロセスの作業ディレクトリ**からの相対で、だいたいプロジェクトルートです。ファイルが無いと、ドキュメントページを開くのに失敗します。

プロジェクトルートで起動します。

```bash
node --import tsx/esm --watch src/web.ts
```

スキャフォールドで `pnpm start` がすでに用意されていれば、プロジェクト自身の起動コマンドでも構いません。

ブラウザで [http://localhost:3000/asyncapi](http://localhost:3000/asyncapi)、または [http://localhost:3000/asyncapi/index.html](http://localhost:3000/asyncapi/index.html) を開きます。AsyncAPI のドキュメントページが見え、タイトルは契約の `info.title` から来ます。同じプレフィックスの下の [http://localhost:3000/asyncapi/asyncapi.json](http://localhost:3000/asyncapi/asyncapi.json) は、ページ自身が取りに行く仕様です。

Channel だけ変え、もう一度落としていないときは、ページは古い契約のままです。初めてドキュメントページを開いたとき、ミドルウェアは契約をメモリに読みます。そのあとディスク上の `asyncapi.json` を変えても、**HTTP プロセスを再起動**しないと、更新しても新しい内容は見えません。

`import.meta.main` は、ほかのスクリプトが `src/web.ts` を import したときに、副作用でサーバーが起きるのを避けます。WebSocket は、これまでどおりこの HTTP 入口で一度だけ `attach` します。

## 契約ファイルをコミットしたくない：リクエストのたびにその場で生成する

`asyncapi.json` をリポジトリに入れたくないときは、`asyncapi` を関数にし、中で `generateAsyncapi` を呼びます。生成器が要るのは Channel ディレクトリで、引数名は `channels`、落とすときと同じです。`WebsocketApp` は渡さないでください。

`uriPrefix` の既定は `/asyncapi` です。パスを変えたいときだけ書いてください。

```typescript
// src/web.ts
import { asyncapiUI } from '@aomex/asyncapi-ui';
import { generateAsyncapi } from '@aomex/asyncapi-generator'; // [!code ++]
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';
import { ws } from '@/ws';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [
    asyncapiUI({ asyncapi: './asyncapi.json' }), // [!code --]
    asyncapiUI({ // [!code ++]
      uriPrefix: '/asyncapi', // [!code ++]
      asyncapi: async () => { // [!code ++]
        return generateAsyncapi({ // [!code ++]
          channels: './src/channels', // [!code ++]
          docs: { // [!code ++]
            asyncapi: '3.1.0', // [!code ++]
            info: { title: 'Realtime', version: '1.0.0' }, // [!code ++]
          }, // [!code ++]
        }); // [!code ++]
      }, // [!code ++]
    }), // [!code ++]
    routers('./src/routers'),
  ],
});

if (import.meta.main) {
  const server = app.http({});
  ws.attach(app, server);
  server.listen(3000);
}
```

起動したあと [http://localhost:3000/asyncapi](http://localhost:3000/asyncapi) を開きます。ページは Channel 上で宣言したイベントを並べられるはずです。ほとんど空なら、Channel が `export const channel` しているか、イベントに `payload()` / `emit()` が載っているかを戻って確認してください。

関数も、初めてドキュメントページを開いたときに一度だけ実行されます。Channel を変えたあとは、HTTP を再起動してから更新してください。`channels` のパスを間違えると、ほとんどイベントの無いドキュメントになり、ページは開けますが、一覧は空です。

スキャフォールドはこの処理を `src/middleware/asyncapi.md.ts` に抜き、パスにランダムな文字列を付けます。先に上のブロックを丸ごと `src/web.ts` に書いて動かし、そのあとプロジェクトの習慣でファイルを分けても構いません。

## ドキュメントの住所を変える：uriPrefix

既定のプレフィックスは `/asyncapi` です。この住所は推測しやすいです。スキャフォールドは `/asyncapi-7c3e9a1f02b48d6e` のようなプレフィックスにすることが多く、よくあるパスを走査してもドキュメントページには届きにくいです。ランダムな文字列は認証ではなく、当たるコストを上げるだけです。公開網では、下の `enable`、社内網、またはゲートウェイと組み合わせてください。

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  uriPrefix: '/asyncapi-7c3e9a1f02b48d6e',
});
```

変えたあと、ブラウザは新しい住所を開く必要があります。たとえば [http://localhost:3000/asyncapi-7c3e9a1f02b48d6e](http://localhost:3000/asyncapi-7c3e9a1f02b48d6e)。まだ `/asyncapi` に行くと、別のルートに落ち、よくあるのは 404 です。

Swagger / Redoc / Scalar と同時に載せるときは、各組のプレフィックスを分けてください。

## ドキュメントページを開くか：enable

`enable` は関数で、誰かがドキュメントページを GET するたびに一度聞きます。`true` を返したときだけページを描きます。`false` を返すとリクエストは後ろへ進み、だいたい業務の 404 になります。型のうえでは関数でなければならず、`enable: false` とは書けません。

サイト全体で閉じる：

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  enable: () => {
    return false;
  },
});
```

本番以外だけ開く：

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  enable: () => {
    return process.env.NODE_ENV !== 'production';
  },
});
```

本番では、さらに手元またはリクエストヘッダーの門を足します。

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  uriPrefix: '/asyncapi-7c3e9a1f02b48d6e',
  enable: (ctx) => { // [!code highlight]
    const ipOk = ctx!.request.ip === '127.0.0.1';
    const tokenOk =
      ctx!.request.headers['x-docs-token'] === process.env.DOCS_TOKEN;
    return ipOk || tokenOk;
  },
});
```

`enable` が false を返すと、ブラウザはドキュメントページを開けません。これは想定どおりです。公開網にドキュメントページを裸で置くのは、リアルタイム通路のイベント地図まで一緒に渡すのと同じです。

本物の IP は、Web アプリケーション上の `proxyIP` に依存します。リバースプロキシの後ろで、すべてがゲートウェイの住所になっているなら、先に [Web アプリケーション入口](/ja/web/) のプロキシ IP を設定してください。そうしないと `enable` が別人を止めます。

## ドキュメントページにアイコンを付ける：headTags

ドキュメント HTML の `<head>` にタグを挿します。たとえばサイトのアイコン。`selfClosing` の既定は `true` です。

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  headTags: [ // [!code highlight]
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

ドキュメントページを更新すると、タブのアイコンが自分の `/favicon.ico` に変わるはずです。`href` を間違えると、アイコンは壊れますが、ドキュメント自体は開けます。

## 本番ではどう載せるか

既定のパス `/asyncapi` は推測しやすすぎます。よくあるやり方は、ランダムな文字列を足し、公開網では `enable` で IP またはログインの門を置くことです。

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  uriPrefix: '/asyncapi-7c3e9a1f02b48d6e',
  enable: (ctx) => {
    return ctx?.request.ip === '127.0.0.1';
  },
});
```

スキャフォールドは本番で `.skip(...)` を使い、ドキュメントのミドルウェアを丸ごと飛ばすこともあります。プレフィックスだけ変えても、専用に走査してくる人は止められません。

契約の生成の仕方、Console での落とし方は、引き続き [AsyncAPI を生成](/ja/asyncapi/) です。リアルタイム通路を HTTP に載せる方法は [WebSocket アプリケーション入口](/ja/websocket/) です。
