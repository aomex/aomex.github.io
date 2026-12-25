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
  // [!code focus:4]
  mount: [
    cors(), // [!code highlight]
    routers('./src/routers'),
  ],
});
```

::: warning
CORS **после** routers: у 404 и validation 422 может не быть заголовков — в консоли «CORS», а не настоящая причина.
:::

Локально разные порты **без Cookie** — без аргументов `cors()` отражает Origin из запроса, обычно хватает. Для cross-origin Cookie ([Session](/ru/web/auth/auth-session-strategy)) боевые домены пишите в `origin` (локально можно добавить `allowLocalhost`) — см. ниже.

`cors()` — обычный WebMiddleware, без новых полей на ctx. Успех: `Access-Control-Allow-Origin`; с Cookie ещё `Access-Control-Allow-Credentials: true` и **нельзя** `origin: '*'`. `Origin: null` CORS не получает (песочница может подделать).

## Cookie-логин: явный разрешённый источник

При `credentials: true` (или функции, возвращающей `true`):

- **обязательно** разрешённый источник: боевые домены в `origin` (домен, whitelist / wildcard или функция с конкретным origin); для локали добавьте `allowLocalhost: true`, не засоряя whitelist localhost. Без обоих — ошибка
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
`credentials` без `origin` и без `allowLocalhost`, или `origin: '*'` — приложение не стартует или падает на запросе; так блокируется опасное «любой Origin + Cookie».
:::

К Session обычно нужен [CSRF](/ru/web/security/csrf) и `credentials: 'include'` в `fetch`. Цепочка: [Session](/ru/web/auth/auth-session-strategy).

## Несколько фронтендов

App и админка на разных доменах — `origin` как массив; при совпадении пишется Origin из запроса. Строка и массив делят один matcher: без `*` — **точное** совпадение полного Origin (после нормализации URL сравнивается `url.origin`).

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

## Wildcard поддоменов

Общий родительский домен в разных средах — не нужно перечислять каждый поддомен. В строке или массиве `origin` можно `*`: он должен занимать **целый label** (границы с обеих сторон) и совпадает с непрерывными символами кроме `.` — например `*.example.com` пускает `https://app.example.com`, но **не** apex `https://example.com` и **не** многоуровневый `https://a.b.example.com` (для этого `*.*.example.com`).

- Паттерн **без** `://`: только hostname (схема / порт любые при совпадении хоста)
- Паттерн **с** `://`: полный Origin (схема и порт тоже)
- Слипшиеся формы вроде `*example.com` никогда не матчятся; литерал `*` — жёсткий `Access-Control-Allow-Origin: *` (с credentials запрещён)

```typescript
// [!code focus:4]
cors({
  origin: ['https://app.example.com', '*.example.com'], // [!code highlight]
  credentials: true,
});
```

Только wildcard-строка тоже работает (при совпадении пишется Origin запроса):

```typescript
cors({
  origin: '*.example.com', // [!code highlight]
  credentials: true,
});
```

## Локальная разработка: allowLocalhost

Боевые домены по-прежнему в `origin`; **`allowLocalhost`** (по умолчанию `false`) — чтобы не тащить `http://localhost:5173` в бизнес-whitelist. Включив, Origin с hostname `localhost`, `*.localhost`, `127.0.0.1`, `::1` (только `http:` / `https:`, любой порт) будут отражены. Это локальная надстройка, **не** замена прод-`origin`: без боевых доменов и только с этим флагом cross-origin Cookie в реальной среде сломается.

В проде локальный флаг выключите — через переменную окружения (к `process.env` обращайтесь индексом):

```typescript
// [!code focus:5]
cors({
  origin: ['https://app.example.com', '*.example.com'],
  allowLocalhost: process.env['NODE_ENV'] !== 'production', // [!code highlight]
  credentials: true,
});
```

`origin: ''` (или функция, вернувшая `''`) — явное отключение; `allowLocalhost` поверх не накладывается.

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

| Среда               | Рекомендация                                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Локально без Cookie | `cors()` без аргументов                                                                                                  |
| Локально Session    | Боевые домены в `origin` + `allowLocalhost: true` (или временно жёсткий localhost origin); при отладке CORS `maxAge: -1` |
| Прод                | Явные домены / wildcard / whitelist в `origin`; `allowLocalhost` выкл.; с credentials без отражения по умолчанию         |

Не забудьте origin док-сайта / Swagger / админки.

## Дальше

- Cookie-логин: [Session](/ru/web/auth/auth-session-strategy)
- Защита записывающих запросов: [CSRF](/ru/web/security/csrf)
- Порядок mount: [Middleware](/ru/core/middleware)
- Заголовки безопасности: [Helmet](/ru/web/security/helmet)
- Наблюдение: [HTTP журнал доступа](/ru/web/middleware/access-log)
