---
outline: deep
---

# Логирование

После запуска программы нужно знать, что только что произошло: старт удался, оплата упала, база не подключилась. `Logger` пишет эти записи туда, куда ты укажешь. Через `new Logger({ transports })` объявляешь, куда бить логи, затем передаёшь **тот же экземпляр** в `logger` у Web / Console / WebSocket. Если проект уже поднят через [быструю установку](/ru/starting/installation), скаффолд обычно уже содержит `src/services/logger.service.ts`.

## Установи и заведи минимальный выход

Выполни из корня проекта:

```bash
pnpm add @aomex/logger @aomex/common
```

**Создай** (или открой) `src/services/logger.service.ts`. Сначала консоль + файл на этой машине; позже можно включить очистку стека, Sentry и Telegram:

```typescript
// src/services/logger.service.ts
import { Logger, ConsoleTransport, FileTransport } from '@aomex/logger';

export const logger = new Logger({
  transports: [ // [!code focus:7]
    { transport: new ConsoleTransport(), level: 'debug' },
    {
      transport: new FileTransport({ file: './logs/app.log' }),
      level: 'warn',
    },
  ],
});
```

Если `transports` не передать, по умолчанию `[]`, и ничего не пишется.

## Повесь на WebApp и пиши из бизнеса

`WebApp` / `ConsoleApp` / `WebsocketApp` должны получить ту же `logger`. Открой `src/web.ts`:

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code highlight]
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});

app.listen(3000);

logger.info('Сервис готов');
```

Бизнес-код напрямую делает `import { logger } from '@/services/logger.service'`. `ctx.logger` внутри обработки запроса — та же ссылка, для стороннего middleware и middleware приложения (когда есть только ctx). Обе стороны пишут одинаково.

Запуск:

```bash
pnpm start
```

В терминале должно появиться примерно `[info] 2026-12-25 13:00:00 Сервис готов`. Затем намеренно запиши `logger.warn('Диск почти полон')`: в `./logs/app.log` тоже появится эта строка (у файлового выхода level `warn`, поэтому `info` в этот файл не попадёт).

## Уровни и сигнатуры

У каждой строки лога есть **level**. От шумного к тихому: trace → debug → info → warn → error → fatal. `level` на выходе решает, насколько шумная строка попадёт в этот канал. Если `level` не задан, включены все шесть уровней. Фреймворк не выключает уровни по `NODE_ENV`.

- `trace` / `debug` / `info`: только текст, аргумент — строка
- `warn` / `error` / `fatal`: можно только текст, либо `(err)` или `(err, message)`. `err` имеет тип `unknown` (включая значение из `catch`) и сериализуется в `exception`
- Структурированные поля — через [withBindings](#контекст-запроса-withbindings) ниже; не дописывай объекты после `info`
- Методы записи синхронные (возвращают `void`), `await` не нужен. Когда перед выходом процесса нужно дождаться очереди, вызови `await logger.flush()`

```typescript
import { logger } from '@/services/logger.service';

logger.trace('Вошли в ветку оплаты');
logger.debug('cart=3 items');
logger.info('Сервис готов');
logger.warn('Мало остатков');
logger.error(err, 'Оплата не удалась');
logger.fatal(err, 'База недоступна, готовимся выйти');
```

Долго держать debug / trace в проде тяжело и для горячего пути, и для диска. Бизнес-сбои — error; fatal оставляй на нездоровый процесс.

Когда один выход должен брать warn～error и не засоряться fatal, используй диапазон. `{ min }` — этот уровень и выше; `{ max }` — этот уровень и ниже; оба конца вместе — закрытый диапазон:

```typescript
import { FileTransport } from '@aomex/logger';

{
  transport: new FileTransport({ file: './logs/app.log' }),
  level: { min: 'warn', max: 'error' }, // [!code highlight]
}
```

Чтобы брать один уровень и всё выше, пиши имя уровня, например `level: 'info'`.

Чтобы на время выключить выход (не открывать, не доставлять, не flush), поставь `disabled: true`. Среда без Sentry может отключить выход с DSN, не меняя остальную схему:

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

{
  transport: new SentryTransport({ dsn: process.env.SENTRY_DSN! }),
  level: 'error',
  disabled: process.env.SENTRY_OFF === '1', // [!code highlight]
}
```

## Дождись записи логов: flush

`logger.info(...)` сначала попадает в очередь в памяти, потом пишется в каждый выход. Когда тест закончился или твой скрипт собирается выйти, вызови `flush` и дождись, пока очередь и внутренние буферы выходов будут записаны:

```typescript
import { logger } from '@/services/logger.service';

logger.info('Задача завершена');
await logger.flush();
```

Если повешен `WebApp` / `ConsoleApp`, остановка сама сбрасывает очередь. Если ты сам сделал `new Logger` и не идёшь через App, перед выходом вызови `flush` вручную.

## Очистка стека: cleanStack

`logger.error(err)` / `fatal(err)` пишут исключение в `exception` (включая `stack` и цепочку `cause`). Сырой стек часто содержит кадры ядра Node и длинные пути `node_modules`, которые трудно читать в консоли и на диске.

Когда `cleanStack` включён, эти `stack` (включая `cause`) чистятся при записи: кадры ядра Node всегда отбрасываются; по умолчанию отбрасываются и кадры, чей путь содержит `node_modules`, а пути внутри проекта становятся относительными (домашний каталог сокращается до `~`). По умолчанию `false`, сырой стек остаётся. `true` и `{}` эквивалентны.

Для бизнес-стека в проде чаще всего просто `true`:

```typescript
import { ConsoleTransport, Logger } from '@aomex/logger';

export const logger = new Logger({
  transports: [{ transport: new ConsoleTransport(), level: 'error' }], // [!code focus:3]
  cleanStack: true,
});
```

После `logger.error(err, 'Оплата не удалась')` в `exception.stack` обычно остаются только кадры из твоего репозитория, пути относительно корня проекта.

Чтобы оставить кадры зависимостей (разбор сторонней библиотеки) или отбросить кадры артефактов сборки по ключевым словам пути, передай объект:

```typescript
import { ConsoleTransport, Logger } from '@aomex/logger';

export const logger = new Logger({
  transports: [{ transport: new ConsoleTransport(), level: 'error' }],
  cleanStack: {
    nodeModules: false, // [!code focus:4]
    exclude: ['dist/vendor', '.pnpm'],
    pretty: true,
    basePath: process.cwd(),
  },
});
```

| Опция | Что делает | По умолчанию |
| --- | --- | --- |
| `nodeModules` | отбрасывать кадры, чей путь содержит `node_modules` | `true` |
| `exclude` | дополнительные ключевые слова пути; совпадение отбрасывает кадр (складывается со строкой выше) | `[]` |
| `pretty` | `file://` в обычный путь, домашний каталог в `~` | `true` |
| `basePath` | срезать этот префикс и сделать путь относительным; `false` — не относительный | `process.cwd()` |

При `pretty: false` `file://` и домашний каталог не переписываются, но пути всё ещё могут стать относительными относительно `basePath`.

## Сначала выбери выходы

| Выход | Пакет | Когда использовать |
| --- | --- | --- |
| [ConsoleTransport](#consoletransport) | `@aomex/logger` | локальная разработка, stdout контейнера |
| [FileTransport](#filetransport) | `@aomex/logger` | запись на диск, файлы по дню / уровню |
| [StreamTransport](#streamtransport) | `@aomex/logger` | любой Writable (тесты, пайпы) |
| [WebhookTransport](#webhooktransport) | `@aomex/logger` | POST на свой HTTP-хук |
| [CustomTransport](#customtransport) | `@aomex/logger` | своя очередь / БД / SDK вендора |
| [SentryTransport](#sentrytransport) | `@aomex/logger-sentry-transport` | error в Sentry |
| [TelegramTransport](#telegramtransport) | `@aomex/logger-telegram-transport` | fatal будит человека |

Частая прод-сборка: консоль info + файл warn + Sentry error + Telegram fatal. Каждый выход ставит свой `level`. Ниже — как настроить каждый.

### ConsoleTransport

Пишет в терминал. Минимальная подвеска на Logger:

```typescript
{ transport: new ConsoleTransport(), level: 'debug' }
```

`format` по умолчанию `'text'`. Когда пайплайн сборщика хочет один JSON на строку (NDJSON), поставь `'json'`. В режиме `text` цвет по умолчанию следует цветовому окружению Node (`FORCE_COLOR` / `NO_COLOR` / `NODE_DISABLE_COLORS` / является ли целевой поток TTY); `json` по умолчанию без цвета. Для пайплайна сборщика без цвета:

```typescript
import { ConsoleTransport } from '@aomex/logger';

new ConsoleTransport({
  format: 'json', // [!code focus:2]
  colorize: false,
});
```

Если `output` не задан, `error` / `fatal` по умолчанию идут в stderr, остальное — в stdout. В контейнере, если всё должно быть в одном потоке (например собирать только stdout), зафиксируй `output`:

```typescript
import { ConsoleTransport } from '@aomex/logger';

new ConsoleTransport({
  format: 'json',
  output: process.stdout, // [!code highlight]
});
```

`colors` передавай, когда хочешь поменять цвет лишь нескольких уровней. `stderrLevels` меняй, когда warn тоже должен идти в stderr. Имена цветов совпадают с Node `styleText`, например `'cyan'`, `'yellowBright'`:

```typescript
import { ConsoleTransport } from '@aomex/logger';

new ConsoleTransport({
  colors: { info: 'cyan', warn: 'yellowBright' },
  stderrLevels: ['warn', 'error', 'fatal'], // [!code highlight]
});
```

После установки `output` разделение по `stderrLevels` игнорируется. Обычно `stdout` / `stderr` не трогают; в тестах их передают, когда подменяют поток заглушкой.

### FileTransport

Дописывает в локальный файл; отсутствующие каталоги создаются. Без `file` путь по умолчанию `./logs/{year}-{month}-{day}/{level}.log`. `format` по умолчанию `'text'`.

Один фиксированный файл:

```typescript
import { FileTransport } from '@aomex/logger';

{
  transport: new FileTransport({ file: './logs/app.log' }),
  level: 'warn',
}
```

Без опций, путь по умолчанию с разбиением по дню и уровню:

```typescript
import { FileTransport } from '@aomex/logger';

new FileTransport();
```

Разбить файлы по дню и уровню через плейсхолдеры `{year}` / `{month}` / `{day}` / `{level}`:

```typescript
import { FileTransport } from '@aomex/logger';

new FileTransport({
  file: './logs/{year}-{month}-{day}/{level}.log', // [!code highlight]
  format: 'json',
});
```

При большом трафике, если резать по часу или даже минуте, добавь `{hour}` / `{minute}` / `{second}`:

```typescript
import { FileTransport } from '@aomex/logger';

new FileTransport({
  file: './logs/{year}-{month}-{day}-{hour}/{level}.log', // [!code highlight]
  format: 'json',
});
```

Когда путь нужно посчитать из записи, передай функцию:

```typescript
import { FileTransport } from '@aomex/logger';

new FileTransport({
  file: (log) => { // [!code highlight]
    return `./logs/${log.level}/${log.timestamp.toISOString().slice(0, 10)}.log`;
  },
  format: 'json',
});
```

Для [Fluent Bit](https://docs.fluentbit.io/) и похожих сборщиков используй `format: 'json'` (по одной строке). Ужесточить права можно через `fileMode` / `dirMode` (режимы файлов Node, например `0o640` — владелец читает и пишет, группа читает):

```typescript
import { FileTransport } from '@aomex/logger';

new FileTransport({
  file: './logs/app.log',
  format: 'json',
  fileMode: 0o640, // [!code highlight]
  dirMode: 0o750,
});
```

Без этих двух действуют системные права по умолчанию.

### StreamTransport

Пишет в любой Node `Writable` (заглушка в юнит-тестах, пайп процесса). `stream` обязателен; `format` по умолчанию `'text'`.

```typescript
import { PassThrough } from 'node:stream';
import { StreamTransport } from '@aomex/logger';

const sink = new PassThrough();
new StreamTransport({
  stream: sink, // [!code highlight]
  format: 'json',
});
```

В тестах можно прочитать из `sink` только что записанную строку и проверить формат.

### WebhookTransport

[Webhook](https://en.wikipedia.org/wiki/Webhook) при событии POST-ит содержимое по HTTP на указанный адрес. Удобно для своего входа алертов или Incoming Webhook чат-бота. `url` обязателен; `method` по умолчанию `'POST'`; `format` по умолчанию `'json'`.

Минимальное использование:

```typescript
import { WebhookTransport } from '@aomex/logger';

new WebhookTransport({
  url: process.env.ALERT_WEBHOOK_URL!,
});
```

`url` может быть и объектом `URL`. Аутентификация, больший таймаут или тело под протокол другой стороны:

```typescript
import { WebhookTransport } from '@aomex/logger';

new WebhookTransport({
  url: process.env.ALERT_WEBHOOK_URL!, // [!code focus:9]
  method: 'POST',
  headers: { Authorization: `Bearer ${process.env.HOOK_TOKEN}` },
  timeoutMs: 60_000,
  format: (log) => {
    return JSON.stringify({
      text: `[${log.level}] ${log.message}`,
    });
  },
});
```

`timeoutMs` по умолчанию `30_000`; для медленного хука увеличь. `format` может быть и `'text'` / `'json'`. Если сам не задал `Content-Type`, эти два варианта подставят его. Не-2xx от другой стороны или превышение `timeoutMs` валят эту одну строку; другие выходы не страдают.

### CustomTransport

Своя логика consume: класть логи в самодельную очередь, писать в базу или вызывать SDK вендора. На `this` внутри колбэка можно вызвать `formatLog` / `dateToString`.

```typescript
import { CustomTransport } from '@aomex/logger';

new CustomTransport({
  async consume(log) {
    await myQueue.push(this.formatLog(log, 'json')); // [!code highlight]
  },
});
```

Один сбой обычно не блокирует другие выходы. Когда нужно открыть соединение, сбросить буферы и освободить ресурсы при остановке, наследуй `Transport` и реализуй `consume`, плюс необязательные `onInit` / `flush` / `onDestroy`:

```typescript
import { Transport, type LogRecord } from '@aomex/logger';

class QueueTransport extends Transport {
  override async onInit(): Promise<void> {
    await myQueue.connect();
  }

  override async consume(log: LogRecord): Promise<void> {
    await myQueue.push(this.formatLog(log, 'json'));
  }

  override async flush(): Promise<void> {
    await myQueue.flush();
  }

  override async onDestroy(): Promise<void> {
    await myQueue.close();
  }
}
```

### SentryTransport

[Sentry](https://docs.sentry.io/platforms/javascript/guides/node/) — сервис мониторинга ошибок: исключения и контекст собираются на веб-странице, удобно разбирать по версии и по пользователю. Скопируй **DSN** (адрес отправки) из настроек проекта Sentry, положи в переменную окружения и не коммить. Как читать секреты: [переменные окружения](/ru/core/env).

```bash
pnpm add @aomex/logger-sentry-transport
```

При конструировании передай `dsn`, чтобы инициализировать SDK. Level лучше не ниже `error`.

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

{
  transport: new SentryTransport({
    dsn: process.env.SENTRY_DSN!, // [!code highlight]
  }),
  level: 'error',
}
```

Увеличь `flushTimeout` (миллисекунды, по умолчанию `2000`), когда при остановке нужно дождаться отправки. Он действует на ожидание в `logger.flush()` и при уничтожении во время остановки:

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

new SentryTransport({
  dsn: process.env.SENTRY_DSN!,
  flushTimeout: 5_000, // [!code highlight]
});
```

`dataCollection` управляет тем, какие данные SDK собирает сам (Cookie, тело запроса и т.д.). Опущен или `false`: сбор выключен (по умолчанию у этого пакета); `true`: следовать открытой политике `@sentry/node`; объект: стартовать с «всё выключено» и включить отдельные пункты.

Выключить сбор (то же, что опустить):

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

new SentryTransport({
  dsn: process.env.SENTRY_DSN!,
  dataCollection: false,
});
```

Полностью следовать умолчаниям SDK (соберёт больше данных запроса; в проде осторожно):

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

new SentryTransport({
  dsn: process.env.SENTRY_DSN!,
  dataCollection: true, // [!code highlight]
});
```

Включить только Cookie, остальное оставить выключенным:

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

new SentryTransport({
  dsn: process.env.SENTRY_DSN!,
  dataCollection: { cookies: true }, // [!code highlight]
});
```

Если DSN неверный, error-логи не дойдут до панели Sentry; локальный консольный выход по-прежнему печатает как обычно.

### TelegramTransport

[Telegram Bot](https://core.telegram.org/bots/tutorial) создают через `@BotFather` и получают `botToken`; добавь бота в группу и используй `chatId` группы. Подходит, когда процесс умирает и нужно разбудить человека; не вешай на это кучу warn.

```bash
pnpm add @aomex/logger-telegram-transport
```

`botToken` / `chatId` обязательны. `chatId` может быть строкой или числом.

```typescript
import { TelegramTransport } from '@aomex/logger-telegram-transport';

{
  transport: new TelegramTransport({
    botToken: process.env.TG_BOT_TOKEN!,
    chatId: process.env.TG_CHAT_ID!,
  }),
  level: 'fatal', // [!code highlight]
}
```

Общий таймаут запроса (включая ожидание автоматических повторов) — `timeout`, по умолчанию `120_000` миллисекунд. Тело по умолчанию: `[level] время`, message, необязательные bindings / exception. Чтобы совпасть с вашим шаблоном алерта, передай `format`:

```typescript
import { TelegramTransport } from '@aomex/logger-telegram-transport';

new TelegramTransport({
  botToken: process.env.TG_BOT_TOKEN!,
  chatId: process.env.TG_CHAT_ID!,
  timeout: 180_000,
  format: (log) => { // [!code highlight]
    return `🚨 ${log.level.toUpperCase()}\n${log.message}`;
  },
});
```

У одного сообщения Telegram есть лимит длины; лишнее обрежется. Если token или chatId неверны, fatal никого не разбудит; сначала на локальной консоли убедись, что сам лог печатается.

#### Склейка спама: dedupe

По умолчанию каждая строка уходит сразу. Когда один и тот же fatal за короткое время засыпает группу, включи `dedupe`.

Самое простое: `dedupe: true` — окно по умолчанию **60 секунд** (`60_000` миллисекунд), отпечаток — `level` + `message` + `exception` (bindings не входят). Совпадающие отпечатки в окне становятся одним сообщением: первая строка по-прежнему полное тело; следующие сначала дописывают строку «ещё N раз» (язык следует `language` приложения), затем по одной ISO-время и bindings (если есть). Строка счётчика стоит над списком времён, поэтому её видно, даже если сообщение обрезано.

```typescript
import { TelegramTransport } from '@aomex/logger-telegram-transport';

new TelegramTransport({
  botToken: process.env.TG_BOT_TOKEN!,
  chatId: process.env.TG_CHAT_ID!,
  dedupe: true, // [!code highlight]
});
```

Чтобы сменить окно или включить часть bindings в отпечаток (чтобы «та же ошибка, другой requestId» не разъехалась в бесчисленные строки, или наоборот обязательно разделить по пользователю), передай объект:

```typescript
import { TelegramTransport } from '@aomex/logger-telegram-transport';

new TelegramTransport({
  botToken: process.env.TG_BOT_TOKEN!,
  chatId: process.env.TG_CHAT_ID!,
  dedupe: {
    interval: 120_000, // [!code focus:6]
    fingerprint: (log) => {
      return `${log.level}:${log.message}`;
    },
  },
});
```

`bindingKeys` по умолчанию в отпечаток не входят. Когда нужно, пиши `'all'` или массив имён ключей, например `bindingKeys: ['service', 'region']`. Свой `fingerprint` имеет приоритет; дописывать ли bindings по-прежнему решает `bindingKeys`.

| Опция | Что делает | По умолчанию (при `dedupe: true`) |
| --- | --- | --- |
| `interval` | окно склейки (миллисекунды) | `60_000` |
| `bindingKeys` | входят ли / как входят bindings в отпечаток: `'all'` или массив имён | не входят |
| `fingerprint` | своя функция отпечатка | по level + message + exception |

`dedupe: false` или отсутствие поля — оба значат немедленную отправку:

```typescript
import { TelegramTransport } from '@aomex/logger-telegram-transport';

new TelegramTransport({
  botToken: process.env.TG_BOT_TOKEN!,
  chatId: process.env.TG_CHAT_ID!,
  dedupe: false,
});
```

При включённом `dedupe` сообщения остаются в памяти, пока окно не закончится. Перед остановкой дай App завершить shutdown или вызови `await logger.flush()`, иначе последние строки могут не уйти.

## Собери несколько выходов

Сложи куски выше в один `Logger` и режь по уровням; в проде часто сразу включают `cleanStack`:

```typescript
// src/services/logger.service.ts
import { Logger, ConsoleTransport, FileTransport } from '@aomex/logger';
import { SentryTransport } from '@aomex/logger-sentry-transport';
import { TelegramTransport } from '@aomex/logger-telegram-transport';

export const logger = new Logger({ // [!code focus:21]
  cleanStack: true,
  transports: [
    { transport: new ConsoleTransport(), level: 'info' },
    {
      transport: new FileTransport({ file: './logs/app.log', format: 'json' }),
      level: 'warn',
    },
    {
      transport: new SentryTransport({ dsn: process.env.SENTRY_DSN! }),
      level: 'error',
    },
    {
      transport: new TelegramTransport({
        botToken: process.env.TG_BOT_TOKEN!,
        chatId: process.env.TG_CHAT_ID!,
        dedupe: true,
      }),
      level: 'fatal',
    },
  ],
});
```

Можно оставить только файл и отдать его Fluent Bit или похожему сборщику. Если переменной окружения нет, соответствующий выход упадёт при первой записи; локально можно сначала оставить Console + File.

## Контекст запроса: withBindings

При разборе нужно знать, к какому запросу относится строка: ближе к началу Web mount оберни `next()`, и логи ниже по цепочке сами получат поля. Вложенные вызовы сливаются с внешним слоем; при одинаковом ключе побеждает внутренний. `withBindings` всегда возвращает `Promise`.

**Создай** `src/middleware/bind-request-log.ts`:

```typescript
// src/middleware/bind-request-log.ts
import { middleware } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const bindRequestLog = middleware.web(async (ctx, next) => {
  const requestId =
    ctx.request.headers['x-request-id']?.toString() || crypto.randomUUID();

  await logger.withBindings( // [!code highlight]
    {
      requestId,
      method: ctx.request.method,
      path: ctx.request.pathname,
    },
    async () => {
      await next();
    },
  );
});
```

Повесь в `mount` у `src/web.ts`, перед бизнес-маршрутами:

```typescript
import { bindRequestLog } from '@/middleware/bind-request-log';
import { httpAccessLog } from '@aomex/access-log';
import { routers } from '@aomex/web';

mount: [
  bindRequestLog, // [!code highlight]
  httpAccessLog(),
  routers('./src/routers'),
],
```

После аутентификации добавь `userId` (сливается с внешним слоем):

```typescript
await logger.withBindings({ userId: ctx.auth.bearer.data.id }, async () => {
  await next();
});
```

Чтобы прочитать поля, уже повешенные на текущий запрос (например переслать их в заголовок исходящего HTTP), используй `bindings()`. Без контекста получишь пустой объект; возвращается поверхностная копия, правка не влияет на последующие логи:

```typescript
import { logger } from '@/services/logger.service';

const current = logger.bindings();
logger.info(`Текущий requestId=${String(current.requestId ?? '')}`);
```

После одного запроса в консоли или JSON-логах должен быть виден `requestId`. Console / Cron используют ту же `logger`.

`withBindings` должен обернуть `await next()` внутри колбэка, иначе логи ниже могут оказаться не в том же контексте.

HTTP-тайминг одной строкой — на странице [лог доступа](/ru/web/middleware/access-log), он дополняет уровневые выходы. Рукописный middleware: [middleware](/ru/core/middleware).
