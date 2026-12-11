---
outline: deep
---

# 定時タスク Cron

Console プロセス内で既存コマンドをスケジュール実行：手で `aomex report:daily` を打つのとスケジュールトリガーは**同じ** action と `options()` を通る。`crons()` がスケジューラと管理口を起動；`cron()` は各コマンドの mount に計画を宣言。複数レプリカでは store を共有しないと二重起動する。

```bash
pnpm add @aomex/cron
```

## ConsoleApp に crons() を載せる

`crons()` は Console プロセスでスケジューラを起動：`commanders` ディレクトリ内の `cron()` 付きコマンドを走査し、時刻になると CLI と同じ経路で action を実行。ローカル HTTP 管理口も提供（`port` 必須）。**Console にだけ**載せる。WebApp には載せない。

::: warning
`WebApp.mount` に載せると HTTP とスケジュール入口が混ざる。分ける。
:::

```typescript
import { commanders, ConsoleApp } from '@aomex/console';
import { crons } from '@aomex/cron';
import { logger } from '@/services/logger.service';

const app = new ConsoleApp({
  logger,
  language: 'zh-CN',
  mount: [
    // [!code focus:7]
    crons({
      commanders: './src/commanders', // [!code highlight]
      port: 9786,
    }),
    commanders('./src/commanders'),
  ],
});
```

`commanders` は下の `commanders()` と**同じディレクトリ**で、スケジューラが `cron()` を見つけられる。`port` はローカルで状態確認・停止用（有効範囲 1–65535）。

子タスクはスケジューラプロセスの `process.execArgv` を**そのまま継承**（`--config-file`、`--env-file`、`--import` など）。フレームワークは cwd の `node.config.json` の有無で自動補完しない。Cron プロセス起動時に scripts / 起動コマンドで必要な Node フラグを付け、子も同じになるようにする。

コマンドに計画を宣言（[コマンドルーティング](/ja/console/commander) と同ファイルでよい）：

```typescript
import { Commander } from '@aomex/console';
import { cron } from '@aomex/cron';

export const commander = new Commander();

commander.create('report:daily', {
  // [!code focus:6]
  mount: [cron('0 9 * * *')], // [!code highlight]
  action: async (ctx) => {
    await sendReport();
  },
});
```

文字列は `{ time: '...' }` と等価（5 フィールドは分から、6 フィールドは秒含む）。式全体を覚えたくないときはフィールド組み合わせ（未指定は `*` / 秒は既定 `0`）：

```typescript
commander.create('heartbeat', {
  mount: [
    cron({
      // [!code focus:4]
      minute: '*/15',
      hour: '9-17',
      dayOfWeek: '1-5', // 月〜金、稼働時間帯 15 分ごと
    }),
  ],
  action: async () => {
    await ping();
  },
});
```

同じ計画で**複数実行の重なり**を許す（スループット型エクスポートなど）とき `concurrent` を大きく、または `'infinity'`：

```typescript
cron({
  time: '0 * * * *',
  concurrent: 'infinity', // [!code highlight]
});
```

実行：プロセスは常駐サービスとして動かすことが多い。`aomex` CLI だけで同コマンドを手実行して切り分けも可。`crons()` は管理用サブコマンドも登録（`cron:stats`、`cron:stop` など。パッケージの `--help` を参照）。

## 長タスクでの ctx.cron

スケジュール起動の action と手 CLI は同じ Console コンテキスト。長時間タスクでは **ctx.cron** が今回のスケジュール時刻と、用途の違う 2 種類の生存判定を出す——シーンごとに**分けて**使い、1 つのループ条件に無理に詰め込まない。

- `scheduleTime` / `executionTime` / `nextScheduleTime`：ログ・監査用
- `isAlive()`：運用停止に応答
- `isCurrentEpoch()`：今回の時間窓がまだ有効か

`isAlive()` / `isCurrentEpoch()` の呼び出しのたびに下の**スタックタイムアウト**カウントダウンが今から再計算される（戻り値自体は延長に影響しない）——半永久ループが生存確認を続ける限り、既定タイムアウトで誤殺されにくい。

スケジュールタスクで監査ログを打つときは 3 つの `Date` をそのまま読める（手 CLI ではだいたい `now` に近い）：

```typescript
import { logger } from '@/services/logger.service';

commander.create('report:daily', {
  mount: [cron('0 9 * * *')],
  action: async (ctx) => {
    logger.info({
      scheduleTime: ctx.cron.scheduleTime.toISOString(),
      executionTime: ctx.cron.executionTime.toISOString(),
      nextScheduleTime: ctx.cron.nextScheduleTime.toISOString(),
    });
    await sendReport();
  },
});
```

### isAlive()：半永久ループは停止を聞く

キュー消費、外部状態ポーリングなど「止められるまで回す」ロジックは `while (ctx.cron.isAlive())`。運用が `cron:stop` すると `false` になりループは抜ける。見ないと子プロセスが手動 kill まで空転したり、スタックタイムアウトまで引きずる。

```typescript
action: async (ctx) => {
  while (ctx.cron.isAlive()) {
    // [!code highlight]
    await drainQueue();
  }
};
```

### isCurrentEpoch()：今回の窓内で終わらせる

「次の計画トリガー前に」片付けるバッチ（照合、テーブルスキャン）は各ステップ前に `isCurrentEpoch()`。まだ `true` なら次回スケジュール前。`false` なら打ち切り、残りは次ラウンドへ——次の cron と重ならない。

```typescript
action: async (ctx) => {
  for (const chunk of chunks) {
    if (!ctx.cron.isCurrentEpoch()) {
      // [!code highlight]
      break;
    }
    await processChunk(chunk);
  }
};
```

## 重なり防止：concurrent と waitingTimeout

長タスクの既定 **`concurrent: 1`**：前ラウンドが終わらないうちに新トリガーは待機プールへ、スロット取得を繰り返す。取れなければ **`waitingTimeout`** まで待って破棄——重なり防止。異なる時刻での重なりを許すなら `concurrent` を上げるか `'infinity'`。

`waitingTimeout` 既定 **`10s`**。ミリ秒または `30s` / `1m`。**`0` は待たない**（取れなければ即捨て）。管理するのは「実行権待ち」で、子プロセスの実行時間ではない——実行時間は下の [stuckTimeout](#スタックタイムアウト-stucktimeout)。

前ラウンドがちょい超過することが多く、新トリガにもう少し待たせたいとき：

```typescript
commander.create('reconcile', {
  mount: [
    cron({
      // [!code focus:5]
      time: '*/5 * * * *',
      concurrent: 1,
      waitingTimeout: '30s', // [!code highlight]
    }),
  ],
  action: async (ctx) => {
    await reconcile();
  },
});
```

明確にキュー不要（到点で取れなければスキップ）：

```typescript
cron({
  time: '0 * * * *',
  concurrent: 1,
  waitingTimeout: 0, // [!code highlight]
});
```

## スケジュール実行で引数 args

スケジュール実行でも CLI 引数が要るとき **`args`**——手入力と同じ [options()](/ja/console/options) 検証を再度通る。フィールド名を揃える：

```typescript
import { cron } from '@aomex/cron';
import { options } from '@aomex/console';
import { rule } from '@aomex/common';

commander.create('export', {
  mount: [
    cron({
      // [!code focus:6]
      time: '0 2 * * *',
      args: ['--out', '/data/nightly.csv', '--limit', '1000'], // [!code highlight]
    }),
    options({
      out: rule.string(),
      limit: rule.int().min(1).default(100),
    }),
  ],
  action: async (ctx) => {
    await exportCsv(ctx.options);
  },
});
```

## スタックタイムアウト stuckTimeout

子プロセスが長く終わらない（無限ループ、ある await で固まる、`isAlive` 忘れ）とき、スケジューラは **stuckTimeout** で強制終了：期限で先に `SIGTERM`、まだなら `SIGKILL`。計時は**子プロセス起動**から。0 より大きく必須。ミリ秒または `10m`、`1 hour` など。

「このレポート最長 40 分」と分かっているときは明示上限でゾンビ占拠を防ぐ：

```typescript
commander.create('report:hourly', {
  mount: [
    cron({
      // [!code focus:5]
      time: '0 * * * *',
      stuckTimeout: '45m', // [!code highlight]
    }),
  ],
  action: async (ctx) => {
    await heavyReport();
  },
});
```

半永久ループでは **`isAlive()` / `isCurrentEpoch()` のたび**にスタックカウントダウンが今から再計算（戻り値は延長に影響しない）。ループが生存確認を続ける限り既定 20 分で誤殺されにくい。確認を止めるか `await` 内でデッドロックして呼ばなくなると、カウントが尽きる：

```typescript
commander.create('queue:drain', {
  mount: [
    cron({
      minute: '*',
      stuckTimeout: '10m', // [!code highlight]
    }),
  ],
  action: async (ctx) => {
    while (ctx.cron.isAlive()) {
      // [!code highlight]
      // 各 isAlive で延長；drainQueue 内で 10m 超え固まっても殺される
      await drainQueue();
    }
  },
});
```

**stuckTimeout 未設定**でも自動上限あり：

| 場合                                                                       | 動作                                                                                           |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| スケジュール間隔 **20 分未満**                                             | 起動から **20 分**超え固まれば終了                                                             |
| スケジュール間隔 **≥** 20 分                                               | **次トリガ 10 秒前**に終了；実行権取得時に既にその 10 秒内なら今回は起動せず**即**スロット解放 |
| 起動後 `isAlive()` / `isCurrentEpoch()` を呼ぶ（手書き stuckTimeout なし） | カウントダウンは今から **20 分**で再計算                                                       |

業務終了後もイベントループを握ったままなら、スケジューラは別経路で強制終了（警告の後 kill）——スタックタイムアウトとは別線。通常 action は仕事を終えて自然終了させる。

## 複数レプリカ：共有 store

既定 `store` はプロセス内 `Caching`（memory）：単機 Console で足りる。複数 Pod / 複数機では各プロセスが各自トリガー——日報が二通、照合が二重はここから。

複数レプリカで同じ計画をクラスタ全体で `concurrent` 分だけ奪い合うには `crons()` に**共有 `Caching`**（よく Redis）。スケジュールと排他は store が調整。業務 action に分散ロックは不要。

```typescript
import { Caching } from '@aomex/cache';
import { CacheRedisAdapter } from '@aomex/cache-redis-adapter';

crons({
  commanders: './src/commanders',
  port: 9786,
  store: new Caching(
    // [!code highlight]
    new CacheRedisAdapter({ host: '127.0.0.1', port: 6379 }),
  ),
});
```

::: warning
複数レプリカで既定メモリ store のままだと、同じ cron が**各**レプリカで 1 回ずつ走る。ローカル単プロセスなら Redis 不要。
:::

| 方式                            | いつ使う                                               |
| ------------------------------- | ------------------------------------------------------ |
| プロセス内 `@aomex/cron`        | `options()` と共有、排他と管理口が要る                 |
| システム crontab で `aomex xxx` | 極めてシンプルなスケジュール、プロセス内ロック無しで可 |

## 次のステップ

- コマンドとエイリアス：[コマンドルーティング](/ja/console/commander)
- CLI 引数：[入力パラメータ](/ja/console/options)
- Console 入口：[Console アプリ](/ja/console/)
