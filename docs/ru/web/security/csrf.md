---
outline: deep
---

# Защита CSRF

Браузер сам шлёт same-site Cookie. Страница злоумышленника может спровоцировать POST к вашему API — **HttpOnly session Cookie уйдёт тоже**. `@aomex/csrf` использует **double-submit**: сервер ставит читаемый Cookie `csrfToken`, фронт дублирует значение в заголовке; совпадение — разрешение на запись.

Почти всегда вместе с [Session](/ru/web/auth/auth-session-strategy); только Bearer без Cookie — CSRF обычно не нужен.

```bash
pnpm add @aomex/csrf
```

## До routers

Без аргументов `csrf()`: GET/HEAD/OPTIONS/QUERY только выдают/обновляют Cookie, заголовок не проверяют; POST и другие методы записи требуют совпадения Cookie и `x-csrf-token`, иначе **403**.

```typescript
import { cors } from '@aomex/cors';
import { csrf } from '@aomex/csrf';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  // [!code focus:5]
  mount: [
    cors({ origin: 'https://app.example.com', credentials: true }),
    csrf(), // [!code highlight]
    routers('./src/routers'),
  ],
});
```

::: warning
Только **до** routers. При ошибке валидации, если csrf позади, `Set-Cookie` может не дойти — у фронта не будет token.
:::

На ctx появится `csrfToken`. Cookie **обязательно** `httpOnly: false` (double-submit); `sameSite` / `path` / `maxAge` настраиваются, по умолчанию как у `setCookie` (`SameSite=Strict`).

Cross-origin с session Cookie: CORS с `credentials: true`, **явный** `origin`, `x-csrf-token` в `allowHeaders`. См. [CORS](/ru/web/middleware/cors) и [Session](/ru/web/auth/auth-session-strategy).

## Как отправлять с фронта

1. Любой GET (или загрузка страницы) — в ответе `Set-Cookie: csrfToken=...`
2. Прочитать через `document.cookie` (или утилиту)
3. В запросе записи: заголовок `x-csrf-token: <то же значение>` и `credentials: 'include'` при session Cookie

```typescript
function readCsrfToken() {
  const row = document.cookie.split('; ').find((line) => {
    return line.startsWith('csrfToken=');
  });
  return row?.slice('csrfToken='.length);
}

await fetch('/api/orders', {
  method: 'POST',
  credentials: 'include',
  headers: {
    'Content-Type': 'application/json',
    'x-csrf-token': readCsrfToken()!, // [!code highlight]
  },
  body: JSON.stringify({ sku: 'A1' }),
});
```

Первый POST без Cookie: **403**, но в ответе может быть новый `Set-Cookie` — прочитайте и повторите.

## Согласовать с фронтом

Другие имена — в опциях; `httpOnly` всё равно принудительно false.

```typescript
csrf({
  cookie: { name: 'XSRF-TOKEN', sameSite: 'lax', maxAge: 86400 }, // [!code highlight]
  headerName: 'x-xsrf-token',
});
```

`sameSite` / `path` / `secure` / `maxAge` как у бизнес-Cookie; для cross-site фронта часто `lax`.

## Исключения: webhook и health

Колбэки и пробы LB без браузерного Cookie — через `ignore` по пути; не отключайте CSRF глобально.

```typescript
csrf({
  // [!code focus:3]
  ignore: (ctx) => {
    return ctx.request.pathname.startsWith('/webhooks/');
  },
});
```

Проверяются только заголовок и Cookie, **не body** — не мешает `body()`.

По умолчанию без проверки CSRF: GET / HEAD / OPTIONS / QUERY. Чтобы PUT был «безопасным» (только Cookie) или наоборот GET требовал заголовок — **`ignoreMethods`** заменяет весь список (не дополняет дефолт):

```typescript
// PUT без проверки заголовка (Cookie всё равно выдаётся)
csrf({
  ignoreMethods: ['GET', 'HEAD', 'OPTIONS', 'QUERY', 'PUT'], // [!code highlight]
});
```

```typescript
// Даже GET требует совпадения; [] = все методы
csrf({
  ignoreMethods: [], // [!code highlight]
});
```

Для большинства сайтов дефолт; webhook — `ignore`, не массово в `ignoreMethods`.

## См. также

- [Session](/ru/web/auth/auth-session-strategy)
- [CORS](/ru/web/middleware/cors)
- [Helmet](/ru/web/security/helmet)