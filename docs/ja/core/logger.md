---
outline: deep
---

# ログ

プロセスが動き出したあと、直前に何が起きたかを知りたくなります。起動が成功した、決済が失敗した、データベースに繋がらない。`Logger` は指定した場所へこうした記録を書きます。`new Logger({ transports })` で行き先を宣言し、**同じインスタンス**を Web / Console / WebSocket の `logger` に渡します。プロジェクトをすでに [クイックインストール](/ja/starting/installation) で立ち上げているなら、スキャフォールドはたいてい `src/services/logger.service.ts` を用意しています。

## インストールして最小の出口を作る

プロジェクト根で実行します：

```bash
pnpm add @aomex/logger @aomex/common
```

`src/services/logger.service.ts` を**新規作成**します（または開く）。まず手元のコンソール + ファイルを起こし、あとからスタック掃除、Sentry、Telegram を足します：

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

`transports` を渡さないときの既定は `[]` で、何も出力しません。

## WebApp に掛け、業務から直接出す

`WebApp` / `ConsoleApp` / `WebsocketApp` は同じ `logger` を受け取ります。`src/web.ts` を開きます：

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

const app = new WebApp({
  logger, // [!code highlight]
  language: { mode: 'fixed', language: 'ja-JP' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});

app.listen(3000);

logger.info('サービスは準備完了');
```

業務コードは直接 `import { logger } from '@/services/logger.service'` します。リクエスト処理中の `ctx.logger` はこれと同じ参照で、第三者ミドルウェアやアプリ内ミドルウェア向けです（ctx しか手元にないとき）。どちらから出しても効果は同じです。

起動：

```bash
pnpm start
```

端末には `[info] 2026-12-25 13:00:00 サービスは準備完了` に近い行が出るはずです。わざと `logger.warn('ディスクがもうすぐ満杯')` を出すと、`./logs/app.log` にもこの行が入ります（ファイル出口の level は `warn` なので、`info` はこのファイルには書かれません）。

## レベルとシグネチャ

各ログには **level** があります。うるさい順は trace → debug → info → warn → error → fatal です。出口表の `level` が、どれだけうるさいメッセージまでこの通路に入れるかを決めます。`level` を配らないときは六段階すべてオンです。フレームワークは `NODE_ENV` でレベルを自動オフにしません。

- `trace` / `debug` / `info`：本文だけ受け、引数は文字列
- `warn` / `error` / `fatal`：本文だけでもよく、`(err)` や `(err, message)` も渡せます。`err` は `unknown`（`catch` した値を含む）で、`exception` にシリアライズされます
- 構造化フィールドは後述の [withBindings](#リクエスト単位のコンテキストwithbindings) を使い、`info` の後ろにオブジェクトを足さない
- ログメソッドは同期（`void` を返す）で、`await` しません。キューを吐き切ってからプロセスを閉じたいときだけ `await logger.flush()`

```typescript
import { logger } from '@/services/logger.service';

logger.trace('決済分岐に入った');
logger.debug('cart=3 items');
logger.info('サービスは準備完了');
logger.warn('在庫が少ない');
logger.error(err, '決済に失敗した');
logger.fatal(err, 'データベースが使えない。終了する');
```

本番で debug / trace を長くオンにすると、ホットパスもディスクも耐えられません。業務の失敗は error、fatal はプロセスが不健全なときだけ使います。

ある出口が warn〜error だけ欲しく、fatal の連打を避けたいときは区間ゲートを使います。`{ min }` はこのレベル以上、`{ max }` はこのレベル以下、両端を書くと閉区間です：

```typescript
import { FileTransport } from '@aomex/logger';

{
  transport: new FileTransport({ file: './logs/app.log' }),
  level: { min: 'warn', max: 'error' }, // [!code highlight]
}
```

あるレベル以上だけ受け取るときは、レベル名を直接書けば足ります。例：`level: 'info'`。

ある出口を一時的に切る（開かない、送らない、flush しない）ときは `disabled: true` にします。Sentry のない環境では、コード構造を変えずに DSN 出口を閉じられます：

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

{
  transport: new SentryTransport({ dsn: process.env.SENTRY_DSN! }),
  level: 'error',
  disabled: process.env.SENTRY_OFF === '1', // [!code highlight]
}
```

## ログを吐き切る：flush

`logger.info(...)` はまずメモリのキューに入り、あとから各出口へ書かれます。テストの終わり、または自分で書いたスクリプトが終了する前に `flush` を呼び、キューと各出口内部のバッファが書き終わるのを待ちます：

```typescript
import { logger } from '@/services/logger.service';

logger.info('タスク終了');
await logger.flush();
```

`WebApp` / `ConsoleApp` を掛けていれば、停止フローが自動で flush します。自分で `new Logger` して App を通さないときは、終了前に手動で `flush` してください。

## スタックを掃除する cleanStack

`logger.error(err)` / `fatal(err)` は例外を `exception` に書き込みます（`stack` と `cause` チェーンを含む）。生の stack には Node のカーネルフレームや `node_modules` の長いパスが混ざり、コンソールでもディスクでも読みにくいです。

`cleanStack` を開くと、ログ書き込み時にこれらの `stack`（`cause` を含む）を掃除します。Node のカーネルフレームは常に除きます。既定では、パスに `node_modules` を含むフレームも除き、プロジェクト内のパスを相対パスにします（ホームディレクトリは `~` に縮めます）。既定は `false` で、生の stack を残します。`true` と `{}` は同じです。

本番で業務スタックを見るとき、いちばん多いのは直接 `true` です：

```typescript
import { ConsoleTransport, Logger } from '@aomex/logger';

export const logger = new Logger({
  transports: [{ transport: new ConsoleTransport(), level: 'error' }], // [!code focus:3]
  cleanStack: true,
});
```

`logger.error(err, '決済に失敗した')` を一度出すと、`exception.stack` にはたいていリポジトリ内のフレームだけが残り、パスはプロジェクト根からの相対になります。

依存のスタックを残したい（第三者ライブラリを調べる）、またはパスのキーワードでビルド成果物のフレームも捨てたいときは、オブジェクトを渡します：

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

| オプション | 何をするか | 既定 |
| --- | --- | --- |
| `nodeModules` | パスに `node_modules` を含むフレームを捨てるか | `true` |
| `exclude` | 追加のパスキーワード。当たればフレームを捨てる（上の行と重ねる） | `[]` |
| `pretty` | `file://` を普通のパスにし、ホームディレクトリを `~` に縮める | `true` |
| `basePath` | この接頭辞から相対パスにする。`false` なら相対化しない | `process.cwd()` |

`pretty: false` のときは `file://` とホームディレクトリを書き換えませんが、`basePath` による相対パス化はまだ行われることがあります。

## 先に出口を選ぶ

| 出口 | パッケージ | いつ使うか |
| --- | --- | --- |
| [ConsoleTransport](#consoletransport) | `@aomex/logger` | ローカル開発、コンテナの stdout |
| [FileTransport](#filetransport) | `@aomex/logger` | ディスク、日 / レベルごとにファイル分割 |
| [StreamTransport](#streamtransport) | `@aomex/logger` | 任意の Writable（テスト、パイプ） |
| [WebhookTransport](#webhooktransport) | `@aomex/logger` | 自前の HTTP フックへ送る |
| [CustomTransport](#customtransport) | `@aomex/logger` | 自前キュー / DB / ベンダー SDK |
| [SentryTransport](#sentrytransport) | `@aomex/logger-sentry-transport` | error を Sentry へ |
| [TelegramTransport](#telegramtransport) | `@aomex/logger-telegram-transport` | fatal で人を起こす |

本番のよくある組み合わせは、コンソール info + ファイル warn + Sentry error + Telegram fatal です。各出口が自分の `level` を持ちます。下では出口ごとに配り方を書きます。

### ConsoleTransport

端末へ出します。Logger に掛けるときの最小形：

```typescript
{ transport: new ConsoleTransport(), level: 'debug' }
```

`format` の既定は `'text'` です。収集パイプが1行1件の JSON（NDJSON）を要るときは `'json'` にします。`text` では既定で、Node の色付け環境に合わせて色を出すか決めます（`FORCE_COLOR` / `NO_COLOR` / `NODE_DISABLE_COLORS` / 対象ストリームが TTY か）。`json` の既定は色なしです。パイプ収集で色が要らないとき：

```typescript
import { ConsoleTransport } from '@aomex/logger';

new ConsoleTransport({
  format: 'json', // [!code focus:2]
  colorize: false,
});
```

`output` を配らないと、`error` / `fatal` は既定で stderr、それ以外は stdout へ行きます。コンテナですべて同じ流れに入れたい（たとえば stdout だけ収集する）ときは、`output` を固定します：

```typescript
import { ConsoleTransport } from '@aomex/logger';

new ConsoleTransport({
  format: 'json',
  output: process.stdout, // [!code highlight]
});
```

いくつかのレベルの色だけ変えたいときは `colors` を渡します。warn も stderr に出したいときは `stderrLevels` を変えます。色名は Node の `styleText` と同じで、たとえば `'cyan'`、`'yellowBright'` です：

```typescript
import { ConsoleTransport } from '@aomex/logger';

new ConsoleTransport({
  colors: { info: 'cyan', warn: 'yellowBright' },
  stderrLevels: ['warn', 'error', 'fatal'], // [!code highlight]
});
```

`output` を配ると、`stderrLevels` による振り分けは無視されます。普通は `stdout` / `stderr` を変えません。テストで偽ストリームに差し替えるときだけ渡します。

### FileTransport

ローカルファイルへ追記します。ディレクトリがなければ自動で作ります。`file` を渡さないときの既定は `./logs/{year}-{month}-{day}/{level}.log` です。`format` の既定は `'text'` です。

単一ファイルを固定する：

```typescript
import { FileTransport } from '@aomex/logger';

{
  transport: new FileTransport({ file: './logs/app.log' }),
  level: 'warn',
}
```

オプションを何も渡さず、既定パスで日とレベルに分ける：

```typescript
import { FileTransport } from '@aomex/logger';

new FileTransport();
```

日とレベルでファイルを分ける——プレースホルダ `{year}` / `{month}` / `{day}` / `{level}` を使います：

```typescript
import { FileTransport } from '@aomex/logger';

new FileTransport({
  file: './logs/{year}-{month}-{day}/{level}.log', // [!code highlight]
  format: 'json',
});
```

流量が大きく、時間や分単位で切りたいときは、さらに `{hour}` / `{minute}` / `{second}` を足します：

```typescript
import { FileTransport } from '@aomex/logger';

new FileTransport({
  file: './logs/{year}-{month}-{day}-{hour}/{level}.log', // [!code highlight]
  format: 'json',
});
```

パスを業務に合わせて動的に計算するときは、関数を渡します：

```typescript
import { FileTransport } from '@aomex/logger';

new FileTransport({
  file: (log) => { // [!code highlight]
    return `./logs/${log.level}/${log.timestamp.toISOString().slice(0, 10)}.log`;
  },
  format: 'json',
});
```

[Fluent Bit](https://docs.fluentbit.io/) などの収集器へ渡すときは `format: 'json'`（1行1件）を使います。権限を絞るときは `fileMode` / `dirMode` を配ります（Node のファイルモード。たとえば `0o640` は所有者が読み書き、グループが読み取り）：

```typescript
import { FileTransport } from '@aomex/logger';

new FileTransport({
  file: './logs/app.log',
  format: 'json',
  fileMode: 0o640, // [!code highlight]
  dirMode: 0o750,
});
```

この二つを配らないときは、システムの既定権限を使います。

### StreamTransport

任意の Node `Writable` ストリームへ書きます（単体テストの偽ストリーム、プロセス間パイプ）。`stream` は必須です。`format` の既定は `'text'` です。

```typescript
import { PassThrough } from 'node:stream';
import { StreamTransport } from '@aomex/logger';

const sink = new PassThrough();
new StreamTransport({
  stream: sink, // [!code highlight]
  format: 'json',
});
```

テストでは `sink` から直前に書いた一行を読み、形式を確認できます。

### WebhookTransport

[Webhook](https://en.wikipedia.org/wiki/Webhook) は、イベントが起きたときに HTTP で内容を指定アドレスへ POST することです。自前のアラート入口やチャットボットの Incoming Webhook に向きます。`url` は必須、`method` の既定は `'POST'`、`format` の既定は `'json'` です。

最小の使い方：

```typescript
import { WebhookTransport } from '@aomex/logger';

new WebhookTransport({
  url: process.env.ALERT_WEBHOOK_URL!,
});
```

`url` は `URL` オブジェクトでも渡せます。認証、タイムアウトの延長、相手のプロトコルに合わせた body：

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

`timeoutMs` の既定は `30_000` です。遅いフックでは大きくします。`format` は `'text'` / `'json'` にもできます。`Content-Type` を手書きしていなければ、この二つは自動で補います。相手が 2xx 以外を返すか、`timeoutMs` を超えると、この1件は失敗します。ほかの出口は影響を受けません。

### CustomTransport

自前の消費ロジックです。ログを自前キューへ入れる、データベースへ書く、ベンダー SDK を呼ぶ。コールバックの `this` から `formatLog` / `dateToString` を呼べます。

```typescript
import { CustomTransport } from '@aomex/logger';

new CustomTransport({
  async consume(log) {
    await myQueue.push(this.formatLog(log, 'json')); // [!code highlight]
  },
});
```

1件の失敗は、たいていほかの出口を止めません。接続を開く、バッファを flush する、停止時に解放する必要があるときは、`Transport` を継承し、`consume` と、任意の `onInit` / `flush` / `onDestroy` を実装します：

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

[Sentry](https://docs.sentry.io/platforms/javascript/guides/node/) はエラー監視サービスです。例外とコンテキストをウェブ画面に集め、バージョンやユーザー単位で調べやすくします。Sentry のプロジェクト設定から **DSN**（報告先の文字列）をコピーし、環境変数に入れ、リポジトリには書きません。鍵の読み方は [環境変数](/ja/core/env) を見てください。

```bash
pnpm add @aomex/logger-sentry-transport
```

構築時に `dsn` で SDK を初期化します。level は少なくとも `error` がよいです。

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

{
  transport: new SentryTransport({
    dsn: process.env.SENTRY_DSN!, // [!code highlight]
  }),
  level: 'error',
}
```

停止前に報告の flush を待ちたいときは、`flushTimeout` を大きくします（ミリ秒、既定 `2000`）。`logger.flush()` と、停止破棄時の報告待ちに効きます：

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

new SentryTransport({
  dsn: process.env.SENTRY_DSN!,
  flushTimeout: 5_000, // [!code highlight]
});
```

`dataCollection` は、SDK が自動収集するデータ（Cookie、リクエストボディなど）を制御します。省略または `false`：収集を切る（このパッケージの既定）。`true`：`@sentry/node` の既定開放に従う。オブジェクト：「全部オフ」の上で個別項目を開く。

収集を切る（省略と同じ）：

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

new SentryTransport({
  dsn: process.env.SENTRY_DSN!,
  dataCollection: false,
});
```

SDK の既定に完全に従う（より多くのリクエストデータを集めるので、本番では慎重に）：

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

new SentryTransport({
  dsn: process.env.SENTRY_DSN!,
  dataCollection: true, // [!code highlight]
});
```

Cookie だけ開き、残りは切ったまま：

```typescript
import { SentryTransport } from '@aomex/logger-sentry-transport';

new SentryTransport({
  dsn: process.env.SENTRY_DSN!,
  dataCollection: { cookies: true }, // [!code highlight]
});
```

DSN を間違えると、error ログは Sentry の管理画面に届きません。手元のコンソール出口はいつもどおり表示します。

### TelegramTransport

[Telegram Bot](https://core.telegram.org/bots/tutorial) は `@BotFather` でボットを作り、`botToken` を得ます。ボットをグループへ入れたら、グループの `chatId` を使います。プロセスが落ちそうなときに人を起こす用途向けで、大量の warn は載せないでください。

```bash
pnpm add @aomex/logger-telegram-transport
```

`botToken` / `chatId` は必須です。`chatId` は文字列でも数字でも渡せます。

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

リクエスト全体のタイムアウト（自動再試行の待ちを含む）は `timeout` で、既定は `120_000` ミリ秒です。本文の既定は `[level] 時刻`、message、任意の bindings / exception です。チームのアラート雛形に合わせるときは `format` を渡します：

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

Telegram の1件メッセージには長さ上限があり、長すぎると切り詰められます。token や chatId を間違えると、fatal で人を起こせません。先に手元のコンソールで、ログ自体が出ることを確認してください。

#### 連打をまとめる：dedupe

既定では1件ごとにすぐ送ります。同じ fatal が短時間に連打され、グループが埋まるときに `dedupe` を開きます。

いちばん簡単：`dedupe: true`——既定の窓は **60 秒**（`60_000` ミリ秒）、指紋は `level` + `message` + `exception`（bindings は含まない）。窓の中で同じ指紋は1件にまとめます。最初の1件は完全な本文のまま、そのあと「他 N 回」の一行を足し（言語はアプリの `language` に従う）、さらに ISO 時刻と bindings（あれば）を1件ずつ足します。件数の行は時刻リストより前に来るので、メッセージが長さで切れても見えやすいです。

```typescript
import { TelegramTransport } from '@aomex/logger-telegram-transport';

new TelegramTransport({
  botToken: process.env.TG_BOT_TOKEN!,
  chatId: process.env.TG_CHAT_ID!,
  dedupe: true, // [!code highlight]
});
```

窓を変えたい、または一部の bindings を指紋に入れたい（「同じエラー、違う requestId」が無数の1件に割れないように、あるいは逆にユーザー単位で分けたい）ときは、オブジェクトを渡します：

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

`bindingKeys` の既定は指紋に入れません。必要なら `'all'` またはキー名の配列にします。例：`bindingKeys: ['service', 'region']`。自前の `fingerprint` が優先されます。そのあと bindings を足すかどうかは、引き続き `bindingKeys` が決めます。

| オプション | 何をするか | 既定（`dedupe: true` のとき） |
| --- | --- | --- |
| `interval` | まとめ窓（ミリ秒） | `60_000` |
| `bindingKeys` | 指紋に bindings を入れるか / どう入れるか：`'all'` またはキー名の配列 | 入れない |
| `fingerprint` | 自前の指紋関数 | level + message + exception |

`dedupe: false` を渡すか、このフィールドを書かないと、どちらもすぐ送ります：

```typescript
import { TelegramTransport } from '@aomex/logger-telegram-transport';

new TelegramTransport({
  botToken: process.env.TG_BOT_TOKEN!,
  chatId: process.env.TG_CHAT_ID!,
  dedupe: false,
});
```

`dedupe` を開くと、窓が終わるまでメッセージはメモリに残ります。停止前に App の停止を最後まで走らせるか、`await logger.flush()` してください。でないと最後の数条が送れないことがあります。

## 複数出口の組み合わせ

上のものを同じ `Logger` に組み、レベルで振り分けます。本番ではついでに `cleanStack` を開くことが多いです：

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

ファイルだけ残し、Fluent Bit などに渡すこともできます。ある環境変数が欠けていると、対応する出口は初めてログを書くときに失敗します。ローカルでは先に Console + File だけ残しても構いません。

## リクエスト単位のコンテキスト：withBindings

調査のとき、このログがどのリクエストのものか知りたいなら、Web の mount の手前で `next()` を包みます。下流のログは自動でフィールドを持ちます。入れ子で呼ぶと外側とマージし、同名キーは内側が上書きします。`withBindings` は常に `Promise` を返します。

`src/middleware/bind-request-log.ts` を**新規作成**します：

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

`src/web.ts` の `mount` に掛け、業務ルートより前に置きます：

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

認証のあとに `userId` を足す（外側とマージ）：

```typescript
await logger.withBindings({ userId: ctx.auth.bearer.data.id }, async () => {
  await next();
});
```

いまのリクエストにすでに載っているフィールドを読むとき（たとえば下流の HTTP ヘッダへ転送する）は `bindings()` を使います。コンテキストがなければ空オブジェクトです。返すのは浅いコピーなので、書き換えても後続のログには影響しません：

```typescript
import { logger } from '@/services/logger.service';

const current = logger.bindings();
logger.info(`現在の requestId=${String(current.requestId ?? '')}`);
```

リクエストを一度送ると、コンソールまたは JSON ログに `requestId` が見えるはずです。Console / Cron もこの `logger` を使います。

`withBindings` は `await next()` をコールバックの中に入れなければなりません。でないと下流のログが同じコンテキストにいないことがあります。

HTTP の一行所要時間は [アクセスログ](/ja/web/middleware/access-log) を見てください。レベル別の出口と補い合います。手書きミドルウェアは [ミドルウェア](/ja/core/middleware) を見てください。
