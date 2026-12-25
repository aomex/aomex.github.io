---
outline: deep
---

# OAuth2-клиент

Когда пользователь жмёт «Войти через Google / GitHub», ваш сайт не собирает пароль другой стороны. Поток такой: **отправить браузер на страницу согласия провайдера → после согласия пользователь возвращается на ваш колбэк с одноразовым `code` → ваш сервер меняет `code` на token у провайдера → потом просит у провайдера профиль**. Этот поток authorization code — [RFC 6749](https://datatracker.ietf.org/doc/html/rfc6749). Чтобы тот, кто перехватил `code`, не смог его обменять, современные клиенты ещё шлют **PKCE**; см. [RFC 7636](https://datatracker.ietf.org/doc/html/rfc7636). Если провайдер поддерживает **OpenID Connect** (OIDC), в ответе token ещё есть `id_token`, который доказывает «кто этот человек»; см. [OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html).

`@aomex/oauth2-client` делает редирект, проверку `state`, PKCE (по умолчанию S256) и обмен token; при настроенном `oidc` ещё проверяет `id_token` по JWKS. Это **не** стратегия `@aomex/auth`: после успешного колбэка вход по-прежнему пишете вы — выдаёте [Bearer](/ru/web/auth/auth-bearer-strategy) / [JWT](/ru/web/auth/auth-jwt-strategy) или вызываете `login` у [Session](/ru/web/auth/auth-session-strategy). Дальше бизнес-API продолжают ходить через `authenticate`. Выбор — на странице [Аутентификация](/ru/web/auth/).

Проект уже должен уметь `pnpm start`, и у вас должны быть Client ID / Secret из консоли разработчика этого вендора. Частым вендорам не нужно писать эндпоинты вручную; лучше пресеты ниже. Дальше вы ставите пакеты, пишете редирект и колбэк; в браузере можно открыть `/oauth/google` (или выбранного вендора), согласиться, вернуться на колбэк и увидеть JSON профиля на странице. Потом превратите этот профиль в свой вход.

## Поставьте клиент и кэш

В **корне проекта**. OAuth-клиент паркует `state` (и PKCE verifier) в кэше, поэтому ещё нужен `@aomex/cache`:

```bash
pnpm add @aomex/oauth2-client @aomex/cache
```

Если другая сторона — полностраничный вход Google, поставьте ещё пресет (для других вендоров поменяйте имя пакета):

```bash
pnpm add @aomex-contrib/oauth2-google
```

`@aomex/web` и `@aomex/common` в проекте из скаффолда обычно уже есть; это peer этого пакета.

## Положите state в общий кэш

`state` должен жить в [`Caching`](/ru/core/cache), который может прочитать каждый запрос. Локально можно начать с memory:

```typescript
// src/services/cache.service.ts
import { Caching } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';

export const cache = new Caching(new CacheMemoryAdapter());
```

Если файл уже есть (им пользуются Session и лимит частоты), переиспользуйте тот `cache`; не делайте `new` снова. Прод с несколькими экземплярами обязан перейти на Redis, иначе «уйти на авторизацию» попадёт на машину A, «колбэк» — на машину B, и `state` не найдётся.

## Пройдите пресет Google

Сначала создайте OAuth-клиент в [Google Cloud Console](https://console.cloud.google.com/) (тип: Web application) и задайте URL колбэка точно той же строкой, что в коде, например `http://localhost:3000/oauth/google/callback`. Пошаговые скриншоты и заметки по полям — в README пресета: [oauth2-google](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-google). Заметки Google про ID Token — в [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect).

Положите Client ID / Secret в `.env` в корне проекта:

```bash
GOOGLE_CLIENT_ID=ваш-client-id
GOOGLE_CLIENT_SECRET=ваш-client-secret
```

Договорённость: **один вендор — один Service**. Service держит клиент как `protected` и наружу отдаёт только `oauthRedirect` / `oauthCallback`. Маршруты зовут только `services.google`; не делайте `new GoogleOAuth2Client` по всему action. Это совпадает со [слоем сервисов](/ru/core/service) и скаффолдом.

Создайте `src/services/google.service.ts`:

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

`redirectUri` может быть фиксированной строкой или собираться из origin текущего запроса. В любом случае он должен совпасть с колбэком, зарегистрированным в консоли Google, **символ в символ** (включая `http`/`https`, порт, путь и есть ли `/` в конце). Несовпадение — страница согласия пишет `redirect_uri_mismatch`.

Зарегистрируйте его в `src/services/index.ts`. Ленивые фабрики как в скаффолде: `() => import(...)`:

```typescript
export const services = await combineServices({
  google: () => import('@/services/google.service'),
});
```

Если в файле уже есть другие сервисы, только допишите строку `google`.

Создайте `src/routers/oauth.router.ts`. Оба маршрута публичные; `authenticate` не вешайте:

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
    // без onProfile: проверенные claims id_token (sub / email и похожее)
    ctx.send(claims);
  },
});
```

`redirect` делает 302 на Google. После согласия браузер возвращается на `/oauth/google/callback?code=...&state=...`. `callback` проверяет и потребляет `state`, меняет token и проверяет `id_token`. Пресет Google, когда вы не пишете `onProfile`, возвращает проверенные claims.

Убедитесь, что `src/web.ts` уже монтирует `routers('./src/routers')`.

## Доведите согласие в браузере

```bash
pnpm start
```

Откройте в браузере [http://localhost:3000/oauth/google](http://localhost:3000/oauth/google). Вас должны отправить на выбор аккаунта / страницу согласия Google. После согласия вы возвращаетесь на локальный колбэк; страница показывает примерно такое:

```json
{
  "iss": "https://accounts.google.com",
  "sub": "стабильный id пользователя",
  "email": "ada@example.com",
  "email_verified": true,
  "name": "Ada"
}
```

Частые неудачи:

| Что видно | Частая причина |
| --- | --- |
| Страница Google `redirect_uri_mismatch` | Колбэк в консоли не совпадает с `redirectUri` в коде |
| Колбэк падает, state невалиден | Прошло больше умолчания в 10 минут, вы обновили страницу колбэка, или две машины не делят Redis |
| Ошибки `clientId` / `clientSecret` после старта | `.env` не задан или процесс его не прочитал |
| Пользователь нажал «Отмена» | Колбэк несёт `error=access_denied`; `callback` бросает ошибку; текст решает маршрут |

Второй раз обновить тот же URL колбэка обычно не удаётся: `state` можно использовать один раз. Начните снова с `/oauth/google`.

Если фронт получает `credential` от GIS / One Tap, не берите `oauth2-google`; берите [`google-identity-login`](https://github.com/aomex/aomex-contrib/tree/main/packages/google-identity-login).

## После колбэка запишите вход этого сайта

Demo выше делает `ctx.send(claims)`, чтобы сначала увидеть поток. Для прода по `sub` найдите или создайте аккаунт в своей таблице пользователей, потом выдайте учётные данные этого сайта. Например, если вы уже собрали `auth` по [стратегии Session](/ru/web/auth/auth-session-strategy):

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

Если сайт использует JWT:

```typescript
const token = auth.strategy('jwt').signature(
  { sub: String(user.id), roles: user.roles },
  { expiresIn: '7d' },
);
ctx.send({ token });
```

При успехе тело похоже на `{ "token": "длинный JWT" }`. Не считайте `claims` состоянием входа: следующие запросы фронта всё равно должны нести учётные данные, которые выдал этот сайт, иначе бизнес-API дадут 401.

Маршруты OAuth-колбэка по-прежнему не должны вешать `authenticate` этого сайта. `findOrCreateByGoogleSub` — ваш поиск; в проде подключите его к настоящей таблице пользователей.

## Пресеты других вендоров

Пакеты лежат в [aomex/aomex-contrib](https://github.com/aomex/aomex-contrib). Установка выглядит как `pnpm add @aomex-contrib/oauth2-github @aomex/oauth2-client`. Как создать приложение в консоли и колбэк GET или POST — по README каждого пакета.

| Пакет | Заметки |
| --- | --- |
| [`oauth2-google`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-google) | Google OIDC (полностраничный redirect) |
| [`oauth2-microsoft`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-microsoft) | Microsoft / Entra ID OIDC |
| [`oauth2-apple`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-apple) | Sign in with Apple (колбэк — POST `form_post`, а `client_secret` должен быть JWT, который подписывают по расписанию) |
| [`oauth2-github`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-github) | GitHub OAuth App |
| [`oauth2-discord`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-discord) | Discord |
| [`oauth2-gitlab`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-gitlab) | GitLab.com |
| [`oauth2-linkedin`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-linkedin) | LinkedIn |
| [`oauth2-facebook`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-facebook) | Facebook Login |
| [`oauth2-twitter`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-twitter) | Twitter (X) |
| [`oauth2-spotify`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-spotify) | Spotify (обмен token часто через `tokenAuth: 'basic'`) |
| [`oauth2-wechat`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-wechat) | QR сайта WeChat Open Platform / веб-авторизация официального аккаунта и похожее |
| [`oauth2-wecom`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-wecom) | Веб-авторизация своего приложения WeCom |

`callback` у GitHub по умолчанию возвращает `{ base, userinfo }`, а не claims `id_token` как у Google. Форма маршрутов та же: добавьте `GithubService` и подставьте `GitHubOAuth2Client`.

То, что не полностраничный redirect, в таблицу выше не кладите:

| Пакет | Заметки |
| --- | --- |
| [`google-identity-login`](https://github.com/aomex/aomex-contrib/tree/main/packages/google-identity-login) | Google GIS: проверить `credential` / обменять code / взять userinfo |
| [`wechat-mini-program-login`](https://github.com/aomex/aomex-contrib/tree/main/packages/wechat-mini-program-login) | WeChat mini program `code2Session` + номер телефона (это не OAuth authorization code) |

Когда сами оборачиваете ещё одного вендора, можно переиспользовать [`oauth2-preset`](https://github.com/aomex/aomex-contrib/tree/main/packages/oauth2-preset); бизнес-приложения обычно от него напрямую не зависят.

## Нет в списке: напишите OAuth2Client сами

Свой identity provider или вендор не из таблицы всё равно кладут в Service, внутри `new OAuth2Client(...)`.

### Чистый OAuth2: эндпоинты заполняете сами

Без OIDC discovery обязательны `authorizationEndpoint` и `tokenEndpoint`, и нужен `onProfile` (по полученному token тянуть профиль пользователя).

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

`callback` возвращает то, что вернул `onProfile`. Маршруты по-прежнему зовут только `oauthRedirect` / `oauthCallback`.

### Провайдер поддерживает OIDC

Если задан только `oidc.issuer`, клиент запрашивает `{issuer}/.well-known/openid-configuration` и добирает эндпоинт авторизации, эндпоинт token и JWKS. Если в `scopes` нет `openid`, его добавляют. Без `onProfile` `callback` возвращает проверенные claims.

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

`onProfile` пишите, когда нужно сохранять по claims; в аргументе ещё есть `oidc.claims`:

```typescript
onProfile: async ({ token, oidc }) => {
  return upsertUserFromClaims(oidc.claims, token);
},
```

Если в `id_token` есть `at_hash`, его сверяют с этим `access_token`; когда у `aud` несколько значений, `azp` ещё должен равняться вашему `client_id`. Когда discovery не совпадает с реальной средой, перекройте `oidc.jwksUri` и `oidc.expectedIssuer`.

## Refresh-токены и отзыв

Если провайдер выдал `refresh_token`, сохраните его на своей бизнес-стороне. Когда access token вот-вот истечёт, в Service вызовите `refresh`. Необязательный `scope` можно только сузить, не расширить (спецификация: RFC 6749, раздел 6). При выходе или отзыве вызовите `revoke` (спецификация: [RFC 7009](https://datatracker.ietf.org/doc/html/rfc7009)). При OIDC без рукописного URL отзыва пробуется `revocation_endpoint` из discovery; чистый OAuth2 обычно требует, чтобы вы сами заполнили `revocationEndpoint`.

В методе Service (`this.oauth` — клиент выше):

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

Вызов `revoke` без настроенного эндпоинта отзыва бросит ошибку. Сначала убедитесь, что провайдер этот URL даёт.

## Другие опции, которые часто меняют при создании

Всё это задаётся на `new OAuth2Client({ ... })` или подклассе пресета.

### Обмен token и PKCE

По умолчанию `client_id` / `client_secret` идут в теле запроса token (`tokenAuth: 'body'`). Когда Spotify и похожие требуют `Authorization: Basic ...`, поставьте `'basic'`. PKCE по умолчанию включён; `pkce: false` ставьте только когда провайдер явно его не поддерживает (включайте, когда можно). `stateTtl` — сколько `state` живёт в кэше; по умолчанию `'10 minutes'`; если пользователи часто долго сидят на странице согласия, можно поставить `'15 minutes'`. `authorizationParams` дописывается в query URL авторизации, но не может перекрыть обязательные поля вроде `client_id`, `redirect_uri`, `response_type`, `state`.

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

Когда есть пресет Spotify, лучше `@aomex-contrib/oauth2-spotify`; эндпоинты вручную писать не нужно.

### Динамический clientSecret

`clientSecret` может быть строкой или функцией, которую вызывают на каждом обмене token. Sign in with Apple нужен JWT, который подписывают по расписанию, как секрет; используйте эту форму. Когда есть пресет, лучше `@aomex-contrib/oauth2-apple`.

```typescript
clientSecret: async () => {
  return signAppleClientSecret();
},
```

### URL отзыва для чистого OAuth2

Без discovery положите URL отзыва в конструктор:

```typescript
revocationEndpoint: 'https://idp.example.com/oauth/revoke',
```

### Перекрыть OIDC discovery

```typescript
oidc: {
  issuer: 'https://accounts.example.com',
  jwksUri: 'https://accounts.example.com/.well-known/jwks.json',
  expectedIssuer: 'https://accounts.example.com/',
},
```

### Только URL авторизации, без немедленного 302

`redirect(ctx)` сразу переходит. Если фронт хочет URL и сам навигирует, в Service пробросьте `getAuthorizationUrl` (возвращает строку, ответ не пишет); маршруты по-прежнему трогают только Service:

```typescript
// добавить в GoogleService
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

При успехе JSON похож на `{ "url": "https://accounts.google.com/o/oauth2/v2/auth?..." }`. Если `clientId` не задан, старт или первый запрос URL падает; пустую строку не возвращает.

::: warning
`callback` принимает только поток authorization code (`code` + `state`). Если в колбэке появились implicit / hybrid `id_token` или `token`, он чистит `state` и бросает ошибку. `state` потребляется до обмена token: два колбэка пришли вместе — успешен только один; после неудачного обмена нужно снова пройти согласие; старый колбэк повторять нельзя. Apple и похожие могут использовать **POST**-колбэк; пишите `router.post`, ориентируясь на README пресета.
:::

`state` по умолчанию действует около 10 минут. Детали конкуренции и истечения — на странице [кэш](/ru/core/cache).
