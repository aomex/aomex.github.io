---
outline: deep
---

# Logger

After the program is running, you need to know what just happened: start succeeded, checkout failed, the database would not connect. `Logger` writes those records to the places you pick. You declare where logs go with `new Logger({ transports })`, then pass the **same instance** to `logger` on Web / Console / WebSocket. If you already started the project with [Quick start](/en/starting/installation), the scaffold usually already has `src/services/logger.service.ts`.

## Install and add a minimal output

Run from the project root:

```bash
pnpm add @aomex/logger @aomex/common
```

**Create** (or open) `src/services/logger.service.ts`. Start with local console + file; later you can turn on stack cleanup, Sentry, and Telegram:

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

If you omit `transports`, the default is `[]` and nothing is written.

## Hang it on WebApp and log from business code

`WebApp` / `ConsoleApp` / `WebsocketApp` all need the same `logger`. Open `src/web.ts`:

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code highlight]
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});

app.listen(3000);

logger.info('service ready');
```

Business code does `import { logger } from '@/services/logger.service'` directly. `ctx.logger` inside request handling is the same reference, for third-party middleware and in-app middleware (when you only have ctx). Both sides write the same way.

Start:

```bash
pnpm start
```

The terminal should print something like `[info] 2026-12-25 13:00:00 service ready`. Then log `logger.warn('disk almost full')` on purpose; `./logs/app.log` should contain that line too (the file transport’s level is `warn`, so `info` is not written to this file).

## Levels and signatures

Every log line has a **level**. From noisy to quiet: trace → debug → info → warn → error → fatal. The `level` on a transport decides how noisy a line must be to enter that channel. If `level` is omitted, all six levels are on. The framework does not turn levels off by `NODE_ENV`.

- `trace` / `debug` / `info`: take text only; the argument is a string
- `warn` / `error` / `fatal`: text only, or `(err)` or `(err, message)`. `err` is `unknown` (including a value from `catch`) and is serialized into `exception`
- For structured fields, use [withBindings](#request-level-context-withbindings) below; do not append objects after `info`
- Log methods are synchronous (they return `void`); no `await`. When you need the queue flushed before the process exits, call `await logger.flush()`

```typescript
import { logger } from '@/services/logger.service';

logger.trace('entered checkout branch');
logger.debug('cart=3 items');
logger.info('service ready');
logger.warn('stock low');
logger.error(err, 'checkout failed');
logger.fatal(err, 'database unavailable, exiting');
```

Leaving debug / trace on in production for a long time is hard on both the hot path and the disk. Use error for business failures; save fatal for an unhealthy process.

When one transport should take warn～error and skip fatal noise, use a range gate. `{ min }` means this level and above; `{ max }` means this level and below; both ends together is a closed range:

```typescript
import { FileTransport } from '@aomex/logger';

{
  transport: new FileTransport({ file: './logs/app.log' }),
  level: { min: 'warn', max: 'error' }, // [!code highlight]
}
```

To take one level and everything above it, write the level name, for example `level: 'info'`.

To turn one transport off for a while (no open, no deliver, no flush), set `disabled: true`. An environment without Sentry can disable the DSN transport without changing the rest of the setup:

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

{
  transport: new SentryTransport({ dsn: process.env.SENTRY_DSN! }),
  level: 'error',
  disabled: process.env.SENTRY_OFF === '1', // [!code highlight]
}
```

## Wait until logs are flushed: flush

`logger.info(...)` first enters an in-memory queue, then later writes to each transport. When a test ends, or a script you wrote is about to exit, call `flush` and wait until the queue and each transport’s internal buffer are written:

```typescript
import { logger } from '@/services/logger.service';

logger.info('task finished');
await logger.flush();
```

When `WebApp` / `ConsoleApp` is mounted, shutdown flushes automatically. If you `new Logger` yourself and do not go through an App, flush by hand before exit.

## Clean stacks: cleanStack

`logger.error(err)` / `fatal(err)` write the exception into `exception` (including `stack` and the `cause` chain). The raw stack often includes Node kernel frames and long `node_modules` paths, which are hard to scan in the console and on disk.

When `cleanStack` is on, those `stack` values (including `cause`) are cleaned while logging: Node kernel frames are always dropped; by default frames whose path contains `node_modules` are dropped too, and paths inside the project become relative (the home directory shortens to `~`). Default is `false`, so the raw stack stays. `true` and `{}` are equivalent.

For a business stack in production, the usual choice is `true`:

```typescript
import { ConsoleTransport, Logger } from '@aomex/logger';

export const logger = new Logger({
  transports: [{ transport: new ConsoleTransport(), level: 'error' }], // [!code focus:3]
  cleanStack: true,
});
```

After `logger.error(err, 'checkout failed')`, `exception.stack` usually only has frames from your repo, with paths relative to the project root.

To keep dependency frames (when debugging a third-party library), or to drop build-output frames by path keywords, pass an object:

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

| Option | What it does | Default |
| --- | --- | --- |
| `nodeModules` | drop frames whose path contains `node_modules` | `true` |
| `exclude` | extra path keywords; a hit drops the frame (stacked with the row above) | `[]` |
| `pretty` | turn `file://` into a normal path; shorten home to `~` | `true` |
| `basePath` | strip this prefix to make a relative path; `false` skips relativizing | `process.cwd()` |

When `pretty: false`, `file://` and the home directory are left as-is, but paths may still be made relative against `basePath`.

## Pick transports

| Transport | Package | When to use |
| --- | --- | --- |
| [ConsoleTransport](#consoletransport) | `@aomex/logger` | local development, container stdout |
| [FileTransport](#filetransport) | `@aomex/logger` | write to disk, split files by day / level |
| [StreamTransport](#streamtransport) | `@aomex/logger` | any Writable (tests, pipes) |
| [WebhookTransport](#webhooktransport) | `@aomex/logger` | POST to a custom HTTP hook |
| [CustomTransport](#customtransport) | `@aomex/logger` | your own queue / DB / vendor SDK |
| [SentryTransport](#sentrytransport) | `@aomex/logger-sentry-transport` | errors into Sentry |
| [TelegramTransport](#telegramtransport) | `@aomex/logger-telegram-transport` | fatal wakes a person |

A common production mix: console info + file warn + Sentry error + Telegram fatal. Each transport sets its own `level`. The sections below show how to configure each one.

### ConsoleTransport

Write to the terminal. The smallest hang on Logger:

```typescript
{ transport: new ConsoleTransport(), level: 'debug' }
```

`format` defaults to `'text'`. When a collector pipeline wants one JSON object per line (NDJSON), use `'json'`. Under `text`, color follows Node’s color environment by default (`FORCE_COLOR` / `NO_COLOR` / `NODE_DISABLE_COLORS` / whether the target stream is a TTY); `json` does not color by default. For a collector pipeline, without color:

```typescript
import { ConsoleTransport } from '@aomex/logger';

new ConsoleTransport({
  format: 'json', // [!code focus:2]
  colorize: false,
});
```

If `output` is unset, `error` / `fatal` go to stderr by default, and the rest go to stdout. In a container, if you want everything on one stream (for example collect only stdout), fix `output`:

```typescript
import { ConsoleTransport } from '@aomex/logger';

new ConsoleTransport({
  format: 'json',
  output: process.stdout, // [!code highlight]
});
```

Pass `colors` when you only want to change a few levels. Change `stderrLevels` when warn should also go to stderr. Color names match Node `styleText`, for example `'cyan'`, `'yellowBright'`:

```typescript
import { ConsoleTransport } from '@aomex/logger';

new ConsoleTransport({
  colors: { info: 'cyan', warn: 'yellowBright' },
  stderrLevels: ['warn', 'error', 'fatal'], // [!code highlight]
});
```

Once `output` is set, `stderrLevels` split is ignored. You usually do not change `stdout` / `stderr`; pass them in tests when you swap in a fake stream.

### FileTransport

Append to a local file; missing directories are created. If you omit `file`, the default is `./logs/{year}-{month}-{day}/{level}.log`. `format` defaults to `'text'`.

One fixed file:

```typescript
import { FileTransport } from '@aomex/logger';

{
  transport: new FileTransport({ file: './logs/app.log' }),
  level: 'warn',
}
```

No options, default path split by day and level:

```typescript
import { FileTransport } from '@aomex/logger';

new FileTransport();
```

Split files by day and level with placeholders `{year}` / `{month}` / `{day}` / `{level}`:

```typescript
import { FileTransport } from '@aomex/logger';

new FileTransport({
  file: './logs/{year}-{month}-{day}/{level}.log', // [!code highlight]
  format: 'json',
});
```

When traffic is large and you want hour or even minute cuts, add `{hour}` / `{minute}` / `{second}`:

```typescript
import { FileTransport } from '@aomex/logger';

new FileTransport({
  file: './logs/{year}-{month}-{day}-{hour}/{level}.log', // [!code highlight]
  format: 'json',
});
```

When the path must be computed from the log, pass a function:

```typescript
import { FileTransport } from '@aomex/logger';

new FileTransport({
  file: (log) => { // [!code highlight]
    return `./logs/${log.level}/${log.timestamp.toISOString().slice(0, 10)}.log`;
  },
  format: 'json',
});
```

For [Fluent Bit](https://docs.fluentbit.io/) and similar collectors, use `format: 'json'` (one line each). Tighten permissions with `fileMode` / `dirMode` (Node file modes, e.g. `0o640` means owner read-write, group read):

```typescript
import { FileTransport } from '@aomex/logger';

new FileTransport({
  file: './logs/app.log',
  format: 'json',
  fileMode: 0o640, // [!code highlight]
  dirMode: 0o750,
});
```

If you omit these two, the system default permissions apply.

### StreamTransport

Write to any Node `Writable` stream (a fake stream in unit tests, a process pipe). `stream` is required; `format` defaults to `'text'`.

```typescript
import { PassThrough } from 'node:stream';
import { StreamTransport } from '@aomex/logger';

const sink = new PassThrough();
new StreamTransport({
  stream: sink, // [!code highlight]
  format: 'json',
});
```

In tests you can read the line just written from `sink` and check the format.

### WebhookTransport

A [Webhook](https://en.wikipedia.org/wiki/Webhook) POSTs content over HTTP to a URL you give when an event happens. Useful for a homemade alert endpoint or a chat-bot Incoming Webhook. `url` is required; `method` defaults to `'POST'`; `format` defaults to `'json'`.

Minimal use:

```typescript
import { WebhookTransport } from '@aomex/logger';

new WebhookTransport({
  url: process.env.ALERT_WEBHOOK_URL!,
});
```

`url` can also be a `URL` object. Auth, a longer timeout, or a body that matches the other side’s protocol:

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

`timeoutMs` defaults to `30_000`; raise it for a slow hook. `format` can also be `'text'` / `'json'`. If you do not set `Content-Type` yourself, those two are filled in. A non-2xx from the other side, or a timeout past `timeoutMs`, fails this one line; other transports are unaffected.

### CustomTransport

Your own consume logic: push logs into a homemade queue, write a database, or call a vendor SDK. On `this` inside the callback you can call `formatLog` / `dateToString`.

```typescript
import { CustomTransport } from '@aomex/logger';

new CustomTransport({
  async consume(log) {
    await myQueue.push(this.formatLog(log, 'json')); // [!code highlight]
  },
});
```

A single failure generally does not block other transports. When you need to open a connection, flush buffers, and release on shutdown, extend `Transport` and implement `consume`, plus optional `onInit` / `flush` / `onDestroy`:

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

[Sentry](https://docs.sentry.io/platforms/javascript/guides/node/) is an error-monitoring service: exceptions and context collect on a web UI, so you can debug by version and by user. Copy the **DSN** (a report URL) from the Sentry project settings, put it in an environment variable, and do not commit it. How to read secrets: [Environment variables](/en/core/env).

```bash
pnpm add @aomex/logger-sentry-transport
```

Pass `dsn` at construction to initialize the SDK. Level should be at least `error`.

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

{
  transport: new SentryTransport({
    dsn: process.env.SENTRY_DSN!, // [!code highlight]
  }),
  level: 'error',
}
```

Raise `flushTimeout` (milliseconds, default `2000`) when shutdown should wait for reports to flush. It applies to the wait on `logger.flush()` and on destroy during shutdown:

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

new SentryTransport({
  dsn: process.env.SENTRY_DSN!,
  flushTimeout: 5_000, // [!code highlight]
});
```

`dataCollection` controls which data the SDK collects automatically (cookies, request body, and so on). Omitted or `false`: collection off (this package’s default); `true`: follow `@sentry/node` default open policy; object: start from “all off” and turn on a few items.

Turn collection off (same as omitting it):

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

new SentryTransport({
  dsn: process.env.SENTRY_DSN!,
  dataCollection: false,
});
```

Follow the SDK default fully (collects more request data; be careful in production):

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

new SentryTransport({
  dsn: process.env.SENTRY_DSN!,
  dataCollection: true, // [!code highlight]
});
```

Turn on cookies only; leave the rest off:

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

new SentryTransport({
  dsn: process.env.SENTRY_DSN!,
  dataCollection: { cookies: true }, // [!code highlight]
});
```

If the DSN is wrong, error logs do not reach the Sentry dashboard; the local console transport still prints as usual.

### TelegramTransport

A [Telegram Bot](https://core.telegram.org/bots/tutorial) is created with `@BotFather` to get `botToken`; add the bot to a group, then use the group’s `chatId`. Use it when a process is dying and someone needs to be woken; do not bind a pile of warns.

```bash
pnpm add @aomex/logger-telegram-transport
```

`botToken` / `chatId` are required. `chatId` can be a string or a number.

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

Total request timeout (including automatic retry waits) is `timeout`, default `120_000` milliseconds. The default body is `[level] time`, message, optional bindings / exception. To match your alert template, pass `format`:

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

Telegram has a length cap per message; overflow is truncated. If token or chatId is wrong, a fatal cannot wake anyone; first confirm on the local console that the log itself prints.

#### Merge spam: dedupe

By default every line is sent immediately. When the same fatal floods the group in a short time, turn on `dedupe`.

Simplest: `dedupe: true`—default window **60 seconds** (`60_000` milliseconds), fingerprint is `level` + `message` + `exception` (bindings excluded). Matching fingerprints in the window become one message: the first line is still the full body; later matches first append a “N more times” line (language follows the app `language`), then append ISO times and bindings (if any) one by one. The count line sits above the time list, so it is still visible if the message is truncated.

```typescript
import { TelegramTransport } from '@aomex/logger-telegram-transport';

new TelegramTransport({
  botToken: process.env.TG_BOT_TOKEN!,
  chatId: process.env.TG_CHAT_ID!,
  dedupe: true, // [!code highlight]
});
```

To change the window, or include some bindings in the fingerprint (so “same error, different requestId” is not split into countless lines, or the other way around must split by user), pass an object:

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

`bindingKeys` is not included in the fingerprint by default. When you need it, write `'all'` or an array of key names, e.g. `bindingKeys: ['service', 'region']`. A custom `fingerprint` takes precedence; whether bindings are still appended is still decided by `bindingKeys`.

| Option | What it does | Default (when `dedupe: true`) |
| --- | --- | --- |
| `interval` | merge window (milliseconds) | `60_000` |
| `bindingKeys` | whether / how the fingerprint includes bindings: `'all'` or an array of key names | not included |
| `fingerprint` | custom fingerprint function | by level + message + exception |

`dedupe: false`, or omitting the field, both mean send immediately:

```typescript
import { TelegramTransport } from '@aomex/logger-telegram-transport';

new TelegramTransport({
  botToken: process.env.TG_BOT_TOKEN!,
  chatId: process.env.TG_CHAT_ID!,
  dedupe: false,
});
```

With `dedupe` on, messages stay in memory until the window ends. Before shutdown, let the App finish shutdown, or `await logger.flush()`, or the last few lines may never go out.

## Combine several transports

Put the pieces above into one `Logger` and split by level; production often turns on `cleanStack` at the same time:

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

You can also keep only the file and hand it to Fluent Bit or similar. If an environment variable is missing, that transport fails on the first write; locally you can keep Console + File first.

## Request-level context: withBindings

When debugging you need to know which request a line belongs to: wrap `next()` near the front of the Web mount, and downstream logs pick up the fields automatically. Nested calls merge with the outer layer; the inner layer wins on the same key. `withBindings` always returns a `Promise`.

**Create** `src/middleware/bind-request-log.ts`:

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

Mount it in `src/web.ts` `mount`, before business routes:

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

After auth, add `userId` (merged with the outer layer):

```typescript
await logger.withBindings({ userId: ctx.auth.bearer.data.id }, async () => {
  await next();
});
```

To read fields already attached to the current request (for example to forward them on a downstream HTTP header), use `bindings()`. With no context you get an empty object; the return is a shallow copy, so mutating it does not affect later logs:

```typescript
import { logger } from '@/services/logger.service';

const current = logger.bindings();
logger.info(`current requestId=${String(current.requestId ?? '')}`);
```

After one request, the console or JSON logs should show `requestId`. Console / Cron use the same `logger`.

`withBindings` must wrap `await next()` inside the callback, or downstream logs may not sit in the same context.

HTTP one-line timing is on [Access log](/en/web/middleware/access-log), complementary to leveled transports. Hand-written middleware: [Middleware](/en/core/middleware).
