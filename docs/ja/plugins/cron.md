---
outline: deep
---

# 定期実行 Cron

Console プロセスで既存の指令をスケジュール実行する。手打ちの aomex report:daily と定期トリガーは**同じ** action と options() を通る。crons() がスケジューラと管理口を起こし、cron() は具体指令の mount に計画を宣言する。複数レプリカでは共有 store が要る。さもないと重複トリガーになる。

```bash
pnpm add @aomex/cron
```

## ConsoleApp に crons()

`crons()` は Console プロセスでスケジューラを起こす。`commanders` ディレクトリ内の `cron()` 付き指令を掃き、時刻になると CLI と同じ経路で action を実行する。本機 HTTP の管理口も提供する（`port` 必須）。**Console にだけ載せる**。WebApp には載せない。

::: warning
`WebApp.mount` に載せると HTTP と定期タスク入口が混ざる。分けよ。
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

`commanders` は下の `commanders()` と**同じディレクトリ**にする。スケジューラが `cron()` を掃ける。`port` は本機の状態照会・停止用（有効範囲 1–65535）。

子タスクはスケジューラの `process.execArgv` を**そのまま継承**する（`--config-file`、`--env-file`、`--import` など）。cwd に `node.config.json` があるかどうかでフレームワークが自動補完することはもうない。Cron プロセス起動の scripts / コマンドに必要な Node フラグを付ければ、子にも同じものが付く。

指令に計画を宣言する（[指令ルート](/ja/console/commander) と同じファイルでよい）：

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

文字列は `{ time: '...' }` と等価（5 段は分から、または 6 段で秒を含む）。フィールド組み合わせも可：`minute` / `hour` / `dayOfMonth` など。

実行：プロセスは常駐サービスとして動かすことが多い。同じ指令を aomex CLI だけで手実行して障害切り分けもできる。`crons()` は管理系サブコマンドも登録する（`cron:stats`、`cron:stop` など。パッケージ内の `--help` を正とする）。

## 長いタスクでの ctx.cron

定期トリガーの action と手実行 CLI は Console コンテキストを共有する。長く走るタスクでは **ctx.cron** が今回のスケジュール時刻と、用途の違う二種の生存判定を出す——場面ごとに**分けて使い**、一つのループ条件に無理に混ぜない。

- `scheduleTime` / `executionTime` / `nextScheduleTime`：ログ・監査用
- `isAlive()`：運用の停止指示に応じる
- `isCurrentEpoch()`：今回の時間窓がまだ切れていないか

`isAlive()` / `isCurrentEpoch()` を呼ぶたびに、後述の**停滞タイムアウト**のカウントダウンも「今」からやり直しになる（戻り値そのものは更新に影響しない）。生存確認を続けている半永久ループは、既定タイムアウトで誤って殺されない。

### isAlive()：半永久ループは停止を聞く

キュー消費や外部状態のポーリングなど「誰かが止めるまで回る」ロジックは `while (ctx.cron.isAlive())`。運用が `cron:stop` を実行すると `false` になり、ループは抜けるべき。見ないと子プロセスが空回りし、手で殺すか、停滞タイムアウトで強制終了される。

```typescript
action: async (ctx) => {
  while (ctx.cron.isAlive()) {
    // [!code highlight]
    await drainQueue();
  }
};
```

### isCurrentEpoch()：今回の窓内で切り上げ

「次の計画トリガーまでに」終わらせたい一括処理（照合、表スキャン）は、各ステップの前に `isCurrentEpoch()` を見る。`true` の間は次のスケジュールがまだ来ていない。`false` になったら切り上げ、残りは次のラウンドへ。次の cron と重ならないようにする。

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

## 重なり防止と定期の引数

長いタスクのデフォルトは `concurrent: 1`：前ラウンドが終わっていないと、新しい時刻のトリガーは待機プールに入り、タイムアウト（デフォルト `10s`。`waitingTimeout` はミリ秒または `1m` などの長さ。`0` は待たない）後に捨て、重なりを防ぐ。異なる時刻で重なりを許すなら `concurrent` を上げるか `'infinity'`。

定期実行で CLI 引数も付けるときは `args`——手打ちと同じ [options()](/ja/console/options) 検証をもう一度通る。フィールド名は揃える：

```typescript
import { cron } from '@aomex/cron';
import { options } from '@aomex/console';
import { rule } from '@aomex/common';

commander.create('export', {
  mount: [
    cron({
      // [!code focus:9]
      time: '0 2 * * *',
      concurrent: 1,
      waitingTimeout: '30s',
      args: ['--out', '/data/nightly.csv', '--limit', '1000'],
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

## 停滞タイムアウト stuckTimeout

子プロセスが長く終わらない（無限ループ、止まった `await`、`isAlive` を見忘れ）とき、スケジューラは **stuckTimeout** で強制終了する。期限でまず `SIGTERM`、まだ生きていれば `SIGKILL`。計測は**子プロセス起動**から。0 より大きく、ミリ秒または `10m` / `1 hour` などの長さで書く。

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

**未設定**でも自動上限があり、ゾンビ子プロセスが枠を握り続けない：

| 状況                                                                               | 動き                                                                                                                     |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| スケジュール間隔が **30 分未満**                                                   | 起動から **30 分** 停滞したら終了                                                                                        |
| 間隔が **30 分以上**                                                               | **次の発火の 10 秒前**に退出。その 10 秒に入ってから実行権を取った場合は本ラウンドを**放棄**（子を起動せず枠をすぐ解放） |
| 起動後に `isAlive()` / `isCurrentEpoch()` を呼んだ（手書きの `stuckTimeout` なし） | カウントダウンを今から **30 分** でやり直す                                                                              |

action 終了後もイベントループを握ったままなら、スケジューラは別経路で強制終了する（警告のあと kill）。停滞タイムアウトとは別線。action で仕事を終え、プロセスを普通に終了させればよい。

## 複数レプリカは共有 store に替える

デフォルトの `store` は**プロセス内メモリ**：単機 Console なら足りる。複数 Pod / 複数マシンでは、各プロセスが時刻ごとに一度ずつ走る——日報が二通、照合が二回、はここから来る。

複数レプリカで動かしつつ、同じ計画がクラスタ全体で `concurrent` に従ってスロットを取るには、`crons()` に**共有 store**（よく使うのは Redis）を渡す。スケジュールと排他は store が調整する。業務 action に分散ロックを自分で足す必要はない。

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
複数レプリカでデフォルトのメモリ store のままだと、同じ cron が**各**レプリカで一度ずつトリガーされる。ローカル単プロセスに Redis は不要。
:::

| 方式                            | いつ使う                                     |
| ------------------------------- | -------------------------------------------- |
| プロセス内 `@aomex/cron`        | `options()` と共用し、排他と管理口が要るとき |
| システム crontab で `aomex xxx` | 極簡の定期、プロセス内ロックが無くてよいとき |

## 次のステップ

- 指令とエイリアス：[指令ルート](/ja/console/commander)
- CLI 引数：[入力パラメータ](/ja/console/options)
- Console 入口：[Console アプリ](/ja/console/)
