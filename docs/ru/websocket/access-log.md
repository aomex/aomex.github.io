---
outline: deep
---

# Журнал доступа

У realtime-канала нет HTTP-лога вида «URL + код статуса». Вам всё равно хочется знать: какой IP, какое соединение, какое событие только что обработали, сколько это заняло. Использование `@aomex/access-log` для WebSocket такое: после того как цепочка обработки **входящего сообщения** закончилась (включая исключение), пишется одна строка.

Эта страница говорит только про запись на `WebsocketApp`. Журнал HTTP-запросов — на странице [журнал доступа (Web)](/ru/web/middleware/access-log). Две схемы не смешивайте в одном `mount`.

Сначала по странице [вход приложения](/ru/websocket/) доведите соединение и хотя бы одно событие Channel до запуска. В проекте уже есть `logger`: middleware журнала доступа само пишет в указанный вами выход, ошибки уровня приложения по-прежнему идут в `logger`, переданный при создании.

## Установка

В корне проекта:

```bash
pnpm add @aomex/access-log
```

Использование для WebSocket импортируется из подпути: `@aomex/access-log/websocket`. Не ищите `websocketAccessLog` в корневом входе пакета.

## Повесить перед channels

Положите `websocketAccessLog()` в `mount` в `src/ws.ts` и поставьте его **перед** `channels('./src/channels')`. Тогда строка появится после того, как бизнес закончился (или упал посередине). Если повесить после Channel, результата обработки, который вы хотите видеть, в логе не будет.

```typescript
// src/ws.ts
import { websocketAccessLog } from '@aomex/access-log/websocket';
import { WebsocketApp, channels } from '@aomex/websocket';
import { WsTransport } from '@aomex/websocket-ws-transport';
import { logger } from '@/services/logger.service';

export const ws = new WebsocketApp({
  logger,
  language: { mode: 'fixed', language: 'ru-RU' },
  transport: new WsTransport(),
  mount: [
    websocketAccessLog(), // [!code highlight]
    channels('./src/channels'),
  ],
});
```

Если ничего не настраивать, по умолчанию пишется в консоль: IP, id соединения, имя события, длительность. Запустите HTTP-вход, из браузера подключитесь способом со страницы [вход приложения](/ru/websocket/) и отправьте `ping`. В терминале появится что-то вроде:

```text
127.0.0.1  <длинный id соединения>  ping  2ms
```

Точная длительность каждый раз другая. Коды цвета в части терминалов выглядят серыми / жирными. При перенаправлении в файл могут появиться escape-последовательности — это стиль консольного вывода.

Если повесить **после** `channels()`, многие сообщения уже обработаны к моменту лога, длительность и факт входа в бизнес не совпадут.

## Сменить формат

`format` — шаблон одной строки. Плейсхолдеры берите из `WebsocketAccessLogToken`, не пишите скобки руками: их легко перепутать. Доступные плейсхолдеры:

| Токен | Что печатается |
| --- | --- |
| `WebsocketAccessLogToken.ip` | IP клиента на рукопожатии |
| `WebsocketAccessLogToken.clientId` | id этого соединения |
| `WebsocketAccessLogToken.event` | имя входящего события |
| `WebsocketAccessLogToken.duration` | длительность обработки этого сообщения |

По-прежнему в `src/ws.ts`:

```typescript
import {
  WebsocketAccessLogToken,
  websocketAccessLog,
} from '@aomex/access-log/websocket';

websocketAccessLog({
  format: [
    WebsocketAccessLogToken.event, // [!code highlight]
    WebsocketAccessLogToken.clientId,
    WebsocketAccessLogToken.duration,
  ].join(' '),
}),
```

Снова отправьте `ping`: строка в терминале станет «имя события, id соединения, длительность» и больше не будет начинаться с IP.

## Писать в файл

По умолчанию пишется только консоль. Чтобы сохранять на диск, передайте `transports`. `FileTransport` берётся из `@aomex/logger`; если каталога нет, он создаётся сам. Другие выходы — на странице [логгер](/ru/core/logger).

```typescript
import { websocketAccessLog } from '@aomex/access-log/websocket';
import { FileTransport } from '@aomex/logger';

websocketAccessLog({
  transports: [new FileTransport({ file: './logs/ws-access.log' })], // [!code highlight]
}),
```

После нескольких событий откройте `logs/ws-access.log` в корне проекта: там должны быть соответствующие строки. Если нужны и файл, и терминал, положите в массив и консольный выход, и файловый.

`file` можно ещё резать по дате, например `'./logs/ws/{year}-{month}-{day}.log'`.

## Добавить бизнес-поля

`customTokens` получает контекст этого входящего сообщения. Можно прочитать поля, которые раньше записали в `ctx.client.data`, и подставить их в `format`. В `format` пишите `[имя]`, оно соответствует ключу в `customTokens`.

Например после логина запомнить имя комнаты на соединении и вывести его в лог:

```typescript
import {
  WebsocketAccessLogToken,
  websocketAccessLog,
} from '@aomex/access-log/websocket';

websocketAccessLog({ // [!code focus:13]
  format: [
    WebsocketAccessLogToken.event,
    WebsocketAccessLogToken.clientId,
    '[room]',
    WebsocketAccessLogToken.duration,
  ].join(' '),
  customTokens: {
    room: (ctx) => {
      return String(ctx.client.data['room'] ?? '-');
    },
  },
}),
```

Если `client.data['room']` ещё не записан, в этой колонке будет `-`. После успешного входа в комнату в Channel присвойте значение `ctx.client.data['room']`, иначе в логе всегда будет `-`.

## Временно выключить

Если перед приложением уже есть лог шлюза, или локально мешает шум, используйте один из двух вариантов. Middleware просто пропускает дальше и не пишет ни одной строки:

```typescript
websocketAccessLog({ disabled: true });
```

```typescript
websocketAccessLog({ transports: [] });
```

`disabled` по умолчанию `false`.

## Эта строка про входящее сообщение

Она записывает каждое входящее сообщение, а не само установление или обрыв соединения. Если только подключиться и не отправить ни одного события, строки бизнес-события по умолчанию не появится. Если обработчик бросает исключение, строка всё равно пишется — так удобнее сверять длительность. Подходит, чтобы смотреть распределение событий и медленную обработку. Операции вроде оформления заказа или смены прав не стоит считать аудитом только по этой строке: для них пишите отдельный бизнес-лог.

Настоящий IP зависит от `proxyIP` на Web-приложении. Если за обратным прокси все адреса стали адресом шлюза, сначала настройте IP прокси во [входе Web-приложения](/ru/web/).

Если сообщения шлют слишком часто, дальше смотрите [ограничение запросов](/ru/websocket/rate-limit).
