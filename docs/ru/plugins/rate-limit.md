---
outline: deep
---

# Ограничение запросов

Счётчик по клиенту в окне времени; сверх лимита — **429** против брутфорса и всплесков.

**По IP / соединению в проде лучше Nginx** (`limit_req_zone` / `limit_req`): запрос не доходит до Node, реплики без Redis. `@aomex/rate-limit` — когда нужен **ключ по пользователю / API Key**, жёстче на отдельных маршрутах (SMS, логин) или временно без прокси.

По умолчанию **память процесса** — одна машина; несколько реплик с общим лимитом в приложении — Redis, иначе лимит ≈ `limit × число инстансов`.

```bash
pnpm add @aomex/rate-limit
# Несколько инстансов и общий счётчик в приложении:
pnpm add @aomex/rate-limit-redis-store
```

## На весь сайт

Если edge уже режет по IP, второй глобальный `rateLimit()` не обязателен. Иначе повесьте в начале mount: сверх лимита — **429** без ручного подсчёта в action.

```typescript
import { rateLimit } from '@aomex/rate-limit';
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [
    // [!code focus:7]
    rateLimit({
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
  limit: 100,
  window: 60_000,
  headers: false, // [!code highlight]
});
```

## Свой id, пропуск health

Дефолтный `id` — `ctx.request.ip`. API Key или пользователь — свой `id`; `false` — не считать (health). Внутренняя сеть — `allowList`; блок списка — **`denyList`** (**403**, без окна).

```typescript
rateLimit({
  // [!code focus:18]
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

router.post('/login', {
  mount: [
    rateLimit({ limit: 10, window: 60_000 }), // [!code highlight]
    body({ email: rule.email(), password: rule.string() }),
  ],
  action: async (ctx) => {
    /* ... */
  },
});
```

## Прод, несколько реплик: Redis

Память по инстансам — суммарная квота растёт. Общий счётчик — `@aomex/rate-limit-redis-store`.

В конструктор только `RedisOptions` (`host` / `port`; типы из пакета), не готовый `Redis`. `ioredis` в зависимостях. `lazyConnect`; `rateLimit()` через [`registerLifecycle`](/ru/core/service#хуки-жизненного-цикла) подключает store.

```typescript
import { RateLimitRedisStore } from '@aomex/rate-limit-redis-store';

rateLimit({
  store: new RateLimitRedisStore({
    // [!code highlight]
    host: '127.0.0.1',
    port: 6379,
  }),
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

Память явно: `@aomex/rate-limit/memory`; при остановке счётчик обнуляется. Свой store — атомарный `getAndSet` по `RateLimitStore`; при необходимости `onInit` / `onDestroy`. Сигнатуры — в типах.

::: tip
С Nginx: **сначала** `limit_req` по IP; в приложении — логин, SMS, квоты по ключу. Не дублируйте одинаково жёсткий IP-лимит на шлюзе и в Node.
:::

## Дальше

- Honeypot / бан IP: [Защита от злоупотреблений](/ru/plugins/abuse)
- WebSocket: [Ограничение (WebSocket)](/ru/websocket/rate-limit)
- Реальный IP: [Вход Web](/ru/web/) · proxyIP
- Идентичность: [Auth](/ru/plugins/auth)
- Ошибки: [Формат ошибок](/ru/web/errors)