---
outline: deep
---

# OAuth2 クライアント

ユーザーが「Google / GitHub でログイン」を押すとき、あなたのサイトは相手のパスワードを集めません。流れはこうです。**ブラウザを相手の認可ページへ送る → ユーザーが同意したら一度きりの `code` を持ってあなたのコールバックアドレスへ戻る → あなたのサーバーが `code` で相手から token を交換する → さらに相手からユーザー資料を求める**。この認可コードの流れは [RFC 6749](https://datatracker.ietf.org/doc/html/rfc6749) を見てください。`code` が途中で盗まれ、他人が票の交換に使うのを防ぐため、現代のクライアントは **PKCE** も付けます。[RFC 7636](https://datatracker.ietf.org/doc/html/rfc7636) を見てください。相手が **OpenID Connect**（OIDC）に対応していると、交換結果に `id_token` もあり、「この人は誰か」を証明します。[OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html) を見てください。

`@aomex/oauth2-client` はジャンプ、`state` の検証、PKCE（既定は S256）、票の交換を手伝います。`oidc` を設定すると、JWKS で `id_token` も検証します。これは `@aomex/auth` のストラテジー**ではありません**。コールバックが成功したあと、ログイン状態はやはり自分で書きます。[Bearer](/ja/web/auth/auth-bearer-strategy) / [JWT](/ja/web/auth/auth-jwt-strategy) を発行するか、[Session](/ja/web/auth/auth-session-strategy) の `login` を呼びます。その後の業務 API は `authenticate` を使い続けます。選び方の対照は [認証](/ja/web/auth/) を見てください。

プロジェクトはすでに `pnpm start` でき、そのベンダーの開発者コンソールで Client ID / Secret を用意している前提です。よくあるベンダーはエンドポイントを手書きせず、下のプリセットパッケージを優先します。以下からパッケージを入れ、ジャンプとコールバックを書くと、ブラウザで `/oauth/google`（または選んだベンダー）を開き、認可に同意したあとコールバックアドレスへ戻り、ページでユーザー資料の JSON を見られます。そのあと、この資料を自分のログイン状態に替えます。

## クライアントとキャッシュを入れる

**プロジェクトのルート**で実行します。OAuth クライアントは `state`（および PKCE の検証文字列）をキャッシュに一時保存するので、`@aomex/cache` も要ります：

```bash
pnpm add @aomex/oauth2-client @aomex/cache
```

相手が Google の全画面ジャンプログインなら、プリセットも入れます（ほかのベンダーはパッケージ名を替えるだけです）：

```bash
pnpm add @aomex-contrib/oauth2-google
```

`@aomex/web`、`@aomex/common` はスキャフォールドのプロジェクトにたいていすでにあり、本パッケージの peer です。

## state を共有キャッシュに置く

`state` は、各リクエストが読める [`Caching`](/ja/core/cache) の 1 つに置く必要があります。ローカルは先にメモリでよいです：

```typescript
// src/services/cache.service.ts
import { Caching } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';

export const cache = new Caching(new CacheMemoryAdapter());
```

ファイルがすでに存在するなら（Session、制限も使っている）、その `cache` を再利用し、また `new` しないでください。本番の複数インスタンスでは Redis に替える必要があります。そうしないと「認可へ行く」が A 機に当たり、「コールバック」が B 機に当たり、`state` が見つかりません。

## Google プリセットで通す

先に [Google Cloud Console](https://console.cloud.google.com/) で OAuth クライアントを作ります（種類は Web アプリ）。コールバックアドレスは、コードと完全に同じ文字列にします。例えば `http://localhost:3000/oauth/google/callback`。段階ごとの画面とフィールドの説明は、プリセットパッケージの README を見てください：[oauth2-google](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-google)。ID Token の公式説明は [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect) を見てください。

Client ID / Secret をプロジェクトルートの `.env` に書きます：

```bash
GOOGLE_CLIENT_ID=あなたのクライアントID
GOOGLE_CLIENT_SECRET=あなたのクライアントシークレット
```

組織として：**1 ベンダー 1 Service**。Service の中では `protected` でクライアントを持ち、外には `oauthRedirect` / `oauthCallback` だけを出します。ルートは `services.google` だけを呼び、action のあちこちで `new GoogleOAuth2Client` しないでください。これは [サービス層](/ja/core/service)、スキャフォールドと揃っています。

`src/services/google.service.ts` を新しく作ります：

```typescript
// src/services/google.service.ts
import { Service } from '@aomex/common';
import type { WebContext } from '@aomex/web';
import { GoogleOAuth2Client } from '@aomex-contrib/oauth2-google';
import { cache } from '@/services/cache.service';

export default class GoogleService extends Service {
  protected readonly oauth = new GoogleOAuth2Client({ // [!code focus:8]
    clientId: process.env.GOOGLE_CLIENT_ID!,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    redirectUri: (ctx) => {
      return `${ctx.request.origin}/oauth/google/callback`;
    },
    store: cache,
  });

  oauthRedirect(ctx: WebContext) {
    return this.oauth.redirect(ctx);
  }

  oauthCallback(ctx: WebContext) {
    return this.oauth.callback(ctx);
  }
}
```

`redirectUri` は固定文字列でも、今のリクエストの origin から組み立ててもよいです。どちらでも、Google の管理画面に登録したコールバックと**一文字ずつ同じ**である必要があります（`http`/`https`、ポート、パス、末尾スラッシュの有無を含む）。一致しないと、認可ページは `redirect_uri_mismatch` を出します。

`src/services/index.ts` に登録します。遅延ロードのファクトリはスキャフォールドと同じく `() => import(...)` と書きます：

```typescript
export const services = await combineServices({
  google: () => import('@/services/google.service'),
});
```

ファイルにすでにほかのサービスがあるなら、`google` のこの行だけ足します。

`src/routers/oauth.router.ts` を新しく作ります。この 2 本はどちらも公開ルートで、`authenticate` は載せないでください：

```typescript
// src/routers/oauth.router.ts
import { Router } from '@aomex/web';
import { services } from '@/services';

export const router = new Router({ prefix: '/oauth' });

router.get('/google', { // [!code focus:13]
  action: async (ctx) => {
    await services.google.oauthRedirect(ctx);
  },
});

router.get('/google/callback', {
  action: async (ctx) => {
    const claims = await services.google.oauthCallback(ctx);
    // onProfile を省略したとき：署名検証済みの id_token のクレーム（sub / email など）
    ctx.send(claims);
  },
});
```

`redirect` は Google へ 302 します。ユーザーが同意すると、ブラウザは `/oauth/google/callback?code=...&state=...` へ戻ります。`callback` は `state` を検証して消費し、票を交換し、`id_token` を検証します。Google プリセットは、`onProfile` を書かないとき、署名検証済みのクレームを直接返します。

`src/web.ts` がすでに `routers('./src/routers')` を載せていることを確認します。

## ブラウザで認可を最後まで進める

```bash
pnpm start
```

ブラウザで [http://localhost:3000/oauth/google](http://localhost:3000/oauth/google) を開きます。Google のアカウント選択 / 同意ページへ送られるはずです。同意したあと本機のコールバックへ戻り、ページにはだいたい次が見えます：

```json
{
  "iss": "https://accounts.google.com",
  "sub": "安定したユーザー id の文字列",
  "email": "ada@example.com",
  "email_verified": true,
  "name": "Ada"
}
```

失敗時のよくある様子：

| 何が見えるか | よくある原因 |
| --- | --- |
| Google のページで `redirect_uri_mismatch` | 管理画面に登録したコールバックと、コードの `redirectUri` が一致しない |
| コールバックアドレスでエラー、state が無効と出る | 既定の 10 分を超えた、コールバックページを再読み込みした、または 2 台が同じ Redis を使っていない |
| 起動後に `clientId` / `clientSecret` 関連のエラー | `.env` が未設定、またはプロセスが読めていない |
| ユーザーがキャンセルした | コールバックに `error=access_denied` が付き、`callback` は投げる。ルートで表示文を自分で決める |

同じコールバック URL を 2 回目に再読み込みすると、普通は失敗します。`state` は 1 回しか使えません。`/oauth/google` からやり直してください。

フロントが GIS / One Tap で得たのが `credential` なら、`oauth2-google` は使わず、[`google-identity-login`](https://github.com/aomex/aomex-contrib/tree/main/packages/google-identity-login) に替えます。

## コールバックのあと、本サイトのログイン状態を書く

上では先に通すため、直接 `ctx.send(claims)` しました。本当に公開するときは、`sub` で自分のユーザー表から探すかアカウントを作り、本サイトの資格情報を発行します。例えばすでに [Session ストラテジー](/ja/web/auth/auth-session-strategy) に沿って `auth` を設定しているとき：

```typescript
router.get('/google/callback', {
  action: async (ctx) => {
    const claims = await services.google.oauthCallback(ctx);
    const user = await findOrCreateByGoogleSub(claims.sub, claims.email);
    await auth.strategy('session').login(ctx, { userId: user.id }); // [!code highlight]
    ctx.redirect('/');
  },
});
```

本サイトが JWT を使うなら：

```typescript
const token = auth.strategy('jwt').signature(
  { sub: String(user.id), roles: user.roles },
  { expiresIn: '7d' },
);
ctx.send({ token });
```

成功時の本文はだいたい `{ "token": "長い JWT" }` です。`claims` をそのままログイン状態にしないでください。フロントは次のリクエストでも、あなたが発行した本サイトの資格情報を付ける必要があります。さもなければ業務 API は 401 になります。

OAuth のコールバックルートにも、本サイトの `authenticate` は載せないでください。`findOrCreateByGoogleSub` は自分の庫照会関数で、公開時は本当のユーザー表に繋ぎます。

## ほかのベンダーのプリセット

パッケージはすべて [aomex/aomex-contrib](https://github.com/aomex/aomex-contrib) にあります。インストールは `pnpm add @aomex-contrib/oauth2-github @aomex/oauth2-client` のような形です。管理画面でのアプリの作り方、コールバックが GET か POST かは、各パッケージの README に従います。

| パッケージ | 説明 |
| --- | --- |
| [`oauth2-google`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-google) | Google OIDC（全画面 redirect） |
| [`oauth2-microsoft`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-microsoft) | Microsoft / Entra ID OIDC |
| [`oauth2-apple`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-apple) | Sign in with Apple（コールバックは POST `form_post`。`client_secret` は時刻に合わせて JWT を発行する） |
| [`oauth2-github`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-github) | GitHub OAuth App |
| [`oauth2-discord`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-discord) | Discord |
| [`oauth2-gitlab`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-gitlab) | GitLab.com |
| [`oauth2-linkedin`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-linkedin) | LinkedIn |
| [`oauth2-facebook`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-facebook) | Facebook Login |
| [`oauth2-twitter`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-twitter) | Twitter（X） |
| [`oauth2-spotify`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-spotify) | Spotify（票の交換はよく `tokenAuth: 'basic'`） |
| [`oauth2-wechat`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-wechat) | WeChat オープンプラットフォームのサイト QR / 公式アカウントのウェブ認可など |
| [`oauth2-wecom`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-wecom) | 企業微信（WeCom）の自作アプリのウェブ認可 |

GitHub の `callback` は既定で `{ base, userinfo }` を返し、Google のような `id_token` のクレームではありません。ルートの書き方は同じです。別に `GithubService` を作り、中を `GitHubOAuth2Client` に替えます。

全画面 redirect でないものは、上の表の流れに入れないでください：

| パッケージ | 説明 |
| --- | --- |
| [`google-identity-login`](https://github.com/aomex/aomex-contrib/tree/main/packages/google-identity-login) | Google GIS：`credential` の検証 / code の交換 / userinfo の取得 |
| [`wechat-mini-program-login`](https://github.com/aomex/aomex-contrib/tree/main/packages/wechat-mini-program-login) | WeChat ミニプログラムの `code2Session` + 電話番号（OAuth の認可コードではない） |

自分でベンダーをさらに包むときは、[`oauth2-preset`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-preset) を再利用できます。業務アプリは普通、直接依存する必要はありません。

## リストに無いとき：OAuth2Client を手書きする

自前の身分提供者、または上の表に無いベンダーも、同じく Service に収め、中で `new OAuth2Client(...)` します。

### 純粋な OAuth2：エンドポイントを自分で書く

OIDC discovery が無いときは、`authorizationEndpoint`、`tokenEndpoint` を必ず書き、`onProfile` も提供します（交換した token でユーザー資料を取る）。

```typescript
// src/services/idp.service.ts
import { Service } from '@aomex/common';
import type { WebContext } from '@aomex/web';
import { OAuth2Client } from '@aomex/oauth2-client';
import { cache } from '@/services/cache.service';

export default class IdpService extends Service {
  protected readonly oauth = new OAuth2Client({ // [!code focus:17]
    authorizationEndpoint: 'https://idp.example.com/oauth/authorize',
    tokenEndpoint: 'https://idp.example.com/oauth/token',
    clientId: process.env.IDP_CLIENT_ID!,
    clientSecret: process.env.IDP_CLIENT_SECRET!,
    redirectUri: (ctx) => {
      return `${ctx.request.origin}/oauth/callback`;
    },
    scopes: ['profile'],
    store: cache,
    onProfile: async ({ token }) => {
      const res = await fetch('https://idp.example.com/userinfo', {
        headers: { Authorization: `Bearer ${token.access_token}` },
      });
      return res.json();
    },
  });

  oauthRedirect(ctx: WebContext) {
    return this.oauth.redirect(ctx);
  }

  oauthCallback(ctx: WebContext) {
    return this.oauth.callback(ctx);
  }
}
```

`callback` の戻り値は、`onProfile` の戻り値です。ルートはやはり `oauthRedirect` / `oauthCallback` だけを呼びます。

### 相手が OIDC に対応している

`oidc.issuer` だけ設定すると、クライアントは `{issuer}/.well-known/openid-configuration` をリクエストし、認可エンドポイント、交換エンドポイント、JWKS を補います。`scopes` に `openid` が無ければ自動で足します。`onProfile` を省略すると、`callback` は署名検証済みのクレームを直接返します。

```typescript
protected readonly oauth = new OAuth2Client({
  clientId: process.env.OIDC_CLIENT_ID!,
  clientSecret: process.env.OIDC_CLIENT_SECRET!,
  redirectUri: (ctx) => {
    return `${ctx.request.origin}/oauth/callback`;
  },
  scopes: ['openid', 'email', 'profile'],
  store: cache,
  oidc: { issuer: 'https://accounts.example.com' },
});
```

クレームを庫に落とすときは `onProfile` を書きます。引数に `oidc.claims` がもう 1 つ増えます：

```typescript
onProfile: async ({ token, oidc }) => {
  return upsertUserFromClaims(oidc.claims, token);
},
```

`id_token` に `at_hash` があるときは、今回の `access_token` と照合します。`aud` が複数値のときは、`azp` があなたの `client_id` と等しいことも求めます。discovery が実環境と一致しないときは、`oidc.jwksUri`、`oidc.expectedIssuer` で上書きします。

## リフレッシュトークンと失効

相手が `refresh_token` を出したなら、業務で自分で保存します。アクセストークンが期限切れに近いとき、Service で `refresh` を呼びます。任意の `scope` は狭めることだけができ、広げることはできません（仕様は RFC 6749 第 6 節）。ログアウトや票を捨てるときは `revoke` を呼びます（仕様は [RFC 7009](https://datatracker.ietf.org/doc/html/rfc7009)）。OIDC で失効アドレスを手書きしていないときは、discovery の `revocation_endpoint` を試します。純粋な OAuth2 では、普通は自分で `revocationEndpoint` を書きます。

Service のメソッドの中で（`this.oauth` が上のクライアント）：

```typescript
async refreshAndMaybeRevoke(storedRefreshToken: string) {
  const tokens = await this.oauth.refresh(storedRefreshToken, {
    scope: ['profile'],
  });
  await this.oauth.revoke(tokens.access_token, {
    tokenTypeHint: 'access_token',
  });
  return tokens;
}
```

失効エンドポイントを設定していないのに `revoke` を呼ぶと投げます。先に相手がそのアドレスを提供しているか確認します。

## 構築時のほかのよく変える項目

以下はどれも `new OAuth2Client({ ... })`、またはプリセットの子クラスで設定します。

### 票の交換方法と PKCE

既定では `client_id` / `client_secret` を交換リクエストのボディに置きます（`tokenAuth: 'body'`）。Spotify などが `Authorization: Basic ...` を求めるときは `'basic'` に変えます。PKCE は既定で開いています。相手がはっきり対応していないときに `pkce: false` にします（開けるなら開く）。`stateTtl` は `state` がキャッシュで生きる時間で、既定は `'10 minutes'`。ユーザーが認可ページに長く留まることが多いときは `'15 minutes'` にできます。`authorizationParams` は認可 URL の query に足されますが、`client_id`、`redirect_uri`、`response_type`、`state` といった必須フィールドは上書きできません。

```typescript
protected readonly oauth = new OAuth2Client({
  authorizationEndpoint: 'https://accounts.spotify.com/authorize',
  tokenEndpoint: 'https://accounts.spotify.com/api/token',
  clientId: process.env.SPOTIFY_CLIENT_ID!,
  clientSecret: process.env.SPOTIFY_CLIENT_SECRET!,
  redirectUri: (ctx) => {
    return `${ctx.request.origin}/oauth/spotify/callback`;
  },
  scopes: ['user-read-email', 'user-read-private'],
  store: cache,
  tokenAuth: 'basic', // [!code highlight]
  stateTtl: '15 minutes', // [!code highlight]
  authorizationParams: {
    show_dialog: 'true',
  },
  onProfile: async ({ token }) => {
    const res = await fetch('https://api.spotify.com/v1/me', {
      headers: { Authorization: `Bearer ${token.access_token}` },
    });
    return res.json();
  },
});
```

Spotify のプリセットがあるときは `@aomex-contrib/oauth2-spotify` を優先し、エンドポイントを手書きしなくてよいです。

### 動的な clientSecret

`clientSecret` は文字列でも、票を交換するたびに呼ぶ関数でもよいです。Sign in with Apple は時刻に合わせて JWT を発行して鍵にするので、この形を使います。プリセットがあるときは `@aomex-contrib/oauth2-apple` を優先します。

```typescript
clientSecret: async () => {
  return signAppleClientSecret();
},
```

### 純粋な OAuth2 の失効アドレス

discovery が無いときは、失効 URL を構築引数に書きます：

```typescript
revocationEndpoint: 'https://idp.example.com/oauth/revoke',
```

### OIDC discovery を上書きする

```typescript
oidc: {
  issuer: 'https://accounts.example.com',
  jwksUri: 'https://accounts.example.com/.well-known/jwks.json',
  expectedIssuer: 'https://accounts.example.com/',
},
```

### 認可 URL だけ欲しく、すぐ 302 しない

`redirect(ctx)` は直接ジャンプします。フロントが自分で URL を取ってからジャンプするなら、Service で `getAuthorizationUrl` を転送します（文字列を返し、応答は書きません）。ルートはやはり Service だけを触ります：

```typescript
// GoogleService に足す
oauthAuthorizationUrl(ctx: WebContext) {
  return this.oauth.getAuthorizationUrl(ctx);
}
```

```typescript
router.get('/google/url', {
  action: async (ctx) => {
    const url = await services.google.oauthAuthorizationUrl(ctx);
    ctx.send({ url });
  },
});
```

成功時の JSON はだいたい `{ "url": "https://accounts.google.com/o/oauth2/v2/auth?..." }` です。`clientId` が未設定なら、起動時または初めて URL を取るときにエラーになり、空文字は返しません。

::: warning
`callback` が受け付けるのは認可コードの流れ（`code` + `state`）だけです。コールバックに暗黙 / 混合の流れの `id_token` や `token` が出ると、`state` を消して投げます。`state` は票の交換前に消費されます。2 つのコールバックが同時に届くと、成功するのは一方だけです。交換が失敗したあとは認可からやり直し、古いコールバックで再試行できません。Apple などのベンダーは **POST** のコールバックであることがあり、ルートは `router.post` と書きます。対応するプリセットの README に従います。
:::

`state` は既定でだいたい 10 分有効です。並行と期限の詳細は [キャッシュ](/ja/core/cache) を見てください。
