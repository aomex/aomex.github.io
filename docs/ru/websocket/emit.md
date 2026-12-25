---
outline: deep
---

# Исходящий emit

В HTTP через `response()` объявляют, что вернёт этот интерфейс. В WebSocket этому соответствует `emit()`: какие имена событий разрешено отправлять при обработке входящего события и как выглядит полезная нагрузка.

В runtime он почти ничего не делает и не остановит объект, который вы передали как попало. Польза в двух вещах. TypeScript сужает `ctx.send` / `ctx.room().send` / `ctx.all.send`: опечатка в имени события или пропущенное поле подсвечиваются в редакторе. При генерации [AsyncAPI](/ru/asyncapi/) исходящий message тоже берётся отсюда.

Если вы ещё не писали `channel.on` и не вешали `payload()`, сначала посмотрите [маршрутизацию событий](/ru/websocket/channel) и [входящий payload](/ru/websocket/payload). `emit` экспортируется из `@aomex/websocket`, новый пакет ставить не нужно.

## Повесить исходящий контракт на одно входящее событие

Откройте `src/channels/chat.channel.ts`. Рядом с `chat.send` повесьте два `emit()`: одно для сообщения в комнате, одно для подтверждения отправки. Если полезной нагрузки нет, `data` можно опустить. `description` попадает только в документ и на runtime не влияет.

```typescript
// src/channels/chat.channel.ts
import { Channel, emit, payload } from '@aomex/websocket';
import { rule } from '@aomex/common';

export const channel = new Channel();

channel.on('chat.send', { // [!code focus:25]
  mount: [
    payload({
      roomId: rule.string(),
      text: rule.string().length({ max: 2000 }),
    }),
    emit({
      event: 'chat.message',
      description: 'Сообщение чата в комнате',
      data: {
        from: rule.string(),
        text: rule.string(),
      },
    }),
    emit({ event: 'chat.ack', description: 'Подтверждение отправки' }),
  ],
  action: async (ctx) => {
    await ctx.room(ctx.payload.roomId).send(
      'chat.message',
      { from: ctx.client.id, text: ctx.payload.text },
      { except: ctx.client },
    );
    await ctx.send('chat.ack');
  },
});
```

Можно повесить много `emit()`, контракт соберётся в одну таблицу. Если одно и то же исходящее имя объявлено повторно, побеждает последнее. Генерация документа тоже собирает то, что вы написали.

После запуска сервиса подключитесь из браузера так. Сначала убедитесь, что вы уже в `lobby` (см. [маршрутизацию событий](/ru/websocket/channel)). Чтобы увидеть `chat.message` и у себя, на время проверки уберите `{ except: ctx.client }` в `action` или откройте ещё одну вкладку в той же комнате.

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');
socket.onopen = () => {
  socket.send(JSON.stringify({ event: 'room.join', data: { roomId: 'lobby' } }));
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

Если получилось, вы увидите `chat.ack`. Если в комнате есть ещё кто-то или вы убрали `except`, появится и `chat.message` с полями `from` и `text`.

После того как повесили `emit()`, запись `await ctx.send('chat.ackk')` даст ошибку TypeScript. Это помогает сверяться с документом; runtime не остановит вызов.

## data опущен, необязателен, обязателен

Три частых записи:

```typescript
emit({ event: 'chat.ack', description: 'Подтверждение отправки' });

emit({
  event: 'chat.notice',
  data: {
    text: rule.string().optional(),
  },
});

emit({
  event: 'chat.message',
  data: {
    from: rule.string(),
    text: rule.string(),
  },
});
```

- `data` опущен: у исходящего события нет полезной нагрузки, вызов пишется как `await ctx.send('chat.ack')`.
- Все поля необязательны: второй аргумент при вызове можно не передавать.
- Есть обязательные поля: объект нужно передать целиком, пропущенное поле редактор подсветит.

`data` может быть и `rule.object({ ... })` или `schema(...)` — те же валидаторы, что у `payload()`. Таблица полей и правило объекта объявляют одну и ту же полезную нагрузку:

```typescript
import { emit } from '@aomex/websocket';
import { rule } from '@aomex/common';

emit({
  event: 'chat.message',
  data: rule.object({ // [!code highlight]
    from: rule.string(),
    text: rule.string(),
  }),
});
```

Если не написать `from` или `text`, редактор всё равно подсветит. В runtime объект, который вы передали в `send`, по-прежнему не проверяется.

## В runtime исходящий объект не проверяется

`emit()` в runtime не проверяет, правильный ли объект вы передали в `send`. Типы держит TypeScript, документ читает генератор по объявлениям. Если `emit` не повешен, `send` снова принимает любое имя события, и в AsyncAPI этого исходящего сообщения не будет.

Поэтому даже если повешен `emit({ event: 'chat.message', data: { from: rule.string(), text: rule.string() } })`, если через утверждение типа насильно `send` объект без поля, клиент всё равно может получить неполные данные. Исходящее содержимое собирайте в бизнесе сами.

`await ws.room(...).send('order.updated', order)` в маршруте или Console автоматически не подхватит типы `emit` из какого-то Channel. Это другая поверхность вызова. Чтобы тело push совпадало с документом, собирайте его по той же форме полей. Если этот push тоже должен попасть в AsyncAPI, в каком-то Channel через `emit()` нужно объявить исходящее событие с тем же именем, иначе генератор его не увидит.

## Нужно ли объявлять кадр error при ошибке

Ошибка проверки, лимит, неизвестное событие (если включён режим `'error'`) отправляют `event: 'error'`. Эти кадры вы не `send` из `action`; без `emit({ event: 'error' })` сервис работает. Если хотите, чтобы в документе было видно, как выглядит отказ, можно добавить объявление:

```typescript
emit({
  event: 'error',
  description: 'Ошибка проверки или бизнеса',
  data: {
    message: rule.string(),
  },
});
```

Фронтенду по-прежнему лучше централизованно слушать `error`, см. [входящий payload](/ru/websocket/payload).

Когда контракт записан полностью, [генерация AsyncAPI](/ru/asyncapi/) соберёт `payload` / `emit` в документ, а [AsyncAPI UI](/ru/asyncapi/asyncapi-ui) покажет его в браузере.
