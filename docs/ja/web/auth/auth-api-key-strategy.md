---
outline: deep
---

# API Key ストラテジー

**API Key** は、スクリプト、協力先、内部サービスに渡す 1 本の「鍵」です。リクエストにこの鍵を付け、サーバーは「これはどのアプリか」を認め、「これはどの端末ユーザーか」は見ません。ブラウザの人がログインを押すためのものではありません。端末ユーザーのログインは [Bearer](/ja/web/auth/auth-bearer-strategy)、[JWT](/ja/web/auth/auth-jwt-strategy)、または [Session](/ja/web/auth/auth-session-strategy) を使います。選び方の対照は [認証](/ja/web/auth/) を見てください。

Bearer と違う点：既定ではリクエストヘッダ `x-api-key` から**生の鍵**を読み、`Authorization: Bearer <key>` とは書きません。鍵が漏れることは、このアプリの権限が漏れることと同じです。庫にはハッシュを保存し、輪番できるようにします。カスタムヘッダの一般的な説明は [MDN HTTP ヘッダ](https://developer.mozilla.org/ja/docs/Web/HTTP/Headers) を見てください。

プロジェクトはすでに `pnpm start` できる前提です。以下からパッケージを入れ、オープンプラットフォームのルートを書き、認証を載せると、本機でこうできます。デモアプリに key を 1 本出す → ヘッダを付けて `/open/usage` にアクセスし、アプリ身分を見る → ヘッダ無し、または key が無効なときは **401** を見る。

## 本体パッケージを入れる

API Key は `@aomex/auth` に付いています。**プロジェクトのルート**で実行します：

```bash
pnpm add @aomex/auth
```

```typescript
import { Auth } from '@aomex/auth';
import { AuthApiKeyStrategy } from '@aomex/auth/api-key';
```

## 生の鍵をアプリ身分に替える

`src/auth.ts` を新しく作ります。`onLoaded` は必須です。生の key を得たあと、あなたが庫を照会し（デモでは Map）、アプリ身分に替えます。見つからなければ `false` を返し、結果は **401** です。401 の文言を自分で決めたいときは、`AuthError` を返すか投げます。

```typescript
// src/auth.ts
import { Auth } from '@aomex/auth';
import { AuthApiKeyStrategy } from '@aomex/auth/api-key';

type AppIdentity = { appId: number; name: string; scopes: string[] };

/** デモ用：生の key → アプリ。本番ではハッシュを保存して照合し、平文を長く庫に置かない */
export const apiKeys = new Map<string, AppIdentity>();

export const auth = new Auth({
  strategies: {
    apiKey: new AuthApiKeyStrategy({
      onLoaded: async (key) => { // [!code focus:6]
        const app = apiKeys.get(key);
        if (!app) {
          return false;
        }
        return app;
      },
    }),
  },
});
```

既定では `x-api-key` だけを認めます。ヘッダ名は大文字小文字を区別しません。クライアントが誤って `Authorization: Bearer ...` と書くと、ここでは読めず、401 になります。

「正当な key があるか」だけなら、`onAuthorize` は書かなくてよいです。権限の範囲（scope）でもう一段制限するなら、ストラテジーに `onAuthorize` を足します。書き方は Bearer と同じで、後述します。

## オープンプラットフォームのルートに認証を載せる

`src/routers/open.router.ts` を新しく作ります。オープンプラットフォームの API は別接頭辞 `/open` の下に置き、`authenticate('apiKey')` を載せます。ユーザーのログイン API は別のストラテジーと別の Router を使い続け、同じ組に混ぜないでください。

新しいクライアントを発行するときは、ストラテジー上の `signature('sha256', app.id)` で不透明な key を生成し、原文は作成時に一度だけ返し、同時に自分の保存先へ書きます。デモでは先に key を 1 本用意し、初めての curl がしやすいようにします。本当の管理画面は「アプリを作成する」API で発行すべきです。

```typescript
// src/routers/open.router.ts
import { Router } from '@aomex/web';
import { apiKeys, auth } from '@/auth';

apiKeys.set('demo-open-key', {
  appId: 1,
  name: 'demo',
  scopes: ['read'],
});

export const router = new Router({ // [!code focus:13]
  prefix: '/open',
  mount: [auth.authenticate('apiKey')],
});

router.get('/usage', {
  action: async (ctx) => {
    ctx.send({
      appId: ctx.auth.apiKey.data.appId,
      name: ctx.auth.apiKey.data.name,
    });
  },
});
```

認証が成功すると、`ctx.auth.apiKey` は `{ key, data }` です。`key` はリクエストの原文、`data` は `onLoaded` の戻り値です。業務でアプリ情報を読むときは `ctx.auth.apiKey.data` を使います。

`src/web.ts` がすでに `routers('./src/routers')` を載せていることを確認します。同じプロジェクトにユーザー向け Bearer もあるなら、`strategies` に 2 つの名前を並べればよく、載せるときはそれぞれの `authenticate('bearer')` / `authenticate('apiKey')` を使います。

## curl でヘッダを付けてアクセスする

```bash
pnpm start
```

デモの key を付けます：

```bash
curl -s http://localhost:3000/open/usage \
  -H 'x-api-key: demo-open-key'
```

成功時はだいたい次のとおりです：

```json
{ "appId": 1, "name": "demo" }
```

失敗の場合：

```bash
# ヘッダ無し → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/open/usage

# 誤った key → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/open/usage \
  -H 'x-api-key: wrong'

# Bearer の書き方を誤用 → 401（API Key ストラテジーは Bearer を解析しない）
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/open/usage \
  -H 'Authorization: Bearer demo-open-key'
```

[エラー形式](/ja/web/errors) を載せていないとき、401 の本文はよく `Unauthorized` です。404 になったら、先にルートファイルが走査されたか、接頭辞を `/open` と書いたかを確認します。

## アプリ作成時に新しい key を 1 本発行する

管理画面の API（それ自身は管理者のログイン状態で守る必要があります。ここでは発行だけを示します）：

```typescript
router.post('/open/clients', {
  action: async (ctx) => {
    const appId = 2;
    const rawKey = auth.strategy('apiKey').signature('sha256', appId); // [!code highlight]
    apiKeys.set(rawKey, { appId, name: 'partner', scopes: ['read'] });
    ctx.send({ appId, apiKey: rawKey });
  },
});
```

返ってきた `apiKey` はすぐ協力先へ渡します。その後の一覧 API では原文をもう読み出さないでください。本番の保存はハッシュにし、`onLoaded` では渡された key に同じハッシュを掛けてから探します。

上の POST を、すでに認証済みの `/open` Router に直接貼ると、呼び出し側も正当な `x-api-key` を付ける必要があります。本当に管理者向けにするなら、Router を別に開き、ユーザー側の `authenticate` を載せます。

## query や Cookie から Key を取る

既定ではヘッダだけを認めます。古いクライアントが URL や Cookie にしか key を置けないときは、`keyLoaders` を書き、左から試します。`header` / `query` / `cookie` に対応します。**body から Key は読めません**。鍵がリクエストボディのログに落ちないようにします。query はアクセスログと Referer に入りやすいので、本番では避けられるなら避けます。

```typescript
new AuthApiKeyStrategy({
  keyLoaders: [ // [!code focus:4]
    { type: 'header', key: 'x-api-key' },
    { type: 'query', key: 'api_key' },
  ],
  onLoaded: async (key) => {
    const app = apiKeys.get(key);
    return app ?? false;
  },
});
```

変えたあと、下のコマンドで query を検証できます（デバッグのみ）：

```bash
curl -s 'http://localhost:3000/open/usage?api_key=demo-open-key'
```

OpenAPI を生成するとき、`in` / `name` はだいたい**最初の** `keyLoader` から取ります。なので本番では header を配列の先頭に置いてください。

## scope でもう一段制限する

デモアプリには `read` だけがあります。削除 API に `write` を要求するときは、`src/auth.ts` の既存の `apiKey` ストラテジーに `onAuthorize` を足し（別の `Auth` を起こさない）、ルートで `authorize` します：

```typescript
new AuthApiKeyStrategy({
  onLoaded: async (key) => {
    const app = apiKeys.get(key);
    return app ?? false;
  },
  onAuthorize(requiredScope: string) { // [!code highlight]
    const identity = this.getIdentity();
    return identity.scopes.includes(requiredScope);
  },
});
```

```typescript
router.delete('/resources/:id', {
  mount: [auth.authenticate('apiKey').authorize('write')], // [!code highlight]
  action: async (ctx) => {
    ctx.send(204, null);
  },
});
```

`demo-open-key` には `write` が無いので、この本は **403** になります。`onAuthorize` を書かずに `authorize` を載せても 403 です。

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X DELETE \
  http://localhost:3000/open/resources/1 \
  -H 'x-api-key: demo-open-key'
```

## Key 単位で制限する

サイト全体の IP 制限は、本番では Nginx を優先します。「どの API Key か」でバケットを分けたいなら [@aomex/rate-limit](/ja/web/security/rate-limit) を使い、制限が認証の**あと**に起きるようにします。こうして初めて `ctx.auth.apiKey` に値があります。`ctx.auth` に頼らず、ヘッダを直接読んでもよいです。

先にインストールします：

```bash
pnpm add @aomex/rate-limit @aomex/cache
```

ほかのプラグインと共有する `cache` を用意したあと、制限を認証の後ろに載せます：

```typescript
import { rateLimit } from '@aomex/rate-limit';
import { Router } from '@aomex/web';
import { cache } from '@/services/cache.service';
import { auth } from '@/auth';

export const router = new Router({
  prefix: '/open',
  mount: [ // [!code focus:10]
    auth.authenticate('apiKey'),
    rateLimit({
      store: cache,
      limit: 60,
      window: 60_000,
      id: (ctx) => {
        return ctx.auth.apiKey.key;
      },
    }),
  ],
});
```

上限を超えると **429** です。`window` はミリ秒、または `'1 minute'` のような時間です。

鍵が漏れることは権限が漏れることです。庫にはハッシュを保存し、輪番できるようにし、作成時に原文は一度だけ見せます。API Key は C 端ユーザーのログインの代わりにはなりません。
