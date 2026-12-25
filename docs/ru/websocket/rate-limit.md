---
outline: deep
---

# Ограничение запросов

Если кто-то держит WebSocket и за короткое время сыплет сообщениями, нужно резать по числу попыток. Здесь ограничивается **каждое входящее сообщение**, а не максимальное число соединений.

Использование `@aomex/rate-limit` для WebSocket — `websocketRateLimit()`: вешается **перед** `channels()`. При превышении текущему соединению отправляется `event: 'error'`, бизнес не выполняется, соединение остаётся открытым. Не обрываем, чтобы клиент сразу не переподключился и не начал новый круг.

Счётчик лежит в обязательном [`Caching`](/ru/core/cache). Локально — memory. На нескольких репликах нужен общий Redis-адаптер, и процессы должны передавать одну кэш-запись, которую все видят.

Эта страница говорит только про входящий лимит WebSocket. Лимит HTTP-интерфейсов — на странице [ограничение запросов (Web)](/ru/web/security/rate-limit).

Сначала по странице [вход приложения](/ru/websocket/) доведите WebSocket до запуска. В проекте уже есть `Caching`. Скаффолд обычно экспортирует `cache` из `src/services/cache.service.ts`. Если его нет, сначала создайте по странице [кэш](/ru/core/cache).

## Установка

```bash
pnpm add @aomex/rate-limit
```

Нужен ещё пакет кэша. Обычно он уже есть в проекте:

```bash
pnpm add @aomex/cache
```

Использование для WebSocket импортируется из подпути: `@aomex/rate-limit/websocket`.

## Сначала остановить флуд

Откройте `src/ws.ts`. `store` обязателен, передайте `cache` из корня композиции. Окно времени — `window` (миллисекунды или читаемая длительность вроде `'10s'` / `'1 minute'`), число попыток — `limit`.

По умолчанию счёт идёт по IP из запроса рукопожатия: несколько соединений с одного IP делят одну квоту. После рукопожатия `ctx.client.request` уже доступен.

```typescript
// src/ws.ts
import { websocketRateLimit } from '@aomex/rate-limit/websocket';
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';
import { cache } from '@/services/cache.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  transport: new WsTransport(),
  mount: [
    websocketRateLimit({ // [!code focus:5]
      store: cache,
      limit: 30,
      window: '10s',
    }),
    channels('./src/channels'),
  ],
});
```

Если не передать `limit` / `window`, по умолчанию 2500 сообщений за 1 час. Для большинства чатов это слишком мягко и скриптовый флуд не остановит. «30 сообщений за 10 секунд» выше лучше подходит, чтобы сначала отсечь ботов. Потом расширяйте или ужесточайте под свой бизнес.

После запуска подключитесь из браузера и в консоли подряд отправьте больше 30 сообщений. Имя события любое: лимит срабатывает до входа в Channel:

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onmessage = (ev) => {
  console.log(JSON.parse(String(ev.data)));
};
socket.onopen = () => {
  for (let i = 0; i < 40; i++) {
    socket.send(JSON.stringify({ event: 'ping', data: {} }));
  }
};
```

Первые сообщения ещё могут попасть в бизнес (например, придёт `pong`). После превышения окна вы увидите `{ event: 'error', data: { message: 'Слишком много запросов' } }`. Если язык не русский, текст следует `language` приложения. Соединение должно оставаться установленным; можно подождать конца окна и отправить снова.

Если повесить **после** `channels()`, бизнес уже отработает, и флуд не остановится.

## Текст при превышении

Текст по умолчанию — `Слишком много запросов`. Чтобы заменить своей фразой, передайте `errorMessage`:

```typescript
websocketRateLimit({
  store: cache,
  limit: 30,
  window: '10s',
  errorMessage: 'Слишком частая отправка, попробуйте позже', // [!code highlight]
}),
```

Снова устройте флуд: `message` в консоли должен стать вашей фразой.

## Считать по залогиненному пользователю

Выход компании или кампусная сеть часто делят один IP. После логина разумнее считать по id пользователя. Напишите функцию `id`: если вернуть строку, счёт пойдёт по этому ключу. Если вернуть `false`, это сообщение не ограничивается.

Id пользователя сначала нужно записать в `ctx.client.data` в Channel, см. [маршрутизацию событий](/ru/websocket/channel). Пока логина нет, можно откатиться на IP.

```typescript
websocketRateLimit({
  store: cache,
  limit: 60,
  window: '1 minute',
  id: (ctx) => { // [!code focus:7]
    const userId = ctx.client.data['userId'];
    if (typeof userId === 'string') {
      return userId;
    }
    return ctx.client.request.ip;
  },
}),
```

Типичное использование `id`, который возвращает `false`: события проверки живости не тратят квоту.

```typescript
websocketRateLimit({
  store: cache,
  limit: 30,
  window: '10s',
  id: (ctx) => { // [!code focus:6]
    if (ctx.event === 'ping') {
      return false;
    }
    return ctx.client.request.ip;
  },
}),
```

## Белый и чёрный списки

- `allowList`: если вернуть `true`, это сообщение не считается и не режется. Подходит для локальной отладки.
- `denyList`: если вернуть `true`, сразу отправляется «Отклонено», дальнейшая обработка не выполняется, счёт тоже не идёт. Подходит для уже заблокированных меток.

```typescript
websocketRateLimit({
  store: cache,
  limit: 60,
  window: '1 minute',
  allowList: (ctx) => {
    return ctx.client.request.ip === '127.0.0.1';
  },
  denyList: (ctx) => {
    return ctx.client.data['banned'] === true;
  },
  errorMessage: 'Слишком частая отправка, попробуйте позже',
}),
```

Если локальная отладка идёт через `allowList`, 40 сообщений подряд не покажут превышение — это ожидаемо. Чтобы проверить лимит, сначала уберите белый список или зайдите не с `127.0.0.1`.

Когда срабатывает `denyList`, текст всегда `Отклонено` (зависит от языка) и не берётся из `errorMessage`. `errorMessage` перекрывает только случай превышения числа.

Обе функции могут вернуть Promise: сначала проверить кэш, потом решить.

## Несколько реплик: общий Caching

Локально достаточно memory `Caching` из корня композиции. На нескольких репликах нужен Redis-адаптер, который все процессы могут читать и писать. Иначе каждая машина считает сама, и общий лимит примерно равен `limit × число машин`.

Можно передать тот же [`Caching`](/ru/core/cache), что и HTTP-лимиту. Даже при одном экземпляре ключи лимита WebSocket и HTTP разные, квоты друг друга не съедают.

```typescript
import { websocketRateLimit } from '@aomex/rate-limit/websocket';
import { cache } from '@/services/cache.service';

websocketRateLimit({
  store: cache,
  limit: 30,
  window: '10s',
});
```

Настоящий IP зависит от `proxyIP` на Web-приложении. Запрос рукопожатия и обычный HTTP идут одной схемой. Если за обратным прокси все стали IP шлюза, лимит заденет целую группу пользователей.

Лимит мягкий: при превышении соединение не обрывается. Если собеседник перебирает имена событий, которых не должно быть, лучше [защита от злоупотреблений](/ru/websocket/abuse): после лимита IP блокируется, соединение обрывается.
