---
outline: deep
---

# OAuth2-клиент

Сценарий «редирект на IdP → code → обмен на token»: пакет `@aomex/oauth2-client` — **authorization code** (по умолчанию **PKCE S256**); с `oidc` — проверка `id_token` (nonce + JWKS). Сессию после логина делаете сами (Bearer / Session / JWT и т.д.).

Готовые провайдеры — пресеты в [aomex-contrib](https://github.com/aomex/aomex-contrib) (`@aomex-contrib/oauth2-*`); свой IdP — `new OAuth2Client`.

```bash
pnpm add @aomex/oauth2-client
# peer: @aomex/web @aomex/cache @aomex/common
# с пресетом, например: pnpm add @aomex-contrib/oauth2-google
```

## Пресеты провайдеров (рекомендуется)

Пресет задаёт authorize / token (или OIDC `issuer`) и scope. Детали бэкенда — README пакета (таблица ниже).

Один Service на провайдера: `protected` клиент, наружу `oauthRedirect` / `oauthCallback`; в action только `services.xxx`, как в [слое сервисов](/ru/core/service).

Пример Google (OIDC, full-page redirect):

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

Регистрация в `combineServices` (фабрика `() => import(...)`):

```typescript
export const services = await combineServices({
  google: () => import('@/services/google.service'),
  // github: () => import('@/services/github.service'),
});
```

Маршруты:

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
    // без onProfile: проверенные claims id_token (sub / email …)
    // здесь — своя сессия: Bearer / Session …
    ctx.send(claims);
  },
});
```

GitHub — отдельный `GithubService` и `GitHubOAuth2Client`; `callback` часто `{ base, userinfo }`. `redirectUri: (ctx) => …` удобен для нескольких origin.

`store` хранит `state` (и PKCE verifier), тип [`Caching`](/ru/core/cache). Локально memory; прод — Redis и один `Caching`, иначе callback на другой инстанс без state. TTL state по умолчанию `'10 minutes'` (`stateTtl`, `DurationInput`); параллельные callback — победит один, при ошибке обмена state не восстанавливается.

GIS / One Tap с `credential` — не `oauth2-google`, а `google-identity-login` (тоже можно в Service).

### Таблица пресетов

Пакеты в [aomex/aomex-contrib](https://github.com/aomex/aomex-contrib); установка `pnpm add @aomex-contrib/oauth2-google @aomex/oauth2-client`. README по ссылке.

| Пакет | Описание |
| --- | --- |
| [`oauth2-google`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-google) | Google OIDC (full redirect) |
| [`oauth2-microsoft`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-microsoft) | Microsoft / Entra ID OIDC |
| [`oauth2-apple`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-apple) | Sign in with Apple (`form_post` + JWT `client_secret`) |
| [`oauth2-github`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-github) | GitHub OAuth App |
| [`oauth2-discord`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-discord) | Discord |
| [`oauth2-gitlab`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-gitlab) | GitLab.com |
| [`oauth2-linkedin`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-linkedin) | LinkedIn |
| [`oauth2-facebook`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-facebook) | Facebook Login |
| [`oauth2-twitter`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-twitter) | Twitter (X) |
| [`oauth2-spotify`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-spotify) | Spotify (часто `tokenAuth: 'basic'`) |
| [`oauth2-wechat`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-wechat) | WeChat Open Platform |
| [`oauth2-wecom`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-wecom) | WeCom |

Не full-page redirect — отдельные `*-login`:

| Пакет | Описание |
| --- | --- |
| [`google-identity-login`](https://github.com/aomex/aomex-contrib/tree/main/packages/google-identity-login) | Google GIS: `credential` / code / userinfo |
| [`wechat-mini-program-login`](https://github.com/aomex/aomex-contrib/tree/main/packages/wechat-mini-program-login) | WeChat mini program `code2Session` (не OAuth) |

Свой тонкий пресет — `mergeOAuth2Preset` / `mergeOidcPreset` из [`oauth2-preset`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-preset); в приложении обычно не нужен.

## Ручной OAuth2Client

Нет в списке или свой IdP — в Service `new OAuth2Client`, маршруты через `services.idp.oauthRedirect` и т.п.

### Чистый OAuth2: свои URL

Без OIDC discovery — `authorizationEndpoint` / `tokenEndpoint` и `onProfile`.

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

### OIDC: discovery и id_token

`oidc.issuer` → `/.well-known/openid-configuration`, endpoints и jwks. Без `openid` в scope добавится. Без `onProfile` `callback` вернёт **проверенные** claims.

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

Персистентность пользователя — `onProfile` с `oidc.claims`:

```typescript
onProfile: async ({ token, oidc, ctx }) => {
  return upsertUserFromClaims(oidc.claims, token);
},
```

При `at_hash` в `id_token` сверка с `access_token`; несколько `aud` — `azp` должен совпасть с `client_id`. Переопределение: `oidc.jwksUri` / `expectedIssuer`.

## Refresh и revoke

Сохраните `refresh_token`; до истечения — `this.oauth.refresh` в Service. Опциональный `scope` (только сузить). Выход — `revoke` при `revocationEndpoint` (OIDC пробует discovery; иначе URL вручную).

```typescript
// сужение scope при refresh
const tokens = await this.oauth.refresh(storedRefreshToken, {
  scope: ['profile'],
});
await this.oauth.revoke(tokens.access_token, {
  tokenTypeHint: 'access_token',
});
```

## Частые опции конструктора

Всё в `new OAuth2Client({ … })` или наследнике пресета. `redirectUri` — строка или `(ctx) => string`.

### Spotify: Basic и query

`tokenAuth: 'basic'`. `pkce` по умолчанию `true`; без PKCE у провайдера — `pkce: false`. `stateTtl` — жизнь state в store. `authorizationParams` в query authorize (не перетирайте обязательные поля).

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

### Динамический `clientSecret`

Фабрика `() => string | Promise<string>` — Sign in with Apple и JWT как secret:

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

### Revoke без OIDC

`revocationEndpoint` (RFC 7009):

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

### Переопределение OIDC discovery

Только `oidc.issuer` тянет well-known; иначе `jwksUri`, `expectedIssuer`:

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
`callback` только authorization code (`code` + `state`). Implicit/hybrid в query — state сброс и ошибка. Отмена пользователем — `error` (например `access_denied`). Apple и др. — **POST form_post**, см. README пресета.
:::

## Связка с Auth

Пакет и пресеты **не** стратегии `@aomex/auth`: после Profile / claims — своя выдача credentials. Типично: `upsert` в `oauthCallback` → `auth.strategy('bearer').signature(...)` или [Session](/ru/web/auth/auth-session-strategy) → дальше `authenticate`.

## См. также

- [aomex-contrib](https://github.com/aomex/aomex-contrib)
- [Слой сервисов](/ru/core/service)
- [Кэш](/ru/core/cache)
- [Auth](/ru/web/auth/)
- [Session](/ru/web/auth/auth-session-strategy)
- [JWT](/ru/web/auth/auth-jwt-strategy)