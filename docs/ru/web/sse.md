---
outline: deep
---

# Серверный push SSE

Сделайте GET-интерфейс «сервер постоянно пушит, браузер слушает через EventSource»: в action вызовите `ctx.sse()`, через `stream` или `send` отдавайте события. Подходит для уведомлений, прогресса, котировок; для двустороннего хаоса кадров смотрите WebSocket.

```typescript
import { Router } from '@aomex/web';

export const router = new Router();

// [!code focus:13]
router.get('/events', {
  action: async (ctx) => {
    const sse = ctx.sse({ retry: 3_000 }); // [!code highlight]
    await sse.stream(async (emit, signal) => {
      for await (const item of watchEvents({
        after: sse.lastEventId,
        signal,
      })) {
        emit({ id: String(item.id), event: 'item', data: item });
      }
    });
  },
});
```

Предпочитайте `stream`: при отключении клиента `signal` abort’ится; по окончании итерации сработает очистка — меньше ручных close и таймеров.

`ctx.sse()` и `ctx.response.sse()` эквивалентны; вызывайте, **пока заголовки ответа ещё не записаны**, иначе сразу ошибка. SSE занимает весь ответ — в конце того же маршрута не делайте `ctx.send` JSON. После открытия статус 200, Content-Type: `text/event-stream`. Объектный `data` у emit / send сериализуется в JSON; `lastEventId` из заголовка запроса, при первом подключении чаще `undefined`.

## heartbeat и retry

Длинные соединения браузера часто режет прокси как idle. `heartbeat` периодически шлёт строки-комментарии для keep-alive (часто около 15s; для коротких локальных тестов — `heartbeat: false`). `retry` предлагает, через сколько миллисекунд клиенту переподключаться (потоки уведомлений часто ставят `3000`). Для продакшена через Nginx / CDN проверьте оба.

```typescript
const sse = ctx.sse({
  heartbeat: 10_000,
  retry: 3_000,
});
```

## Поля одного события

Каждый `send` / `emit` может нести имя event, id, опциональный retry на кадр и payload data. Объектный data сериализуется в JSON автоматически; с **id** браузер при переподключении шлёт `Last-Event-ID`, чтобы продолжить. Когда сосуществуют несколько типов (`job` / `progress` / `ready`), фронт слушает по имени `event`.

```typescript
sse.send({ data: { hello: 'world' } });
sse.send({ event: 'ready' });
sse.send({
  id: '42', // [!code highlight]
  event: 'job',
  retry: 5_000,
  data: 1,
});
```

## stream, продолжение и завершение

`stream` упаковывает «читать апстрим и emit» в один жизненный цикл: отключение клиента abort’ит **signal** (передайте в подписку Redis или watch очереди); по окончании итерации сработает очистка без ручных таймеров и close. `lastEventId` из заголовка запроса — продолжайте после этого события; в `onClose` снимайте подписки и пишите аудит; по завершении задачи можно вызвать `close()` самому (`stream` в конце вызовет сам).

```typescript
await sse.stream(async (emit, signal) => {
  // [!code focus:8]
  const after = sse.lastEventId;
  sse.onClose(() => {
    subscription.unsubscribe();
  });
  for await (const item of watchEvents({ after, signal })) {
    emit({ id: String(item.id), event: 'item', data: item });
  }
});
```

Когда соединение закрыто или не writable, send молча игнорируется — не считайте это «точно доставлено». Для продолжения после обрыва давайте событиям стабильный id, иначе `lastEventId` не совпадёт и переподключение начнётся с начала.

::: warning
Длинные соединения через Nginx и похожие прокси требуют согласовать heartbeat и таймауты буфера прокси — помимо фреймворкового `X-Accel-Buffering: no`, иначе часто режут как idle.
:::

## Карта событий через response()

Повесить `response({ contentType: 'sse' | 'text/event-stream', ... })` значит две вещи: OpenAPI узнаёт, что выход — поток событий; если `content` — карта **имя события → правило data**, сужаются `ctx.sse().send` / `emit`, чтобы `event` и `data` соответствовали друг другу. Сокращение `sse` на входе нормализуется в `text/event-stream`. Для SSE допускается только `statusCode: 200` (EventSource при не-200 рвёт соединение).

Это только типы и документация — **не замена** записи кадров через `ctx.sse()` в action; кадры по-прежнему пишете сами через send / stream.

```typescript
import { rule } from '@aomex/common';
import { response, Router } from '@aomex/web';

export const router = new Router();

router.get('/events', {
  // [!code focus:28]
  mount: [
    response({
      statusCode: 200,
      contentType: 'sse', // [!code highlight]
      content: {
        ready: {
          ok: rule.boolean(),
          message: rule.string().optional(),
        },
        tick: rule.object({ n: rule.number() }),
        message: rule.string(),
      },
      description: 'SSE event stream',
    }),
    response({ statusCode: 403 }),
  ],
  action: async (ctx) => {
    const sse = ctx.sse({ retry: 3_000 });
    sse.send({ event: 'ready', data: { ok: true } });
    sse.send({ event: 'tick', data: { n: 1 } });
    // ключ message может опустить event (как событие по умолчанию у EventSource)
    sse.send({ data: 'plain' });
    await sse.stream(async (emit, signal) => {
      for await (const item of watchEvents({ signal })) {
        emit({ event: 'tick', data: { n: item.n } });
      }
    });
  },
});
```

После карты событий: `send({ event: 'tick', data: { n: 1, x: 1 } })` — ошибка типов (лишние ключи); у `tick` нельзя опускать `event`. Ключ `message` — событие по умолчанию: можно `send({ data: '...' })` или явно `event: 'message'`.

`content` должен быть **непустым объектом** (массивы и `{}` запрещены); если форму событий не ограничиваете — просто не передавайте `content`, сообщения остаются свободными. OpenAPI пишет карту как `itemSchema` у `text/event-stream` (несколько событий — `oneOf`, у каждого `event` const). На том же маршруте можно повесить 403 и т.п. — в типах будут `sse` + `throw`, без `send`.

Compress обычно пропускает `text/event-stream`, см. [Compress](/ru/web/middleware/compress). EventSource только GET; cookie cross-site требуют настроенный [CORS](/ru/web/middleware/cors).

## Дальше

- [Ограничение ответа](/ru/web/response) (обычный JSON vs карта событий SSE)
- [Обзор ввода/вывода](/ru/web/) (вешать вместе с другими Web middleware)
- [Compress](/ru/web/middleware/compress) (не сжимать поток событий)
