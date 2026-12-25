---
outline: deep
---

# Защита от злоупотреблений

Зонд на realtime-канале часто выглядит как отправка имён событий, которых не должно быть, например `admin.destroy` или `debug.dump`. Обычный фронтенд такие имена не шлёт. [Ограничение запросов](/ru/websocket/rate-limit) режет слишком частую отправку. Защита от злоупотреблений ловит попытки прощупать границу.

`@aomex/abuse` считает по стратегиям и после лимита **блокирует IP**. На стороне WebSocket делаются две вещи:

1. Смотрит, не заблокирован ли уже этот IP. Если его заблокировали на HTTP, здесь тоже отказ.
2. Стратегия `socket-events` считает события-приманки и после лимита блокирует этот IP.

Состояние блокировки общее с HTTP: тот же экземпляр `Abuse`, тот же `store`. IP, который заблокировал honeypot Web, при подключении к WebSocket тоже получит отказ. IP рукопожатия зависит от `proxyIP` на Web-приложении; ошибка в настройке заблокирует не того.

Эта страница говорит только про `abuse.socket()` для WebSocket. Honeypot HTTP-путей и накопление по кодам статуса — на странице [защита от злоупотреблений (Web)](/ru/web/security/abuse).

Сначала по странице [вход приложения](/ru/websocket/) доведите WebSocket до запуска. Счётчик и блокировка хранятся в [`Caching`](/ru/core/cache). Локально можно memory, на нескольких репликах — Redis-адаптер. Если в HTTP-приложении уже сделали `new Abuse(...)`, переиспользуйте тот же экземпляр и не создавайте второй: иначе блокировки на двух сторонах разойдутся.

## Установка

```bash
pnpm add @aomex/abuse @aomex/cache
```

Если в проде блокировки хранятся в Redis, поставьте ещё соответствующий Redis-адаптер, см. [кэш](/ru/core/cache).

## Сначала повесить honeypot имён событий

`new Abuse(...)` даёт сервис, его нельзя напрямую класть в `mount`. На стороне WebSocket вызывайте **`abuse.socket()`** и вешайте перед `channels('./src/channels')`.

Перед вызовом текущий файл должен уметь пользоваться `@aomex/websocket`. Обычно вы уже написали `import { WebsocketApp, channels } from '@aomex/websocket'`.

События-приманки пишите в `events` стратегии `socket-events`:

- Обычная строка: должна полностью совпасть с именем входящего события
- Строка с `*`: сопоставление имени события по маске
- Регулярное выражение: полное совпадение имени события

`events` не может быть пустым, это проверяется уже при создании `Abuse`. `limit` должен быть положительным целым. `window` / `blockFor` — длительности, можно писать `'1 hour'`, `'1 day'`.

Ниже можно положить отдельно в `src/ws.ts`, чтобы сначала довести до запуска. Если в проекте уже есть `src/middleware/abuse.md.ts` и он экспортирует `abuse`, импортируйте оттуда и убедитесь, что в `strategies` есть `socket-events`.

```typescript
// src/ws.ts
import { Abuse } from '@aomex/abuse';
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';
import { cache } from '@/services/cache.service';

const abuse = new Abuse({
  store: cache,
  strategies: [
    { // [!code focus:7]
      strategy: 'socket-events',
      events: ['admin.destroy', 'debug.*', /^internal\./],
      limit: 1,
      window: '1 hour',
      blockFor: '1 day',
    },
  ],
});

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  transport: new WsTransport(),
  mount: [
    abuse.socket(),
    channels('./src/channels'),
  ],
});
```

`limit: 1` значит, что этот IP блокируется после одного попадания в приманку внутри окна. `window: '1 hour'` — окно счёта. `blockFor: '1 day'` — срок блокировки. Для локальной проверки можно сначала поставить `blockFor` в `'1 minute'`, чтобы не заблокировать себя на день.

После запуска подключитесь из браузера и намеренно отправьте событие-приманку:

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onmessage = (ev) => {
  console.log('сообщение', JSON.parse(String(ev.data)));
};
socket.onclose = (ev) => {
  console.log('отключено', ev.code, ev.reason);
};
socket.onopen = () => {
  socket.send(JSON.stringify({ event: 'admin.destroy', data: {} }));
};
```

Если получилось, сначала увидите `{ event: 'error', data: { message: 'Доступ запрещён' } }`. Если язык не русский, текст будет другим. Затем соединение закроется. При стандартном WebSocket код закрытия — **1008**. Потом снова `new WebSocket(...)`: снова должен быть отказ и обрыв.

Обычные события (например `ping`), пока IP не заблокирован, должны по-прежнему входить в Channel.

`abuse.socket()` должен висеть перед `channels()`. Если повесить после, событие-приманка может уже попасть в бизнес или быть отброшено как неизвестное, и счёт не совпадёт.

Маски и регулярные выражения не делайте слишком широкими. Например регулярка, которая совпадает со всеми событиями, засчитает обычный чат как зонд. Имена событий-приманок должны быть такими, которые ваш фронтенд никогда не отправит.

## Что возвращается после блокировки

Если IP уже заблокирован или `socket-events` только что дошёл до лимита: сначала отправляется `{ event: 'error', data: { message } }`, затем соединение обрывается. Блокировка рвёт соединение. После превышения лимита частоты соединение остаётся открытым; эти две схемы не путайте по ожиданиям.

`message` по умолчанию — `Доступ запрещён`. Чтобы сменить текст, напишите `errorMessage` на `.socket()`. Эта фраза появляется и в кадре error, и как причина закрытия. Слишком длинный текст обрезается.

Если `bypass` вернул `true`, проверка пропускается — удобно для этой машины или мониторинга:

```typescript
mount: [
  abuse.socket({ // [!code focus:6]
    bypass: (ctx) => {
      return ctx.client.request.ip === '127.0.0.1';
    },
    errorMessage: 'Доступ ограничен',
  }),
  channels('./src/channels'),
],
```

При локальной проверке блокировки не включайте `bypass`: иначе сколько бы приманок вы ни отправили, блокировки не будет. `bypass` может вернуть Promise.

При транспорте Socket.IO тоже сначала придёт `error`, затем обрыв, но клиент не обязательно получит код закрытия 1008, см. [транспорт](/ru/websocket/transport).

## Сообщать о бизнес-злоупотреблении из Channel

Honeypot ловит только отправку событий-приманок. Флуд, перебор и похожее бизнес должен судить сам. Если при создании `Abuse` уже настроена стратегия `ip-abuse`, обработчик Channel может вызвать тот же API.

`ip-abuse` после лимита блокирует IP. Поля стратегии те же, что на HTTP, подробности — на странице [защита от злоупотреблений (Web)](/ru/web/security/abuse). Ниже только показано, как сообщать из обработчика WebSocket.

Сначала в месте создания `Abuse` добавьте стратегию в тот же массив `strategies`, где уже есть `socket-events`:

```typescript
{
  strategy: 'ip-abuse',
  reason: 'chat-spam',
  limit: 20,
  window: '1 hour',
  blockFor: '1 day',
},
```

Затем сообщите из Channel. `ctx.client.request.ip` есть уже на рукопожатии:

```typescript
// src/channels/chat.channel.ts
import { Channel, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';
import { abuse } from '@/middleware/abuse.md';

export const channel = new Channel();

channel.on('chat.send', {
  mount: [payload({ text: rule.string() })],
  action: async (ctx) => {
    if (ctx.payload.text.includes('http://spam.example')) {
      await abuse.ipAbuse(ctx.client.request.ip, 'chat-spam'); // [!code highlight]
    }
    await ctx.send('chat.ack');
  },
});
```

`reason` должен совпадать с `reason`, объявленным в стратегии, иначе будет исключение `Неизвестная причина злоупотребления IP`. Когда число сообщений в окне достигает `limit`, любое следующее событие с этого IP идёт по логике блокировки: ответ `error` и обрыв.

Если нужно сразу вручную заблокировать IP, в команде Console или скрипте диагностики вызывайте тот же `abuse`. Например создайте `src/commanders/abuse-block.cmd.ts`:

```typescript
// src/commanders/abuse-block.cmd.ts
import { Commander, options } from '@aomex/console';
import { rule } from '@aomex/common';
import { abuse } from '@/middleware/abuse.md';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('abuse:block', {
  docs: { summary: 'Вручную заблокировать или разблокировать IP' },
  mount: [
    options({
      ip: rule.string(),
      undo: rule.boolean().default(false),
    }),
  ],
  action: async (ctx) => { // [!code focus:10]
    if (ctx.options.undo) {
      await abuse.unblockIP(ctx.options.ip);
      logger.info(`unblocked ${ctx.options.ip}`);
      return;
    }
    await abuse.blockIP(ctx.options.ip, '1 day');
    const blocked = await abuse.isIPBlocked(ctx.options.ip);
    logger.info(`blocked=${blocked} ip=${ctx.options.ip}`);
  },
});
```

В корне проекта выполните `pnpm aomex abuse:block --ip 203.0.113.10`. При успехе в логе будет `blocked=true`. Повторное подключение WebSocket должно сначала получить `error`, затем обрыв. Разблокировка: `pnpm aomex abuse:block --ip 203.0.113.10 --undo`. Эти API те же, что на HTTP. Если `reason` не совпадает со стратегией, будет исключение `Неизвестная причина злоупотребления IP`; ручной `blockIP` не идёт через счётчик `socket-events`.

## Несколько реплик

Счётчик блокировок должен видеть одни и те же данные на всех процессах Web, поэтому `store` должен быть общим Redis `Caching`. Если считать только в локальном memory, на другой машине будет так, будто блокировки не было.

Если сообщения шлют слишком часто, но имена событий обычные, продолжайте использовать [ограничение запросов](/ru/websocket/rate-limit). Обе схемы можно повесить вместе, обе — перед `channels()`.
