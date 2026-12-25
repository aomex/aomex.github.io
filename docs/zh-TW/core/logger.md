---
outline: deep
---

# 日誌

用 `new Logger({ transports })` 宣告往哪兒打；把**同一個例項**傳給 Web / Console / WebSocket 的 `logger`。首次寫日誌時懶連線，關停時經內部 `registerLifecycle` 自動銷燬。

```bash
pnpm add @aomex/logger
```

先起一份最小可用的出口（本機控制台 + 檔案），後面再按需開清洗堆疊、Sentry、Telegram：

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

業務程式碼直接 `import { logger } from '@/services/logger.service'` 即可。`ctx.logger` 與它是**同一引用**，給**第三方中介軟體**和 **app 內中介軟體**用（只拿到 ctx 時）；兩邊打日誌效果一樣。

## 等級與簽名

每條日誌帶 **level**：吵度從 trace 到 fatal 遞增，出口表裡設的 level 決定「多吵的才進這個通道」。

- trace / debug / info：只收文案 `(message)`
- warn / error / fatal：`(message)`，或 `(err)` / `(err, message)`——`err` 是 `unknown`（含 `catch` 值），會序列化進 `exception`
- 結構化欄位用 [withBindings](#請求級上下文withbindings)，不要再往 info 後面塞物件
- 每條出口的 level 可以是單一等級，或 `{ min, max }` 區間

等級從吵到安靜：trace → debug → info → warn → error → fatal。

寫日誌方法是**同步**的（返回 `void`），不用 `await`；要等佇列刷完再關程序時再 `await logger.flush()`。

::: warning
生產長期開 debug / trace 會讓熱路徑和磁碟都受不了；業務失敗用 error，fatal 留給程序不健康，別把所有失敗都打成 fatal。框架**不會**按 `NODE_ENV` 自動關等級——靠各 transport 的 `level` 門禁。
:::

```typescript
import { logger } from '@/services/logger.service';

logger.info('服务已就绪');
logger.error(err, '结账失败');
logger.fatal(err, '数据库不可用，准备退出');
```

某一齣口只要 warn～error、不要 fatal 刷屏時，用區間門禁：

```typescript
{
  transport: new FileTransport({ file: './logs/app.log' }),
  level: { min: 'warn', max: 'error' }, // [!code highlight]
},
```

臨時關掉某條出口（不 `onInit`、不投遞、不 `flush`）時設 `disabled: true`：

```typescript
{
  transport: new SentryTransport({ dsn: process.env.SENTRY_DSN! }),
  level: 'error',
  disabled: process.env.SENTRY_OFF === '1', // [!code highlight]
},
```

## 清洗堆疊 cleanStack

`logger.error(err)` / `fatal(err)` 會把異常寫進 `exception`（含 `stack` 與 `cause` 鏈）。原始 stack 常夾著 Node 核心幀、`node_modules` 長路徑，控制台和落盤難掃。

開啟 **`cleanStack`** 後，**寫日誌時**清洗這些 `stack`（含 `cause`）：始終去掉 Node 核心幀；預設再去掉路徑含 `node_modules` 的幀，並把專案內路徑收成相對路徑（家目錄縮成 `~`）。預設 `false`，保持原始 stack。

生產看業務棧時，最常見是直接 `true`：

```typescript
export const logger = new Logger({
  // [!code focus:6]
  transports: [{ transport: new ConsoleTransport(), level: 'error' }],
  cleanStack: true, // [!code highlight]
});

logger.error(err, '结账失败');
// exception.stack 里通常只剩你仓库内的帧，路径相对项目根
```

要**保留依賴棧**（排查第三方庫）、或再按路徑關鍵詞丟掉構建產物幀時，傳物件：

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

| 選項          | 幹什麼                                     | 預設            |
| ------------- | ------------------------------------------ | --------------- |
| `nodeModules` | 是否丟掉路徑含 `node_modules` 的幀         | `true`          |
| `exclude`     | 額外路徑關鍵詞，命中則丟幀（與上一行疊加） | `[]`            |
| `pretty`      | `file://` 轉普通路徑、家目錄縮 `~`         | `true`          |
| `basePath`    | 從此字首切成相對路徑；`false` 不相對化     | `process.cwd()` |

只開清洗、其餘全預設時，`cleanStack: true` 與 `cleanStack: {}` 等價。

## 先選出口

| 出口                                    | 包                                 | 什麼時候用                    |
| --------------------------------------- | ---------------------------------- | ----------------------------- |
| [ConsoleTransport](#consoletransport)   | `@aomex/logger`                    | 本地開發、容器 stdout         |
| [FileTransport](#filetransport)         | `@aomex/logger`                    | 落盤、按日/等級分檔案         |
| [StreamTransport](#streamtransport)     | `@aomex/logger`                    | 寫任意 Writable（測試、管道） |
| [WebhookTransport](#webhooktransport)   | `@aomex/logger`                    | 推到自定義 HTTP 鉤子          |
| [CustomTransport](#customtransport)     | `@aomex/logger`                    | 自建佇列 / DB / 廠商 SDK      |
| [SentryTransport](#sentrytransport)     | `@aomex/logger-sentry-transport`   | error 進 Sentry               |
| [TelegramTransport](#telegramtransport) | `@aomex/logger-telegram-transport` | fatal 叫醒人                  |

生產常見組合：控制台 info + 檔案 warn + Sentry error + Telegram fatal。每個出口自己設 level，別一個通道扛全部噪音。下面按出口講怎麼配。

---

### ConsoleTransport

打到終端。`text` 格式下預設對齊 Node 著色環境（`FORCE_COLOR` / `NO_COLOR` / `NODE_DISABLE_COLORS` / 目標流是否 TTY）；顯式 `colorize` 優先。採集管道要 NDJSON 時改 `format: 'json'`（json 預設不著色）。

掛到 Logger 時最少這樣寫：

```typescript
{ transport: new ConsoleTransport(), level: 'debug' },
```

管道採集、不要顏色時：

```typescript
new ConsoleTransport({
  // [!code focus:3]
  format: 'json',
  colorize: false,
});
```

未設 `output` 時，error / fatal 預設進 stderr，其餘進 stdout。容器裡希望**全部進同一流**（例如只採集 stdout）時，固定 `output`：

```typescript
new ConsoleTransport({
  format: 'json',
  output: process.stdout, // [!code highlight]
});
```

只要改某幾個等級的顏色時傳 `colors`；要把 warn 也打進 stderr 時改 `stderrLevels`：

```typescript
new ConsoleTransport({
  colors: { info: 'cyan', warn: 'yellowBright' },
  stderrLevels: ['warn', 'error', 'fatal'], // [!code highlight]
});
```

設了 `output` 後會忽略 `stderrLevels` 分流。

### FileTransport

追加寫本地檔案；目錄不存在會自動建。不傳 `file` 時預設是 `./logs/{year}-{month}-{day}/{level}.log`。

固定單檔案：

```typescript
{
  transport: new FileTransport({ file: './logs/app.log' }),
  level: 'warn',
},
```

按日、按等級分檔案——用佔位符 `{year}` / `{month}` / `{day}` / `{level}`：

```typescript
new FileTransport({
  file: './logs/{year}-{month}-{day}/{level}.log', // [!code highlight]
  format: 'json',
});
```

流量很大、想按小時甚至分鐘切開時，再加上 `{hour}` / `{minute}` / `{second}`：

```typescript
new FileTransport({
  file: './logs/{year}-{month}-{day}-{hour}/{level}.log', // [!code highlight]
  format: 'json',
});
```

路徑要按業務動態算時，傳函式：

```typescript
new FileTransport({
  file: (log) => {
    return `./logs/${log.level}/${log.timestamp.toISOString().slice(0, 10)}.log`;
  },
  format: 'json',
});
```

給 Fluent Bit 等轉發時用 `format: 'json'`（每行一條 NDJSON）。要收緊許可權再設 `fileMode` / `dirMode`（Node `Mode`，如 `0o640`）：

```typescript
new FileTransport({
  file: './logs/app.log',
  format: 'json',
  fileMode: 0o640, // [!code highlight]
  dirMode: 0o750,
});
```

### StreamTransport

寫任意 Writable（單元測試假流、程序管道）。`stream` 必填；`format` 預設 text。

```typescript
import { PassThrough } from 'node:stream';

const sink = new PassThrough();
new StreamTransport({
  stream: sink, // [!code highlight]
  format: 'json',
});
```

### WebhookTransport

HTTP 推到告警 / 自建收集端點。`url` 必填；method 預設 POST；`format` 預設 `json`（`formatLog` 的 JSON 字串）。

最小用法：

```typescript
new WebhookTransport({
  url: process.env.ALERT_WEBHOOK_URL!, // [!code highlight]
});
```

鑑權、調大超時、或按對端協議拼 body：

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

`format` 也可是 `'text'` / `'json'`。未手寫 `Content-Type` 時，這兩種會自動補上。

### CustomTransport

自建消費邏輯；`this` 上可調 `formatLog` / `dateToString`。

```typescript
new CustomTransport({
  async consume(log) {
    // [!code highlight]
    await myQueue.push(this.formatLog(log, 'json'));
  },
});
```

單條失敗一般不堵其它出口。需要更細控制時可繼承 `Transport`。

### SentryTransport

```bash
pnpm add @aomex/logger-sentry-transport
```

構造時用 `dsn` 完成 `Sentry.init`。DSN 走環境變數，別寫進倉庫。level 建議至少 error。

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

{
  transport: new SentryTransport({
    dsn: process.env.SENTRY_DSN!, // [!code highlight]
  }),
  level: 'error',
},
```

關停前要等上報刷完時調大 **`flushTimeout`**（毫秒，預設 `2000`）——它作用在 `logger.flush()` / 生命週期銷燬時的 `Sentry.flush`：

```typescript
new SentryTransport({
  dsn: process.env.SENTRY_DSN!,
  flushTimeout: 5_000, // [!code highlight]
});
```

**`dataCollection`** 控制 SDK 自動採集哪些資料（Cookie、請求體等）。省略或 `false`：文件預設是關掉採集；`true`：跟 `@sentry/node` 預設開放策略；物件：在「全關」底上淺合併打開個別項：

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

適合「程序要掛了再叫人」；別綁一大堆 warn。`botToken` / `chatId` 必填。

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

請求總超時（含 grammy auto-retry 等待）用 **`timeout`**，預設 `120_000`。正文預設是 `[level] 時間`、message、可選 bindings / exception；要對齊你們的告警模板時傳 **`format`**：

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

#### 合併刷屏：dedupe

預設**每條立即傳送**。同一 fatal 在短時間狂打、把群刷爆時，再開 **`dedupe`**。

最簡單：`dedupe: true`——預設視窗 **60 秒**，指紋按 `level` + `message` + `exception`（**不含** bindings）。視窗內相同指紋合成一條：首條仍是完整正文；其後先追加一行「還有 N 次」（語言跟應用 `language` 走），再逐條追加 ISO 時間與 bindings（若有）。計數行排在時間列表前，訊息被 Telegram 長度截斷時仍容易看見。

```typescript
new TelegramTransport({
  // [!code focus:6]
  botToken: process.env.TG_BOT_TOKEN!,
  chatId: process.env.TG_CHAT_ID!,
  dedupe: true, // 默认 interval 60_000
});
```

要改視窗，或把部分 bindings 算進指紋（避免「同一錯誤、不同 requestId」被拆成無數條，或反過來必須按使用者拆開），傳物件：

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

| 選項          | 幹什麼                                           | 預設（`dedupe: true` 時）      |
| ------------- | ------------------------------------------------ | ------------------------------ |
| `interval`    | 合併視窗（毫秒）                                 | `60_000`                       |
| `bindingKeys` | 指紋是否 / 如何納入 bindings：`'all'` 或鍵名陣列 | 不納入                         |
| `fingerprint` | 自定義指紋函式                                   | 按 level + message + exception |

傳 `dedupe: false` 或不寫該欄位，都是立即傳送。

## 多出口組合

把上面拼進同一份 `Logger`，按等級分流；生產常順手開 `cleanStack`：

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

也可以只要檔案、交給 Fluent Bit 等轉發——應用側更瘦。

## 請求級上下文：withBindings

排查時要「這條日誌屬於哪個請求」：在 Web mount 靠前包住 next()，下游日誌自動帶欄位。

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

鑑權後再補 userId（與外層合併，同名鍵內層覆蓋）：

```typescript
await logger.withBindings({ userId: ctx.auth.bearer.data.id }, next);
```

Console / Cron 同樣用這份 `logger`。關停或測試結束前可 `await logger.flush()`。

::: warning
withBindings 必須把 await next() 包在回撥裡，否則下游日誌可能不在同一上下文。
:::

## 相關

- [服務層](/zh-TW/core/service)
- [中介軟體](/zh-TW/core/middleware)
- [訪問日誌](/zh-TW/web/middleware/access-log)（HTTP 一行耗時，和分級出口互補）
