---
outline: deep
---

# OAuth2 客戶端

使用者點「用 Google / GitHub 登入」時，你的站點並不收集對方的密碼。流程是：**把瀏覽器送到對方的授權頁 → 使用者同意後帶著一次性 `code` 回到你的回撥地址 → 你的伺服器用 `code` 向對方換 token → 再向對方要使用者資料**。這套授權碼流程見 [RFC 6749](https://datatracker.ietf.org/doc/html/rfc6749)。為防止 `code` 被截走後別人拿去換票，現代客戶端還會帶上 **PKCE**，見 [RFC 7636](https://datatracker.ietf.org/doc/html/rfc7636)。若對方支援 **OpenID Connect**（OIDC），換票結果裡還會有 `id_token`，用來證明「這個人是誰」，見 [OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html)。

`@aomex/oauth2-client` 幫你做跳轉、校驗 `state`、PKCE（預設 S256）、換票；配上 `oidc` 後還會按 JWKS 校驗 `id_token`。它**不是** `@aomex/auth` 策略：回撥成功後，登入態仍由你自己寫——簽發 [Bearer](/zh-TW/web/auth/auth-bearer-strategy) / [JWT](/zh-TW/web/auth/auth-jwt-strategy)，或呼叫 [Session](/zh-TW/web/auth/auth-session-strategy) 的 `login`。之後業務介面繼續走 `authenticate`。選型對照見 [身份認證](/zh-TW/web/auth/)。

專案要已經能 `pnpm start`，並且準備好該廠商開發者後臺裡的 Client ID / Secret。常見廠商不必手寫端點，優先用下面的預設包。從下面開始裝包、寫跳轉和回撥，你可以在瀏覽器開啟 `/oauth/google`（或你選的廠商），同意授權後回到回撥地址，並在頁面上看到使用者資料 JSON。然後再把這份資料換成你自己的登入態。

## 裝上客戶端和快取

在**專案根目錄**執行。OAuth 客戶端要把 `state`（以及 PKCE 校驗串）暫存在快取裡，所以還要 `@aomex/cache`：

```bash
pnpm add @aomex/oauth2-client @aomex/cache
```

對端若是 Google 整頁跳轉登入，再裝預設（其它廠商換包名即可）：

```bash
pnpm add @aomex-contrib/oauth2-google
```

`@aomex/web`、`@aomex/common` 腳手架專案裡通常已經有了，它們是本包的 peer。

## 把 state 放進共享快取

`state` 必須存在一份各請求都能讀到的 [`Caching`](/zh-TW/core/cache) 裡。本地可先用記憶體：

```typescript
// src/services/cache.service.ts
import { Caching } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';

export const cache = new Caching(new CacheMemoryAdapter());
```

若檔案已經存在（Session、限流也在用），直接複用那份 `cache`，不要再 `new` 一次。生產多例項必須換成 Redis，否則「去授權」打到 A 機、「回撥」打到 B 機，會找不到 `state`。

## 用 Google 預設跑通

先在 [Google Cloud Console](https://console.cloud.google.com/) 建立 OAuth 客戶端（型別選 Web 應用），把回撥地址填成與程式碼完全一致的字串，例如 `http://localhost:3000/oauth/google/callback`。逐步截圖和欄位說明見預設包 README：[oauth2-google](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-google)。官方對 ID Token 的說明見 [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect)。

把 Client ID / Secret 寫進專案根目錄 `.env`：

```bash
GOOGLE_CLIENT_ID=你的客戶端ID
GOOGLE_CLIENT_SECRET=你的客戶端金鑰
```

組織上：**一個廠商一個 Service**。Service 裡用 `protected` 拿著客戶端，對外只暴露 `oauthRedirect` / `oauthCallback`。路由只調 `services.google`，不要在 action 裡到處 `new GoogleOAuth2Client`。這與 [服務層](/zh-TW/core/service)、腳手架一致。

新建 `src/services/google.service.ts`：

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

`redirectUri` 可以是固定字串，也可以按當前請求的 origin 拼出來。無論哪種，都必須和 Google 後臺登記的回撥**逐字元相同**（含 `http`/`https`、埠、路徑、有沒有末尾斜槓）。不一致時，授權頁會報 `redirect_uri_mismatch`。

在 `src/services/index.ts` 裡註冊。懶載入工廠跟腳手架一樣，寫成 `() => import(...)`：

```typescript
export const services = await combineServices({
  google: () => import('@/services/google.service'),
});
```

若檔案裡已經有別的服務，只追加 `google` 這一行。

新建 `src/routers/oauth.router.ts`。這兩條都是公開路由，不要掛 `authenticate`：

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
    // 省略 onProfile 時：已驗籤的 id_token 宣告（sub / email 等）
    ctx.send(claims);
  },
});
```

`redirect` 會 302 到 Google。使用者同意後，瀏覽器回到 `/oauth/google/callback?code=...&state=...`。`callback` 會校驗並消費 `state`、換票、驗 `id_token`。Google 預設在你不寫 `onProfile` 時，直接返回已驗籤的宣告。

確認 `src/web.ts` 已掛 `routers('./src/routers')`。

## 用瀏覽器走完授權

```bash
pnpm start
```

用瀏覽器開啟 [http://localhost:3000/oauth/google](http://localhost:3000/oauth/google)。你應被送到 Google 的賬號選擇 / 同意頁。同意後回到本機回撥，頁面上會看到類似：

```json
{
  "iss": "https://accounts.google.com",
  "sub": "一串穩定的使用者 id",
  "email": "ada@example.com",
  "email_verified": true,
  "name": "Ada"
}
```

失敗時常見現象：

| 你看到什麼 | 常見原因 |
| --- | --- |
| Google 頁 `redirect_uri_mismatch` | 後臺登記的回撥和程式碼裡的 `redirectUri` 不一致 |
| 回撥地址報錯、提示 state 無效 | 超過預設 10 分鐘、重新整理了回撥頁、或兩臺機器沒用同一份 Redis |
| 啟動後 `clientId` / `clientSecret` 相關報錯 | `.env` 沒配或程序沒讀到 |
| 使用者點了取消 | 回撥帶 `error=access_denied`，`callback` 會拋錯；路由裡自己決定提示文案 |

同一張回撥 URL 重新整理第二次通常會失敗：`state` 只能用一次。請從 `/oauth/google` 重新走一遍。

前端若用 GIS / One Tap 拿到的是 `credential`，不要用 `oauth2-google`，改用 [`google-identity-login`](https://github.com/aomex/aomex-contrib/tree/main/packages/google-identity-login)。

## 回撥之後寫上本站登入態

上面為了先看通，直接 `ctx.send(claims)`。真正上線時，用 `sub` 在你的使用者表裡查詢或建立賬號，再簽發本站憑證。例如已經按 [Session 策略](/zh-TW/web/auth/auth-session-strategy) 配好 `auth` 時：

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

若本站用 JWT：

```typescript
const token = auth.strategy('jwt').signature(
  { sub: String(user.id), roles: user.roles },
  { expiresIn: '7d' },
);
ctx.send({ token });
```

成功時正文類似 `{ "token": "一長串 JWT" }`。不要把 `claims` 原樣當登入態：前端下次請求仍要帶上你簽發的本站憑證，否則業務介面會 401。

OAuth 回撥路由仍然不要掛本站的 `authenticate`。`findOrCreateByGoogleSub` 是你自己的查庫函式，上線時接到真實使用者表。

## 其它廠商預設

包都在 [aomex/aomex-contrib](https://github.com/aomex/aomex-contrib)。安裝形如 `pnpm add @aomex-contrib/oauth2-github @aomex/oauth2-client`。後臺怎麼建應用、回撥是 GET 還是 POST，以各包 README 為準。

| 包 | 說明 |
| --- | --- |
| [`oauth2-google`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-google) | Google OIDC（整頁 redirect） |
| [`oauth2-microsoft`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-microsoft) | Microsoft / Entra ID OIDC |
| [`oauth2-apple`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-apple) | Sign in with Apple（回撥是 POST `form_post`，且 `client_secret` 要按時簽發 JWT） |
| [`oauth2-github`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-github) | GitHub OAuth App |
| [`oauth2-discord`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-discord) | Discord |
| [`oauth2-gitlab`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-gitlab) | GitLab.com |
| [`oauth2-linkedin`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-linkedin) | LinkedIn |
| [`oauth2-facebook`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-facebook) | Facebook Login |
| [`oauth2-twitter`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-twitter) | Twitter（X） |
| [`oauth2-spotify`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-spotify) | Spotify（換票常用 `tokenAuth: 'basic'`） |
| [`oauth2-wechat`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-wechat) | 微信開放平臺網站掃碼 / 公眾號網頁授權等 |
| [`oauth2-wecom`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-wecom) | 企業微信自建應用網頁授權 |

GitHub 的 `callback` 預設返回 `{ base, userinfo }`，不是 Google 那種 `id_token` 宣告。路由寫法相同：另建 `GithubService`，裡面換成 `GitHubOAuth2Client`。

不是整頁 redirect 的，不要塞進上表流程：

| 包 | 說明 |
| --- | --- |
| [`google-identity-login`](https://github.com/aomex/aomex-contrib/tree/main/packages/google-identity-login) | Google GIS：校驗 `credential` / 換 code / 拉 userinfo |
| [`wechat-mini-program-login`](https://github.com/aomex/aomex-contrib/tree/main/packages/wechat-mini-program-login) | 微信小程式 `code2Session` + 手機號（不是 OAuth 授權碼） |

自己再包一層廠商時，可複用 [`oauth2-preset`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-preset)；業務應用一般不用直接依賴它。

## 列表裡沒有時：手寫 OAuth2Client

自建身份提供方、或上表沒有的廠商，同樣收進 Service，裡面 `new OAuth2Client(...)`。

### 純 OAuth2：自己填端點

沒有 OIDC discovery 時，必須填寫 `authorizationEndpoint`、`tokenEndpoint`，並且提供 `onProfile`（用換到的 token 去拉使用者資料）。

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

`callback` 的返回值就是 `onProfile` 的返回值。路由仍然只調 `oauthRedirect` / `oauthCallback`。

### 對方支援 OIDC

只配 `oidc.issuer` 時，客戶端會請求 `{issuer}/.well-known/openid-configuration` 補齊授權端點、換票端點和 JWKS。`scopes` 裡若沒寫 `openid` 會自動補上。省略 `onProfile` 時，`callback` 直接返回已驗籤的宣告。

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

要按宣告落庫時再寫 `onProfile`，入參裡會多一份 `oidc.claims`：

```typescript
onProfile: async ({ token, oidc }) => {
  return upsertUserFromClaims(oidc.claims, token);
},
```

`id_token` 裡若帶 `at_hash`，會與本次 `access_token` 核對；`aud` 為多個值時還要求 `azp` 等於你的 `client_id`。discovery 與真實環境不一致時，用 `oidc.jwksUri`、`oidc.expectedIssuer` 覆蓋。

## 重新整理令牌與吊銷

若對方發了 `refresh_token`，由你的業務自己存好。訪問令牌快過期時，在 Service 裡呼叫 `refresh`。可選的 `scope` 只能縮小、不能擴大（規範見 RFC 6749 第 6 節）。退出或廢票時呼叫 `revoke`（規範見 [RFC 7009](https://datatracker.ietf.org/doc/html/rfc7009)）。OIDC 且沒手寫吊銷地址時，會嘗試 discovery 裡的 `revocation_endpoint`；純 OAuth2 通常要你自己填 `revocationEndpoint`。

在 Service 方法裡（`this.oauth` 即上面的客戶端）：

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

沒有配置吊銷端點時呼叫 `revoke` 會拋錯。先確認對方是否提供該地址。

## 構造時其它常改項

下面都在 `new OAuth2Client({ ... })` 或預設子類裡配。

### 換票方式和 PKCE

預設把 `client_id` / `client_secret` 放在換票請求體裡（`tokenAuth: 'body'`）。Spotify 等要求 `Authorization: Basic ...` 時，改成 `'basic'`。PKCE 預設開啟；對方明確不支援時再設 `pkce: false`（能開就開）。`stateTtl` 是 `state` 在快取裡的存活時間，預設 `'10 minutes'`；使用者經常在授權頁停很久時，可以改成 `'15 minutes'`。`authorizationParams` 會附加到授權 URL 的 query 上，但不能覆蓋 `client_id`、`redirect_uri`、`response_type`、`state` 這些必要欄位。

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

有 Spotify 預設時優先用 `@aomex-contrib/oauth2-spotify`，不必手寫端點。

### 動態 clientSecret

`clientSecret` 可以是字串，也可以是每次換票時才呼叫的函式。Sign in with Apple 需要按時簽發 JWT 當作金鑰，用這種形態；有預設時優先 `@aomex-contrib/oauth2-apple`。

```typescript
clientSecret: async () => {
  return signAppleClientSecret();
},
```

### 純 OAuth2 的吊銷地址

沒有 discovery 時，把吊銷 URL 寫進構造引數：

```typescript
revocationEndpoint: 'https://idp.example.com/oauth/revoke',
```

### 覆蓋 OIDC discovery

```typescript
oidc: {
  issuer: 'https://accounts.example.com',
  jwksUri: 'https://accounts.example.com/.well-known/jwks.json',
  expectedIssuer: 'https://accounts.example.com/',
},
```

### 只要授權 URL、不立刻 302

`redirect(ctx)` 會直接跳轉。若前端要自己拿 URL 再跳，在 Service 裡轉調 `getAuthorizationUrl`（返回字串，不寫響應），路由仍然只碰 Service：

```typescript
// 加在 GoogleService 裡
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

成功時 JSON 類似 `{ "url": "https://accounts.google.com/o/oauth2/v2/auth?..." }`。若 `clientId` 沒配，啟動或第一次取 URL 時會報錯，而不是返回空串。

::: warning
`callback` 只接受授權碼流（`code` + `state`）。回撥裡若出現隱式 / 混合流的 `id_token` 或 `token`，會清掉 `state` 並拋錯。`state` 在換票前就會被消費：兩個回撥同時到達時只有一個成功；換票失敗後必須重新走授權，不能拿舊回撥重試。Apple 等廠商可能是 **POST** 回撥，路由要寫成 `router.post`，以對應預設 README 為準。
:::

`state` 預設大約 10 分鐘有效。併發與過期的細節見 [快取](/zh-TW/core/cache)。
