---
outline: deep
---

# Стратегия Session

Сессия в **HttpOnly Cookie**: в cookie только непрозрачный `sessionId`, данные пользователя в общем [`Caching`](/ru/core/cache) (memory / Redis). Для cross-origin SPA нужны [CORS](/ru/web/middleware/cors) с cookie и [CSRF](/ru/web/security/csrf) — иначе сессия не доедет или POST с чужого сайта пройдёт с вашими cookie.

Подходит для same-site / доверенного фронта и отзыва на сервере; мобильные клиенты и machine-to-machine — [Bearer](/ru/web/auth/auth-bearer-strategy) или [JWT](/ru/web/auth/auth-jwt-strategy).

## Установка

Session в `@aomex/auth`; хранилище — `@aomex/cache` (+ Redis в проде). Cross-origin — CORS / CSRF.

```bash
pnpm add @aomex/auth @aomex/cache
# Cross-origin cookie: pnpm add @aomex/cors @aomex/csrf
# Общая сессия на несколько инстансов: pnpm add @aomex/cache-redis-adapter
```

```typescript
import { AuthSessionStrategy } from '@aomex/auth/session';
```

## Сначала CORS и CSRF

Cross-origin с cookie в браузере:

1. `credentials: 'include'` (или `withCredentials`)
2. `Access-Control-Allow-Credentials: true` и **конкретный** `Access-Control-Allow-Origin` (не `*`)
3. CSRF-заголовок на записывающие запросы

При `credentials: true` **обязателен явный `origin`** — без отражения по умолчанию, иначе ошибка при старте. CSRF: читаемый `csrfToken` + заголовок `x-csrf-token`.

```typescript
import { cors } from '@aomex/cors';
import { csrf } from '@aomex/csrf';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    // [!code focus:8]
    cors({
      origin: 'https://app.example.com',
      credentials: true,
      allowHeaders: ['Content-Type', 'x-csrf-token'],
    }),
    csrf(),
    routers('./src/routers'),
  ],
});
```

::: tip
Локально: `http://localhost:5173` (или ваш фронт), не `*`. Same-origin можно без cors(), CSRF всё равно желателен.
:::

Порядок: cors → csrf → routers; оба **до** routers, чтобы ошибки несли CORS и свежий CSRF cookie.

Типичный запрос с фронта:

```typescript
const csrfToken = document.cookie
  .split('; ')
  .find((row) => row.startsWith('csrfToken='))
  ?.split('=')[1];

await fetch('https://api.example.com/api/posts', {
  method: 'POST',
  credentials: 'include', // [!code highlight]
  headers: {
    'Content-Type': 'application/json',
    'x-csrf-token': csrfToken!, // [!code highlight]
  },
  body: JSON.stringify({ title: 'hi' }),
});
```

GET по умолчанию без проверки CSRF; при первом визите выдаётся `csrfToken` (`HttpOnly=false`). Подробнее: [CSRF](/ru/web/security/csrf).

## store, cookie и onLoaded

`cookie.maxAge` (секунды) обязателен и задаёт TTL кэша. `onLoaded` превращает Stored в бизнес-идентичность; удалённый пользователь — `false` → **401**.

```typescript
import { Auth } from '@aomex/auth';
import { AuthSessionStrategy } from '@aomex/auth/session';
import { Caching } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';
import { body, Router } from '@aomex/web';
import { rule } from '@aomex/common';

const cache = new Caching(new CacheMemoryAdapter());

const auth = new Auth({
  strategies: {
    session: new AuthSessionStrategy({
      store: cache, // [!code highlight]
      cookie: {
        maxAge: 7 * 24 * 3600,
        // Прод cross-site SPA: sameSite: 'none', secure: true
      },
      onLoaded: async (data: { userId: number }) => {
        const user = await findActiveUser(data.userId);
        return user ?? false;
      },
      onAuthorize(minRole: number) {
        return this.getIdentity().role >= minRole;
      },
    }),
  },
});
```

В проде / несколько инстансов — тот же `Caching` с Redis: [Кэш](/ru/core/cache).

Имя cookie по умолчанию **`sessionId`**; `httpOnly: true`, `sameSite: 'strict'`. Cross-site SPA: `'none'` + `secure`, выровнять `name` / `path` / `domain`:

```typescript
new AuthSessionStrategy({
  store: cache,
  cookie: {
    // [!code focus:7]
    maxAge: 7 * 24 * 3600,
    name: 'sid',
    path: '/',
    domain: '.example.com',
    sameSite: 'none',
    secure: true,
  },
  onLoaded: async (data: { userId: number }) => {
    const user = await findActiveUser(data.userId);
    return user ?? false;
  },
});
```

**`sliding`**: при каждой успешной аутентификации продлить TTL и cookie. **`generateCacheKey`** — свой префикс (дефолт `auth:session:${sessionId}`):

```typescript
new AuthSessionStrategy({
  store: cache,
  cookie: { maxAge: 7 * 24 * 3600 },
  sliding: true, // [!code highlight]
  generateCacheKey: (sessionId) => {
    return `shop:session:${sessionId}`;
  },
  onLoaded: async (data: { userId: number }) => {
    const user = await findActiveUser(data.userId);
    return user ?? false;
  },
});
```

`onAuthorize` для ролей — в полном примере выше.

## Логин, доступ, выход

На login **без** `authenticate`. `strategy.login(ctx, stored)` — кэш + cookie (новый `sessionId`; старая сессия удаляется). Приватные маршруты — `authenticate('session')`, читайте `ctx.auth.session`.

```typescript
const session = auth.strategy('session');

export const publicRouter = new Router({ prefix: '/api' });

// [!code focus:12]
publicRouter.post('/login', {
  mount: [body({ email: rule.email(), password: rule.string() })],
  action: async (ctx) => {
    const user = await verifyPassword(ctx.body);
    if (!user) {
      return ctx.throw(401, 'invalid credentials');
    }

    await session.login(ctx, { userId: user.id }); // [!code highlight]
    ctx.send({ ok: true });
  },
});

publicRouter.post('/logout', {
  action: async (ctx) => {
    await session.logout(ctx);
    ctx.send(204, null);
  },
});

export const privateRouter = new Router({
  prefix: '/api',
  mount: [auth.authenticate('session')],
});

privateRouter.get('/me', {
  action: async (ctx) => {
    ctx.send(ctx.auth.session.data); // [!code highlight]
  },
});
```

После успеха:

```typescript
ctx.auth.session; // { sessionId: string; data: Loaded }
```

`data` — возврат `onLoaded`. `logout` — очистка кэша и cookie; `touch` — только продление. После повышения прав — `regenerateSessionId(ctx)` (опционально новый Stored).

::: warning
Фронт обязан `credentials: 'include'`, иначе `sessionId` не уйдёт — «логин OK, сразу 401».
:::

## Session vs Bearer / JWT

|            | Session                         | Bearer / JWT                         |
| ---------- | ------------------------------- | ------------------------------------ |
| Где credential | HttpOnly Cookie             | Заголовок / localStorage             |
| Cross-origin | CORS credentials + часто CSRF | Обычно только `Authorization`        |
| Отзыв      | Удалить из кэша                 | Bearer — удалить сессию; JWT — TTL / blacklist |
| Клиенты    | Браузер SPA / админка           | App, open API, service-to-service    |

Same-site админка — Session; open API — Bearer или JWT. Обзор: [Auth](/ru/web/auth/).

## См. также

- [CORS](/ru/web/middleware/cors)
- [CSRF](/ru/web/security/csrf)
- [Auth](/ru/web/auth/)
- [Кэш](/ru/core/cache)
- [Bearer](/ru/web/auth/auth-bearer-strategy)