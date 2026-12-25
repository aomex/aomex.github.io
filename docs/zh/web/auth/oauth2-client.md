---
outline: deep
---

# OAuth2 客户端

用户点「用 Google / GitHub 登录」时，你的站点并不收集对方的密码。流程是：**把浏览器送到对方的授权页 → 用户同意后带着一次性 `code` 回到你的回调地址 → 你的服务器用 `code` 向对方换 token → 再向对方要用户资料**。这套授权码流程见 [RFC 6749](https://datatracker.ietf.org/doc/html/rfc6749)。为防止 `code` 被截走后别人拿去换票，现代客户端还会带上 **PKCE**，见 [RFC 7636](https://datatracker.ietf.org/doc/html/rfc7636)。若对方支持 **OpenID Connect**（OIDC），换票结果里还会有 `id_token`，用来证明「这个人是谁」，见 [OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html)。

`@aomex/oauth2-client` 帮你做跳转、校验 `state`、PKCE（默认 S256）、换票；配上 `oidc` 后还会按 JWKS 校验 `id_token`。它**不是** `@aomex/auth` 策略：回调成功后，登录态仍由你自己写——签发 [Bearer](/zh/web/auth/auth-bearer-strategy) / [JWT](/zh/web/auth/auth-jwt-strategy)，或调用 [Session](/zh/web/auth/auth-session-strategy) 的 `login`。之后业务接口继续走 `authenticate`。选型对照见 [身份认证](/zh/web/auth/)。

项目要已经能 `pnpm start`，并且准备好该厂商开发者后台里的 Client ID / Secret。常见厂商不必手写端点，优先用下面的预设包。从下面开始装包、写跳转和回调，你可以在浏览器打开 `/oauth/google`（或你选的厂商），同意授权后回到回调地址，并在页面上看到用户资料 JSON。然后再把这份资料换成你自己的登录态。

## 装上客户端和缓存

在**项目根目录**执行。OAuth 客户端要把 `state`（以及 PKCE 校验串）暂存在缓存里，所以还要 `@aomex/cache`：

```bash
pnpm add @aomex/oauth2-client @aomex/cache
```

对端若是 Google 整页跳转登录，再装预设（其它厂商换包名即可）：

```bash
pnpm add @aomex-contrib/oauth2-google
```

`@aomex/web`、`@aomex/common` 脚手架项目里通常已经有了，它们是本包的 peer。

## 把 state 放进共享缓存

`state` 必须存在一份各请求都能读到的 [`Caching`](/zh/core/cache) 里。本地可先用内存：

```typescript
// src/services/cache.service.ts
import { Caching } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';

export const cache = new Caching(new CacheMemoryAdapter());
```

若文件已经存在（Session、限流也在用），直接复用那份 `cache`，不要再 `new` 一次。生产多实例必须换成 Redis，否则「去授权」打到 A 机、「回调」打到 B 机，会找不到 `state`。

## 用 Google 预设跑通

先在 [Google Cloud Console](https://console.cloud.google.com/) 创建 OAuth 客户端（类型选 Web 应用），把回调地址填成与代码完全一致的字符串，例如 `http://localhost:3000/oauth/google/callback`。逐步截图和字段说明见预设包 README：[oauth2-google](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-google)。官方对 ID Token 的说明见 [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect)。

把 Client ID / Secret 写进项目根目录 `.env`：

```bash
GOOGLE_CLIENT_ID=你的客户端ID
GOOGLE_CLIENT_SECRET=你的客户端密钥
```

组织上：**一个厂商一个 Service**。Service 里用 `protected` 拿着客户端，对外只暴露 `oauthRedirect` / `oauthCallback`。路由只调 `services.google`，不要在 action 里到处 `new GoogleOAuth2Client`。这与 [服务层](/zh/core/service)、脚手架一致。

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

`redirectUri` 可以是固定字符串，也可以按当前请求的 origin 拼出来。无论哪种，都必须和 Google 后台登记的回调**逐字符相同**（含 `http`/`https`、端口、路径、有没有末尾斜杠）。不一致时，授权页会报 `redirect_uri_mismatch`。

在 `src/services/index.ts` 里注册。懒加载工厂跟脚手架一样，写成 `() => import(...)`：

```typescript
export const services = await combineServices({
  google: () => import('@/services/google.service'),
});
```

若文件里已经有别的服务，只追加 `google` 这一行。

新建 `src/routers/oauth.router.ts`。这两条都是公开路由，不要挂 `authenticate`：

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
    // 省略 onProfile 时：已验签的 id_token 声明（sub / email 等）
    ctx.send(claims);
  },
});
```

`redirect` 会 302 到 Google。用户同意后，浏览器回到 `/oauth/google/callback?code=...&state=...`。`callback` 会校验并消费 `state`、换票、验 `id_token`。Google 预设在你不写 `onProfile` 时，直接返回已验签的声明。

确认 `src/web.ts` 已挂 `routers('./src/routers')`。

## 用浏览器走完授权

```bash
pnpm start
```

用浏览器打开 [http://localhost:3000/oauth/google](http://localhost:3000/oauth/google)。你应被送到 Google 的账号选择 / 同意页。同意后回到本机回调，页面上会看到类似：

```json
{
  "iss": "https://accounts.google.com",
  "sub": "一串稳定的用户 id",
  "email": "ada@example.com",
  "email_verified": true,
  "name": "Ada"
}
```

失败时常见现象：

| 你看到什么 | 常见原因 |
| --- | --- |
| Google 页 `redirect_uri_mismatch` | 后台登记的回调和代码里的 `redirectUri` 不一致 |
| 回调地址报错、提示 state 无效 | 超过默认 10 分钟、刷新了回调页、或两台机器没用同一份 Redis |
| 启动后 `clientId` / `clientSecret` 相关报错 | `.env` 没配或进程没读到 |
| 用户点了取消 | 回调带 `error=access_denied`，`callback` 会抛错；路由里自己决定提示文案 |

同一张回调 URL 刷新第二次通常会失败：`state` 只能用一次。请从 `/oauth/google` 重新走一遍。

前端若用 GIS / One Tap 拿到的是 `credential`，不要用 `oauth2-google`，改用 [`google-identity-login`](https://github.com/aomex/aomex-contrib/tree/main/packages/google-identity-login)。

## 回调之后写上本站登录态

上面为了先看通，直接 `ctx.send(claims)`。真正上线时，用 `sub` 在你的用户表里查找或创建账号，再签发本站凭证。例如已经按 [Session 策略](/zh/web/auth/auth-session-strategy) 配好 `auth` 时：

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

成功时正文类似 `{ "token": "一长串 JWT" }`。不要把 `claims` 原样当登录态：前端下次请求仍要带上你签发的本站凭证，否则业务接口会 401。

OAuth 回调路由仍然不要挂本站的 `authenticate`。`findOrCreateByGoogleSub` 是你自己的查库函数，上线时接到真实用户表。

## 其它厂商预设

包都在 [aomex/aomex-contrib](https://github.com/aomex/aomex-contrib)。安装形如 `pnpm add @aomex-contrib/oauth2-github @aomex/oauth2-client`。后台怎么建应用、回调是 GET 还是 POST，以各包 README 为准。

| 包 | 说明 |
| --- | --- |
| [`oauth2-google`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-google) | Google OIDC（整页 redirect） |
| [`oauth2-microsoft`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-microsoft) | Microsoft / Entra ID OIDC |
| [`oauth2-apple`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-apple) | Sign in with Apple（回调是 POST `form_post`，且 `client_secret` 要按时签发 JWT） |
| [`oauth2-github`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-github) | GitHub OAuth App |
| [`oauth2-discord`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-discord) | Discord |
| [`oauth2-gitlab`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-gitlab) | GitLab.com |
| [`oauth2-linkedin`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-linkedin) | LinkedIn |
| [`oauth2-facebook`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-facebook) | Facebook Login |
| [`oauth2-twitter`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-twitter) | Twitter（X） |
| [`oauth2-spotify`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-spotify) | Spotify（换票常用 `tokenAuth: 'basic'`） |
| [`oauth2-wechat`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-wechat) | 微信开放平台网站扫码 / 公众号网页授权等 |
| [`oauth2-wecom`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-wecom) | 企业微信自建应用网页授权 |

GitHub 的 `callback` 默认返回 `{ base, userinfo }`，不是 Google 那种 `id_token` 声明。路由写法相同：另建 `GithubService`，里面换成 `GitHubOAuth2Client`。

不是整页 redirect 的，不要塞进上表流程：

| 包 | 说明 |
| --- | --- |
| [`google-identity-login`](https://github.com/aomex/aomex-contrib/tree/main/packages/google-identity-login) | Google GIS：校验 `credential` / 换 code / 拉 userinfo |
| [`wechat-mini-program-login`](https://github.com/aomex/aomex-contrib/tree/main/packages/wechat-mini-program-login) | 微信小程序 `code2Session` + 手机号（不是 OAuth 授权码） |

自己再包一层厂商时，可复用 [`oauth2-preset`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-preset)；业务应用一般不用直接依赖它。

## 列表里没有时：手写 OAuth2Client

自建身份提供方、或上表没有的厂商，同样收进 Service，里面 `new OAuth2Client(...)`。

### 纯 OAuth2：自己填端点

没有 OIDC discovery 时，必须填写 `authorizationEndpoint`、`tokenEndpoint`，并且提供 `onProfile`（用换到的 token 去拉用户资料）。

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

`callback` 的返回值就是 `onProfile` 的返回值。路由仍然只调 `oauthRedirect` / `oauthCallback`。

### 对方支持 OIDC

只配 `oidc.issuer` 时，客户端会请求 `{issuer}/.well-known/openid-configuration` 补齐授权端点、换票端点和 JWKS。`scopes` 里若没写 `openid` 会自动补上。省略 `onProfile` 时，`callback` 直接返回已验签的声明。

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

要按声明落库时再写 `onProfile`，入参里会多一份 `oidc.claims`：

```typescript
onProfile: async ({ token, oidc }) => {
  return upsertUserFromClaims(oidc.claims, token);
},
```

`id_token` 里若带 `at_hash`，会与本次 `access_token` 核对；`aud` 为多个值时还要求 `azp` 等于你的 `client_id`。discovery 与真实环境不一致时，用 `oidc.jwksUri`、`oidc.expectedIssuer` 覆盖。

## 刷新令牌与吊销

若对方发了 `refresh_token`，由你的业务自己存好。访问令牌快过期时，在 Service 里调用 `refresh`。可选的 `scope` 只能缩小、不能扩大（规范见 RFC 6749 第 6 节）。退出或废票时调用 `revoke`（规范见 [RFC 7009](https://datatracker.ietf.org/doc/html/rfc7009)）。OIDC 且没手写吊销地址时，会尝试 discovery 里的 `revocation_endpoint`；纯 OAuth2 通常要你自己填 `revocationEndpoint`。

在 Service 方法里（`this.oauth` 即上面的客户端）：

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

没有配置吊销端点时调用 `revoke` 会抛错。先确认对方是否提供该地址。

## 构造时其它常改项

下面都在 `new OAuth2Client({ ... })` 或预设子类里配。

### 换票方式和 PKCE

默认把 `client_id` / `client_secret` 放在换票请求体里（`tokenAuth: 'body'`）。Spotify 等要求 `Authorization: Basic ...` 时，改成 `'basic'`。PKCE 默认开启；对方明确不支持时再设 `pkce: false`（能开就开）。`stateTtl` 是 `state` 在缓存里的存活时间，默认 `'10 minutes'`；用户经常在授权页停很久时，可以改成 `'15 minutes'`。`authorizationParams` 会附加到授权 URL 的 query 上，但不能覆盖 `client_id`、`redirect_uri`、`response_type`、`state` 这些必要字段。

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

有 Spotify 预设时优先用 `@aomex-contrib/oauth2-spotify`，不必手写端点。

### 动态 clientSecret

`clientSecret` 可以是字符串，也可以是每次换票时才调用的函数。Sign in with Apple 需要按时签发 JWT 当作密钥，用这种形态；有预设时优先 `@aomex-contrib/oauth2-apple`。

```typescript
clientSecret: async () => {
  return signAppleClientSecret();
},
```

### 纯 OAuth2 的吊销地址

没有 discovery 时，把吊销 URL 写进构造参数：

```typescript
revocationEndpoint: 'https://idp.example.com/oauth/revoke',
```

### 覆盖 OIDC discovery

```typescript
oidc: {
  issuer: 'https://accounts.example.com',
  jwksUri: 'https://accounts.example.com/.well-known/jwks.json',
  expectedIssuer: 'https://accounts.example.com/',
},
```

### 只要授权 URL、不立刻 302

`redirect(ctx)` 会直接跳转。若前端要自己拿 URL 再跳，在 Service 里转调 `getAuthorizationUrl`（返回字符串，不写响应），路由仍然只碰 Service：

```typescript
// 加在 GoogleService 里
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

成功时 JSON 类似 `{ "url": "https://accounts.google.com/o/oauth2/v2/auth?..." }`。若 `clientId` 没配，启动或第一次取 URL 时会报错，而不是返回空串。

::: warning
`callback` 只接受授权码流（`code` + `state`）。回调里若出现隐式 / 混合流的 `id_token` 或 `token`，会清掉 `state` 并抛错。`state` 在换票前就会被消费：两个回调同时到达时只有一个成功；换票失败后必须重新走授权，不能拿旧回调重试。Apple 等厂商可能是 **POST** 回调，路由要写成 `router.post`，以对应预设 README 为准。
:::

`state` 默认大约 10 分钟有效。并发与过期的细节见 [缓存](/zh/core/cache)。
