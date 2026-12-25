---
outline: deep
---

# Logger

Use `new Logger({ transports })` to declare where logs go; pass the **same instance** to `logger` on Web / Console / WebSocket. Transports connect lazily on the first log write; on shutdown they are torn down automatically through internal `registerLifecycle`.

```bash
pnpm add @aomex/logger
```

Start with a minimal setup (local console + file), then add clean stack, Sentry, or Telegram as needed:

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
  language: { mode: 'fixed', language: 'en-US' },
  proxyIP: { mode: 'detect' },
});

logger.info('Service ready');
logger.error(err, 'Checkout failed');
```

In business code you can `import { logger } from '@/services/logger.service'` directly. `ctx.logger` is the **same reference**—use it for **third-party middleware** and **in-app middleware** when you only have `ctx`; logging behaves the same either way.

## Levels and signatures

Every log has a **level**: noise rises from trace to fatal. Each transport’s `level` decides how noisy a message must be before it enters that sink.

- trace / debug / info: message only `(message)`
- warn / error / fatal: `(message)`, or `(err)` / `(err, message)`—`err` is `unknown` (including `catch` values) and is serialized into `exception`
- Put structured fields in [withBindings](#request-scoped-context-withbindings); do not tack objects onto `info` calls
- Each transport’s `level` can be a single level or a `{ min, max }` range

From noisiest to quietest: trace → debug → info → warn → error → fatal.

Log methods are **synchronous** (they return `void`); you do not `await` them. When you need the queue drained before shutting down the process, use `await logger.flush()`.

::: warning
Leaving debug / trace on in production will hammer hot paths and disks. Use error for business failures and reserve fatal for an unhealthy process—do not mark every failure fatal. The framework does **not** turn levels off by `NODE_ENV`; rely on each transport’s `level` gate.
:::

```typescript
import { logger } from '@/services/logger.service';

logger.info('Service ready');
logger.error(err, 'Checkout failed');
logger.fatal(err, 'Database unavailable, exiting');
```

When one sink should take warn through error but not fatal spam, use a range gate:

```typescript
{
  transport: new FileTransport({ file: './logs/app.log' }),
  level: { min: 'warn', max: 'error' }, // [!code highlight]
},
```

To temporarily disable a sink (skip `onInit`, delivery, and `flush`), set `disabled: true`:

```typescript
{
  transport: new SentryTransport({ dsn: process.env.SENTRY_DSN! }),
  level: 'error',
  disabled: process.env.SENTRY_OFF === '1', // [!code highlight]
},
```

## cleanStack

`logger.error(err)` / `fatal(err)` write the exception into `exception` (including `stack` and the `cause` chain). Raw stacks often mix in Node internals and long `node_modules` paths, which are hard to scan in the console or on disk.

With **`cleanStack`** enabled, those `stack` strings (including `cause`) are cleaned **at log time**: Node internal frames are always removed; by default frames whose paths contain `node_modules` are dropped and in-project paths are shortened relative to the project root (home directory collapsed to `~`). Default is `false`, preserving the raw stack.

In production, when you mostly care about application frames, `true` is the common choice:

```typescript
export const logger = new Logger({
  // [!code focus:6]
  transports: [{ transport: new ConsoleTransport(), level: 'error' }],
  cleanStack: true, // [!code highlight]
});

logger.error(err, 'Checkout failed');
// exception.stack usually keeps only frames inside your repo, paths relative to project root
```

To **keep dependency stacks** (debugging third-party libs) or drop extra frames matching path keywords (build artifacts), pass an object:

```typescript
export const logger = new Logger({
  transports: [{ transport: new ConsoleTransport(), level: 'error' }],
  cleanStack: {
    // [!code focus:5]
    nodeModules: false, // keep node_modules frames
    exclude: ['dist/vendor', '.pnpm'], // drop frames whose path contains any keyword
    pretty: true, // default true: file:// → normal paths, home → ~
    basePath: process.cwd(), // default cwd; false keeps absolute paths
  },
});
```

| Option        | Purpose                                                               | Default         |
| ------------- | --------------------------------------------------------------------- | --------------- |
| `nodeModules` | Whether to drop frames whose path contains `node_modules`             | `true`          |
| `exclude`     | Extra path keywords; matching frames are dropped (stacked with above) | `[]`            |
| `pretty`      | Turn `file://` into normal paths, collapse home to `~`                | `true`          |
| `basePath`    | Strip this prefix for relative paths; `false` skips relativization    | `process.cwd()` |

When you only want cleaning with everything else default, `cleanStack: true` is equivalent to `cleanStack: {}`.

## Pick transports first

| Transport                               | Package                            | When to use                      |
| --------------------------------------- | ---------------------------------- | -------------------------------- |
| [ConsoleTransport](#consoletransport)   | `@aomex/logger`                    | Local dev, container stdout      |
| [FileTransport](#filetransport)         | `@aomex/logger`                    | On disk, split by day/level      |
| [StreamTransport](#streamtransport)     | `@aomex/logger`                    | Any Writable (tests, pipes)      |
| [WebhookTransport](#webhooktransport)   | `@aomex/logger`                    | Push to a custom HTTP hook       |
| [CustomTransport](#customtransport)     | `@aomex/logger`                    | Your own queue / DB / vendor SDK |
| [SentryTransport](#sentrytransport)     | `@aomex/logger-sentry-transport`   | errors to Sentry                 |
| [TelegramTransport](#telegramtransport) | `@aomex/logger-telegram-transport` | fatal alerts to people           |

A typical production mix: console at info, file at warn, Sentry at error, Telegram at fatal. Set `level` per transport instead of one channel for all noise. Below is how to configure each sink.

---

### ConsoleTransport

Writes to the terminal. For `text` format, color defaults follow Node (`FORCE_COLOR` / `NO_COLOR` / `NODE_DISABLE_COLORS` / whether the target stream is a TTY); an explicit `colorize` wins. For collection pipelines that want NDJSON, set `format: 'json'` (json is not colorized by default).

Minimal wiring on `Logger`:

```typescript
{ transport: new ConsoleTransport(), level: 'debug' },
```

Pipeline collection, no colors:

```typescript
new ConsoleTransport({
  // [!code focus:3]
  format: 'json',
  colorize: false,
});
```

When `output` is unset, error / fatal go to stderr by default; everything else goes to stdout. In containers, if you want **one stream** (e.g. only scrape stdout), pin `output`:

```typescript
new ConsoleTransport({
  format: 'json',
  output: process.stdout, // [!code highlight]
});
```

Pass `colors` to restyle specific levels; set `stderrLevels` if warn should also go to stderr:

```typescript
new ConsoleTransport({
  colors: { info: 'cyan', warn: 'yellowBright' },
  stderrLevels: ['warn', 'error', 'fatal'], // [!code highlight]
});
```

When `output` is set, `stderrLevels` splitting is ignored.

### FileTransport

Appends to local files; missing directories are created. Without `file`, the default is `./logs/{year}-{month}-{day}/{level}.log`.

Single fixed file:

```typescript
{
  transport: new FileTransport({ file: './logs/app.log' }),
  level: 'warn',
},
```

Split by day and level—use placeholders (also `{hour}` / `{minute}` / `{second}`):

```typescript
new FileTransport({
  file: './logs/{year}-{month}-{day}/{level}.log', // [!code highlight]
  format: 'json',
});
```

When the path should be computed from the log, use a function:

```typescript
new FileTransport({
  file: (log) => {
    return `./logs/${log.level}/${log.timestamp.toISOString().slice(0, 10)}.log`;
  },
  format: 'json',
});
```

Use `format: 'json'` (one NDJSON line per log) for Fluent Bit and similar forwarders. Tighten permissions with `fileMode` / `dirMode` (Node `Mode`, e.g. `0o640`):

```typescript
new FileTransport({
  file: './logs/app.log',
  format: 'json',
  fileMode: 0o640, // [!code highlight]
  dirMode: 0o750,
});
```

### StreamTransport

Writes to any Writable (fake streams in unit tests, process pipes). `stream` is required; `format` defaults to text.

```typescript
import { PassThrough } from 'node:stream';

const sink = new PassThrough();
new StreamTransport({
  stream: sink, // [!code highlight]
  format: 'json',
});
```

### WebhookTransport

HTTP push to alerting or your own ingest endpoint. `url` is required; method defaults to POST; `format` defaults to `json` (JSON string from `formatLog`).

Minimal usage:

```typescript
new WebhookTransport({
  url: process.env.ALERT_WEBHOOK_URL!, // [!code highlight]
});
```

Auth, longer timeout, or a body shaped for the peer:

```typescript
new WebhookTransport({
  // [!code focus:10]
  url: process.env.ALERT_WEBHOOK_URL!,
  method: 'POST',
  headers: { Authorization: `Bearer ${process.env.HOOK_TOKEN}` },
  timeoutMs: 60_000, // default 30_000; raise for slow hooks
  format: (log) => {
    return JSON.stringify({
      text: `[${log.level}] ${log.message}`,
    });
  },
});
```

`format` can also be `'text'` / `'json'`. When you do not set `Content-Type` yourself, those two add it automatically.

### CustomTransport

Your own consume logic; on `this` you can call `formatLog` / `dateToString`.

```typescript
new CustomTransport({
  async consume(log) {
    // [!code highlight]
    await myQueue.push(this.formatLog(log, 'json'));
  },
});
```

A single failure usually does not block other transports. For finer control, subclass `Transport`.

### SentryTransport

```bash
pnpm add @aomex/logger-sentry-transport
```

Construction calls `Sentry.init` with `dsn`. Keep the DSN in environment variables, not in the repo. Level should be at least error.

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

{
  transport: new SentryTransport({
    dsn: process.env.SENTRY_DSN!, // [!code highlight]
  }),
  level: 'error',
},
```

Before shutdown, if you need uploads to finish, raise **`flushTimeout`** (milliseconds, default `2000`)—it applies to `Sentry.flush` during `logger.flush()` / lifecycle teardown:

```typescript
new SentryTransport({
  dsn: process.env.SENTRY_DSN!,
  flushTimeout: 5_000, // [!code highlight]
});
```

**`dataCollection`** controls which data the SDK collects automatically (cookies, request bodies, etc.). Omit or `false`: docs default is collection off; `true`: follows `@sentry/node` default openness; object: shallow-merge individual flags on top of “all off”:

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

Best for “wake someone when the process is dying”; do not bind a flood of warn. `botToken` / `chatId` are required.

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

**`timeout`** is total request time including grammy auto-retry waits; default `120_000`. The default body is `[level] time`, message, optional bindings / exception; pass **`format`** to match your alert template:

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

#### Flood control: dedupe

By default **each log is sent immediately**. When the same fatal fires in a short burst and floods the group, enable **`dedupe`**.

Simplest: `dedupe: true`—default window **60 seconds**, fingerprint is `level` + `message` + `exception` (**not** bindings). Same fingerprint inside the window becomes one message: the first keeps the full body; afterward a localized “N more” count line is appended, then each repeat’s ISO time and bindings (if any). The count line comes before the per-repeat lines so Telegram length truncation still leaves it visible.

```typescript
new TelegramTransport({
  // [!code focus:6]
  botToken: process.env.TG_BOT_TOKEN!,
  chatId: process.env.TG_CHAT_ID!,
  dedupe: true, // default interval 60_000
});
```

To change the window or fold some bindings into the fingerprint (so “same error, different requestId” does not split into dozens of messages—or the opposite, when you must split by user), pass an object:

```typescript
new TelegramTransport({
  botToken: process.env.TG_BOT_TOKEN!,
  chatId: process.env.TG_CHAT_ID!,
  dedupe: {
    // [!code focus:8]
    interval: 120_000, // merge same fingerprint within 2 minutes
    // fingerprint excludes bindings by default; when needed:
    // bindingKeys: 'all',
    // bindingKeys: ['service', 'region'],
    fingerprint: (log) => {
      // custom fingerprint wins; bindingKeys still controls whether bindings are appended
      return `${log.level}:${log.message}`;
    },
  },
});
```

| Option        | Purpose                                                            | Default (when `dedupe: true`) |
| ------------- | ------------------------------------------------------------------ | ----------------------------- |
| `interval`    | Merge window (ms)                                                  | `60_000`                      |
| `bindingKeys` | Whether / how bindings enter the fingerprint: `'all'` or key names | excluded                      |
| `fingerprint` | Custom fingerprint function                                        | level + message + exception   |

`dedupe: false` or omitting the field both mean immediate send.

## Multiple transports together

Wire the sinks above into one `Logger` and split by level; in production you often enable `cleanStack` too:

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

You can also use file only and let Fluent Bit forward—slimmer on the app side.

## Request-scoped context: withBindings

When debugging, you need “which request does this log belong to”: wrap `next()` early in the Web mount and downstream logs pick up fields automatically.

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

After auth, add `userId` (merged with outer bindings; inner keys win on conflict):

```typescript
await logger.withBindings({ userId: ctx.auth.bearer.data.id }, next);
```

Console / Cron use the same `logger`. Before shutdown or at the end of tests you can `await logger.flush()`.

::: warning
withBindings must wrap `await next()` in the callback; otherwise downstream logs may not share the same context.
:::

## Related

- [Service layer](/en/core/service)
- [Middleware](/en/core/middleware)
- [Access log](/en/web/middleware/access-log) (one HTTP line with timing; complements level-based sinks)
