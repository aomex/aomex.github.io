---
outline: deep
---

# Транспорт

Транспорт отвечает на один вопрос: каким протоколом клиент подключается и как выглядит каждый кадр. Кто в какой комнате и как рассылать широковещание на несколько машин, его не касается — это дело [Hub](/ru/websocket/hub).

`transport` у `WebsocketApp` обязателен. Когда бизнес Channel уже написан, смена транспорта обычно меняет только `new WebsocketApp({ transport: ... })`. `path`, размер одного кадра и `verify` рукопожатия задаются на приложении; в конструкторе транспорта их писать второй раз не нужно.

Сейчас есть две готовые реализации. Для входа сначала используйте стандартный WebSocket.

| Что важнее | Какой пакет | Как подключается браузер |
| --- | --- | --- |
| Нативный `WebSocket`, протокол проще, шлюз только проксирует upgrade | `@aomex/websocket-ws-transport` | `new WebSocket('ws://localhost:3000/ws')` |
| Фронтенд уже на Socket.IO, или нужны автопереподключение и откат на long polling | `@aomex/websocket-socket-io-transport` | `io('http://localhost:3000', { path: '/ws' })` |

Если `src/ws.ts` ещё нет и Channel, который отвечает `pong`, тоже нет, сначала закончите [вход WebSocket-приложения](/ru/websocket/). HTTP-вход тоже должен уже сделать `attach`.

## Стандартный WebSocket: сначала довести до запуска

Стандартный WebSocket есть в браузере, описание — на [MDN](https://developer.mozilla.org/ru/docs/Web/API/WebSocket). Транспортный пакет aomex внутри использует [ws](https://github.com/websockets/ws). Вы настраиваете `WsTransport`; в повседневной работе напрямую `new WebSocketServer` не нужен.

Если ещё не установлено:

```bash
pnpm add @aomex/websocket @aomex/websocket-ws-transport
```

Откройте `src/ws.ts` и проверьте, что транспорт — `WsTransport`:

```typescript
// src/ws.ts
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  path: '/ws',
  transport: new WsTransport(), // [!code highlight]
  mount: [channels('./src/channels')],
});
```

HTTP-вход по-прежнему такой:

```typescript
const server = app.http({});
ws.attach(app, server);
server.listen(3000);
```

После запуска в консоли браузера:

```typescript
const socket = new WebSocket('ws://localhost:3000/ws');

socket.onmessage = (ev) => {
  const frame = JSON.parse(String(ev.data));
  console.log(frame.event, frame.data);
};

socket.onopen = () => {
  socket.send(JSON.stringify({ event: 'ping', data: {} }));
};
```

Если получилось, вы увидите `pong` и соответствующий data. Сообщения, которые сервер шлёт вам, тоже текстовые JSON-кадры вида `{ event, data }`.

Если кадр недопустим (не JSON, нет строкового `event`, имя события пустое или длиннее 128 символов), соединение обрывается, причина закрытия вроде `Недопустимый кадр WebSocket`. Бинарные кадры игнорируются и в Channel не попадают.

## Heartbeat: мёртвое соединение будет снято

Когда сеть оборвалась, иногда и браузер, и сервер всё ещё считают соединение живым. Транспорт по умолчанию раз в 30 секунд шлёт клиенту heartbeat. Соединение, которое не ответило на прошлый раунд, принудительно обрывается, из списка онлайн этот клиент тоже пропадает.

Когда менять:

- 30 секунд по умолчанию подходят большинству задач, можно не трогать.
- В юнит-тестах или если не хотите, чтобы тестовый процесс держали таймеры, поставьте `0` и выключите heartbeat.
- Если простой прокси короче 30 секунд, уменьшите интервал, иначе прокси оборвёт соединение раньше.

В `src/ws.ts`:

```typescript
transport: new WsTransport({
  heartbeatInterval: 30_000,
}),
```

`heartbeatInterval` в миллисекундах. `30000` — это 30 секунд. Если написать отрицательное число или невалидное значение, вернётся значение по умолчанию 30 секунд.

## Сжатие: меньше трафика, больше CPU

`path`, `maxPayload` и проверку рукопожатия подставляет `WebsocketApp`; при создании `WsTransport` эти поля снова не передавайте. Остальные опции уходят серверу [ws](https://github.com/websockets/ws/blob/master/doc/ws.md), полный список — в официальной документации. На входе чаще всего встречается сжатие:

```typescript
transport: new WsTransport({
  perMessageDeflate: false,
  heartbeatInterval: 30_000,
}),
```

Если `perMessageDeflate` включён, кадры сжимаются, трафик меньше, но CPU выше. При высокой нагрузке, когда CPU машины уже на пределе, можно выключить. В примерах скаффолда иногда явно пишут `true`; выбирайте по своей машине.

## Перейти на Socket.IO

[Socket.IO](https://socket.io/docs/v4/) — другой realtime-протокол: поверх WebSocket добавлены имена событий, автопереподключение, при необходимости откат на long polling. Меняйте, когда фронтенд уже зависит от `socket.io-client` или сеть плохая и нужен этот откат.

Комнаты по-прежнему идут через Hub aomex. Не вешайте ещё официальный Redis adapter Socket.IO (`@socket.io/redis-adapter`), иначе появятся две рассылки, и ошибку будет трудно найти.

Установите транспортный пакет. На стороне браузера ещё нужен клиент. Если фронтенд и бэкенд в разных репозиториях, клиент ставится во фронтенд:

```bash
pnpm add @aomex/websocket-socket-io-transport
pnpm add socket.io-client
```

Замените транспорт в `src/ws.ts` на:

```typescript
// src/ws.ts
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport'; // [!code --]
import { SocketIoTransport } from '@aomex/websocket-socket-io-transport'; // [!code ++]
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  path: '/ws',
  transport: new WsTransport(), // [!code --]
  transport: new SocketIoTransport(), // [!code ++]
  mount: [channels('./src/channels')],
});
```

Channel менять не нужно: по-прежнему `channel.on('ping', ...)` и `ctx.send('pong', ...)`.

Браузер использует клиент Socket.IO. Нативный `WebSocket` не подключится:

```typescript
import { io } from 'socket.io-client';

const socket = io('http://localhost:3000', { path: '/ws' });
socket.on('connect', () => {
  socket.emit('ping', {});
});
socket.on('pong', (data) => {
  console.log(data);
});
```

Если получилось, в консоли будет data от pong. На стороне Socket.IO `socket.on('pong', ...)` получает саму полезную нагрузку, без внешней оболочки `{ event, data }`.

`path` должен совпадать с `path` у `WebsocketApp`. По умолчанию оба `/ws`. Если поменять только одну сторону, клиент не подключится.

## Часто меняемые опции Socket.IO

`path` и размер одного кадра по-прежнему подставляет приложение. Потолок одного кадра соответствует потолку буфера Socket.IO, при создании второй раз не передавайте. Остальные опции уходят серверу Socket.IO, см. [Server options](https://socket.io/docs/v4/server-options/).

Если фронтенд и бэкенд на разных origin, нужен CORS. Когда локальный фронтенд на другом порту, можно сначала так:

```typescript
transport: new SocketIoTransport({
  cors: { origin: '*' }, // [!code highlight]
  pingInterval: 25_000,
  pingTimeout: 20_000,
}),
```

- `cors.origin: '*'` подходит только для локальной стыковки. В проде сузьте до домена фронтенда и не складывайте это бездумно с кросс-доменными запросами, которые несут Cookie.
- `pingInterval` / `pingTimeout` в миллисекундах. Socket.IO использует эту пару для heartbeat. Значения по умолчанию смотрите в документации Socket.IO. Если ложных обрывов нет, менять не нужно. Слишком короткий интервал заставит телефоны в слабой сети часто переподключаться.

Фреймворк не даёт namespace Socket.IO, ack-колбэки и `volatile`. Исходящие сообщения единообразно идут через Channel или `ws.room(...).send`. Если клиент в конце `emit` положил функцию ack, сервер не примет её как бизнес-нагрузку. При `ctx.client.close()` Socket.IO оборвёт соединение, но стандартного кода закрытия WebSocket не будет; фронтенд не должен опираться на code / reason у `close`.

Если имя события длиннее 128 символов, соединение обрывается сразу.

## Что видно при остановке

Если HTTP-вход уже сделал `attach`, при подготовке процесса к выходу фреймворк перестаёт принимать новые рукопожатия и обрывает текущие WebSocket-соединения. HTTP Server по-прежнему закрывает само Web-приложение. Отдельный `process.on('SIGTERM')` для транспорта обычно писать не нужно.

При остановке стандартного WebSocket клиент может увидеть, что соединение закрыто; типичный смысл закрытия — сервер ушёл. Клиент Socket.IO получит событие disconnect и может переподключиться по своей стратегии.

Когда несколько реплик или Console тоже должны слать сообщения, дальше смотрите [Hub на нескольких машинах](/ru/websocket/hub). Транспортный протокол менять вместе с этим не нужно.
