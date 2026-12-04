---
outline: deep
---

# Кросс-домен CORS

Чтобы фронтенд в браузере легально ходил в ваш API: в dev — разные порты и preflight; в проде — явный список origin, при Cookie — ещё credentials.

```bash
pnpm add @aomex/cors
```

## До routers

`cors()` на этапе middleware выставляет заголовки Access-Control-*; браузер может читать тело. Ставьте **перед** `routers`, иначе при 4xx/5xx заголовков может не быть — preflight прошёл, а ошибку фронт не увидит.

```typescript
import { cors } from '@aomex/cors';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    // [!code focus:4]
    cors(), // [!code highlight]
    routers('./src/routers'),
  ],
});
```

::: warning
CORS **после** routers: у 404 и validation 400 может не быть заголовков — в консоли «CORS», а не настоящая причина.
:::

Локально разные порты **без Cookie** — без аргументов `cors()` отражает Origin из запроса, обычно хватает. Для cross-origin Cookie ([Session](/ru/plugins/auth-session-strategy)) нужен явный `origin` — см. ниже.

`cors()` — обычный WebMiddleware, без новых полей на ctx. Успех: `Access-Control-Allow-Origin`; с Cookie ещё `Access-Control-Allow-Credentials: true` и **нельзя** `origin: '*'`.

## Cookie-логин: явный origin

При `credentials: true` (или функции, возвращающей `true`):

- **обязательно** `origin` (домен, массив или функция с конкретным origin)
- **нельзя** полагаться на отражение без аргументов — при ошибке конфигурации будет ошибка при старте или запросе
- **нельзя** `origin: '*'`

Для `Authorization`, `x-csrf-token` добавьте `allowHeaders`; чтобы JS читал `X-Request-Id` — `exposeHeaders`.

```typescript
cors({
  origin: 'https://app.example.com', // [!code highlight]
  credentials: true,
  allowHeaders: ['Content-Type', 'Authorization', 'x-csrf-token'],
  exposeHeaders: ['X-Request-Id'],
});
```

::: warning
`credentials` без `origin` или с `*` — приложение не стартует или падает на запросе; так блокируется опасное «любой Origin + Cookie».
:::

К Session обычно нужен [CSRF](/ru/plugins/csrf) и `credentials: 'include'` в `fetch`. Цепочка: [Session](/ru/plugins/auth-session-strategy).

## Несколько фронтендов

App и админка на разных доменах — `origin` как массив; заголовок пишется только при попадании в список.

```typescript
const allowlist = ['https://app.example.com', 'https://admin.example.com'];

cors({
  origin: allowlist, // [!code highlight]
  credentials: true,
  allowHeaders: ['Content-Type', 'x-csrf-token'],
});
```

Функция `origin` возвращает конкретный origin при совпадении; `undefined` — CORS не включается:

```typescript
cors({
  origin: (ctx) => {
    const origin = ctx.request.headers['origin'];
    if (typeof origin === 'string' && allowlist.includes(origin)) {
      return origin;
    }
    return undefined;
  },
  credentials: true,
});
```

## Кэш preflight и методы

**`maxAge`** — `Access-Control-Max-Age`, секунды, по умолчанию `3600`. После смены CORS локально старый OPTIONS — `maxAge: -1`:

```typescript
cors({
  origin: 'http://localhost:5173',
  credentials: true,
  maxAge: -1, // [!code highlight]
});
```

В проде длиннее кэш preflight:

```typescript
cors({
  origin: 'https://app.example.com',
  credentials: true,
  maxAge: 86_400, // [!code highlight]
});
```

Только чтение и отправка — **`allowMethods`** (по умолчанию GET/HEAD/QUERY/PUT/POST/DELETE/PATCH); массив или строка через запятую:

```typescript
cors({
  origin: allowlist,
  credentials: true,
  allowMethods: ['GET', 'POST', 'OPTIONS'], // [!code highlight]
  allowHeaders: ['Content-Type', 'x-csrf-token'],
});
```

## Изоляция и Private Network Access

Для страниц с cross-origin isolation (`SharedArrayBuffer` и т.п.) — **`secureContext`**. Для доступа публичного сайта к API в локальной сети (Chrome PNA) — **`privateNetworkAccess`**. Обычному API **не нужны**.

```typescript
cors({
  // [!code focus:5]
  origin: 'https://app.example.com',
  credentials: true,
  secureContext: true,
  privateNetworkAccess: true,
});
```

| Среда                | Рекомендация                                                                               |
| -------------------- | ------------------------------------------------------------------------------------------ |
| Локально без Cookie  | `cors()` без аргументов                                                                    |
| Локально Session     | `origin: 'http://localhost:5173'` + `credentials: true`; при отладке CORS `maxAge: -1`   |
| Прод                 | Явные домены или whitelist; с credentials без отражения по умолчанию                       |

Не забудьте origin док-сайта / Swagger / админки.

## Дальше

- Cookie-логин: [Session](/ru/plugins/auth-session-strategy)
- Защита записывающих запросов: [CSRF](/ru/plugins/csrf)
- Порядок mount: [Middleware](/ru/core/middleware)
- Заголовки безопасности: [Helmet](/ru/plugins/helmet)
- Наблюдение: [HTTP журнал доступа](/ru/plugins/access-log)