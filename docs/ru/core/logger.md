---
outline: deep
---

# Логгер

Объявите назначения через `new Logger({ transports })` и передайте **тот же экземпляр** в `logger` Web / Console / WebSocket. Первый лог — ленивое подключение; при остановке — уничтожение через внутренний `registerLifecycle`.

```bash
pnpm add @aomex/logger
```

Начните с минимальной связки (локальная консоль + файл), затем по необходимости добавьте cleanStack, Sentry или Telegram:

```typescript
// src/services/logger.service.ts
import { Logger, ConsoleTransport, FileTransport } from '@aomex/logger';

export const logger = new Logger({
  // [!code focus:8]
  transports: [
    { transport: new ConsoleTransport(), level: 'debug' },
    {
      transport: new FileTransport({ file: './logs/app.log' }),
      level: 'warn', // [!code highlight]
    },
  ],
});
```

```typescript
import { WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

new WebApp({
  logger, // [!code highlight]
  language: { mode: 'fixed', language: 'ru-RU' },
  proxyIP: { mode: 'detect' },
});

logger.info('Сервис готов');
logger.error(err, 'Ошибка оплаты');
```

В бизнес-коде достаточно `import { logger } from '@/services/logger.service'`. `ctx.logger` — **та же ссылка** для **стороннего middleware** и **middleware внутри app**, когда есть только `ctx`; поведение одинаковое.

## Уровни и сигнатуры

У каждой записи есть **level**: шум растёт от trace к fatal. `level` каждого transport решает, насколько «громкое» сообщение попадёт в этот канал.

- trace / debug / info: только текст `(message)`
- warn / error / fatal: `(message)` или `(err)` / `(err, message)` — `err` имеет тип `unknown` (включая значения из `catch`), сериализуется в `exception`
- Структурированные поля — через [withBindings](#контекст-запроса-withbindings); не дописывайте объекты к `info`
- `level` канала может быть одним уровнем или диапазоном `{ min, max }`

От самого шумного к тихому: trace → debug → info → warn → error → fatal.

Методы логирования **синхронны** (возвращают `void`); `await` не нужен. Перед остановкой процесса, когда нужно опустошить очередь: `await logger.flush()`.

::: warning
Постоянный debug / trace в production бьёт по горячим путям и диску. Ошибки бизнеса — `error`, `fatal` — когда процесс нездоров; не помечайте каждый сбой как fatal. Фреймворк **не** отключает уровни по `NODE_ENV` — полагайтесь на `level` каждого transport.
:::

```typescript
import { logger } from '@/services/logger.service';

logger.info('Сервис готов');
logger.error(err, 'Ошибка оплаты');
logger.fatal(err, 'База недоступна, завершаем работу');
```

Когда канал должен брать warn–error, но не заливать fatal, используйте диапазон:

```typescript
{
  transport: new FileTransport({ file: './logs/app.log' }),
  level: { min: 'warn', max: 'error' }, // [!code highlight]
},
```

Временно отключить канал (без `onInit`, доставки и `flush`): `disabled: true`:

```typescript
{
  transport: new SentryTransport({ dsn: process.env.SENTRY_DSN! }),
  level: 'error',
  disabled: process.env.SENTRY_OFF === '1', // [!code highlight]
},
```

## Очистка стека cleanStack

`logger.error(err)` / `fatal(err)` пишут исключение в `exception` (включая `stack` и цепочку `cause`). Сырой stack часто смешан с внутренностями Node и длинными путями `node_modules`, его трудно читать в консоли и в файле.

При включённом **`cleanStack`** эти `stack` (включая `cause`) очищаются **в момент записи**: кадры Node всегда убираются; по умолчанию убираются кадры с `node_modules` в пути, пути внутри проекта укорачиваются относительно корня (домашний каталог → `~`). По умолчанию `false` — сырой stack.

В production, когда важны только кадры приложения, часто ставят `true`:

```typescript
export const logger = new Logger({
  // [!code focus:6]
  transports: [{ transport: new ConsoleTransport(), level: 'error' }],
  cleanStack: true, // [!code highlight]
});

logger.error(err, 'Ошибка оплаты');
// в exception.stack обычно остаются только кадры вашего репозитория, пути относительно корня
```

Чтобы **сохранить стеки зависимостей** (отладка сторонних библиотек) или отбросить кадры по ключевым словам в пути (артефакты сборки), передайте объект:

```typescript
export const logger = new Logger({
  transports: [{ transport: new ConsoleTransport(), level: 'error' }],
  cleanStack: {
    // [!code focus:5]
    nodeModules: false, // оставить кадры node_modules
    exclude: ['dist/vendor', '.pnpm'], // путь содержит ключевое слово — кадр отбрасывается
    pretty: true, // по умолчанию true: file:// → обычный путь, дом → ~
    basePath: process.cwd(), // по умолчанию cwd; false — абсолютные пути
  },
});
```

| Опция         | Назначение                                                           | По умолчанию    |
| ------------- | -------------------------------------------------------------------- | --------------- |
| `nodeModules` | Убирать кадры с `node_modules` в пути                                | `true`          |
| `exclude`     | Доп. ключевые слова в пути; совпавшие кадры отбрасываются            | `[]`            |
| `pretty`      | `file://` в обычный путь, дом в `~`                                  | `true`          |
| `basePath`    | Обрезать этот префикс для относительных путей; `false` — не относить | `process.cwd()` |

Только очистка с остальным по умолчанию: `cleanStack: true` эквивалентно `cleanStack: {}`.

## Сначала выберите каналы

| Канал                                   | Пакет                              | Когда использовать                      |
| --------------------------------------- | ---------------------------------- | --------------------------------------- |
| [ConsoleTransport](#consoletransport)   | `@aomex/logger`                    | Локальная разработка, stdout контейнера |
| [FileTransport](#filetransport)         | `@aomex/logger`                    | На диск, разбивка по дню/уровню         |
| [StreamTransport](#streamtransport)     | `@aomex/logger`                    | Любой Writable (тесты, pipe)            |
| [WebhookTransport](#webhooktransport)   | `@aomex/logger`                    | HTTP на свой webhook                    |
| [CustomTransport](#customtransport)     | `@aomex/logger`                    | Своя очередь / БД / SDK вендора         |
| [SentryTransport](#sentrytransport)     | `@aomex/logger-sentry-transport`   | error в Sentry                          |
| [TelegramTransport](#telegramtransport) | `@aomex/logger-telegram-transport` | fatal — разбудить людей                 |

Типичный production: консоль info, файл warn, Sentry error, Telegram fatal. Задавайте `level` по каналам, а не один канал на весь шум. Ниже — настройка каждого.

---

### ConsoleTransport

Пишет в терминал. Для формата `text` цвет по умолчанию как у Node (`FORCE_COLOR` / `NO_COLOR` / `NODE_DISABLE_COLORS` / TTY ли целевой поток); явный `colorize` важнее. Для пайплайнов сбора NDJSON — `format: 'json'` (у json цвет по умолчанию выключен).

Минимальное подключение к `Logger`:

```typescript
{ transport: new ConsoleTransport(), level: 'debug' },
```

Сбор через pipe, без цветов:

```typescript
new ConsoleTransport({
  // [!code focus:3]
  format: 'json',
  colorize: false,
});
```

Без `output` error / fatal идут в stderr, остальное в stdout. В контейнере, если нужен **один поток** (например только stdout), зафиксируйте `output`:

```typescript
new ConsoleTransport({
  format: 'json',
  output: process.stdout, // [!code highlight]
});
```

Переопределить цвета уровней — `colors`; отправить warn в stderr — `stderrLevels`:

```typescript
new ConsoleTransport({
  colors: { info: 'cyan', warn: 'yellowBright' },
  stderrLevels: ['warn', 'error', 'fatal'], // [!code highlight]
});
```

При заданном `output` разделение по `stderrLevels` игнорируется.

### FileTransport

Дозапись в локальные файлы; каталоги создаются автоматически. Без `file` по умолчанию `./logs/{year}-{month}-{day}/{level}.log`.

Один фиксированный файл:

```typescript
{
  transport: new FileTransport({ file: './logs/app.log' }),
  level: 'warn',
},
```

По дню и уровню — плейсхолдеры `{year}` / `{month}` / `{day}` / `{level}`:

```typescript
new FileTransport({
  file: './logs/{year}-{month}-{day}/{level}.log', // [!code highlight]
  format: 'json',
});
```

Большой поток — добавьте `{hour}` / `{minute}` / `{second}`:

```typescript
new FileTransport({
  file: './logs/{year}-{month}-{day}-{hour}/{level}.log', // [!code highlight]
  format: 'json',
});
```

Динамический путь из записи лога — функция:

```typescript
new FileTransport({
  file: (log) => {
    return `./logs/${log.level}/${log.timestamp.toISOString().slice(0, 10)}.log`;
  },
  format: 'json',
});
```

Для Fluent Bit и аналогов — `format: 'json'` (одна строка NDJSON на лог). Ужесточить права — `fileMode` / `dirMode` (Node `Mode`, например `0o640`):

```typescript
new FileTransport({
  file: './logs/app.log',
  format: 'json',
  fileMode: 0o640, // [!code highlight]
  dirMode: 0o750,
});
```

### StreamTransport

Пишет в любой Writable (поддельный поток в тестах, pipe процесса). `stream` обязателен; `format` по умолчанию text.

```typescript
import { PassThrough } from 'node:stream';

const sink = new PassThrough();
new StreamTransport({
  stream: sink, // [!code highlight]
  format: 'json',
});
```

### WebhookTransport

HTTP на алертинг или свой ingest. `url` обязателен; method по умолчанию POST; `format` по умолчанию `json` (JSON-строка из `formatLog`).

Минимум:

```typescript
new WebhookTransport({
  url: process.env.ALERT_WEBHOOK_URL!, // [!code highlight]
});
```

Авторизация, больший timeout, body под протокол получателя:

```typescript
new WebhookTransport({
  // [!code focus:10]
  url: process.env.ALERT_WEBHOOK_URL!,
  method: 'POST',
  headers: { Authorization: `Bearer ${process.env.HOOK_TOKEN}` },
  timeoutMs: 60_000, // по умолчанию 30_000; для медленных hook увеличьте
  format: (log) => {
    return JSON.stringify({
      text: `[${log.level}] ${log.message}`,
    });
  },
});
```

`format` может быть `'text'` / `'json'`. Без своего `Content-Type` для этих двух заголовок подставляется автоматически.

### CustomTransport

Своя логика consume; на `this` доступны `formatLog` / `dateToString`.

```typescript
new CustomTransport({
  async consume(log) {
    // [!code highlight]
    await myQueue.push(this.formatLog(log, 'json'));
  },
});
```

Ошибка одной записи обычно не блокирует другие каналы. Для тонкого контроля наследуйте `Transport`.

### SentryTransport

```bash
pnpm add @aomex/logger-sentry-transport
```

При создании вызывается `Sentry.init` с `dsn`. DSN — в переменных окружения, не в репозитории. Уровень — не ниже error.

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

{
  transport: new SentryTransport({
    dsn: process.env.SENTRY_DSN!, // [!code highlight]
  }),
  level: 'error',
},
```

Перед остановкой, если нужно дождаться отправки, увеличьте **`flushTimeout`** (мс, по умолчанию `2000`) — действует на `Sentry.flush` при `logger.flush()` / teardown:

```typescript
new SentryTransport({
  dsn: process.env.SENTRY_DSN!,
  flushTimeout: 5_000, // [!code highlight]
});
```

**`dataCollection`** управляет автосбором SDK (cookies, тела запросов и т.д.). Пропуск или `false`: по документации сбор выключен; `true`: как открытость по умолчанию `@sentry/node`; объект: поверх «всё выкл» включить отдельные флаги:

```typescript
new SentryTransport({
  dsn: process.env.SENTRY_DSN!,
  dataCollection: { cookies: true }, // [!code highlight]
});
```

### TelegramTransport

```bash
pnpm add @aomex/logger-telegram-transport
```

Подходит, когда «процесс умирает — зовём людей»; не вешайте поток warn. `botToken` / `chatId` обязательны.

```typescript
import { TelegramTransport } from '@aomex/logger-telegram-transport';

{
  transport: new TelegramTransport({
    botToken: process.env.TG_BOT_TOKEN!,
    chatId: process.env.TG_CHAT_ID!,
  }),
  level: 'fatal', // [!code highlight]
},
```

**`timeout`** — полное время запроса с ожиданием auto-retry grammy; по умолчанию `120_000`. Тело по умолчанию: `[level] время`, message, опционально bindings / exception; под шаблон алертов — **`format`**:

```typescript
new TelegramTransport({
  botToken: process.env.TG_BOT_TOKEN!,
  chatId: process.env.TG_CHAT_ID!,
  timeout: 180_000,
  format: (log) => {
    // [!code highlight]
    return `🚨 ${log.level.toUpperCase()}\n${log.message}`;
  },
});
```

#### Слияние потока: dedupe

По умолчанию **каждая запись отправляется сразу**. Если один fatal сыпется короткими сериями и забивает чат, включите **`dedupe`**.

Проще всего: `dedupe: true` — окно по умолчанию **60 секунд**, отпечаток `level` + `message` + `exception` (**без** bindings). Одинаковый отпечаток в окне сливается: первая — полный текст; дальше строка «ещё N» на языке приложения, затем ISO-время и bindings (если есть) по каждому повтору. Строку счётчика ставят перед списком повторов, чтобы при обрезке длины в Telegram её было видно.

```typescript
new TelegramTransport({
  // [!code focus:6]
  botToken: process.env.TG_BOT_TOKEN!,
  chatId: process.env.TG_CHAT_ID!,
  dedupe: true, // interval по умолчанию 60_000
});
```

Изменить окно или включить часть bindings в отпечаток (чтобы «та же ошибка, другой requestId» не плодила десятки сообщений — или наоборот делить по пользователю) — объект:

```typescript
new TelegramTransport({
  botToken: process.env.TG_BOT_TOKEN!,
  chatId: process.env.TG_CHAT_ID!,
  dedupe: {
    // [!code focus:8]
    interval: 120_000, // слияние одного отпечатка за 2 минуты
    // по умолчанию bindings не в отпечатке; при необходимости:
    // bindingKeys: 'all',
    // bindingKeys: ['service', 'region'],
    fingerprint: (log) => {
      // свой отпечаток главнее; bindingKeys решает, добавлять ли bindings
      return `${log.level}:${log.message}`;
    },
  },
});
```

| Опция         | Назначение                                                   | По умолчанию (`dedupe: true`) |
| ------------- | ------------------------------------------------------------ | ----------------------------- |
| `interval`    | Окно слияния (мс)                                            | `60_000`                      |
| `bindingKeys` | Как включать bindings в отпечаток: `'all'` или массив ключей | не включать                   |
| `fingerprint` | Своя функция отпечатка                                       | level + message + exception   |

`dedupe: false` или отсутствие поля — немедленная отправка.

## Несколько каналов вместе

Соберите каналы в одном `Logger` и разведите по уровням; в production часто включают `cleanStack`:

```typescript
import { Logger, ConsoleTransport, FileTransport } from '@aomex/logger';
import { SentryTransport } from '@aomex/logger-sentry-transport';
import { TelegramTransport } from '@aomex/logger-telegram-transport';

// [!code focus:22]
export const logger = new Logger({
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

Можно оставить только файл и отдать пересылку Fluent Bit — приложение остаётся тоньше.

## Контекст запроса: withBindings

При разборе нужно знать «к какому запросу относится лог»: оберните `next()` в начале Web mount — нижестоящие логи подхватят поля.

```typescript
import { middleware } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const bindRequestLog = middleware.web(async (ctx, next) => {
  const requestId =
    ctx.request.headers['x-request-id']?.toString() || crypto.randomUUID();

  await logger.withBindings(
    // [!code highlight]
    {
      requestId,
      method: ctx.request.method,
      path: ctx.request.pathname,
    },
    next,
  );
});
```

```typescript
mount: [
  bindRequestLog, // [!code highlight]
  httpAccessLog(),
  routers('./src/routers'),
],
```

После auth добавьте userId (сливается с внешними bindings; при конфликте побеждает внутренний ключ):

```typescript
await logger.withBindings({ userId: ctx.auth.bearer.data.id }, next);
```

Console / Cron используют тот же `logger`. Перед остановкой или в конце тестов: `await logger.flush()`.

::: warning
withBindings должен оборачивать `await next()` в колбэке; иначе нижестоящие логи могут оказаться вне того же контекста.
:::

## Связанное

- [Слой сервисов](/ru/core/service)
- [Middleware](/ru/core/middleware)
- [Access log](/ru/web/middleware/access-log) (одна HTTP-строка с временем; дополняет каналы по уровням)
