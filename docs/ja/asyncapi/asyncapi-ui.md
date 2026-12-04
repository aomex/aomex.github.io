---
outline: deep
---

# AsyncAPI UI

リアルタイムチャンネル向けに人が読めるドキュメントページを公開します。公式 `@asyncapi/react-component` ベースです。前提として AsyncAPI ドキュメントが必要です——CI で落とした `asyncapi.json` でも、リクエストごとに生成しても構いません。

UI の雰囲気は [公式デモ](https://asyncapi.github.io/asyncapi-react/) を参照。契約の作り方は [AsyncAPI の生成](/ja/asyncapi/)。

**WebApp** に普通のミドルウェアとして載せます（`WebsocketApp` ではありません）——ドキュメントページ自体は HTTP です。

```bash
pnpm add @aomex/asyncapi-ui
```

## 落盤ファイルを読む（いちばん多い）

CI で `pnpm aomex asyncapi` がファイルを書いたあと、マウントするだけです。ブラウザで `/asyncapi`（または `/asyncapi/index.html`）を開きます。同じプレフィックス下で `asyncapi.json` 生ファイルも取れることが多いです：

```typescript
import { asyncapiUI } from '@aomex/asyncapi-ui';

mount: [
  asyncapiUI({ asyncapi: './asyncapi.json' }), // [!code highlight]
  routers('./src/routers'),
],
```

`asyncapi` は `.yaml` / `.yml` パスでも構いません。

## リクエストごとに生成

契約ファイルをリポジトリに載せたくないときは、関数を渡し、中で `generateAsyncapi` を呼びます。`uriPrefix` のデフォルトは `/asyncapi` です。パスを変えるときだけ指定してください：

```typescript
import { asyncapiUI } from '@aomex/asyncapi-ui';
import { generateAsyncapi } from '@aomex/asyncapi-generator';

mount: [ // [!code focus:14]
  asyncapiUI({
    uriPrefix: '/asyncapi',
    asyncapi: async () => { // [!code highlight]
      return generateAsyncapi({
        channels: './src/channels',
        docs: {
          asyncapi: '3.1.0',
          info: { title: 'Realtime', version: '1.0.0' },
        },
      });
    },
  }),
  routers('./src/routers'),
],
```

## 本番は開きっぱなしにしない

デフォルトの `/asyncapi` は推測されやすいです。脚手架ではランダムな一段を付け、公網では `enable` で IP / ログインの門を置きます。ランダム文字列は**認証ではありません**——スキャンされにくくするだけです。Swagger / Redoc と並存できます。プレフィックスだけ衝突させないでください。ドキュメントページの `<head>` に favicon を入れたいときは `headTags` を足します。

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
  uriPrefix: '/asyncapi-7c3e9a1f02b48d6e', // [!code highlight]
  enable: (ctx) => {
    return ctx?.request.ip === '127.0.0.1';
  },
});
```

favicon のカスタムなどは OpenAPI ドキュメント UI と同じで、`headTags` でページ `<head>` にタグを挿入します：

```typescript
asyncapiUI({
  asyncapi: './asyncapi.json',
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

## 次のステップ

- [AsyncAPI の生成](/ja/asyncapi/)
- [WebSocket アプリケーション入口](/ja/websocket/)
- HTTP 側ドキュメント UI の比較：[ドキュメント UI の選び方](/ja/openapi/choose-ui)