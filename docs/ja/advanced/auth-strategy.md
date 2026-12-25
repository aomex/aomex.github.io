---
outline: deep
---

# カスタム認証ストラテジー

[Bearer](/ja/web/auth/auth-bearer-strategy)、[API Key](/ja/web/auth/auth-api-key-strategy)、[JWT](/ja/web/auth/auth-jwt-strategy)、[Session](/ja/web/auth/auth-session-strategy) は、よくある資格情報の取り方をすでにカバーしています。`Authorization` ヘッダ、Cookie、`x-api-key` から資格情報を取り出します。このページは**初めて自分でストラテジーを書く**人向けです。ゲートウェイがすでに身分を検証し、リクエストに独自ヘッダを 1 つ載せるだけ、またはデバイス証明書、自前の署名など、既存のストラテジーでは読めないときです。

それでも同じ約束を通りたいはずです：

- ルートに `auth.authenticate` / `authorize` を載せる
- 身分を認められなかったときは **401**、認めたが権限が足りないときは **403**
- 業務では `ctx.auth.ストラテジー名` で身分を読む
- OpenAPI を生成するとき、security と 401 を付けられる

Cookie セッションは [Session ストラテジー](/ja/web/auth/auth-session-strategy) をそのまま使い、このページで書き直さないでください。`ctx` に `user` を載せるだけで、401 / OpenAPI も気にしないなら、普通の [ミドルウェア](/ja/core/middleware) でも動きますが、未ログインの分岐とドキュメントは自分で全部書く必要があります。`authenticate` / `authorize` の載せ方は [認証](/ja/web/auth/) を見てください。JWT は非対称鍵に替える、または古い鍵を輪番するだけなら、JWT ストラテジーを使い続ければよく、カスタムは不要です。文末を見てください。

プロジェクトはすでに `pnpm start` できる前提です。以下からストラテジーを書き、ルートに載せると、本機でこうできます。`x-user-id` 無しのアクセスは **401**。ヘッダはあるがロールが足りないときは **403**。ヘッダもロールも正しいとき、`/admin/dashboard` は JSON を返します。

## 本体パッケージを入れる

カスタムストラテジーが使うのは本体パッケージの `Strategy` と `AuthError` で、JWT パッケージを別に入れる必要はありません。**プロジェクトのルート**で実行します：

```bash
pnpm add @aomex/auth
```

## 先に、認めたあとの身分の形を決める

先に、資格情報の取り出しが成功したあと `ctx.auth` に入れるデータを決めます。このページの例では、ゲートウェイがヘッダ `x-user-id` を数字にし、業務は `{ userId: number }` を読みたいとします。

カスタムストラテジーでは、`authenticate` が**返したものが、そのまま `ctx.auth.ストラテジー名` になります**。`{ userId: 1 }` を返すと、業務は `ctx.auth.gateway.userId` と書きます。これは Bearer の `{ token, data }`、Session の `{ sessionId, data }` とは違います。あの 2 つは既存ストラテジーが自分で包んだ形で、もう一段 `data` を包む必要はありません。

第 2 の型引数は、`authorize` が受け取る追加引数のリストです。例えばロール名を `[string]` と書くと、あとで `.authorize('admin')` できます。

## ストラテジーファイルを新しく作る

`src/auth/gateway.strategy.ts` を新しく作ります。`Strategy` を継承し、2 つのメソッドを実装します：

- `authenticate(ctx)`：今のリクエストから資格情報を取り、身分に替える。無い、または無効なときは `false` を返すか、`AuthError` を返す / 投げる。
- `authorize(identity, ...引数)`：第 1 引数は、さっき `authenticate` が成功したときに返した身分です。その後ろが、ルートで `authorize('admin')` に渡した値です。

ここで普通の `Error` を投げて「未ログイン」を表さないでください。**500** になり、クライアントはサービスが落ちたと思い込みます。未ログインは `false` か `AuthError` です。

```typescript
// src/auth/gateway.strategy.ts
import { Strategy, AuthError } from '@aomex/auth';
import type { WebContext } from '@aomex/web';

async function userHasRole(userId: number, role: string) {
  // デモ：ユーザー 1 は admin、ほかの人は違う。本番では庫を照会する。
  return userId === 1 && role === 'admin';
}

export class GatewayStrategy extends Strategy<{ userId: number }, [string]> { // [!code focus:18]
  protected async authenticate(ctx: WebContext) {
    const header = ctx.request.headers['x-user-id'];
    const raw = Array.isArray(header) ? header[0] : header;
    if (!raw) {
      return false;
    }
    const userId = Number(raw);
    if (!Number.isFinite(userId) || userId <= 0) {
      return new AuthError('ゲートウェイのユーザーが無効です');
    }
    return { userId };
  }

  protected async authorize(identity: { userId: number }, role: string) {
    return userHasRole(identity.userId, role);
  }
}
```

戻り値と HTTP の対応：

| `authenticate` の戻り | 結果 |
| --- | --- |
| 身分オブジェクト | `ctx.auth` に書き、後ろへ進む |
| `false` | 未ログイン → **401** |
| `AuthError`（返す、または投げる） | 文言付きの認証失敗 → **401** |

| `authorize` の戻り | 結果 |
| --- | --- |
| `true` | 通す |
| `false` または `AuthError` | **403** |

既存ストラテジーの `onAuthorize` では `this.getIdentity()` が使えます。カスタムストラテジーでは `authorize` の第 1 引数を直接使い、基底クラスに `getIdentity` があると思い込まないでください。

`ctx.request.headers['x-user-id']` でリクエストヘッダを読みます。このヘッダが無いときは未ログインとして扱います。このページは、前段のゲートウェイが、このヘッダを外網から偽造できないことを保証している前提です。API が公開網に直接出ているなら、誰でもこのヘッダを自分で付けられるので、ログインには使えません。

## Auth に渡し、キー名がストラテジー名になる

`src/auth/index.ts` を新しく作ります（プロジェクトにすでに `src/auth.ts` があるなら、`gateway` を同じ `strategies` に入れ、下のルートの import パスを変えます）：

```typescript
// src/auth/index.ts
import { Auth } from '@aomex/auth';
import { GatewayStrategy } from './gateway.strategy';

export const auth = new Auth({
  strategies: {
    gateway: new GatewayStrategy(), // [!code highlight]
  },
});
```

キー名 `gateway` は 3 つのことを決め、3 か所は同じ語で書く必要があります：

1. `auth.authenticate('gateway')`
2. `ctx.auth.gateway`
3. OpenAPI で、あとから載せる方案（名前は別に取れるが、資格情報の取り方と対応していること）

## 管理画面のルートに載せる

`src/routers/admin.router.ts` を新しく作ります。`/admin/dashboard` は、識別済みのユーザーで、かつロールが `admin` であることを要求します。ヘルスチェックのような公開 API は、この Router に入れないでください。

```typescript
// src/routers/admin.router.ts
import { Router } from '@aomex/web';
import { auth } from '@/auth/index';

export const router = new Router({
  prefix: '/admin',
  mount: [auth.authenticate('gateway')],
});

router.get('/dashboard', { // [!code focus:6]
  mount: [auth.authenticate('gateway').authorize('admin')],
  action: async (ctx) => {
    const userId = ctx.auth.gateway.userId;
    ctx.send({ userId });
  },
});
```

Router にはすでに `authenticate('gateway')` が載っています。1 本のルートでもう一度チェーンで書くのは、同時にロールを制限するためです。先に認証し、それから `auth.authorize('gateway', 'admin')` と分けてもよいです。`authorize` だけ載せ、先に認証しないと、実行時は面倒を見てくれません。

`ctx.auth.gateway.userId` は、このときすでに number です。ロールが足りないとき、フレームワークは直接 403 を返すので、action でもう一度 `admin` を判定する必要はありません（より細かい業務権限は別です）。

`src/web.ts` がすでに `routers('./src/routers')` を載せていることを確認します。

## curl で 401、403、200 を見る

```bash
pnpm start
```

3 種類の結果をそれぞれ 1 回打ちます：

```bash
# 1. ヘッダ無し → 401
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/admin/dashboard

# 2. ヘッダはあるが、ユーザー 2 は admin ではない → 403
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/admin/dashboard \
  -H 'x-user-id: 2'

# 3. ユーザー 1 で admin → 200
curl -s http://localhost:3000/admin/dashboard \
  -H 'x-user-id: 1'
```

第 3 手順が成功したとき、本文は `{ "userId": 1 }` です。ヘッダを `abc` や `0` にすると `AuthError` に入り、**401**、本文はだいたい `ゲートウェイのユーザーが無効です` です。[エラー形式](/ja/web/errors) を載せていないとき、普通の 401 / 403 の本文はよく `Unauthorized` / `Forbidden` です。

第 1 手順で 404 になったら、先にルートファイルが走査されたか、接頭辞を `/admin` と書いたかを確認します。

## OpenAPI の security を足す

自作ストラテジーは、既定では認証を載せた操作に **401** の応答説明だけを足します。security scheme を宣言しないと、Swagger の Authorize があなたの独自ヘッダと合わず、Bearer で生成したクライアントはいつも 401 になります。

`src/auth/gateway.strategy.ts` の `GatewayStrategy` クラスで `openapi()` を上書きします。先に基底クラスがすでに書いた 401 の説明を残し、それから security を足します。`import type { OpenApiInjector }` をファイル先頭に足します。フィールドはエディタの型ヒントに従います：

```typescript
protected override openapi(): OpenApiInjector {
  const base = super.openapi();
  return {
    ...base,
    onDocument(document) {
      document.components ||= {};
      document.components.securitySchemes ||= {};
      document.components.securitySchemes['gatewayUser'] ||= {
        type: 'apiKey',
        in: 'header',
        name: 'x-user-id',
      };
    },
    onMethod(methodItem, opts) {
      base.onMethod?.(methodItem, opts);
      methodItem.security ||= [];
      methodItem.security.push({ gatewayUser: [] });
    },
  };
}
```

[OpenAPI を生成する](/ja/openapi/) に沿って再生成したあと、その操作を開きます。`gatewayUser` と 401 が見えるはずです（ルートがさらに `authorize` を載せているなら 403 もあります）。

ドキュメントに書くヘッダ名は、`authenticate` で読むものと一致する必要があります。一方で `x-user-id` を読み、security では `Authorization` と書くと、結合時に 401 が続きます。

## いつ既存ストラテジーを使い続けるか

| 場面 | やり方 |
| --- | --- |
| 標準の Bearer / JWT / API Key / Session | 既存ストラテジーを使う |
| ゲートウェイのヘッダ、mTLS から取り出した身分、自前の署名 | カスタム `Strategy`（このページ） |
| ヘルスチェック、静的ページ | 認証無しの Router を別に開く、またはミドルウェアの `.skip`。[ミドルウェア](/ja/core/middleware) を見てください |

## JWT の鍵を替えても既存ストラテジーを使う

カスタムストラテジーが解くのは「資格情報がどこから来るか、どんな形か」です。JWT を RS256 に替える、または鍵を替えたあとも一段の古い票を認めるなら、[JWT ストラテジー](/ja/web/auth/auth-jwt-strategy) を設定し続け、署名検証を書き直す必要はありません：

```typescript
import { readFileSync } from 'node:fs';
import { AuthJwtStrategy } from '@aomex/auth-jwt-strategy';

new AuthJwtStrategy({ // [!code focus:9]
  publicKey: readFileSync('public.pem'),
  privateKey: readFileSync('private.pem'),
  verifyOptions: { algorithms: ['RS256'] },
  legacySecretOrPublicKey: [oldPublicKey],
  onVerified: (payload: { sub: string }) => {
    return { userId: String(payload.sub) };
  },
});
```

発行時も `{ algorithm: 'RS256' }` を付けます。curl を含む完全な手順は JWT の専用ページを見てください。401 / 403 を JSON にまとめるときは [エラー形式](/ja/web/errors) を見てください。
