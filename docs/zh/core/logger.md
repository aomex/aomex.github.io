---
outline: deep
---

# 日志

程序跑起来之后，你需要知道刚才发生了什么：启动成功、结账失败、数据库连不上。`Logger` 往指定地方写这些记录。你用 `new Logger({ transports })` 声明往哪儿打，再把**同一个实例**传给 Web / Console / WebSocket 的 `logger`。项目已经用 [快速安装](/zh/starting/installation) 拉起来的话，脚手架通常已经带好 `src/services/logger.service.ts`。

## 安装并建最小出口

在项目根目录执行：

```bash
pnpm add @aomex/logger @aomex/common
```

**新建**（或打开）`src/services/logger.service.ts`。先起一份本机控制台 + 文件，后面再开清洗堆栈、Sentry、Telegram：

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

不传 `transports` 时默认 `[]`，什么都不输出。

## 挂到 WebApp，业务里直接打

`WebApp` / `ConsoleApp` / `WebsocketApp` 都要同一份 `logger`。打开 `src/web.ts`：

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

logger.info('服务已就绪');
```

业务代码直接 `import { logger } from '@/services/logger.service'`。请求处理里的 `ctx.logger` 与它是同一引用，给第三方中间件和 app 内中间件用（只拿到 ctx 时）。两边打日志效果一样。

启动：

```bash
pnpm start
```

终端应出现类似 `[info] 2026-12-25 13:00:00 服务已就绪`。再故意打一条 `logger.warn('磁盘快满了')`，`./logs/app.log` 里也会有这一行（文件出口 level 是 `warn`，`info` 不会写进这个文件）。

## 等级与签名

每条日志带 **level**：从吵到安静是 trace → debug → info → warn → error → fatal。出口表里设的 `level` 决定多吵的才进这个通道。未配 `level` 时六级全开。框架不会按 `NODE_ENV` 自动关等级。

- `trace` / `debug` / `info`：只收文案，参数是字符串
- `warn` / `error` / `fatal`：可以只传文案，也可以传 `(err)` 或 `(err, message)`。`err` 是 `unknown`（含 `catch` 到的值），会序列化进 `exception`
- 结构化字段用后面的 [withBindings](#请求级上下文withbindings)，不要再往 `info` 后面塞对象
- 写日志方法是同步的（返回 `void`），不用 `await`。要等队列刷完再关进程时再 `await logger.flush()`

```typescript
import { logger } from '@/services/logger.service';

logger.trace('进入结账分支');
logger.debug('cart=3 items');
logger.info('服务已就绪');
logger.warn('库存偏低');
logger.error(err, '结账失败');
logger.fatal(err, '数据库不可用，准备退出');
```

生产长期开 debug / trace 会让热路径和磁盘都受不了。业务失败用 error，fatal 留给进程不健康。

某一出口只要 warn～error、不要 fatal 刷屏时，用区间门禁。`{ min }` 表示这一级及以上；`{ max }` 表示这一级及以下；两端都写则是闭区间：

```typescript
import { FileTransport } from '@aomex/logger';

{
  transport: new FileTransport({ file: './logs/app.log' }),
  level: { min: 'warn', max: 'error' }, // [!code highlight]
}
```

只收某一级及以上时，直接写等级名即可，例如 `level: 'info'`。

临时关掉某条出口（不打开、不投递、不 flush）时设 `disabled: true`。没有 Sentry 的环境可以把 DSN 出口关掉，而不用改代码结构：

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

{
  transport: new SentryTransport({ dsn: process.env.SENTRY_DSN! }),
  level: 'error',
  disabled: process.env.SENTRY_OFF === '1', // [!code highlight]
}
```

## 等日志刷完：flush

`logger.info(...)` 先进入内存队列，稍后才写到各出口。测试结束、或你自己写的脚本要退出前，调用 `flush`，等队列和各出口内部缓冲都写完：

```typescript
import { logger } from '@/services/logger.service';

logger.info('任务结束');
await logger.flush();
```

挂了 `WebApp` / `ConsoleApp` 时，关停流程会自动刷。自己 `new Logger` 却不走 App 时，退出前请手动 `flush`。

## 清洗堆栈 cleanStack

`logger.error(err)` / `fatal(err)` 会把异常写进 `exception`（含 `stack` 与 `cause` 链）。原始 stack 常夹着 Node 内核帧、`node_modules` 长路径，控制台和落盘难扫。

打开 `cleanStack` 后，写日志时清洗这些 `stack`（含 `cause`）：始终去掉 Node 内核帧；默认再去掉路径含 `node_modules` 的帧，并把项目内路径收成相对路径（家目录缩成 `~`）。默认 `false`，保持原始 stack。`true` 与 `{}` 等价。

生产看业务栈时，最常见是直接 `true`：

```typescript
import { ConsoleTransport, Logger } from '@aomex/logger';

export const logger = new Logger({
  transports: [{ transport: new ConsoleTransport(), level: 'error' }], // [!code focus:3]
  cleanStack: true,
});
```

打一条 `logger.error(err, '结账失败')` 后，`exception.stack` 里通常只剩你仓库内的帧，路径相对项目根。

要保留依赖栈（排查第三方库）、或再按路径关键词丢掉构建产物帧时，传对象：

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

| 选项 | 干什么 | 默认 |
| --- | --- | --- |
| `nodeModules` | 是否丢掉路径含 `node_modules` 的帧 | `true` |
| `exclude` | 额外路径关键词，命中则丢帧（与上一行叠加） | `[]` |
| `pretty` | `file://` 转普通路径、家目录缩 `~` | `true` |
| `basePath` | 从此前缀切成相对路径；`false` 不相对化 | `process.cwd()` |

`pretty: false` 时不再把 `file://` 和家目录改写，但仍可能按 `basePath` 收成相对路径。

## 先选出口

| 出口 | 包 | 什么时候用 |
| --- | --- | --- |
| [ConsoleTransport](#consoletransport) | `@aomex/logger` | 本地开发、容器 stdout |
| [FileTransport](#filetransport) | `@aomex/logger` | 落盘、按日/等级分文件 |
| [StreamTransport](#streamtransport) | `@aomex/logger` | 写任意 Writable（测试、管道） |
| [WebhookTransport](#webhooktransport) | `@aomex/logger` | 推到自定义 HTTP 钩子 |
| [CustomTransport](#customtransport) | `@aomex/logger` | 自建队列 / DB / 厂商 SDK |
| [SentryTransport](#sentrytransport) | `@aomex/logger-sentry-transport` | error 进 Sentry |
| [TelegramTransport](#telegramtransport) | `@aomex/logger-telegram-transport` | fatal 叫醒人 |

生产常见组合：控制台 info + 文件 warn + Sentry error + Telegram fatal。每个出口自己设 `level`。下面按出口讲怎么配。

### ConsoleTransport

打到终端。挂到 Logger 时最少这样写：

```typescript
{ transport: new ConsoleTransport(), level: 'debug' }
```

`format` 默认 `'text'`。采集管道要一行一条 JSON（NDJSON）时改 `'json'`。`text` 下默认按 Node 着色环境决定要不要颜色（`FORCE_COLOR` / `NO_COLOR` / `NODE_DISABLE_COLORS` / 目标流是否 TTY）；`json` 默认不着色。管道采集、不要颜色时：

```typescript
import { ConsoleTransport } from '@aomex/logger';

new ConsoleTransport({
  format: 'json', // [!code focus:2]
  colorize: false,
});
```

未设 `output` 时，`error` / `fatal` 默认进 stderr，其余进 stdout。容器里希望全部进同一流（例如只采集 stdout）时，固定 `output`：

```typescript
import { ConsoleTransport } from '@aomex/logger';

new ConsoleTransport({
  format: 'json',
  output: process.stdout, // [!code highlight]
});
```

只要改某几个等级的颜色时传 `colors`；要把 warn 也打进 stderr 时改 `stderrLevels`。颜色名与 Node `styleText` 一致，例如 `'cyan'`、`'yellowBright'`：

```typescript
import { ConsoleTransport } from '@aomex/logger';

new ConsoleTransport({
  colors: { info: 'cyan', warn: 'yellowBright' },
  stderrLevels: ['warn', 'error', 'fatal'], // [!code highlight]
});
```

设了 `output` 后会忽略 `stderrLevels` 分流。一般不用改 `stdout` / `stderr`；测试里要换成假流时再传。

### FileTransport

追加写本地文件；目录不存在会自动建。不传 `file` 时默认是 `./logs/{year}-{month}-{day}/{level}.log`。`format` 默认 `'text'`。

固定单文件：

```typescript
import { FileTransport } from '@aomex/logger';

{
  transport: new FileTransport({ file: './logs/app.log' }),
  level: 'warn',
}
```

不传任何选项、按默认路径分日分等级：

```typescript
import { FileTransport } from '@aomex/logger';

new FileTransport();
```

按日、按等级分文件——用占位符 `{year}` / `{month}` / `{day}` / `{level}`：

```typescript
import { FileTransport } from '@aomex/logger';

new FileTransport({
  file: './logs/{year}-{month}-{day}/{level}.log', // [!code highlight]
  format: 'json',
});
```

流量很大、想按小时甚至分钟切开时，再加上 `{hour}` / `{minute}` / `{second}`：

```typescript
import { FileTransport } from '@aomex/logger';

new FileTransport({
  file: './logs/{year}-{month}-{day}-{hour}/{level}.log', // [!code highlight]
  format: 'json',
});
```

路径要按业务动态算时，传函数：

```typescript
import { FileTransport } from '@aomex/logger';

new FileTransport({
  file: (log) => { // [!code highlight]
    return `./logs/${log.level}/${log.timestamp.toISOString().slice(0, 10)}.log`;
  },
  format: 'json',
});
```

给 [Fluent Bit](https://docs.fluentbit.io/) 等采集器转发时用 `format: 'json'`（每行一条）。要收紧权限再设 `fileMode` / `dirMode`（Node 的文件模式，如 `0o640` 表示所有者可读写、组可读）：

```typescript
import { FileTransport } from '@aomex/logger';

new FileTransport({
  file: './logs/app.log',
  format: 'json',
  fileMode: 0o640, // [!code highlight]
  dirMode: 0o750,
});
```

不设这两个时用系统默认权限。

### StreamTransport

写任意 Node `Writable` 流（单元测试假流、进程管道）。`stream` 必填；`format` 默认 `'text'`。

```typescript
import { PassThrough } from 'node:stream';
import { StreamTransport } from '@aomex/logger';

const sink = new PassThrough();
new StreamTransport({
  stream: sink, // [!code highlight]
  format: 'json',
});
```

测试里可以从 `sink` 读出刚写入的那一行，确认格式。

### WebhookTransport

[Webhook](https://en.wikipedia.org/wiki/Webhook) 就是有事件时用 HTTP 把内容 POST 到你给的地址。适合自建告警入口、聊天机器人 Incoming Webhook。`url` 必填；`method` 默认 `'POST'`；`format` 默认 `'json'`。

最小用法：

```typescript
import { WebhookTransport } from '@aomex/logger';

new WebhookTransport({
  url: process.env.ALERT_WEBHOOK_URL!,
});
```

`url` 也可以传 `URL` 对象。鉴权、调大超时、或按对端协议拼 body：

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

`timeoutMs` 默认 `30_000`，慢钩子再加大。`format` 也可是 `'text'` / `'json'`。未手写 `Content-Type` 时，这两种会自动补上。对端返回非 2xx、或超过 `timeoutMs`，这一条会失败；其它出口不受影响。

### CustomTransport

自建消费逻辑：把日志推进自建队列、写数据库、或调用厂商 SDK。回调里的 `this` 上可调 `formatLog` / `dateToString`。

```typescript
import { CustomTransport } from '@aomex/logger';

new CustomTransport({
  async consume(log) {
    await myQueue.push(this.formatLog(log, 'json')); // [!code highlight]
  },
});
```

单条失败一般不堵其它出口。需要打开连接、刷缓冲、关停时释放时，继承 `Transport`，分别实现 `consume`，以及可选的 `onInit` / `flush` / `onDestroy`：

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

[Sentry](https://docs.sentry.io/platforms/javascript/guides/node/) 是错误监控服务：把异常和上下文集中到网页上，方便按版本、按用户排查。在 Sentry 项目设置里复制 **DSN**（一串上报地址），放进环境变量，别写进仓库。密钥怎么读见 [环境变量](/zh/core/env)。

```bash
pnpm add @aomex/logger-sentry-transport
```

构造时用 `dsn` 完成 SDK 初始化。level 建议至少 `error`。

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

{
  transport: new SentryTransport({
    dsn: process.env.SENTRY_DSN!, // [!code highlight]
  }),
  level: 'error',
}
```

关停前要等上报刷完时调大 `flushTimeout`（毫秒，默认 `2000`）。它作用在 `logger.flush()` 以及关停销毁时的上报等待：

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

new SentryTransport({
  dsn: process.env.SENTRY_DSN!,
  flushTimeout: 5_000, // [!code highlight]
});
```

`dataCollection` 控制 SDK 自动采集哪些数据（Cookie、请求体等）。省略或 `false`：关掉采集（本包默认）；`true`：跟 `@sentry/node` 默认开放策略；对象：在「全关」底上打开个别项。

关掉采集（与省略相同）：

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

new SentryTransport({
  dsn: process.env.SENTRY_DSN!,
  dataCollection: false,
});
```

完全跟随 SDK 默认（会采集更多请求数据，生产慎用）：

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

new SentryTransport({
  dsn: process.env.SENTRY_DSN!,
  dataCollection: true, // [!code highlight]
});
```

只打开 Cookie、其余仍关：

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

new SentryTransport({
  dsn: process.env.SENTRY_DSN!,
  dataCollection: { cookies: true }, // [!code highlight]
});
```

DSN 填错时，error 日志到不了 Sentry 后台；本机控制台出口仍会照常打印。

### TelegramTransport

[Telegram Bot](https://core.telegram.org/bots/tutorial) 用 `@BotFather` 创建机器人，拿到 `botToken`；把机器人拉进群后，用群的 `chatId`。适合进程要挂了再叫人，别绑一大堆 warn。

```bash
pnpm add @aomex/logger-telegram-transport
```

`botToken` / `chatId` 必填。`chatId` 可以是字符串或数字。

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

请求总超时（含自动重试等待）用 `timeout`，默认 `120_000` 毫秒。正文默认是 `[level] 时间`、message、可选 bindings / exception。要对齐你们的告警模板时传 `format`：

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

Telegram 单条消息有长度上限，过长会被截断。token 或 chatId 填错时，fatal 叫不醒人；先在本机用控制台确认日志本身能打出来。

#### 合并刷屏：dedupe

默认每条立即发送。同一 fatal 在短时间狂打、把群刷爆时，再开 `dedupe`。

最简单：`dedupe: true`——默认窗口 **60 秒**（`60_000` 毫秒），指纹按 `level` + `message` + `exception`（不含 bindings）。窗口内相同指纹合成一条：首条仍是完整正文；其后先追加一行「还有 N 次」（语言跟应用 `language` 走），再逐条追加 ISO 时间与 bindings（若有）。计数行排在时间列表前，消息被长度截断时仍容易看见。

```typescript
import { TelegramTransport } from '@aomex/logger-telegram-transport';

new TelegramTransport({
  botToken: process.env.TG_BOT_TOKEN!,
  chatId: process.env.TG_CHAT_ID!,
  dedupe: true, // [!code highlight]
});
```

要改窗口，或把部分 bindings 算进指纹（避免「同一错误、不同 requestId」被拆成无数条，或反过来必须按用户拆开），传对象：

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

`bindingKeys` 默认不纳入指纹。需要时写成 `'all'` 或键名数组，例如 `bindingKeys: ['service', 'region']`。自定义 `fingerprint` 优先生效；是否再拼 bindings 仍由 `bindingKeys` 决定。

| 选项 | 干什么 | 默认（`dedupe: true` 时） |
| --- | --- | --- |
| `interval` | 合并窗口（毫秒） | `60_000` |
| `bindingKeys` | 指纹是否 / 如何纳入 bindings：`'all'` 或键名数组 | 不纳入 |
| `fingerprint` | 自定义指纹函数 | 按 level + message + exception |

传 `dedupe: false` 或不写该字段，都是立即发送：

```typescript
import { TelegramTransport } from '@aomex/logger-telegram-transport';

new TelegramTransport({
  botToken: process.env.TG_BOT_TOKEN!,
  chatId: process.env.TG_CHAT_ID!,
  dedupe: false,
});
```

开了 `dedupe` 后，窗口未结束时消息还在内存里。关停前请让 App 走完关停，或 `await logger.flush()`，否则最后几条可能发不出去。

## 多出口组合

把上面拼进同一份 `Logger`，按等级分流；生产常顺手开 `cleanStack`：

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

也可以只要文件、交给 Fluent Bit 等转发。某个环境变量缺失时，对应出口会在第一次写日志时失败；本地可先只留 Console + File。

## 请求级上下文：withBindings

排查时要知道这条日志属于哪个请求：在 Web mount 靠前包住 `next()`，下游日志自动带字段。嵌套调用时与外层合并，同名键由内层覆盖。`withBindings` 始终返回 `Promise`。

**新建** `src/middleware/bind-request-log.ts`：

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

挂到 `src/web.ts` 的 `mount` 里、业务路由之前：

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

鉴权后再补 `userId`（与外层合并）：

```typescript
await logger.withBindings({ userId: ctx.auth.bearer.data.id }, async () => {
  await next();
});
```

要读当前请求已经挂上的字段（例如再转发给下游 HTTP 头）时，用 `bindings()`。没有上下文时得到空对象；返回的是浅拷贝，改它不会影响后续日志：

```typescript
import { logger } from '@/services/logger.service';

const current = logger.bindings();
logger.info(`当前 requestId=${String(current.requestId ?? '')}`);
```

打一条请求后，控制台或 JSON 日志里应能看到 `requestId`。Console / Cron 同样用这份 `logger`。

`withBindings` 必须把 `await next()` 包在回调里，否则下游日志可能不在同一上下文。

HTTP 一行耗时见 [访问日志](/zh/web/middleware/access-log)，和分级出口互补。手写中间件见 [中间件](/zh/core/middleware)。
