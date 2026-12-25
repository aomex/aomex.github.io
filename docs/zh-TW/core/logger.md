---
outline: deep
---

# 日誌

程式跑起來之後，你需要知道剛才發生了什麼：啟動成功、結賬失敗、資料庫連不上。`Logger` 往指定地方寫這些記錄。你用 `new Logger({ transports })` 宣告往哪兒打，再把**同一個例項**傳給 Web / Console / WebSocket 的 `logger`。專案已經用 [快速安裝](/zh-TW/starting/installation) 拉起來的話，腳手架通常已經帶好 `src/services/logger.service.ts`。

## 安裝並建最小出口

在專案根目錄執行：

```bash
pnpm add @aomex/logger @aomex/common
```

**新建**（或開啟）`src/services/logger.service.ts`。先起一份本機控制台 + 檔案，後面再開清洗堆疊、Sentry、Telegram：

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

不傳 `transports` 時預設 `[]`，什麼都不輸出。

## 掛到 WebApp，業務裡直接打

`WebApp` / `ConsoleApp` / `WebsocketApp` 都要同一份 `logger`。開啟 `src/web.ts`：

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

logger.info('服務已就緒');
```

業務程式碼直接 `import { logger } from '@/services/logger.service'`。請求處理裡的 `ctx.logger` 與它是同一引用，給第三方中介軟體和 app 內中介軟體用（只拿到 ctx 時）。兩邊打日誌效果一樣。

啟動：

```bash
pnpm start
```

終端應出現類似 `[info] 2026-12-25 13:00:00 服務已就緒`。再故意打一條 `logger.warn('磁碟快滿了')`，`./logs/app.log` 裡也會有這一行（檔案出口 level 是 `warn`，`info` 不會寫進這個檔案）。

## 等級與簽名

每條日誌帶 **level**：從吵到安靜是 trace → debug → info → warn → error → fatal。出口表裡設的 `level` 決定多吵的才進這個通道。未配 `level` 時六級全開。框架不會按 `NODE_ENV` 自動關等級。

- `trace` / `debug` / `info`：只收文案，引數是字串
- `warn` / `error` / `fatal`：可以只傳文案，也可以傳 `(err)` 或 `(err, message)`。`err` 是 `unknown`（含 `catch` 到的值），會序列化進 `exception`
- 結構化欄位用後面的 [withBindings](#請求級上下文withbindings)，不要再往 `info` 後面塞物件
- 寫日誌方法是同步的（返回 `void`），不用 `await`。要等佇列刷完再關程序時再 `await logger.flush()`

```typescript
import { logger } from '@/services/logger.service';

logger.trace('進入結賬分支');
logger.debug('cart=3 items');
logger.info('服務已就緒');
logger.warn('庫存偏低');
logger.error(err, '結賬失敗');
logger.fatal(err, '資料庫不可用，準備退出');
```

生產長期開 debug / trace 會讓熱路徑和磁碟都受不了。業務失敗用 error，fatal 留給程序不健康。

某一齣口只要 warn～error、不要 fatal 刷屏時，用區間門禁。`{ min }` 表示這一級及以上；`{ max }` 表示這一級及以下；兩端都寫則是閉區間：

```typescript
import { FileTransport } from '@aomex/logger';

{
  transport: new FileTransport({ file: './logs/app.log' }),
  level: { min: 'warn', max: 'error' }, // [!code highlight]
}
```

只收某一級及以上時，直接寫等級名即可，例如 `level: 'info'`。

臨時關掉某條出口（不開啟、不投遞、不 flush）時設 `disabled: true`。沒有 Sentry 的環境可以把 DSN 出口關掉，而不用改程式碼結構：

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

{
  transport: new SentryTransport({ dsn: process.env.SENTRY_DSN! }),
  level: 'error',
  disabled: process.env.SENTRY_OFF === '1', // [!code highlight]
}
```

## 等日誌刷完：flush

`logger.info(...)` 先進入記憶體佇列，稍後才寫到各出口。測試結束、或你自己寫的指令碼要退出前，呼叫 `flush`，等佇列和各出口內部緩衝都寫完：

```typescript
import { logger } from '@/services/logger.service';

logger.info('任務結束');
await logger.flush();
```

掛了 `WebApp` / `ConsoleApp` 時，關停流程會自動刷。自己 `new Logger` 卻不走 App 時，退出前請手動 `flush`。

## 清洗堆疊 cleanStack

`logger.error(err)` / `fatal(err)` 會把異常寫進 `exception`（含 `stack` 與 `cause` 鏈）。原始 stack 常夾著 Node 核心幀、`node_modules` 長路徑，控制台和落盤難掃。

開啟 `cleanStack` 後，寫日誌時清洗這些 `stack`（含 `cause`）：始終去掉 Node 核心幀；預設再去掉路徑含 `node_modules` 的幀，並把專案內路徑收成相對路徑（家目錄縮成 `~`）。預設 `false`，保持原始 stack。`true` 與 `{}` 等價。

生產看業務棧時，最常見是直接 `true`：

```typescript
import { ConsoleTransport, Logger } from '@aomex/logger';

export const logger = new Logger({
  transports: [{ transport: new ConsoleTransport(), level: 'error' }], // [!code focus:3]
  cleanStack: true,
});
```

打一條 `logger.error(err, '結賬失敗')` 後，`exception.stack` 裡通常只剩你倉庫內的幀，路徑相對專案根。

要保留依賴棧（排查第三方庫）、或再按路徑關鍵詞丟掉構建產物幀時，傳物件：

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

| 選項 | 幹什麼 | 預設 |
| --- | --- | --- |
| `nodeModules` | 是否丟掉路徑含 `node_modules` 的幀 | `true` |
| `exclude` | 額外路徑關鍵詞，命中則丟幀（與上一行疊加） | `[]` |
| `pretty` | `file://` 轉普通路徑、家目錄縮 `~` | `true` |
| `basePath` | 從此字首切成相對路徑；`false` 不相對化 | `process.cwd()` |

`pretty: false` 時不再把 `file://` 和家目錄改寫，但仍可能按 `basePath` 收成相對路徑。

## 先選出口

| 出口 | 包 | 什麼時候用 |
| --- | --- | --- |
| [ConsoleTransport](#consoletransport) | `@aomex/logger` | 本地開發、容器 stdout |
| [FileTransport](#filetransport) | `@aomex/logger` | 落盤、按日/等級分檔案 |
| [StreamTransport](#streamtransport) | `@aomex/logger` | 寫任意 Writable（測試、管道） |
| [WebhookTransport](#webhooktransport) | `@aomex/logger` | 推到自定義 HTTP 鉤子 |
| [CustomTransport](#customtransport) | `@aomex/logger` | 自建佇列 / DB / 廠商 SDK |
| [SentryTransport](#sentrytransport) | `@aomex/logger-sentry-transport` | error 進 Sentry |
| [TelegramTransport](#telegramtransport) | `@aomex/logger-telegram-transport` | fatal 叫醒人 |

生產常見組合：控制台 info + 檔案 warn + Sentry error + Telegram fatal。每個出口自己設 `level`。下面按出口講怎麼配。

### ConsoleTransport

打到終端。掛到 Logger 時最少這樣寫：

```typescript
{ transport: new ConsoleTransport(), level: 'debug' }
```

`format` 預設 `'text'`。採集管道要一行一條 JSON（NDJSON）時改 `'json'`。`text` 下預設按 Node 著色環境決定要不要顏色（`FORCE_COLOR` / `NO_COLOR` / `NODE_DISABLE_COLORS` / 目標流是否 TTY）；`json` 預設不著色。管道採集、不要顏色時：

```typescript
import { ConsoleTransport } from '@aomex/logger';

new ConsoleTransport({
  format: 'json', // [!code focus:2]
  colorize: false,
});
```

未設 `output` 時，`error` / `fatal` 預設進 stderr，其餘進 stdout。容器裡希望全部進同一流（例如只採集 stdout）時，固定 `output`：

```typescript
import { ConsoleTransport } from '@aomex/logger';

new ConsoleTransport({
  format: 'json',
  output: process.stdout, // [!code highlight]
});
```

只要改某幾個等級的顏色時傳 `colors`；要把 warn 也打進 stderr 時改 `stderrLevels`。顏色名與 Node `styleText` 一致，例如 `'cyan'`、`'yellowBright'`：

```typescript
import { ConsoleTransport } from '@aomex/logger';

new ConsoleTransport({
  colors: { info: 'cyan', warn: 'yellowBright' },
  stderrLevels: ['warn', 'error', 'fatal'], // [!code highlight]
});
```

設了 `output` 後會忽略 `stderrLevels` 分流。一般不用改 `stdout` / `stderr`；測試裡要換成假流時再傳。

### FileTransport

追加寫本地檔案；目錄不存在會自動建。不傳 `file` 時預設是 `./logs/{year}-{month}-{day}/{level}.log`。`format` 預設 `'text'`。

固定單檔案：

```typescript
import { FileTransport } from '@aomex/logger';

{
  transport: new FileTransport({ file: './logs/app.log' }),
  level: 'warn',
}
```

不傳任何選項、按預設路徑分日分等級：

```typescript
import { FileTransport } from '@aomex/logger';

new FileTransport();
```

按日、按等級分檔案——用佔位符 `{year}` / `{month}` / `{day}` / `{level}`：

```typescript
import { FileTransport } from '@aomex/logger';

new FileTransport({
  file: './logs/{year}-{month}-{day}/{level}.log', // [!code highlight]
  format: 'json',
});
```

流量很大、想按小時甚至分鐘切開時，再加上 `{hour}` / `{minute}` / `{second}`：

```typescript
import { FileTransport } from '@aomex/logger';

new FileTransport({
  file: './logs/{year}-{month}-{day}-{hour}/{level}.log', // [!code highlight]
  format: 'json',
});
```

路徑要按業務動態算時，傳函式：

```typescript
import { FileTransport } from '@aomex/logger';

new FileTransport({
  file: (log) => { // [!code highlight]
    return `./logs/${log.level}/${log.timestamp.toISOString().slice(0, 10)}.log`;
  },
  format: 'json',
});
```

給 [Fluent Bit](https://docs.fluentbit.io/) 等採集器轉發時用 `format: 'json'`（每行一條）。要收緊許可權再設 `fileMode` / `dirMode`（Node 的檔案模式，如 `0o640` 表示所有者可讀寫、組可讀）：

```typescript
import { FileTransport } from '@aomex/logger';

new FileTransport({
  file: './logs/app.log',
  format: 'json',
  fileMode: 0o640, // [!code highlight]
  dirMode: 0o750,
});
```

不設這兩個時用系統預設許可權。

### StreamTransport

寫任意 Node `Writable` 流（單元測試假流、程序管道）。`stream` 必填；`format` 預設 `'text'`。

```typescript
import { PassThrough } from 'node:stream';
import { StreamTransport } from '@aomex/logger';

const sink = new PassThrough();
new StreamTransport({
  stream: sink, // [!code highlight]
  format: 'json',
});
```

測試裡可以從 `sink` 讀出剛寫入的那一行，確認格式。

### WebhookTransport

[Webhook](https://en.wikipedia.org/wiki/Webhook) 就是有事件時用 HTTP 把內容 POST 到你給的地址。適合自建告警入口、聊天機器人 Incoming Webhook。`url` 必填；`method` 預設 `'POST'`；`format` 預設 `'json'`。

最小用法：

```typescript
import { WebhookTransport } from '@aomex/logger';

new WebhookTransport({
  url: process.env.ALERT_WEBHOOK_URL!,
});
```

`url` 也可以傳 `URL` 物件。鑑權、調大超時、或按對端協議拼 body：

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

`timeoutMs` 預設 `30_000`，慢鉤子再加大。`format` 也可是 `'text'` / `'json'`。未手寫 `Content-Type` 時，這兩種會自動補上。對端返回非 2xx、或超過 `timeoutMs`，這一條會失敗；其它出口不受影響。

### CustomTransport

自建消費邏輯：把日誌推進自建佇列、寫資料庫、或呼叫廠商 SDK。回撥裡的 `this` 上可調 `formatLog` / `dateToString`。

```typescript
import { CustomTransport } from '@aomex/logger';

new CustomTransport({
  async consume(log) {
    await myQueue.push(this.formatLog(log, 'json')); // [!code highlight]
  },
});
```

單條失敗一般不堵其它出口。需要開啟連線、刷緩衝、關停時釋放時，繼承 `Transport`，分別實現 `consume`，以及可選的 `onInit` / `flush` / `onDestroy`：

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

[Sentry](https://docs.sentry.io/platforms/javascript/guides/node/) 是錯誤監控服務：把異常和上下文集中到網頁上，方便按版本、按使用者排查。在 Sentry 專案設定裡複製 **DSN**（一串上報地址），放進環境變數，別寫進倉庫。金鑰怎麼讀見 [環境變數](/zh-TW/core/env)。

```bash
pnpm add @aomex/logger-sentry-transport
```

構造時用 `dsn` 完成 SDK 初始化。level 建議至少 `error`。

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

{
  transport: new SentryTransport({
    dsn: process.env.SENTRY_DSN!, // [!code highlight]
  }),
  level: 'error',
}
```

關停前要等上報刷完時調大 `flushTimeout`（毫秒，預設 `2000`）。它作用在 `logger.flush()` 以及關停銷燬時的上報等待：

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

new SentryTransport({
  dsn: process.env.SENTRY_DSN!,
  flushTimeout: 5_000, // [!code highlight]
});
```

`dataCollection` 控制 SDK 自動採集哪些資料（Cookie、請求體等）。省略或 `false`：關掉採集（本包預設）；`true`：跟 `@sentry/node` 預設開放策略；物件：在「全關」底上打開個別項。

關掉採集（與省略相同）：

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

new SentryTransport({
  dsn: process.env.SENTRY_DSN!,
  dataCollection: false,
});
```

完全跟隨 SDK 預設（會採集更多請求資料，生產慎用）：

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

new SentryTransport({
  dsn: process.env.SENTRY_DSN!,
  dataCollection: true, // [!code highlight]
});
```

只打開 Cookie、其餘仍關：

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

new SentryTransport({
  dsn: process.env.SENTRY_DSN!,
  dataCollection: { cookies: true }, // [!code highlight]
});
```

DSN 填錯時，error 日誌到不了 Sentry 後臺；本機控制台出口仍會照常列印。

### TelegramTransport

[Telegram Bot](https://core.telegram.org/bots/tutorial) 用 `@BotFather` 建立機器人，拿到 `botToken`；把機器人拉進群后，用群的 `chatId`。適合程序要掛了再叫人，別綁一大堆 warn。

```bash
pnpm add @aomex/logger-telegram-transport
```

`botToken` / `chatId` 必填。`chatId` 可以是字串或數字。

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

請求總超時（含自動重試等待）用 `timeout`，預設 `120_000` 毫秒。正文預設是 `[level] 時間`、message、可選 bindings / exception。要對齊你們的告警模板時傳 `format`：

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

Telegram 單條訊息有長度上限，過長會被截斷。token 或 chatId 填錯時，fatal 叫不醒人；先在本機用控制台確認日誌本身能打出來。

#### 合併刷屏：dedupe

預設每條立即傳送。同一 fatal 在短時間狂打、把群刷爆時，再開 `dedupe`。

最簡單：`dedupe: true`——預設視窗 **60 秒**（`60_000` 毫秒），指紋按 `level` + `message` + `exception`（不含 bindings）。視窗內相同指紋合成一條：首條仍是完整正文；其後先追加一行「還有 N 次」（語言跟應用 `language` 走），再逐條追加 ISO 時間與 bindings（若有）。計數行排在時間列表前，訊息被長度截斷時仍容易看見。

```typescript
import { TelegramTransport } from '@aomex/logger-telegram-transport';

new TelegramTransport({
  botToken: process.env.TG_BOT_TOKEN!,
  chatId: process.env.TG_CHAT_ID!,
  dedupe: true, // [!code highlight]
});
```

要改視窗，或把部分 bindings 算進指紋（避免「同一錯誤、不同 requestId」被拆成無數條，或反過來必須按使用者拆開），傳物件：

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

`bindingKeys` 預設不納入指紋。需要時寫成 `'all'` 或鍵名陣列，例如 `bindingKeys: ['service', 'region']`。自定義 `fingerprint` 優先生效；是否再拼 bindings 仍由 `bindingKeys` 決定。

| 選項 | 幹什麼 | 預設（`dedupe: true` 時） |
| --- | --- | --- |
| `interval` | 合併視窗（毫秒） | `60_000` |
| `bindingKeys` | 指紋是否 / 如何納入 bindings：`'all'` 或鍵名陣列 | 不納入 |
| `fingerprint` | 自定義指紋函式 | 按 level + message + exception |

傳 `dedupe: false` 或不寫該欄位，都是立即傳送：

```typescript
import { TelegramTransport } from '@aomex/logger-telegram-transport';

new TelegramTransport({
  botToken: process.env.TG_BOT_TOKEN!,
  chatId: process.env.TG_CHAT_ID!,
  dedupe: false,
});
```

開了 `dedupe` 後，視窗未結束時訊息還在記憶體裡。關停前請讓 App 走完關停，或 `await logger.flush()`，否則最後幾條可能發不出去。

## 多出口組合

把上面拼進同一份 `Logger`，按等級分流；生產常順手開 `cleanStack`：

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

也可以只要檔案、交給 Fluent Bit 等轉發。某個環境變數缺失時，對應出口會在第一次寫日誌時失敗；本地可先只留 Console + File。

## 請求級上下文：withBindings

排查時要知道這條日誌屬於哪個請求：在 Web mount 靠前包住 `next()`，下游日誌自動帶欄位。巢狀呼叫時與外層合併，同名鍵由內層覆蓋。`withBindings` 始終返回 `Promise`。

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

掛到 `src/web.ts` 的 `mount` 裡、業務路由之前：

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

鑑權後再補 `userId`（與外層合併）：

```typescript
await logger.withBindings({ userId: ctx.auth.bearer.data.id }, async () => {
  await next();
});
```

要讀當前請求已經掛上的欄位（例如再轉發給下游 HTTP 頭）時，用 `bindings()`。沒有上下文時得到空物件；返回的是淺複製，改它不會影響後續日誌：

```typescript
import { logger } from '@/services/logger.service';

const current = logger.bindings();
logger.info(`當前 requestId=${String(current.requestId ?? '')}`);
```

打一條請求後，控制台或 JSON 日誌裡應能看到 `requestId`。Console / Cron 同樣用這份 `logger`。

`withBindings` 必須把 `await next()` 包在回撥裡，否則下游日誌可能不在同一上下文。

HTTP 一行耗時見 [訪問日誌](/zh-TW/web/middleware/access-log)，和分級出口互補。手寫中介軟體見 [中介軟體](/zh-TW/core/middleware)。
