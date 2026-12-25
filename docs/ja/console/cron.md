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
  // [!code focus:7]
  mount: [
    crons({
      commanders: './src/commanders', // [!code highlight]
      port: 9786,
    }),
    commanders('./src/commanders'),
  ],
});
```

`commanders` は下の `commanders()` と**同じディレクトリ**で、スケジューラが `cron()` を見つけられる。`port` はローカルで状態確認・停止用（有効範囲 1–65535）。

子タスクはスケジューラプロセスの `process.execArgv` を**そのまま継承**（`--config-file`、`--env-file`、`--import` など）。フレームワークは cwd の `node.config.json` の有無で自動補完しない。Cron プロセス起動時に scripts / 起動コマンドで必要な Node フラグを付け、子も同じになるようにする。子プロセス自身のヒープ上限やスレッドプールは下の `child` で指定する。スケジューラ側のフラグを変えても、1 本のコマンドだけを切り分けられない。

コマンドに計画を宣言（[コマンドルーティング](/ja/console/commander) と同ファイルでよい）：

```typescript
import { Commander } from '@aomex/console';
import { cron } from '@aomex/cron';

export const commander = new Commander();

// [!code focus:6]
commander.create('report:daily', {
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

## 重なり防止：concurrent

長タスクの既定 **`concurrent: 1`**：前ラウンドがまだ終わっていないと、新しい到点トリガーは実行スロットを取りに行く。取れなければ最大 **1 分**待ち、**次トリガーを越えては待たない**——その時点でも空かなければ捨てる。タスクが終わるとスロットはすぐ解放され、次ラウンドは前回のリース切れを待たない。異なる時刻での重なりを許すなら `concurrent` を上げるか `'infinity'`。

同じ到点時刻ではクラスタ全体で最大 `concurrent` 回だけ走る。その枠は一度取ったら返さない。スロット待ち時間は設定できず、実行時間の上限は下の [stuckTimeout](#スタックタイムアウト-stucktimeout)。

前ラウンドがちょい超過することが多いなら、既定のまま 1 分以内に再試行させればよい：

```typescript
commander.create('reconcile', {
  mount: [
    cron({
      time: '*/5 * * * *',
      concurrent: 1,
    }),
  ],
  action: async (ctx) => {
    await reconcile();
  },
});
```

半永久ループが次トリガーを跨ぎうるとき、次の到点は空いたスロットを取れる。前回が「枠を握ったまま」で今回丸ごとスキップ、にはならない。ループは引き続き `isCurrentEpoch()` で窓内に収める。スケジューラが業務を代わりに切ってくれることはない。

## 子プロセス起動引数 child

各定時タスクは action を走らせるために独立した Node 子プロセスを `spawn` する。`child` はこの子プロセスだけに効き、`cron:start` のスケジューラ本体は変えない。`child` を書かなくても、本ライブラリはよりメモリを抑える既定値を子に載せる——複数ジョブが並ぶとき、1 プロセスが少し減れば同じマシンでより多く回せる。

| オプション         | 省略時の本ライブラリ既定 | 対応                                                                                                                   |
| ------------------ | ------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `optimizeForSize`  | `true`                   | `--optimize-for-size`                                                                                                  |
| `maxOldSpaceSize`  | 注入しない               | ヒープ上限は Node 任せ。スケジューラが既に持つ `--max-old-space-size` / `--max-old-space-size-percentage` は継承される |
| `uvThreadpoolSize` | `2`                      | 環境変数 `UV_THREADPOOL_SIZE`（libuv 自身の既定は 4）                                                                  |
| `v8PoolSize`       | `1`                      | `--v8-pool-size=1`（Node 未設定時は多くが 4）                                                                          |
| `mallocArenaMax`   | `2`                      | 環境変数 `MALLOC_ARENA_MAX`（Linux glibc でのみ意味がある）                                                            |

既定で足りるなら `child` は書かなくてよい。1 台で多くの子を並べ、ヒープに硬い上限を付けたいときは `crons()` に全体既定を置く：

```typescript
crons({
  commanders: './src/commanders',
  port: 9786,
  child: {
    // [!code focus:3]
    maxOldSpaceSize: 512, // MiB。1 GiB コンテナならヒープ外の余白を残せる
  },
});
```

数値の単位は MiB で、0 より大きい整数。`'15%'` のような百分率文字列も可（0 より大きく 100 以下）。そのとき `--max-old-space-size-percentage` を注入する。`0`、小数、`'20 %'`、`'120%'` は `crons()` / `cron()` を掛けた時点で throw し、プロセスは起動しない。

特定コマンドだけ全体既定と違うときは、その `cron()` の `child` に書く。**フィールド単位で** `crons()` の同名を上書きし、書いていないフィールドは全体値のまま：

```typescript
commander.create('report:heavy', {
  mount: [
    cron({
      time: '0 3 * * *',
      child: {
        // [!code focus:5]
        optimizeForSize: false, // CPU 集約で速く回したい
        maxOldSpaceSize: '50%',
        uvThreadpoolSize: 4,
      },
    }),
  ],
  action: async () => {
    await heavyReport();
  },
});
```

`optimizeForSize: true`（既定）はプロセス常駐メモリを抑え、実行速度は落ちる。正規表現が多い、単発の所要時間に敏感なら `false` にし、`--no-optimize-for-size` を注入する。

`uvThreadpoolSize` は 1–1024 の整数。ファイル読み書き、圧縮、非同期 crypto、`dns.lookup()` を同時に何度もするなら 4。さらに並列が高いなら 8 以上。HTTP / TCP はこのプールを使わない。

`v8PoolSize` は 1–16 の整数。起動時に大量モジュールをコンパイルする、またはバッチがバックグラウンドのコンパイル / GC で明らかに詰まるなら 2 か 4。

`mallocArenaMax` は 0 より大きい整数。Linux glibc では既定 2 で、多数 arena による RSS のじわ上がりを抑える。`worker_threads` が多くネイティブ確保が明らかに遅いなら 4。Alpine や macOS など非 glibc では、この値を変えても得はほぼない。

本ライブラリ既定を使わず、スケジューラに合わせたいときは該当フィールドを `'system'` にする。そのスイッチは注入せず、その環境変数も上書きしない。スケジューラが同じフラグや環境変数を既に持っていれば、子はそれを継承する。

```typescript
cron({
  time: '0 * * * *',
  child: {
    optimizeForSize: 'system',
    uvThreadpoolSize: 'system',
    v8PoolSize: 'system',
    mallocArenaMax: 'system',
  },
});
```

`child` は継承した `execArgv` の**後ろ**に付き、同名 Node フラグは子側が勝つ。`UV_THREADPOOL_SIZE` / `MALLOC_ARENA_MAX` もスケジューラから継承した同名環境変数を上書きする。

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

| 場合                                                                       | 動作                                                           |
| -------------------------------------------------------------------------- | -------------------------------------------------------------- |
| スケジュール間隔 **20 分未満**                                             | 起動から **20 分**超え固まれば終了                             |
| スケジュール間隔 **≥** 20 分                                               | **次トリガー前**に `SIGTERM`、到点でも終わらなければ `SIGKILL` |
| すでに次トリガーに達している                                               | 今回はスロットを取らず、子プロセスも起動しない                 |
| 起動後 `isAlive()` / `isCurrentEpoch()` を呼ぶ（手書き stuckTimeout なし） | カウントダウンは今から **20 分**で再計算                       |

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
