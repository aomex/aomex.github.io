---
outline: deep
---

# Стратегия Session

**Session** (сессия) — обычный вход в браузере: после успешного входа сервер отдаёт браузеру Cookie; на следующих запросах браузер сам прикладывает этот Cookie, и сервер по нему узнаёт вас. Что такое Cookie и какие у него атрибуты — на [MDN Set-Cookie](https://developer.mozilla.org/ru/docs/Web/HTTP/Headers/Set-Cookie).

В aomex Cookie **хранит только непрозрачный `sessionId`**. Настоящие данные пользователя лежат в общем [`Caching`](/ru/core/cache) (локально memory, в проде Redis). Удалите кэш на сервере — сессия сразу умирает. Это не то же самое, что целиком положить JWT в Cookie.

Браузер сам шлёт Cookie, поэтому кросс-сайтовая страница тоже может одолжить ваш вход для изменяющих запросов; это CSRF. Если SPA и API — разные источники, ещё нужен [CORS](/ru/web/middleware/cors) с разрешёнными учётными данными. Пропустите кусок — будет «вход прошёл, следующий шаг 401» или чужая страница злоупотребит изменяющим API. Чистое мобильное приложение и открытая платформа чаще берут [Bearer](/ru/web/auth/auth-bearer-strategy) или [JWT](/ru/web/auth/auth-jwt-strategy). Выбор — на странице [Аутентификация](/ru/web/auth/).

Проект уже должен уметь `pnpm start`. Дальше вы ставите пакеты, пишете вход и вешаете проверку; локально можно: войти через curl и сохранить Cookie → вызвать `/api/me` и увидеть личность → выйти и вызвать снова, получить **401**. Потом при необходимости добавьте CORS и CSRF.

## Поставьте стратегию и кэш

Стратегия Session живёт в `@aomex/auth`; для хранения сессий ещё нужен пакет кэша. В **корне проекта**:

```bash
pnpm add @aomex/auth @aomex/cache
```

Для кросс-доменных Cookie ещё:

```bash
pnpm add @aomex/cors @aomex/csrf
```

Когда несколько машин должны делить сессии, поставьте адаптер Redis; см. [кэш](/ru/core/cache):

```bash
pnpm add @aomex/cache-redis-adapter
```

## Подготовьте один общий кэш

Если в проекте ещё нет `src/services/cache.service.ts`, создайте его. Локально хватает адаптера memory; перезапуск процесса сбрасывает сессии, так что это только чтобы попробовать на своей машине.

```typescript
// src/services/cache.service.ts
import { Caching } from '@aomex/cache';
import { CacheMemoryAdapter } from '@aomex/cache/memory';

export const cache = new Caching(new CacheMemoryAdapter());
```

В проде или при нескольких экземплярах перейдите на тот же `cache` с Redis и передайте его Session, иначе вход попадёт на машину A, а следующий шаг — на машину B, и это выглядит как «только что вошёл, потом 401». Композиционный корень делает `new` один раз, плагины делят экземпляр; не собирайте кэш на каждую стратегию.

## Превратите sessionId из Cookie в пользователя

Создайте `src/auth.ts`. `store` обязателен; передайте `cache` выше. `cookie.maxAge` обязателен, единица — **секунды**, и это же срок жизни этой сессии в кэше. В demo написано `7 * 24 * 3600`, то есть 7 дней.

`onLoaded` превращает «данные, которые вы сохранили при входе» в бизнес-личность. На параметре укажите тип хранимого. Когда пользователя уже нет, верните `false`; результат **401**.

```typescript
// src/auth.ts
import { Auth } from '@aomex/auth';
import { AuthSessionStrategy } from '@aomex/auth/session';
import { cache } from '@/services/cache.service';

type Stored = { userId: number };
type Loaded = { userId: number; email: string; role: number };

const demoUsers = new Map<number, Loaded>([
  [1, { userId: 1, email: 'ada@example.com', role: 1 }],
]);

export const auth = new Auth({
  strategies: {
    session: new AuthSessionStrategy({ // [!code focus:13]
      store: cache,
      cookie: {
        maxAge: 7 * 24 * 3600,
      },
      onLoaded: async (data: Stored) => {
        const user = demoUsers.get(data.userId);
        return user ?? false;
      },
      onAuthorize(minRole: number) {
        return this.getIdentity().role >= minRole;
      },
    }),
  },
});
```

Имя Cookie по умолчанию — **`sessionId`**. `setCookie` по умолчанию ставит `httpOnly: true` (JS фронта прочитать не может, меньше риск украсть сессию через XSS) и `sameSite` Strict. Если хватает входа и роль не проверяете, `onAuthorize` можно не писать.

## Вход, «кто я», выход

Создайте `src/routers/account.router.ts`. На вход и выход не вешайте `authenticate`: при входе сессии ещё нет; при выходе, даже если сессия уже сломана, Cookie всё равно надо уметь снять.

После успешного входа вызовите `auth.strategy('session').login(ctx, stored)`: он пишет кэш и `Set-Cookie`. Форма, которую вы сохраняете, должна совпасть с параметром `onLoaded`; здесь это `{ userId }`.

```typescript
// src/routers/account.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';
import { auth } from '@/auth';

const demoUser = {
  id: 1,
  email: 'ada@example.com',
  password: 'secret',
};

export const publicRouter = new Router({ prefix: '/api' });

publicRouter.post('/login', { // [!code focus:30]
  mount: [body({ email: rule.email(), password: rule.string() })],
  action: async (ctx) => {
    const { email, password } = ctx.body;
    if (email !== demoUser.email || password !== demoUser.password) {
      return ctx.throw(401, 'Неверный email или пароль');
    }

    await auth.strategy('session').login(ctx, { userId: demoUser.id });
    ctx.send({ ok: true });
  },
});

publicRouter.post('/logout', {
  action: async (ctx) => {
    await auth.strategy('session').logout(ctx);
    ctx.send(204, null);
  },
});

export const privateRouter = new Router({
  prefix: '/api',
  mount: [auth.authenticate('session')],
});

privateRouter.get('/me', {
  action: async (ctx) => {
    ctx.send(ctx.auth.session.data);
  },
});
```

После успешной проверки `ctx.auth.session` — это `{ sessionId, data }`. `data` — то, что вернул `onLoaded`, поэтому `/me` выше ещё отдаёт email и роль. Не возвращайте `sessionId` фронту как token.

Если запрос входа уже нёс старый Cookie, после записи новой сессии старая удаляется, чтобы старый id не продолжал работать.

## Сохраните Cookie через curl, потом вызовите

Сначала убедитесь, что приложение **ещё не** повесило `csrf()` глобально. Если скаффолд уже повесил, POST входа даст 403; тогда смотрите ниже «Кросс-домен в браузере», отправьте CSRF-заголовок, или временно уберите csrf из `mount` в `src/web.ts` и повторите curl.

```bash
pnpm start
```

Войдите с cookie jar (`-c` пишет Cookie сервера в файл):

```bash
curl -s -c /tmp/aomex-session.txt -X POST http://localhost:3000/api/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"ada@example.com","password":"secret"}'
```

При успехе тело `{ "ok": true }`. Откройте `/tmp/aomex-session.txt`: должен быть Cookie с именем `sessionId`. Потом отправьте его через `-b`:

```bash
curl -s -b /tmp/aomex-session.txt http://localhost:3000/api/me
```

При успехе похоже на:

```json
{ "userId": 1, "email": "ada@example.com", "role": 1 }
```

Вызов `/me` без Cookie вернёт **401**:

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/me
```

После выхода повторный вызов тоже должен быть 401:

```bash
curl -s -b /tmp/aomex-session.txt -c /tmp/aomex-session.txt \
  -X POST http://localhost:3000/api/logout
curl -s -o /dev/null -w '%{http_code}\n' -b /tmp/aomex-session.txt \
  http://localhost:3000/api/me
```

Без [формата ошибок](/ru/web/errors) тело 401 часто `Unauthorized`. Неверный email или пароль на входе тоже 401; тело похоже на `Неверный email или пароль`.

## Кросс-домен в браузере: повесьте CORS и CSRF

Когда страница фронта и API — разные origin (например страница `http://localhost:5173`, API `http://localhost:3000`), должно выполняться всё сразу:

1. Запросы фронта используют `credentials: 'include'` (или XHR `withCredentials`)
2. CORS на сервере ставит `credentials: true`, а `origin` — **конкретный адрес фронта**, не `*`
3. Изменяющие запросы несут CSRF-заголовок, иначе чужой сайт может одолжить ваш Cookie и сделать POST

При `credentials: true` `origin` нужно задать явно (локально можно ещё `allowLocalhost: true`); на отражение `cors()` без аргументов больше нельзя опираться, иначе старт или запрос бросит ошибку. CSRF использует двойную отправку: читаемый Cookie `csrfToken` должен совпасть с заголовком `x-csrf-token`. Подробности — на странице [CSRF](/ru/web/security/csrf).

Откройте `src/web.ts` и повесьте CORS и CSRF **перед** `routers`:

```typescript
import { cors } from '@aomex/cors';
import { csrf } from '@aomex/csrf';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [ // [!code focus:9]
    cors({
      origin: 'http://localhost:5173',
      credentials: true,
      allowHeaders: ['Content-Type', 'x-csrf-token'],
    }),
    csrf(),
    routers('./src/routers'),
  ],
});
```

Для локальных разных портов замените `origin` на адрес фронта. Фронт и бэкенд на одном сайте (один origin) могут обойтись без CORS; CSRF всё равно лучше повесить. Если порядок перевёрнут (csrf после routers), ошибочные ответы могут не донести только что выданный Cookie, и у фронта так и не будет token.

Фронт сначала шлёт GET, читает `csrfToken`, потом кладёт его в изменяющие запросы:

```typescript
function readCsrfToken() {
  const row = document.cookie.split('; ').find((line) => {
    return line.startsWith('csrfToken=');
  });
  return row?.slice('csrfToken='.length);
}

await fetch('http://localhost:3000/api/login', {
  method: 'POST',
  credentials: 'include', // [!code highlight]
  headers: {
    'Content-Type': 'application/json',
    'x-csrf-token': readCsrfToken()!, // [!code highlight]
  },
  body: JSON.stringify({ email: 'ada@example.com', password: 'secret' }),
});
```

Безопасные методы вроде GET по умолчанию CSRF не проверяют. После того как повесили `csrf()`, POST через curl тоже сначала делает GET, чтобы получить Cookie, потом то же значение в `x-csrf-token`, иначе будет **403**.

Кросс-доменный фронт обязан использовать `credentials: 'include'`, иначе браузер не пришлёт `sessionId`, и это выглядит как «вход вернул 200, а сразу `/me` — 401».

## Имя Cookie, домен и SameSite

Кросс-сайтовый фронт (страница и API на разных сайтах) должен поставить `sameSite` в `'none'` и включить `secure: true` (только HTTPS). Ещё выровняйте `name` / `path` / `domain` с доменом, с которого фронт может слать Cookie. На локальном `http://localhost` не включайте `none` + `secure`, иначе браузер может выбросить Cookie.

```typescript
new AuthSessionStrategy({
  store: cache,
  cookie: { // [!code focus:8]
    maxAge: 7 * 24 * 3600,
    name: 'sid',
    path: '/',
    domain: '.example.com',
    sameSite: 'none',
    secure: true,
  },
  onLoaded: async (data: { userId: number }) => {
    const user = demoUsers.get(data.userId);
    return user ?? false;
  },
});
```

После смены имени Cookie схема session в OpenAPI тоже меняется. Выход снимает Cookie с заданными вами `path` / `domain`, поэтому вход и выход должны использовать одни и те же атрибуты.

## Скользящее продление, ключи кэша и ротация id

Когда пользователь всё время активен, но внезапно отваливается, включите **`sliding`**: каждая успешная проверка заново считает TTL кэша и срок Cookie. По умолчанию `false`, то есть сессия умирает через фиксированные `maxAge` секунд после входа.

Когда несколько бизнесов делят один Redis и вы боитесь коллизии ключей, смените префикс через **`generateCacheKey`**. Если не задать, ключ по умолчанию — `auth:session:` плюс `sessionId`.

```typescript
new AuthSessionStrategy({
  store: cache,
  cookie: { maxAge: 7 * 24 * 3600 },
  sliding: true, // [!code highlight]
  generateCacheKey: (sessionId) => {
    return `shop:session:${sessionId}`;
  },
  onLoaded: async (data: { userId: number }) => {
    const user = demoUsers.get(data.userId);
    return user ?? false;
  },
});
```

Чтобы продлить, не меняя сохранённое содержимое, вызовите `touch(ctx)` на существующей сессии; без валидной сессии вернётся `false`.

Если после входа права изменились (например только что прошла вторая проверка), выдайте новый `sessionId`, чтобы старый id не продолжал работать. Вызовите `regenerateSessionId(ctx)`; можно также передать новый Stored и обновить хранилище вместе со сменой id. Без валидной сессии вернётся `false`.

```typescript
privateRouter.post('/elevate', {
  action: async (ctx) => {
    const nextId = await auth.strategy('session').regenerateSessionId(ctx); // [!code highlight]
    if (!nextId) {
      return ctx.throw(401);
    }
    ctx.send({ ok: true });
  },
});
```

## Как Session делится с Bearer / JWT

|  | Session | Bearer / JWT |
| --- | --- | --- |
| Где лежат учётные данные | HttpOnly Cookie | Заголовок, или фронт хранит сам |
| Кросс-домен | Нужны CORS credentials; изменяющие запросы часто требуют CSRF | Обычно только `Authorization` |
| Отзыв | Удалить кэш | Bearer удаляет сессию; JWT — короткий срок или чёрный список |
| Типичный клиент | Админка в браузере | Приложение, открытая платформа, сервис–сервис |

Админка на том же сайте предпочитает Session; открытые API — Bearer или JWT.
