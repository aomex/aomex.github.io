---
outline: deep
---

# OAuth2 クライアント

「相手の認可ページへ飛ぶ → code を持ち帰る → token に換える」ログインを繋ぐとき、コアパッケージは `@aomex/oauth2-client`：**OAuth 2.0 認可コード**（デフォルト **PKCE S256**）。`oidc` を付けると OpenID Connect に従って `id_token` を検証する（nonce + JWKS）。ログイン状態は引き続き自分で書く（Bearer / Session / JWT など）。

よくあるベンダーはエンドポイントを手書きしなくてよい。先に [aomex-contrib](https://github.com/aomex/aomex-contrib) の対応 `@aomex-contrib/oauth2-*` プリセットを入れる。自前 IdP や一覧に無いものは、直接 `new OAuth2Client`。

```bash
pnpm add @aomex/oauth2-client
# peer：@aomex/web @aomex/cache @aomex/common
# プリセット利用時は例：pnpm add @aomex-contrib/oauth2-google
```

## ベンダープリセット（推奨）

プリセットパッケージが authorize / token（または OIDC `issuer`）とデフォルト scope を埋め、戻り型もベンダーに合わせて絞る。バックエンド設定やフィールドの詳細は**各パッケージ README**（リンクは下表）。

構成の推奨：**ベンダーごとに一つの Service**——Service 内で `protected` にクライアントを持ち、外へは `oauthRedirect` / `oauthCallback` だけ出す。ルートは `services.xxx` を呼ぶだけ。action に `new GoogleOAuth2Client` を散らさない。スキャフォールド、[サービス層](/ja/core/service) と同じ。

Google（OIDC のフルページ redirect）を例に：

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
    store: cache, // [!code highlight]
  });

  oauthRedirect(ctx: WebContext) {
    return this.oauth.redirect(ctx);
  }

  oauthCallback(ctx: WebContext) {
    return this.oauth.callback(ctx);
  }
}
```

`combineServices` に登録する（工場は `() => import(...)` と書く）：

```typescript
export const services = await combineServices({
  google: () => import('@/services/google.service'),
  // github: () => import('@/services/github.service'),
});
```

ルートでは Service だけ呼ぶ：

```typescript
import { Router } from '@aomex/web';
import { services } from '@/services';

export const router = new Router({ prefix: '/oauth' });

router.get('/google', {
  action: async (ctx) => {
    await services.google.oauthRedirect(ctx); // [!code highlight]
  },
});

router.get('/google/callback', {
  action: async (ctx) => {
    const claims = await services.google.oauthCallback(ctx); // [!code highlight]
    // 省略 onProfile 时：已验签的 id_token claims（sub / email …）
    // 在此写登录态：签发 Bearer / 写 Session …
    ctx.send(claims);
  },
});
```

GitHub なども同様：別途 `GithubService` を作り、中で `GitHubOAuth2Client` に換える。`callback` のデフォルトはだいたい `{ base, userinfo }`。`redirectUri` を `(ctx) => …` にするとリクエスト origin からコールバックを組み立てられ、複数ドメインが楽。

`store` は `state`（および PKCE verifier）を一時保管する。型は共有の [`Caching`](/ja/core/cache)。ローカルは memory；本番の複数インスタンスは Redis アダプタに差し替えつつ同じ `Caching` を渡す。さもないとコールバックが別マシンに行き state が見つからない。接続は `Caching` のレイジーロードが担う。state のデフォルト TTL は `'10 minutes'`（`stateTtl`、`DurationInput`）；並行 callback は一方だけ成功し、換票失敗時は state を**復元しない**。

フロントの GIS / One Tap で `credential` を取る場合は oauth2-google を使わず、下表の `google-identity-login`（同様に一つの Service にまとめてよい）。

### プリセット一覧

パッケージは [aomex/aomex-contrib](https://github.com/aomex/aomex-contrib)。インストール例は `pnpm add @aomex-contrib/oauth2-google @aomex/oauth2-client`。パッケージ名をクリックしてリポジトリの README を見る。

| パッケージ | 説明 |
| --- | --- |
| [`oauth2-google`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-google) | Google OIDC（フルページ redirect） |
| [`oauth2-microsoft`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-microsoft) | Microsoft / Entra ID OIDC |
| [`oauth2-apple`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-apple) | Sign in with Apple（`form_post` + JWT `client_secret`） |
| [`oauth2-github`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-github) | GitHub OAuth App |
| [`oauth2-discord`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-discord) | Discord |
| [`oauth2-gitlab`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-gitlab) | GitLab.com |
| [`oauth2-linkedin`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-linkedin) | LinkedIn |
| [`oauth2-facebook`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-facebook) | Facebook Login |
| [`oauth2-twitter`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-twitter) | Twitter（X） |
| [`oauth2-spotify`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-spotify) | Spotify（換票はよく `tokenAuth: 'basic'`） |
| [`oauth2-wechat`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-wechat) | WeChat オープンプラットフォームのサイト QR ログイン / 公式アカウント Web 認可など |
| [`oauth2-wecom`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-wecom) | WeCom 独自アプリの Web 認可 |

**フルページ redirect OAuth ではない**ものは、別途 `*-login` パッケージがある。上表の流れに入れない：

| パッケージ | 説明 |
| --- | --- |
| [`google-identity-login`](https://github.com/aomex/aomex-contrib/tree/main/packages/google-identity-login) | Google GIS：`credential` 検証 / code 換票 / userinfo 取得 |
| [`wechat-mini-program-login`](https://github.com/aomex/aomex-contrib/tree/main/packages/wechat-mini-program-login) | WeChat ミニプログラム `code2Session` + 電話番号（OAuth ではない） |

自作の薄いベンダーラップなら [`oauth2-preset`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-preset) の `mergeOAuth2Preset` / `mergeOidcPreset` を再利用できる。業務アプリは通常**直接依存しない**。

## 手書き OAuth2Client

一覧に無い、または自前 IdP に繋ぐときも、同様に Service に収める。中で `new OAuth2Client(...)`。ルートは引き続き `services.idp.oauthRedirect` のようなメソッドだけ呼ぶ。

### 素の OAuth2：エンドポイント手書き

OIDC discovery が無いときは、`authorizationEndpoint` / `tokenEndpoint` が必須で、`onProfile` も用意する。

```typescript
import { Service } from '@aomex/common';
import type { WebContext } from '@aomex/web';
import { OAuth2Client } from '@aomex/oauth2-client';
import { cache } from '@/services/cache.service';

export default class IdpService extends Service {
  protected readonly oauth = new OAuth2Client({ // [!code focus:14]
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

### OIDC：discovery + id_token 検証

`oidc.issuer` を付けると `/.well-known/openid-configuration` を取り、エンドポイントと jwks を補う。scope に `openid` が無いと自動で足す。`onProfile` を省略すると、`callback` は**検証済み** claims をそのまま返す。

```typescript
protected readonly oauth = new OAuth2Client({ // [!code focus:8]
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

claims に従って DB に落とすときは `onProfile` を書く。引数に `oidc.claims` が増える：

```typescript
onProfile: async ({ token, oidc, ctx }) => {
  return upsertUserFromClaims(oidc.claims, token);
},
```

`id_token` に `at_hash` があるときは今回の `access_token` と照合する。`aud` が複数値のときは `azp` が `client_id` と等しいことも要求する。`oidc.jwksUri` / `expectedIssuer` で discovery を上書きできる。

## リフレッシュと取り消し

ログイン後は業務側で `refresh_token` を保存する。期限前に Service 内で `this.oauth.refresh` を呼ぶ。任意で `scope`（縮小のみ。拡大は不可）。ログアウトや失効時は `revoke`（`revocationEndpoint` の設定が要る。OIDC で手書きしていなければ discovery の `revocation_endpoint` を試す。素の OAuth2 ではその URL を手書きすることが多い）。

```typescript
// 刷新时缩小 scope（只能减不能增）
const tokens = await this.oauth.refresh(storedRefreshToken, {
  scope: ['profile'],
});
await this.oauth.revoke(tokens.access_token, {
  tokenTypeHint: 'access_token',
});
```

## 構築時によく変えるオプション

次の項目はすべて `new OAuth2Client({ ... })`（またはプリセットのサブクラス）で設定する。`redirectUri` は固定文字列でも `(ctx) => string` でもよい。複数ドメインでは `ctx.request.origin` からコールバックを組み立てるのが楽。

### Spotify 系：Basic 換票と認可 query

Spotify の換票は `Authorization: Basic …` が要るため `tokenAuth` を `'basic'` にする。`pkce` は既定 `true`（S256）。相手が PKCE 非対応のときだけ `pkce: false` を明示。`stateTtl` は `store` 内の state 存続時間。既定 `'10 minutes'`。ログインフローが遅いなら `'15 minutes'` などに延ばす。`authorizationParams` は認可 URL の query にそのまま付く。**`client_id`、`redirect_uri`、`response_type`、`state` など必須項目は上書きできない**。

```typescript
import { Service } from '@aomex/common';
import type { WebContext } from '@aomex/web';
import { OAuth2Client } from '@aomex/oauth2-client';
import { cache } from '@/services/cache.service';

export default class SpotifyService extends Service {
  protected readonly oauth = new OAuth2Client({ // [!code focus:16]
    authorizationEndpoint: 'https://accounts.spotify.com/authorize',
    tokenEndpoint: 'https://accounts.spotify.com/api/token',
    clientId: process.env.SPOTIFY_CLIENT_ID!,
    clientSecret: process.env.SPOTIFY_CLIENT_SECRET!,
    redirectUri: (ctx) => {
      return `${ctx.request.origin}/oauth/spotify/callback`;
    },
    scopes: ['user-read-email', 'user-read-private'],
    store: cache,
    tokenAuth: 'basic',
    stateTtl: '15 minutes',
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

  oauthRedirect(ctx: WebContext) {
    return this.oauth.redirect(ctx);
  }

  oauthCallback(ctx: WebContext) {
    return this.oauth.callback(ctx);
  }
}
```

### 動的 `clientSecret`

`clientSecret` は静的文字列のほか、非同期ファクトリ `() => string | Promise<string>` も可——Sign in with Apple など、時限 JWT を鍵として出すときに使う：

```typescript
protected readonly oauth = new OAuth2Client({
  authorizationEndpoint: 'https://appleid.apple.com/auth/authorize',
  tokenEndpoint: 'https://appleid.apple.com/auth/token',
  clientId: process.env.APPLE_CLIENT_ID!,
  clientSecret: async () => {
    return signAppleClientSecret();
  },
  redirectUri: 'https://app.example.com/oauth/apple/callback',
  scopes: ['name', 'email'],
  store: cache,
  onProfile: async ({ token }) => {
    /* … */
    return {};
  },
});
```

### 素の OAuth2：取り消しエンドポイントを手書き

OIDC discovery が無いとき、`revoke` は取り消し URL を自動では見つけない。構築引数に `revocationEndpoint`（RFC 7009）を書く：

```typescript
protected readonly oauth = new OAuth2Client({ // [!code focus:11]
  authorizationEndpoint: 'https://idp.example.com/oauth/authorize',
  tokenEndpoint: 'https://idp.example.com/oauth/token',
  revocationEndpoint: 'https://idp.example.com/oauth/revoke',
  clientId: process.env.IDP_CLIENT_ID!,
  clientSecret: process.env.IDP_CLIENT_SECRET!,
  redirectUri: (ctx) => {
    return `${ctx.request.origin}/oauth/callback`;
  },
  scopes: ['profile'],
  store: cache,
  onProfile: async ({ token, ctx }) => {
    const res = await fetch('https://idp.example.com/userinfo', {
      headers: { Authorization: `Bearer ${token.access_token}` },
    });
    return res.json();
  },
});
```

### OIDC discovery の上書き

既定は `oidc.issuer` だけ書けば `/.well-known/openid-configuration` を取得する。自前 IdP、テスト環境、discovery と実検証が食い違うときは `jwksUri`、`expectedIssuer` で上書き：

```typescript
protected readonly oauth = new OAuth2Client({ // [!code focus:10]
  clientId: process.env.OIDC_CLIENT_ID!,
  clientSecret: process.env.OIDC_CLIENT_SECRET!,
  redirectUri: (ctx) => {
    return `${ctx.request.origin}/oauth/callback`;
  },
  scopes: ['openid', 'email'],
  store: cache,
  oidc: {
    issuer: 'https://accounts.example.com',
    jwksUri: 'https://accounts.example.com/.well-known/jwks.json',
    expectedIssuer: 'https://accounts.example.com/',
  },
});
```

::: warning
`callback` は認可コード流だけ受け付ける（`code` + `state`）。コールバックに暗黙 / 混合流の `id_token` や `token` query が付くと、state を消して例外を投げる。ユーザーが認可を取り消すと認可サーバーはよく `error`（例：`access_denied`）を付ける。state を検証・消費したあと例外——ルート側で提示文を決める。Apple などベンダーは **POST form_post** のことがある。対応プリセットの README を正とする。
:::

## Auth とのつなぎ方

本パッケージとプリセットは**どれも** `@aomex/auth` ストラテジーではない。Profile / claims / `{ base, userinfo }` を出したあと、自分のログイン資格情報を発行する。よくあるつなぎ方：`oauthCallback` またはルートで `upsert` → `auth.strategy('bearer').signature(...)` または [Session](/ja/web/auth/auth-session-strategy) に書く → 以降の API は引き続き `authenticate`。

## 関連

- リポジトリとパッケージ一覧：[aomex-contrib](https://github.com/aomex/aomex-contrib)
- サービス登録：[サービス層](/ja/core/service)
- state / シングルフライト / 期間：[キャッシュ](/ja/core/cache)
- ログイン後の認証：[認証](/ja/web/auth/)
- Cookie ログイン状態：[Session 戦略](/ja/web/auth/auth-session-strategy)
- JWT 発行：[JWT 戦略](/ja/web/auth/auth-jwt-strategy)
