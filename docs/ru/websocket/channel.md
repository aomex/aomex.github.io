---
outline: deep
---

# Маршрутизация событий Channel

Web различает интерфейсы по пути, например `GET /users`. После подключения WebSocket обе стороны всё время говорят по одному соединению, поэтому **имя события** решает, что должна сделать эта сообщение: `ping`, `chat.send`.

**Channel** — файл с этими обработчиками. В `src/channels` вы делите файлы по бизнесу, каждый файл экспортирует один `Channel` и регистрирует обработчик через `channel.on('имя-события', { ... })`. В конце на `WebsocketApp` всё вешается одним `channels('./src/channels')` — привычка та же, что у `routers('./src/routers')` в Web.

Channel только складывает код в один файл. **Комната** вроде лобби или номера заказа появляется позже через `join` и `room(...).send`. Один файл Channel вполне может обрабатывать несколько событий и входить в несколько комнат.

Если realtime-канал ещё не повешен на HTTP, сначала закончите [вход WebSocket-приложения](/ru/websocket/). Там установка пакетов, `src/ws.ts` и `attach` во входе HTTP. Ниже ещё раз дан минимальный рабочий вход, чтобы можно было сверить.

## Как клиент отправляет и как сервер принимает

При стандартном WebSocket каждый кадр из браузера — JSON:

```json
{ "event": "chat.send", "data": { "roomId": "lobby", "text": "hi" } }
```

`event` должен совпадать со строкой в `channel.on` символ в символ. `data` — полезная нагрузка этого сообщения. Для настоящего интерфейса проверяйте через [payload](/ru/websocket/payload), не угадывайте типы полей в обработчике.

Если транспорт сменить на Socket.IO, на стороне браузера будет `socket.emit('chat.send', { ... })`, имя события по-прежнему соответствует `channel.on`. См. [транспорт](/ru/websocket/transport).

Имя события не может быть пустой строкой и не может содержать невидимые пустые символы, иначе при регистрации будет исключение. В стандартном WebSocket имя события не длиннее 128 символов. Если имя слишком длинное или кадр не является корректным JSON, соединение обрывается.

## Если вход ещё не повешен, сначала дополните эти два файла

`src/ws.ts`:

```typescript
// src/ws.ts
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  path: '/ws',
  transport: new WsTransport(),
  mount: [channels('./src/channels')], // [!code highlight]
});
```

В `src/web.ts` attach выполняется до `listen`:

```typescript
const server = app.http({});
ws.attach(app, server);
server.listen(3000);
```

`channels('./src/channels')` сканирует `.ts` / `.js` в этом каталоге и собирает только экземпляры `Channel`. Поэтому каждый файл должен писать `export const channel = new Channel()`. Если файлы не найдены, какое бы событие вы ни отправили, обработчика не будет.

В юнит-тесте или если сканировать каталог не хочется, можно передать экземпляры напрямую:

```typescript
mount: [channels([chatChannel, pingChannel])],
```

## Сначала ping / pong

Создайте `src/channels/ping.channel.ts`:

```typescript
// src/channels/ping.channel.ts
import { Channel } from '@aomex/websocket';

export const channel = new Channel();

channel.on('ping', {
  action: async (ctx) => {
    await ctx.send('pong', { at: Date.now() });
  },
});
```

После запуска HTTP-входа в консоли браузера выполните:

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onopen = () => {
  socket.send(JSON.stringify({ event: 'ping', data: {} }));
};
socket.onmessage = (ev) => {
  console.log(JSON.parse(String(ev.data)));
};
```

Если получилось, вы увидите `{ event: 'pong', data: { at: ... } }`.

Одно и то же имя события нельзя зарегистрировать дважды: ни в одном файле, ни в двух файлах Channel. При загрузке будет исключение, чтобы не казалось, что оба обработчика повешены, а на деле работает только один.

Если имя события от клиента не взял ни один Channel, оно уходит наружу. По умолчанию тихо отбрасывается. На стыковке в `src/ws.ts` можно написать `unknownEvent: 'error'`, фреймворк отправит `event: 'error'`.

## Войти в комнату и отправить сообщение чата

Комната (room) — список соединений. Вы вызываете `ctx.client.join('lobby')`, и это соединение входит в комнату `lobby`. Затем `ctx.room('lobby').send(...)` отправит сообщение людям в этой комнате.

Создайте `src/channels/chat.channel.ts`. Входящие поля сначала объявите через `payload()`, тогда у `ctx.payload` появятся типы, а при отсутствии поля бизнес не запустится. Подробности — на странице [входящий payload](/ru/websocket/payload).

```typescript
// src/channels/chat.channel.ts
import { Channel, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';

export const channel = new Channel();

channel.on('room.join', { // [!code focus:9]
  mount: [payload({ roomId: rule.string() })],
  action: async (ctx) => {
    await ctx.client.join(ctx.payload.roomId);
    await ctx.room(ctx.payload.roomId).send('room.joined', {
      id: ctx.client.id,
    });
  },
});

channel.on('chat.send', {
  mount: [
    payload({
      roomId: rule.string(),
      text: rule.string().length({ max: 2000 }),
    }),
  ],
  action: async (ctx) => {
    await ctx.room(ctx.payload.roomId).send(
      'chat.message',
      { from: ctx.client.id, text: ctx.payload.text },
      { except: ctx.client },
    );
  },
});
```

Сохраните и перезапустите (или дождитесь горячей перезагрузки). Откройте в браузере **две** вкладки и в каждой вставьте скрипт ниже. После входа второй вкладки первая должна увидеть в консоли `room.joined`.

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onopen = () => {
  socket.send(JSON.stringify({ event: 'room.join', data: { roomId: 'lobby' } }));
};
socket.onmessage = (ev) => {
  console.log(JSON.parse(String(ev.data)));
};
```

Затем в одной из вкладок отправьте сообщение:

```typescript
socket.send(
  JSON.stringify({
    event: 'chat.send',
    data: { roomId: 'lobby', text: 'hello' },
  }),
);
```

Другая вкладка, уже вошедшая в `lobby`, увидит `chat.message`. Сторона, которая отправила сообщение, из-за `{ except: ctx.client }` не получит только что отправленное сообщение снова.

Если открыта только одна вкладка и при этом стоит `except`, в вашей консоли может не появиться ни одного нового сообщения. Это ожидаемо. Если хотите видеть эхо у себя, сначала уберите `except`.

Если сделать `room('lobby').send` и забыть `join`, комната пустая, никто не получит сообщение. При установке соединения фреймворк автоматически добавляет клиента только в комнату с именем `client.id`, в `lobby` сам не заходит.

## Что умеет ctx в обработчике

Думайте о `ctx` как о рабочем столе этого входящего сообщения. При обрыве фреймворк сам выведет соединение из всех комнат, свою очистку обычно писать не нужно.

| Что нужно сделать | Как писать |
| --- | --- |
| Посмотреть имя события | `ctx.event` |
| Посмотреть сырой data (ещё без проверки) | `ctx.rawPayload` |
| Посмотреть данные после проверки | `ctx.payload` (сначала нужно повесить `payload()`) |
| Ответить только этому соединению | `await ctx.send(...)` или `await ctx.client.send(...)` |
| Войти / выйти из комнаты | `await ctx.client.join(name)` / `await ctx.client.leave(name)` |
| Посмотреть, в каких комнатах вы уже есть | `await ctx.client.getRooms()` |
| Отправить в комнату | `await ctx.room(name).send(...)` (по умолчанию включая себя) |
| Отправить всем онлайн | `await ctx.all.send(...)` |
| Выкинуть текущее соединение | `await ctx.client.close(code, reason)` |
| Прочитать Cookie / IP рукопожатия | `ctx.client.request.cookies`, `ctx.client.request.ip` |
| Писать лог | `ctx.logger` (тот экземпляр, который передали при создании `WebsocketApp`) |

Рассылка в комнату по умолчанию отправляет и себе. В чате, если не хотите получать своё только что отправленное сообщение, добавьте `{ except: ctx.client }`:

```typescript
await ctx.room('lobby').send(
  'chat.message',
  { from: ctx.client.id, text: ctx.payload.text },
  { except: ctx.client }, // [!code highlight]
);
```

`except` можно передать и строкой id. Точка-точка: `await ctx.room(client.id собеседника).send(...)`.

При кике код закрытия вы договариваете с фронтендом. Стандартный WebSocket умеет передать code / reason в браузер:

```typescript
channel.on('session.kick', {
  action: async (ctx) => {
    await ctx.client.close(4000, 'kicked');
  },
});
```

## Записать немного бизнес-данных на соединении

`ctx.client.data` — обычный объект, который живёт вместе с этим соединением. После успешного логина положите туда `userId`, следующие события читают его напрямую. После обрыва соединения эти данные пропадают, не считайте их базой.

Тип по умолчанию довольно широкий. Если нужны подсказки редактора, расширьте модуль в проекте, например создайте `src/types/websocket.d.ts`:

```typescript
channel.on('auth.ok', {
  mount: [payload({ userId: rule.string() })],
  action: async (ctx) => {
    ctx.client.data['userId'] = ctx.payload.userId; // [!code highlight]
    await ctx.send('auth.ok', { ok: true });
  },
});
```

```typescript
declare module '@aomex/websocket' {
  namespace WebsocketContext {
    interface Props {
      userId: string;
    }
  }
}
```

Сообщения одного соединения обрабатываются по порядку, чтобы два сообщения одновременно не меняли `client.data` и не входили/выходили из комнаты. Разные соединения по-прежнему параллельны.

## Общий mount на весь Channel

Все события в файле должны сначала проверить логин? Пишите это в `new Channel({ mount })` — удобнее, чем копировать в каждый `on`. Свой `mount` у события по-прежнему может повесить `payload()`, это действует только на это событие. Порядок: сначала mount Channel, потом mount этого события, и только потом `action`.

Имя `requireLogin` ниже только для примера. Вам нужно самим написать WebSocket-middleware: если логина нет, вызвать `ctx.client.send('error', ...)` и остановить дальнейший ход. Как писать middleware — на странице [middleware](/ru/core/middleware).

```typescript
export const channel = new Channel({
  mount: [requireLogin()], // [!code highlight]
});

channel.on('chat.send', {
  mount: [payload({ text: rule.string().length({ max: 2000 }) })],
  action: async (ctx) => {
    await ctx.room('lobby').send('chat.message', {
      from: ctx.client.id,
      text: ctx.payload.text,
    });
  },
});
```

Чтобы временно выключить отладочное событие, используйте `disabled`. При `true` это событие вообще не регистрируется. Если клиент в проде снова отправит это имя, оно обработается как неизвестное:

```typescript
channel.on('debug.dump', {
  disabled: process.env.NODE_ENV === 'production', // [!code highlight]
  action: async (ctx) => {
    await ctx.send('debug.dump', ctx.client.data);
  },
});
```

Как проверять входящие поля и как объявлять исходящие события — дальше на страницах [входящий payload](/ru/websocket/payload) и [исходящий emit](/ru/websocket/emit).
