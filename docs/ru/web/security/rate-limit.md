---
outline: deep
---

# Ограничение запросов

Счётчик по клиенту в окне времени; сверх лимита — **429** против брутфорса и всплесков.

**По IP / соединению в проде лучше Nginx** (`limit_req_zone` / `limit_req`): запрос не доходит до Node, реплики без Redis. `@aomex/rate-limit` — когда нужен **ключ по пользователю / API Key**, жёстче на отдельных маршрутах (SMS, логин) или временно без прокси.

Счёт на обязательном [`Caching`](/ru/core/cache) (скользящее окно — атомарные sorted set). Локально memory; несколько реплик должны делить один `Caching` с Redis, иначе лимит ≈ `limit × число инстансов`.

```bash
pnpm add @aomex/rate-limit
```

## На весь сайт

Если edge уже режет по IP, второй глобальный `rateLimit()` не обязателен. Для бизнес-ключей или прямого локального доступа повесьте `rateLimit()` в начале mount: сверх лимита — **429** без ручного подсчёта в action.

`store` **обязателен** — передайте [`Caching`](/ru/core/cache) из корня композиции (memory локально / Redis в проде — решает корень):

```typescript
import { rateLimit } from '@aomex/rate-limit';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';
import { cache } from '@/services/cache.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  // [!code focus:8]
  mount: [
    rateLimit({
      store: cache,
      limit: 100,
      window: 60_000, // [!code highlight]
    }),
    routers('./src/routers'),
  ],
});
```

`window` — окно в мс или `'1 hour'`, `'30s'`; `limit` — разрешённых запросов (по умолчанию 2500 за 1 час). Дефолт — «по IP, 2500/час»; локально ослабьте, чтобы не заблокировать себя.

Обычный WebMiddleware; при превышении — HTTP **429**, по умолчанию заголовки `X-RateLimit-*`. Скрыть детали от клиента:

```typescript
rateLimit({
  store: cache,
  limit: 100,
  window: 60_000,
  headers: false, // [!code highlight]
});
```

## Свой id, пропуск health

Дефолтный `id` — `ctx.request.ip`. API Key или пользователь — свой `id`; `false` — не считать (health). Внутренняя сеть — `allowList`; блок списка — **`denyList`** (**403**, без окна).

```typescript
rateLimit({
  // [!code focus:19]
  store: cache,
  limit: 60,
  window: 60_000,
  id: (ctx) => {
    if (ctx.request.pathname === '/health') {
      return false;
    }
    const key = ctx.request.headers['x-api-key'];
    if (typeof key === 'string') {
      return key;
    }
    return ctx.request.ip;
  },
  allowList: (ctx) => {
    return ctx.request.ip === '127.0.0.1';
  },
  denyList: (ctx) => {
    return ctx.request.ip === '203.0.113.9';
  },
});
```

Только IP за NAT — одна «бочка» на офис; логин/SMS — по пользователю или ключу. Слишком жёсткий глобальный лимит — отдельный mount на горячих маршрутах.

## Один маршрут

Логин, капча — глобальный лимит часто слабый. `rateLimit()` в mount маршрута рядом с `body()`:

```typescript
import { body } from '@aomex/web';
import { rule } from '@aomex/common';
import { cache } from '@/services/cache.service';

router.post('/login', {
  mount: [
    rateLimit({
      store: cache,
      limit: 10,
      window: 60_000,
    }), // [!code highlight]
    body({ email: rule.email(), password: rule.string() }),
  ],
  action: async (ctx) => {
    /* ... */
  },
});
```

Подбор пароля по аккаунту и охлаждение — [лимит попыток](/ru/web/security/attempt-limit).

## Прод, несколько реплик: общий Caching

Несколько Pod с memory удваивают квоту. Передайте тот же [`Caching`](/ru/core/cache) с Redis из корня — Session / Abuse / OTP на том же экземпляре; префикс ключей rate limit — `aomex-rate-limit:…`, не смешивается с другими.

```typescript
import { rateLimit } from '@aomex/rate-limit';
import { cache } from '@/services/cache.service';

rateLimit({
  store: cache, // [!code highlight]
  limit: 500,
  window: 3_600_000,
  id: (ctx) => {
    const key = ctx.request.headers['x-api-key'];
    if (typeof key === 'string') {
      return key;
    }
    return ctx.request.ip;
  },
});
```

Локально в корне композиции — memory-адаптер; для нескольких реплик — Redis.

::: tip
С Nginx: **сначала** `limit_req` по IP; в приложении — логин, SMS, квоты по ключу. Не дублируйте одинаково жёсткий IP-лимит на шлюзе и в Node.
:::

## Дальше

- Охлаждение при переборе пароля: [лимит попыток](/ru/web/security/attempt-limit)
- Бизнес-квота за период: [квота за период](/ru/web/security/quota)
- Honeypot / бан IP: [Защита от злоупотреблений](/ru/web/security/abuse)
- WebSocket: [Ограничение (WebSocket)](/ru/websocket/rate-limit)
- Общее хранилище: [Кэш](/ru/core/cache)
- Реальный IP: [Вход Web](/ru/web/) · proxyIP
- Идентичность: [Auth](/ru/web/auth/)
- Ошибки: [Формат ошибок](/ru/web/errors)
