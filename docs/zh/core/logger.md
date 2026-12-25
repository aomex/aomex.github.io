---
outline: deep
---

# 日志

用 `new Logger({ transports })` 声明往哪儿打；把**同一个实例**传给 Web / Console / WebSocket 的 `logger`。首次写日志时懒连接，关停时经内部 `registerLifecycle` 自动销毁。

```bash
pnpm add @aomex/logger
```

先起一份最小可用的出口（本机控制台 + 文件），后面再按需开清洗堆栈、Sentry、Telegram：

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
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
});

logger.info('服务已就绪');
logger.error(err, '结账失败');
```

业务代码直接 `import { logger } from '@/services/logger.service'` 即可。`ctx.logger` 与它是**同一引用**，给**第三方中间件**和 **app 内中间件**用（只拿到 ctx 时）；两边打日志效果一样。

## 等级与签名

每条日志带 **level**：吵度从 trace 到 fatal 递增，出口表里设的 level 决定「多吵的才进这个通道」。

- trace / debug / info：只收文案 `(message)`
- warn / error / fatal：`(message)`，或 `(err)` / `(err, message)`——`err` 是 `unknown`（含 `catch` 值），会序列化进 `exception`
- 结构化字段用 [withBindings](#请求级上下文withbindings)，不要再往 info 后面塞对象
- 每条出口的 level 可以是单一等级，或 `{ min, max }` 区间

等级从吵到安静：trace → debug → info → warn → error → fatal。

写日志方法是**同步**的（返回 `void`），不用 `await`；要等队列刷完再关进程时再 `await logger.flush()`。

::: warning
生产长期开 debug / trace 会让热路径和磁盘都受不了；业务失败用 error，fatal 留给进程不健康，别把所有失败都打成 fatal。框架**不会**按 `NODE_ENV` 自动关等级——靠各 transport 的 `level` 门禁。
:::

```typescript
import { logger } from '@/services/logger.service';

logger.info('服务已就绪');
logger.error(err, '结账失败');
logger.fatal(err, '数据库不可用，准备退出');
```

某一出口只要 warn～error、不要 fatal 刷屏时，用区间门禁：

```typescript
{
  transport: new FileTransport({ file: './logs/app.log' }),
  level: { min: 'warn', max: 'error' }, // [!code highlight]
},
```

临时关掉某条出口（不 `onInit`、不投递、不 `flush`）时设 `disabled: true`：

```typescript
{
  transport: new SentryTransport({ dsn: process.env.SENTRY_DSN! }),
  level: 'error',
  disabled: process.env.SENTRY_OFF === '1', // [!code highlight]
},
```

## 清洗堆栈 cleanStack

`logger.error(err)` / `fatal(err)` 会把异常写进 `exception`（含 `stack` 与 `cause` 链）。原始 stack 常夹着 Node 内核帧、`node_modules` 长路径，控制台和落盘难扫。

打开 **`cleanStack`** 后，**写日志时**清洗这些 `stack`（含 `cause`）：始终去掉 Node 内核帧；默认再去掉路径含 `node_modules` 的帧，并把项目内路径收成相对路径（家目录缩成 `~`）。默认 `false`，保持原始 stack。

生产看业务栈时，最常见是直接 `true`：

```typescript
export const logger = new Logger({
  // [!code focus:6]
  transports: [{ transport: new ConsoleTransport(), level: 'error' }],
  cleanStack: true, // [!code highlight]
});

logger.error(err, '结账失败');
// exception.stack 里通常只剩你仓库内的帧，路径相对项目根
```

要**保留依赖栈**（排查第三方库）、或再按路径关键词丢掉构建产物帧时，传对象：

```typescript
export const logger = new Logger({
  transports: [{ transport: new ConsoleTransport(), level: 'error' }],
  cleanStack: {
    // [!code focus:5]
    nodeModules: false, // 保留 node_modules 帧
    exclude: ['dist/vendor', '.pnpm'], // 路径含任一关键词则丢帧
    pretty: true, // 默认 true：file:// → 普通路径，家目录 → ~
    basePath: process.cwd(), // 默认就是 cwd；false 则保留绝对路径
  },
});
```

| 选项          | 干什么                                     | 默认            |
| ------------- | ------------------------------------------ | --------------- |
| `nodeModules` | 是否丢掉路径含 `node_modules` 的帧         | `true`          |
| `exclude`     | 额外路径关键词，命中则丢帧（与上一行叠加） | `[]`            |
| `pretty`      | `file://` 转普通路径、家目录缩 `~`         | `true`          |
| `basePath`    | 从此前缀切成相对路径；`false` 不相对化     | `process.cwd()` |

只开清洗、其余全默认时，`cleanStack: true` 与 `cleanStack: {}` 等价。

## 先选出口

| 出口                                    | 包                                 | 什么时候用                    |
| --------------------------------------- | ---------------------------------- | ----------------------------- |
| [ConsoleTransport](#consoletransport)   | `@aomex/logger`                    | 本地开发、容器 stdout         |
| [FileTransport](#filetransport)         | `@aomex/logger`                    | 落盘、按日/等级分文件         |
| [StreamTransport](#streamtransport)     | `@aomex/logger`                    | 写任意 Writable（测试、管道） |
| [WebhookTransport](#webhooktransport)   | `@aomex/logger`                    | 推到自定义 HTTP 钩子          |
| [CustomTransport](#customtransport)     | `@aomex/logger`                    | 自建队列 / DB / 厂商 SDK      |
| [SentryTransport](#sentrytransport)     | `@aomex/logger-sentry-transport`   | error 进 Sentry               |
| [TelegramTransport](#telegramtransport) | `@aomex/logger-telegram-transport` | fatal 叫醒人                  |

生产常见组合：控制台 info + 文件 warn + Sentry error + Telegram fatal。每个出口自己设 level，别一个通道扛全部噪音。下面按出口讲怎么配。

---

### ConsoleTransport

打到终端。`text` 格式下默认对齐 Node 着色环境（`FORCE_COLOR` / `NO_COLOR` / `NODE_DISABLE_COLORS` / 目标流是否 TTY）；显式 `colorize` 优先。采集管道要 NDJSON 时改 `format: 'json'`（json 默认不着色）。

挂到 Logger 时最少这样写：

```typescript
{ transport: new ConsoleTransport(), level: 'debug' },
```

管道采集、不要颜色时：

```typescript
new ConsoleTransport({
  // [!code focus:3]
  format: 'json',
  colorize: false,
});
```

未设 `output` 时，error / fatal 默认进 stderr，其余进 stdout。容器里希望**全部进同一流**（例如只采集 stdout）时，固定 `output`：

```typescript
new ConsoleTransport({
  format: 'json',
  output: process.stdout, // [!code highlight]
});
```

只要改某几个等级的颜色时传 `colors`；要把 warn 也打进 stderr 时改 `stderrLevels`：

```typescript
new ConsoleTransport({
  colors: { info: 'cyan', warn: 'yellowBright' },
  stderrLevels: ['warn', 'error', 'fatal'], // [!code highlight]
});
```

设了 `output` 后会忽略 `stderrLevels` 分流。

### FileTransport

追加写本地文件；目录不存在会自动建。不传 `file` 时默认是 `./logs/{year}-{month}-{day}/{level}.log`。

固定单文件：

```typescript
{
  transport: new FileTransport({ file: './logs/app.log' }),
  level: 'warn',
},
```

按日、按等级分文件——用占位符 `{year}` / `{month}` / `{day}` / `{level}`：

```typescript
new FileTransport({
  file: './logs/{year}-{month}-{day}/{level}.log', // [!code highlight]
  format: 'json',
});
```

流量很大、想按小时甚至分钟切开时，再加上 `{hour}` / `{minute}` / `{second}`：

```typescript
new FileTransport({
  file: './logs/{year}-{month}-{day}-{hour}/{level}.log', // [!code highlight]
  format: 'json',
});
```

路径要按业务动态算时，传函数：

```typescript
new FileTransport({
  file: (log) => {
    return `./logs/${log.level}/${log.timestamp.toISOString().slice(0, 10)}.log`;
  },
  format: 'json',
});
```

给 Fluent Bit 等转发时用 `format: 'json'`（每行一条 NDJSON）。要收紧权限再设 `fileMode` / `dirMode`（Node `Mode`，如 `0o640`）：

```typescript
new FileTransport({
  file: './logs/app.log',
  format: 'json',
  fileMode: 0o640, // [!code highlight]
  dirMode: 0o750,
});
```

### StreamTransport

写任意 Writable（单元测试假流、进程管道）。`stream` 必填；`format` 默认 text。

```typescript
import { PassThrough } from 'node:stream';

const sink = new PassThrough();
new StreamTransport({
  stream: sink, // [!code highlight]
  format: 'json',
});
```

### WebhookTransport

HTTP 推到告警 / 自建收集端点。`url` 必填；method 默认 POST；`format` 默认 `json`（`formatLog` 的 JSON 字符串）。

最小用法：

```typescript
new WebhookTransport({
  url: process.env.ALERT_WEBHOOK_URL!, // [!code highlight]
});
```

鉴权、调大超时、或按对端协议拼 body：

```typescript
new WebhookTransport({
  // [!code focus:10]
  url: process.env.ALERT_WEBHOOK_URL!,
  method: 'POST',
  headers: { Authorization: `Bearer ${process.env.HOOK_TOKEN}` },
  timeoutMs: 60_000, // 默认 30_000；慢钩子再加大
  format: (log) => {
    return JSON.stringify({
      text: `[${log.level}] ${log.message}`,
    });
  },
});
```

`format` 也可是 `'text'` / `'json'`。未手写 `Content-Type` 时，这两种会自动补上。

### CustomTransport

自建消费逻辑；`this` 上可调 `formatLog` / `dateToString`。

```typescript
new CustomTransport({
  async consume(log) {
    // [!code highlight]
    await myQueue.push(this.formatLog(log, 'json'));
  },
});
```

单条失败一般不堵其它出口。需要更细控制时可继承 `Transport`。

### SentryTransport

```bash
pnpm add @aomex/logger-sentry-transport
```

构造时用 `dsn` 完成 `Sentry.init`。DSN 走环境变量，别写进仓库。level 建议至少 error。

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

{
  transport: new SentryTransport({
    dsn: process.env.SENTRY_DSN!, // [!code highlight]
  }),
  level: 'error',
},
```

关停前要等上报刷完时调大 **`flushTimeout`**（毫秒，默认 `2000`）——它作用在 `logger.flush()` / 生命周期销毁时的 `Sentry.flush`：

```typescript
new SentryTransport({
  dsn: process.env.SENTRY_DSN!,
  flushTimeout: 5_000, // [!code highlight]
});
```

**`dataCollection`** 控制 SDK 自动采集哪些数据（Cookie、请求体等）。省略或 `false`：文档默认是关掉采集；`true`：跟 `@sentry/node` 默认开放策略；对象：在「全关」底上浅合并打开个别项：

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

适合「进程要挂了再叫人」；别绑一大堆 warn。`botToken` / `chatId` 必填。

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

请求总超时（含 grammy auto-retry 等待）用 **`timeout`**，默认 `120_000`。正文默认是 `[level] 时间`、message、可选 bindings / exception；要对齐你们的告警模板时传 **`format`**：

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

#### 合并刷屏：dedupe

默认**每条立即发送**。同一 fatal 在短时间狂打、把群刷爆时，再开 **`dedupe`**。

最简单：`dedupe: true`——默认窗口 **60 秒**，指纹按 `level` + `message` + `exception`（**不含** bindings）。窗口内相同指纹合成一条：首条仍是完整正文；其后先追加一行「还有 N 次」（语言跟应用 `language` 走），再逐条追加 ISO 时间与 bindings（若有）。计数行排在时间列表前，消息被 Telegram 长度截断时仍容易看见。

```typescript
new TelegramTransport({
  // [!code focus:6]
  botToken: process.env.TG_BOT_TOKEN!,
  chatId: process.env.TG_CHAT_ID!,
  dedupe: true, // 默认 interval 60_000
});
```

要改窗口，或把部分 bindings 算进指纹（避免「同一错误、不同 requestId」被拆成无数条，或反过来必须按用户拆开），传对象：

```typescript
new TelegramTransport({
  botToken: process.env.TG_BOT_TOKEN!,
  chatId: process.env.TG_CHAT_ID!,
  dedupe: {
    // [!code focus:8]
    interval: 120_000, // 2 分钟内同指纹合并
    // 默认指纹不含 bindings；需要时：
    // bindingKeys: 'all',
    // bindingKeys: ['service', 'region'],
    fingerprint: (log) => {
      // 自定义指纹时优先生效；仍可由 bindingKeys 决定是否拼 bindings
      return `${log.level}:${log.message}`;
    },
  },
});
```

| 选项          | 干什么                                           | 默认（`dedupe: true` 时）      |
| ------------- | ------------------------------------------------ | ------------------------------ |
| `interval`    | 合并窗口（毫秒）                                 | `60_000`                       |
| `bindingKeys` | 指纹是否 / 如何纳入 bindings：`'all'` 或键名数组 | 不纳入                         |
| `fingerprint` | 自定义指纹函数                                   | 按 level + message + exception |

传 `dedupe: false` 或不写该字段，都是立即发送。

## 多出口组合

把上面拼进同一份 `Logger`，按等级分流；生产常顺手开 `cleanStack`：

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

也可以只要文件、交给 Fluent Bit 等转发——应用侧更瘦。

## 请求级上下文：withBindings

排查时要「这条日志属于哪个请求」：在 Web mount 靠前包住 next()，下游日志自动带字段。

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

鉴权后再补 userId（与外层合并，同名键内层覆盖）：

```typescript
await logger.withBindings({ userId: ctx.auth.bearer.data.id }, next);
```

Console / Cron 同样用这份 `logger`。关停或测试结束前可 `await logger.flush()`。

::: warning
withBindings 必须把 await next() 包在回调里，否则下游日志可能不在同一上下文。
:::

## 相关

- [服务层](/zh/core/service)
- [中间件](/zh/core/middleware)
- [访问日志](/zh/web/middleware/access-log)（HTTP 一行耗时，和分级出口互补）
