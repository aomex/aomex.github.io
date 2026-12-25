---
outline: deep
---

# OAuth2 client

When a user clicks “Sign in with Google / GitHub,” your site does not collect the other side’s password. The flow is: **send the browser to the provider’s consent page → after the user agrees, they return to your callback with a one-time `code` → your server exchanges the `code` for a token with the provider → then asks the provider for the user profile**. That authorization-code flow is [RFC 6749](https://datatracker.ietf.org/doc/html/rfc6749). To stop someone who intercepted `code` from exchanging it, modern clients also send **PKCE**; see [RFC 7636](https://datatracker.ietf.org/doc/html/rfc7636). If the provider supports **OpenID Connect** (OIDC), the token response also has an `id_token` that proves “who this person is”; see [OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html).

`@aomex/oauth2-client` handles the redirect, `state` check, PKCE (S256 by default), and token exchange; with `oidc` configured it also verifies `id_token` against JWKS. It is **not** an `@aomex/auth` strategy: after a successful callback, login state is still yours to write — issue [Bearer](/en/web/auth/auth-bearer-strategy) / [JWT](/en/web/auth/auth-jwt-strategy), or call [Session](/en/web/auth/auth-session-strategy)’s `login`. Business APIs then keep using `authenticate`. How to choose is on [Authentication](/en/web/auth/).

The project must already `pnpm start`, and you need Client ID / Secret from that vendor’s developer console. Common vendors do not need hand-written endpoints; prefer the preset packages below. From here you install, write redirect and callback; you can open `/oauth/google` (or the vendor you chose) in the browser, agree, return to the callback, and see the profile JSON on the page. Then turn that profile into your own login state.

## Install the client and cache

In the **project root**. The OAuth client parks `state` (and the PKCE verifier) in cache, so you also need `@aomex/cache`:

```bash
pnpm add @aomex/oauth2-client @aomex/cache
```

If the other side is Google full-page redirect login, also install the preset (swap the package name for other vendors):

```bash
pnpm add @aomex-contrib/oauth2-google
```

`@aomex/web` and `@aomex/common` are usually already in a scaffolded project; they are peers of this package.

## Put state in shared cache

`state` must live in a [`Caching`](/en/core/cache) every request can read. Locally you can start with memory:

```typescript
// src/services/cache.service.ts
import { Caching } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';

export const cache = new Caching(new CacheMemoryAdapter());
```

If the file already exists (Session and rate limit also use it), reuse that `cache`; do not `new` again. Production with several instances must switch to Redis, or “go authorize” lands on machine A and “callback” on machine B, and `state` is missing.

## Run through the Google preset

First create an OAuth client in [Google Cloud Console](https://console.cloud.google.com/) (type: Web application), and set the callback URL to the exact string in code, for example `http://localhost:3000/oauth/google/callback`. Step-by-step screenshots and field notes are in the preset README: [oauth2-google](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-google). Google’s notes on ID Token are at [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect).

Put Client ID / Secret in `.env` at the project root:

```bash
GOOGLE_CLIENT_ID=your-client-id
GOOGLE_CLIENT_SECRET=your-client-secret
```

Convention: **one vendor, one Service**. The Service holds the client as `protected` and only exposes `oauthRedirect` / `oauthCallback`. Routes only call `services.google`; do not `new GoogleOAuth2Client` all over the action. That matches the [service layer](/en/core/service) and the scaffold.

Create `src/services/google.service.ts`:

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

`redirectUri` can be a fixed string, or built from the current request origin. Either way, it must match the callback registered in the Google console **character for character** (including `http`/`https`, port, path, and whether there is a trailing slash). A mismatch makes the consent page report `redirect_uri_mismatch`.

Register it in `src/services/index.ts`. Lazy factories match the scaffold: `() => import(...)`:

```typescript
export const services = await combineServices({
  google: () => import('@/services/google.service'),
});
```

If the file already has other services, only add the `google` line.

Create `src/routers/oauth.router.ts`. Both routes are public; do not mount `authenticate`:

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
    // omit onProfile: verified id_token claims (sub / email, and similar)
    ctx.send(claims);
  },
});
```

`redirect` 302s to Google. After the user agrees, the browser returns to `/oauth/google/callback?code=...&state=...`. `callback` checks and consumes `state`, exchanges the token, and verifies `id_token`. The Google preset, when you do not write `onProfile`, returns the verified claims.

Confirm `src/web.ts` already mounts `routers('./src/routers')`.

## Finish consent in the browser

```bash
pnpm start
```

Open [http://localhost:3000/oauth/google](http://localhost:3000/oauth/google) in the browser. You should be sent to Google’s account picker / consent page. After you agree, you return to the local callback; the page shows something like:

```json
{
  "iss": "https://accounts.google.com",
  "sub": "a stable user id",
  "email": "ada@example.com",
  "email_verified": true,
  "name": "Ada"
}
```

Common failures:

| What you see | Common cause |
| --- | --- |
| Google page `redirect_uri_mismatch` | Callback registered in the console does not match `redirectUri` in code |
| Callback errors, state invalid | Past the default 10 minutes, you refreshed the callback page, or two machines do not share Redis |
| `clientId` / `clientSecret` errors after start | `.env` missing, or the process did not read it |
| User cancelled | Callback carries `error=access_denied`; `callback` throws; the route decides the message |

Refreshing the same callback URL a second time usually fails: `state` can be used once. Start again from `/oauth/google`.

If the frontend gets a `credential` from GIS / One Tap, do not use `oauth2-google`; use [`google-identity-login`](https://github.com/aomex/aomex-contrib/tree/main/packages/google-identity-login).

## After callback, write this site’s login state

The demo above `ctx.send(claims)` so you can see the flow first. For production, look up or create an account in your user table with `sub`, then issue this site’s credentials. For example, if you already configured `auth` from [Session strategy](/en/web/auth/auth-session-strategy):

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

If this site uses JWT:

```typescript
const token = auth.strategy('jwt').signature(
  { sub: String(user.id), roles: user.roles },
  { expiresIn: '7d' },
);
ctx.send({ token });
```

On success the body looks like `{ "token": "a long JWT" }`. Do not treat `claims` as login state: later frontend requests still need the credentials this site issued, or business APIs 401.

OAuth callback routes still should not mount this site’s `authenticate`. `findOrCreateByGoogleSub` is your own lookup; in production, connect it to the real user table.

## Other vendor presets

Packages live in [aomex/aomex-contrib](https://github.com/aomex/aomex-contrib). Install looks like `pnpm add @aomex-contrib/oauth2-github @aomex/oauth2-client`. How to create the app in the console, and whether the callback is GET or POST, follow each package README.

| Package | Notes |
| --- | --- |
| [`oauth2-google`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-google) | Google OIDC (full-page redirect) |
| [`oauth2-microsoft`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-microsoft) | Microsoft / Entra ID OIDC |
| [`oauth2-apple`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-apple) | Sign in with Apple (callback is POST `form_post`, and `client_secret` must be a JWT signed on a schedule) |
| [`oauth2-github`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-github) | GitHub OAuth App |
| [`oauth2-discord`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-discord) | Discord |
| [`oauth2-gitlab`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-gitlab) | GitLab.com |
| [`oauth2-linkedin`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-linkedin) | LinkedIn |
| [`oauth2-facebook`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-facebook) | Facebook Login |
| [`oauth2-twitter`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-twitter) | Twitter (X) |
| [`oauth2-spotify`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-spotify) | Spotify (token exchange often uses `tokenAuth: 'basic'`) |
| [`oauth2-wechat`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-wechat) | WeChat Open Platform site QR / official-account web auth, and similar |
| [`oauth2-wecom`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-wecom) | WeCom custom-app web auth |

GitHub’s `callback` returns `{ base, userinfo }` by default, not Google-style `id_token` claims. Route shape is the same: add a `GithubService` and swap in `GitHubOAuth2Client`.

Anything that is not a full-page redirect should not go through the table above:

| Package | Notes |
| --- | --- |
| [`google-identity-login`](https://github.com/aomex/aomex-contrib/tree/main/packages/google-identity-login) | Google GIS: verify `credential` / exchange code / fetch userinfo |
| [`wechat-mini-program-login`](https://github.com/aomex/aomex-contrib/tree/main/packages/wechat-mini-program-login) | WeChat mini program `code2Session` + phone number (not OAuth authorization code) |

When you wrap another vendor yourself, you can reuse [`oauth2-preset`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-preset); business apps usually do not depend on it directly.

## Not in the list: write OAuth2Client by hand

A self-hosted identity provider, or a vendor not in the table, still goes in a Service, with `new OAuth2Client(...)` inside.

### Plain OAuth2: fill in endpoints yourself

Without OIDC discovery, you must fill `authorizationEndpoint` and `tokenEndpoint`, and provide `onProfile` (use the exchanged token to fetch the user profile).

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

`callback` returns whatever `onProfile` returns. Routes still only call `oauthRedirect` / `oauthCallback`.

### The provider supports OIDC

With only `oidc.issuer`, the client requests `{issuer}/.well-known/openid-configuration` to fill authorization endpoint, token endpoint, and JWKS. If `scopes` does not include `openid`, it is added. Omit `onProfile`, and `callback` returns the verified claims.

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

Write `onProfile` when you need to persist from claims; the argument also has `oidc.claims`:

```typescript
onProfile: async ({ token, oidc }) => {
  return upsertUserFromClaims(oidc.claims, token);
},
```

If `id_token` carries `at_hash`, it is checked against this `access_token`; when `aud` has several values, `azp` must also equal your `client_id`. When discovery does not match the real environment, override with `oidc.jwksUri` and `oidc.expectedIssuer`.

## Refresh tokens and revoke

If the provider issued a `refresh_token`, store it in your business layer. When the access token is about to expire, call `refresh` in the Service. Optional `scope` can only shrink, not grow (spec: RFC 6749 section 6). On logout or revoke, call `revoke` (spec: [RFC 7009](https://datatracker.ietf.org/doc/html/rfc7009)). With OIDC and no handwritten revoke URL, it tries discovery’s `revocation_endpoint`; plain OAuth2 usually needs you to fill `revocationEndpoint`.

Inside a Service method (`this.oauth` is the client above):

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

Calling `revoke` with no revoke endpoint configured throws. Confirm first whether the provider offers that URL.

## Other options you often change at construction

All of these are set on `new OAuth2Client({ ... })` or a preset subclass.

### Token exchange and PKCE

By default `client_id` / `client_secret` go in the token request body (`tokenAuth: 'body'`). When Spotify and similar require `Authorization: Basic ...`, set `'basic'`. PKCE is on by default; set `pkce: false` only when the provider clearly does not support it (keep it on when you can). `stateTtl` is how long `state` lives in the cache; default `'10 minutes'`; if users often sit on the consent page for a long time, you can set `'15 minutes'`. `authorizationParams` is appended to the authorization URL query, but cannot override required fields such as `client_id`, `redirect_uri`, `response_type`, `state`.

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

When a Spotify preset exists, prefer `@aomex-contrib/oauth2-spotify`; you do not need to write endpoints by hand.

### Dynamic clientSecret

`clientSecret` can be a string, or a function called at each token exchange. Sign in with Apple needs a JWT signed on a schedule as the secret; use this form. When a preset exists, prefer `@aomex-contrib/oauth2-apple`.

```typescript
clientSecret: async () => {
  return signAppleClientSecret();
},
```

### Revoke URL for plain OAuth2

Without discovery, put the revoke URL in the constructor:

```typescript
revocationEndpoint: 'https://idp.example.com/oauth/revoke',
```

### Override OIDC discovery

```typescript
oidc: {
  issuer: 'https://accounts.example.com',
  jwksUri: 'https://accounts.example.com/.well-known/jwks.json',
  expectedIssuer: 'https://accounts.example.com/',
},
```

### Authorization URL only, no immediate 302

`redirect(ctx)` jumps at once. If the frontend wants the URL and then navigates itself, forward `getAuthorizationUrl` in the Service (returns a string, does not write the response); routes still only touch the Service:

```typescript
// add inside GoogleService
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

On success the JSON looks like `{ "url": "https://accounts.google.com/o/oauth2/v2/auth?..." }`. If `clientId` is missing, start or the first URL fetch errors; it does not return an empty string.

::: warning
`callback` only accepts the authorization-code flow (`code` + `state`). If the callback has implicit / hybrid `id_token` or `token`, it clears `state` and throws. `state` is consumed before token exchange: two callbacks arriving together, only one succeeds; after a failed exchange you must start consent again; you cannot retry the old callback. Apple and similar may use a **POST** callback; write `router.post`, following the preset README.
:::

`state` is valid for about 10 minutes by default. Concurrency and expiry details are on [Cache](/en/core/cache).
