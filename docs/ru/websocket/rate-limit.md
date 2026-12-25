---
outline: deep
---

# Ограничение частоты

На WebSocket лимитируется **каждое входящее сообщение**, не число соединений. `websocketRateLimit()` из `@aomex/rate-limit/websocket` — **перед** `channels()`: при превышении push `event: 'error'`, в бизнес не заходим, соединение открыто (не рвём, чтобы не устроить шторм переподключений).

Счёт как на HTTP — на обязательном [`Caching`](/ru/core/cache). Локально memory; несколько реплик — один экземпляр с Redis-адаптером.

```bash
pnpm add @aomex/rate-limit
```

## Сначала остановить спам

`store` **обязателен**. Окно — `window` (мс или `'10s'` / `'1 minute'`), число — `limit`. По умолчанию счётчик по `ctx.client.request.ip` — несколько соединений с одного IP делят квоту. `ctx.client.request` есть с handshake, пустым не будет:

```typescript
import { websocketRateLimit } from '@aomex/rate-limit/websocket';
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';
import { cache } from '@/services/cache.service';

new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  transport: new WsTransport(),
  mount: [
    // [!code focus:7]
    websocketRateLimit({
      store: cache,
      limit: 30,
      window: '10s', // [!code highlight]
    }),
    channels('./src/channels'),
  ],
});
```

Без параметров — 1 час / 2500, для чата часто мягко. «30 за 10 с» — против ботов.

## По пользователю, белый список

Свой `id` для учёта по логину; `false` — сообщение без лимита. `allowList` для отладки из внутренней сети; `denyList` для уже забаненных. Текст при превышении — `errorMessage` (иначе i18n «слишком часто»):

```typescript
// [!code focus:19]
websocketRateLimit({
  store: cache,
  limit: 60,
  window: '1 minute',
  id: (ctx) => {
    const userId = ctx.client.data['userId'];
    if (typeof userId === 'string') {
      return userId;
    }
    return ctx.client.request.ip;
  },
  allowList: (ctx) => {
    return ctx.client.request.ip === '127.0.0.1';
  },
  denyList: (ctx) => {
    return ctx.client.data['banned'] === true;
  },
  errorMessage: 'Слишком часто, попробуйте позже',
});
```

## Несколько реплик: общий Caching

Передайте тот же [`Caching`](/ru/core/cache), что и на HTTP. Даже в одном store префикс ключей другой (`aomex-rate-limit:ws:…` vs `aomex-rate-limit:…`), квота не смешивается с HTTP. Реальный IP — `proxyIP` Web-приложения.

```typescript
import { websocketRateLimit } from '@aomex/rate-limit/websocket';
import { cache } from '@/services/cache.service';

// [!code focus:5]
websocketRateLimit({
  store: cache,
  limit: 30,
  window: '10s',
});
```

Локально — memory `Caching` из корня композиции; для нескольких реплик — общий Redis.

## Дальше

- [Abuse](/ru/websocket/abuse)
- [HTTP rate limit](/ru/web/security/rate-limit)
- [Вход](/ru/websocket/)
- [Каналы](/ru/websocket/channel)
