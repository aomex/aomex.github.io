---
outline: deep
---

# ログ

`new Logger({ transports })` で出力先を宣言し、**同じインスタンス**を Web / Console / WebSocket の `logger` に渡します。トランスポートは初回ログ書き込みで遅延接続し、シャットダウン時は内部 `registerLifecycle` で破棄されます。

```bash
pnpm add @aomex/logger
```

まず最小構成（ローカルコンソール + ファイル）を立ち上げ、必要になったら cleanStack・Sentry・Telegram を足します：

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

業務コードは `import { logger } from '@/services/logger.service'` で直接使えます。`ctx.logger` は**同じ参照**で、**サードパーティミドルウェア**や **アプリ内ミドルウェア**で ctx しか無いときに使います。どちらも同じ効果です。

## レベルとシグネチャ

各ログには **level** があります。trace から fatal へ騒がしさが上がります。各トランスポートの `level` が「どれだけ騒いだメッセージをこの出口に通すか」を決めます。

- trace / debug / info：本文のみ `(message)`
- warn / error / fatal：`(message)`、または `(err)` / `(err, message)`——`err` は `unknown`（`catch` 値含む）で `exception` にシリアライズ
- 構造化フィールドは [withBindings](#リクエスト単位のコンテキストwithbindings) に；`info` の後ろにオブジェクトを足さない
- 各出口の `level` は単一レベルか `{ min, max }` 範囲

騒がしい順：trace → debug → info → warn → error → fatal。

ログメソッドは**同期**（`void` を返す）で `await` しません。プロセス終了前にキューを吐き切りたいときだけ `await logger.flush()`。

::: warning
本番で debug / trace を長期オンにするとホットパスとディスクを押し潰します。業務失敗は error、プロセス不健全だけ fatal——すべてを fatal にしないでください。フレームワークは `NODE_ENV` でレベルを自動オフにしません。各トランスポートの `level` ゲートに頼ってください。
:::

```typescript
import { logger } from '@/services/logger.service';

logger.info('服务已就绪');
logger.error(err, '结账失败');
logger.fatal(err, '数据库不可用，准备退出');
```

ある出口が warn〜error だけ欲しく fatal スパムを避けたいときは範囲ゲート：

```typescript
{
  transport: new FileTransport({ file: './logs/app.log' }),
  level: { min: 'warn', max: 'error' }, // [!code highlight]
},
```

出口を一時オフ（`onInit`・配送・`flush` すべてスキップ）するには `disabled: true`：

```typescript
{
  transport: new SentryTransport({ dsn: process.env.SENTRY_DSN! }),
  level: 'error',
  disabled: process.env.SENTRY_OFF === '1', // [!code highlight]
},
```

## cleanStack

`logger.error(err)` / `fatal(err)` は例外を `exception`（`stack` と `cause` 鎖）に書きます。生 stack は Node 内部や長い `node_modules` パスが混ざり、コンソールや落盤で読みにくいです。

**`cleanStack`** を有効にすると、それらの `stack`（`cause` 含む）を**ログ時**に整形します：Node 内部フレームは常に除去；既定では `node_modules` を含むパスのフレームも落とし、プロジェクト内パスはルート相対に（ホームは `~`）。既定 `false` で生 stack を保持。

本番でアプリフレームだけ見たいときは `true` が一般的：

```typescript
export const logger = new Logger({
  // [!code focus:6]
  transports: [{ transport: new ConsoleTransport(), level: 'error' }],
  cleanStack: true, // [!code highlight]
});

logger.error(err, '结账失败');
// exception.stack は多くの場合リポジトリ内フレームだけ、パスはプロジェクト根相対
```

依存スタックを**残す**（サードパーティ調査）や、パスキーワードでビルド成果物フレームを落とすときはオブジェクト：

```typescript
export const logger = new Logger({
  transports: [{ transport: new ConsoleTransport(), level: 'error' }],
  cleanStack: {
    // [!code focus:5]
    nodeModules: false, // node_modules フレームを残す
    exclude: ['dist/vendor', '.pnpm'], // パスにキーワードがあればフレーム削除
    pretty: true, // 既定 true：file:// → 通常パス、ホーム → ~
    basePath: process.cwd(), // 既定 cwd；false で絶対パス維持
  },
});
```

| オプション    | 役割                                           | デフォルト      |
| ------------- | ---------------------------------------------- | --------------- |
| `nodeModules` | パスに `node_modules` を含むフレームを落とすか | `true`          |
| `exclude`     | 追加キーワード；一致フレーム削除（上と累積）   | `[]`            |
| `pretty`      | `file://` を通常パスに、ホームを `~` に        | `true`          |
| `basePath`    | ここから相対化；`false` で相対化しない         | `process.cwd()` |

整形だけ欲しく他は既定なら `cleanStack: true` は `cleanStack: {}` と同義です。

## まず出口を選ぶ

| 出口                                    | パッケージ                         | いつ使う                        |
| --------------------------------------- | ---------------------------------- | ------------------------------- |
| [ConsoleTransport](#consoletransport)   | `@aomex/logger`                    | ローカル開発、コンテナ stdout   |
| [FileTransport](#filetransport)         | `@aomex/logger`                    | ディスク、日付/レベル分割       |
| [StreamTransport](#streamtransport)     | `@aomex/logger`                    | 任意 Writable（テスト、パイプ） |
| [WebhookTransport](#webhooktransport)   | `@aomex/logger`                    | カスタム HTTP フックへプッシュ  |
| [CustomTransport](#customtransport)     | `@aomex/logger`                    | 自前キュー / DB / ベンダー SDK  |
| [SentryTransport](#sentrytransport)     | `@aomex/logger-sentry-transport`   | error を Sentry へ              |
| [TelegramTransport](#telegramtransport) | `@aomex/logger-telegram-transport` | fatal で人を起こす              |

本番の典型：コンソール info、ファイル warn、Sentry error、Telegram fatal。1 チャンネルに全部載せず出口ごとに `level` を設定。以下は各出口の設定例です。

---

### ConsoleTransport

ターミナルへ出力。`text` 形式では既定で Node の着色環境に合わせます（`FORCE_COLOR` / `NO_COLOR` / `NODE_DISABLE_COLORS` / 出力ストリームが TTY か）；明示の `colorize` が優先。収集パイプが NDJSON なら `format: 'json'`（json は既定で着色しません）。

`Logger` への最小配線：

```typescript
{ transport: new ConsoleTransport(), level: 'debug' },
```

パイプ収集・色なし：

```typescript
new ConsoleTransport({
  // [!code focus:3]
  format: 'json',
  colorize: false,
});
```

`output` 未設定時、error / fatal は stderr、その他 stdout。コンテナで**単一ストリーム**（stdout だけ集める）なら `output` 固定：

```typescript
new ConsoleTransport({
  format: 'json',
  output: process.stdout, // [!code highlight]
});
```

特定レベルだけ色を変える `colors`；warn も stderr に `stderrLevels`：

```typescript
new ConsoleTransport({
  colors: { info: 'cyan', warn: 'yellowBright' },
  stderrLevels: ['warn', 'error', 'fatal'], // [!code highlight]
});
```

`output` を設定すると `stderrLevels` 分岐は無視されます。

### FileTransport

ローカルファイルへ追記；ディレクトリ無しは自動作成。`file` 省略時は `./logs/{year}-{month}-{day}/{level}.log`。

単一固定ファイル：

```typescript
{
  transport: new FileTransport({ file: './logs/app.log' }),
  level: 'warn',
},
```

日付・レベル分割——プレースホルダ `{year}` / `{month}` / `{day}` / `{level}`（`{hour}` / `{minute}` / `{second}` も可）：

```typescript
new FileTransport({
  file: './logs/{year}-{month}-{day}/{level}.log', // [!code highlight]
  format: 'json',
});
```

流量が大きく時間で切りたいとき `{hour}` / `{minute}` / `{second}` を追加：

```typescript
new FileTransport({
  file: './logs/{year}-{month}-{day}-{hour}/{level}.log', // [!code highlight]
  format: 'json',
});
```

パスをログから動的に：

```typescript
new FileTransport({
  file: (log) => {
    return `./logs/${log.level}/${log.timestamp.toISOString().slice(0, 10)}.log`;
  },
  format: 'json',
});
```

Fluent Bit 等へ転送するとき `format: 'json'`（1 行 1 NDJSON）。権限を絞る `fileMode` / `dirMode`（Node `Mode`、例 `0o640`）：

```typescript
new FileTransport({
  file: './logs/app.log',
  format: 'json',
  fileMode: 0o640, // [!code highlight]
  dirMode: 0o750,
});
```

### StreamTransport

任意 Writable へ（単体テストの偽ストリーム、パイプ）。`stream` 必須；`format` 既定 text。

```typescript
import { PassThrough } from 'node:stream';

const sink = new PassThrough();
new StreamTransport({
  stream: sink, // [!code highlight]
  format: 'json',
});
```

### WebhookTransport

HTTP でアラート / 自前取り込みへ。`url` 必須；method 既定 POST；`format` 既定 `json`（`formatLog` の JSON 文字列）。

最小：

```typescript
new WebhookTransport({
  url: process.env.ALERT_WEBHOOK_URL!, // [!code highlight]
});
```

認証、タイムアウト延長、相手プロトコル用 body：

```typescript
new WebhookTransport({
  // [!code focus:10]
  url: process.env.ALERT_WEBHOOK_URL!,
  method: 'POST',
  headers: { Authorization: `Bearer ${process.env.HOOK_TOKEN}` },
  timeoutMs: 60_000, // 既定 30_000；遅いフックは増やす
  format: (log) => {
    return JSON.stringify({
      text: `[${log.level}] ${log.message}`,
    });
  },
});
```

`format` は `'text'` / `'json'` も可。`Content-Type` を自前で書かないとき、この2つは自動付与。

### CustomTransport

自前 consume；`this` で `formatLog` / `dateToString`。

```typescript
new CustomTransport({
  async consume(log) {
    // [!code highlight]
    await myQueue.push(this.formatLog(log, 'json'));
  },
});
```

1 件失敗しても他出口は通常ブロックしません。細かく制御するなら `Transport` を継承。

### SentryTransport

```bash
pnpm add @aomex/logger-sentry-transport
```

構築時 `dsn` で `Sentry.init`。DSN は環境変数で、リポジトリに書かない。level は少なくとも error。

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

{
  transport: new SentryTransport({
    dsn: process.env.SENTRY_DSN!, // [!code highlight]
  }),
  level: 'error',
},
```

シャットダウン前に送信完了を待つなら **`flushTimeout`**（ミリ秒、既定 `2000`）——`logger.flush()` / ライフサイクル破棄時の `Sentry.flush` に効きます：

```typescript
new SentryTransport({
  dsn: process.env.SENTRY_DSN!,
  flushTimeout: 5_000, // [!code highlight]
});
```

**`dataCollection`** は SDK が自動収集するデータ（Cookie、リクエストボディ等）。省略または `false`：ドキュメント既定は収集オフ；`true`：`@sentry/node` 既定の開放；オブジェクト：「全オフ」上に浅いマージで個別オン：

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

「プロセスが死ぬときに人を起こす」向き；warn 洪水は載せない。`botToken` / `chatId` 必須。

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

**`timeout`** は grammy auto-retry 待ち含む総タイムアウト；既定 `120_000`。本文既定は `[level] 時間`、message、任意 bindings / exception；テンプレート合わせは **`format`**：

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

#### スパム抑制：dedupe

既定は**各行を即送信**。同じ fatal が短時間に連打してグループを埋めるとき **`dedupe`** を有効に。

最簡：`dedupe: true`——既定ウィンドウ **60 秒**、指紋は `level` + `message` + `exception`（**bindings 不含**）。ウィンドウ内の同指紋は 1 件に：先頭は全文；そのあとロケールに合わせた「あと N 回」行を追記し、続けて各繰り返しの ISO 時刻と bindings（あれば）。カウント行を時刻リストより前に置き、Telegram の長さ切り詰めでも見えやすくする。

```typescript
new TelegramTransport({
  // [!code focus:6]
  botToken: process.env.TG_BOT_TOKEN!,
  chatId: process.env.TG_CHAT_ID!,
  dedupe: true, // 既定 interval 60_000
});
```

ウィンドウ変更や指紋に bindings を含める（同エラー別 requestId を分けたい／ユーザー単位で分けたい）：

```typescript
new TelegramTransport({
  botToken: process.env.TG_BOT_TOKEN!,
  chatId: process.env.TG_CHAT_ID!,
  dedupe: {
    // [!code focus:8]
    interval: 120_000, // 2 分以内同指紋をマージ
    // 既定指紋は bindings 不含；必要なら：
    // bindingKeys: 'all',
    // bindingKeys: ['service', 'region'],
    fingerprint: (log) => {
      // カスタム指紋が優先；bindingKeys で bindings 追記可否
      return `${log.level}:${log.message}`;
    },
  },
});
```

| オプション    | 役割                                               | 既定（`dedupe: true`）      |
| ------------- | -------------------------------------------------- | --------------------------- |
| `interval`    | マージウィンドウ（ms）                             | `60_000`                    |
| `bindingKeys` | 指紋への bindings の入れ方：`'all'` またはキー配列 | 含めない                    |
| `fingerprint` | カスタム指紋関数                                   | level + message + exception |

`dedupe: false` または未指定は即送信。

## 複数出口の組み合わせ

上記を 1 つの `Logger` に載せレベルで振り分け；本番では `cleanStack` も併用することが多いです：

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

ファイルだけにして Fluent Bit 等に任せる構成も可——アプリ側は薄く。

## リクエスト単位のコンテキスト：withBindings

調査で「このログはどのリクエストか」が要るとき：Web mount の前方で `next()` を包み、下流ログにフィールドが付きます。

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

認証後に `userId` を足す（外側とマージ、同名キーは内側優先）：

```typescript
await logger.withBindings({ userId: ctx.auth.bearer.data.id }, next);
```

Console / Cron も同じ `logger`。シャットダウン前やテスト終了前に `await logger.flush()` 可。

::: warning
withBindings はコールバック内で `await next()` を包むこと。さもないと下流ログが同じコンテキストにならないことがあります。
:::

## 関連

- [サービス層](/ja/core/service)
- [ミドルウェア](/ja/core/middleware)
- [アクセスログ](/ja/web/middleware/access-log)（HTTP 1 行と所要時間；レベル別出口と補完）
