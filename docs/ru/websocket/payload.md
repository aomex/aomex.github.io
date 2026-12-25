---
outline: deep
---

# Входящий payload

`data`, которое клиент приносит вместе с событием, по умолчанию недоверенное: поля могут отсутствовать, тип может быть неверным, текст может быть слишком длинным. Повесьте `payload()` в `mount` события и объявите поля уже знакомыми [валидаторами](/ru/validators/). После прохождения в обработчике сразу используйте `ctx.payload`, типы уже сужены.

Если проверка не проходит, фреймворк отправляет **этому соединению** кадр `{ event: 'error', data: { message } }` и в `action` не входит. Та же идея, что у неудачной проверки body в HTTP: в маршрут не заходим.

Если WebSocket ещё не подключён и вы ещё не писали `channel.on`, сначала посмотрите [вход приложения](/ru/websocket/) и [маршрутизацию событий](/ru/websocket/channel). В проекте должен работать `import { rule } from '@aomex/common'`, вход в валидаторы — на странице [валидаторы](/ru/validators/). `payload` экспортируется из `@aomex/websocket`, новый пакет ставить не нужно.

## Сначала проверить одно входящее сообщение чата

Откройте или создайте `src/channels/chat.channel.ts` и вставьте блок ниже целиком. Если в файле уже есть событие с тем же именем, сначала удалите старый `chat.send`, иначе при загрузке будет ошибка, что событие уже зарегистрировано.

```typescript
// src/channels/chat.channel.ts
import { Channel, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';

export const channel = new Channel();

channel.on('chat.send', { // [!code focus:17]
  mount: [
    payload({
      roomId: rule.string(),
      text: rule.string().length({ max: 2000 }),
    }),
  ],
  action: async (ctx) => {
    await ctx
      .room(ctx.payload.roomId)
      .send(
        'chat.message',
        { from: ctx.client.id, text: ctx.payload.text },
        { except: ctx.client },
      );
  },
});
```

`payload({ ... })` пишется так же, как HTTP `body()` / `query()`: таблица полей, `rule.object()`, одно скалярное правило или `schema(...)`. Цепочки правил (необязательность, значение по умолчанию, преобразование) — на странице [общие цепочки](/ru/validators/chain).

Проверьте, что в `src/ws.ts` уже повешен `channels('./src/channels')`, HTTP-вход уже сделал `attach` и запущен. Сначала подключитесь из браузера, затем отправьте корректное сообщение:

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onopen = () => {
  socket.send(
    JSON.stringify({
      event: 'chat.send',
      data: { roomId: 'lobby', text: 'hello' },
    }),
  );
};
socket.onmessage = (ev) => {
  console.log(JSON.parse(String(ev.data)));
};
```

Это сообщение уйдёт тем, кто уже сделал `join('lobby')`. Если события входа в комнату ещё нет, можно временно в `action` заменить на `await ctx.send('chat.message', ...)` и ответить только себе, чтобы убедиться, что цепочка проверки проходит. Вход в комнату — на странице [маршрутизация событий](/ru/websocket/channel).

Теперь намеренно отправьте сообщение без поля:

```typescript
socket.send(JSON.stringify({ event: 'chat.send', data: { text: 'hello' } }));
```

В `onmessage` придёт что-то вроде `{ event: 'error', data: { message: '...' } }`, `action` не запустится. Если `text` длиннее 2000 символов, бизнес тоже не выполнится.

Не пишите в `action` ещё раз руками `if (typeof raw.text !== 'string')`. Тогда текст проверки и последующий [AsyncAPI](/ru/asyncapi/) разойдутся.

Если `payload()` не повешен, тип `ctx.payload` — `unknown`, в runtime поле может вообще не быть присвоено. Для временной отладки можно читать `ctx.rawPayload` (сырой `data` из кадра). Для настоящего интерфейса вешайте `payload()`.

## Что видит клиент при ошибке проверки

Кадр ошибки всегда имеет имя события `error`, в полезной нагрузке есть `message`. Фронтенд может слушать централизованно:

```typescript
socket.onmessage = (ev) => {
  const frame = JSON.parse(String(ev.data));
  if (frame.event === 'error') { // [!code highlight]
    console.log('ошибка', frame.data.message);
    return;
  }
  console.log(frame);
};
```

Соединение остаётся открытым, поля можно поправить и отправить снова. Защита от злоупотреблений другая: после отправки `error` соединение обрывается, см. [защита от злоупотреблений](/ru/websocket/abuse).

Если обработчик сам бросает исключение, фреймворк тоже отправит текущему соединению `error`. На стыковке, увидев `error`, сначала разберитесь: это ошибка проверки, неизвестное событие или исключение в бизнес-коде.

## Несколько событий делят одни поля

Например, каждое событие может нести необязательный `token`. Его можно повесить на `new Channel({ mount })`. Отдельное событие затем вешает свой `payload()` с бизнес-полями. В типах поле с тем же именем, повешенное позже, перекрывает предыдущее.

По-прежнему пишите это в `src/channels/chat.channel.ts`. Можно оставить два файла Channel, если вы так делите код.

```typescript
import { Channel, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';

export const channel = new Channel({
  mount: [
    payload({
      token: rule.string().optional(),
    }),
  ],
});

channel.on('chat.send', { // [!code focus:12]
  mount: [
    payload({
      text: rule.string().length({ max: 2000 }),
    }),
  ],
  action: async (ctx) => {
    ctx.payload.token; // string | undefined
    ctx.payload.text; // string
    await ctx.send('chat.echo', { text: ctx.payload.text });
  },
});
```

`payload()` на Channel выполняется первым. Если `token` передан, но это не строка, последующий `payload()` события и `action` не выполнятся.

В браузере можно так проверить:

```typescript
socket.send(
  JSON.stringify({
    event: 'chat.send',
    data: { token: 'abc', text: 'hello' },
  }),
);
```

Если получилось, придёт `chat.echo`.

## Связь с документацией

При генерации [AsyncAPI](/ru/asyncapi/) эти объявления попадают во входящий message. Если `payload()` не повешен, соответствующий раздел документа пустой, а в runtime бизнес всё ещё можно гонять через `rawPayload`, и на стыковке пропажу контракта трудно заметить. Меняя поля, правьте только `payload()` в одном месте: проверка, типы и документ изменятся вместе.

Ошибки бизнеса вроде срабатывания лимита или неудачной авторизации тоже принято отправлять как `event: 'error'` или как отдельное событие, объявленное в [emit](/ru/websocket/emit). Фронтенду проще слушать несколько выходов.

Как объявлять имена исходящих событий и полезную нагрузку — на странице [исходящий emit](/ru/websocket/emit). Как собрать эти объявления в документ — на странице [генерация AsyncAPI](/ru/asyncapi/).
