---
outline: deep
---

# 定期タスク Cron

Cron は、すでに書いた Console コマンドを**時刻表どおりに自動で走らせます**。普段は手で `pnpm aomex report:daily` と打ち、時刻になるとフレームワークが同じコマンド、同じ [`options()`](/ja/console/options) でもう一度走らせます。スケジュールは Console プロセスの中で動きます。HTTP 入口はこれまでどおり Web だけを担当します。

二つの入口の分担は次のとおりです。

- **`crons({ … })`**：`ConsoleApp` の `mount` に載せます。スケジュールを起動し、手元の管理口を用意し、`cron:start` などの管理コマンドを登録します。
- **`cron(…)`**：ある一つのコマンドの `mount` に載せます。「このコマンドをいつ走らせるか」を宣言します。

先に [Console アプリケーション入口](/ja/console/) の `pnpm aomex …` が動くこと、そして `src/cli.ts` で `run` / `exit` を `import.meta.main` で包んでいることを確認してください。定期タスクは同じ `action` を再利用します。定期専用の業務関数を別に書くと、手打ちと時刻実行の結果が食い違います。コマンドに引数があるときは、先に [入力パラメータ](/ja/console/options) のとおり `options()` を載せてください。定期実行が渡す `args` は、このフィールド名と一致している必要があります。

終わると、一つのコマンドに毎日の計画が付き、`pnpm aomex cron:start` でスケジュールが動き続け、公開されている各オプションの設定の仕方も分かります。

## パッケージを入れ、入口に crons() を載せる

**プロジェクトルート**で実行します。

```bash
pnpm add @aomex/cron
```

`@aomex/cron` は Console に依存します。プロジェクトに `@aomex/console` があることを確認してください。スキャフォールドで Cron がすでに入っていれば、インストールは飛ばせます。

`src/cli.ts` を開きます。`mount` に `crons({ … })` と `commanders('./src/commanders')` を一緒に載せてください。両方のディレクトリが同じ場所を指していないと、スケジュールは `cron()` 付きのコマンドを拾えません。

```typescript
// src/cli.ts
import { commanders, ConsoleApp } from '@aomex/console';
import { crons } from '@aomex/cron';
import { logger } from '@/services/logger.service';

const app = new ConsoleApp({
  logger,
  language: 'ja-JP',
  mount: [
    crons({ // [!code focus:4]
      commanders: './src/commanders',
      port: 9786,
    }),
    commanders('./src/commanders'),
  ],
});

if (import.meta.main) {
  const code = await app.run();
  await app.exit(code);
}

declare module '@aomex/console' {
  namespace ConsoleApp {
    type T = ConsoleApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

`crons()` は、まず上の最小設定で動かします。あとから必要なら `store` と `child` を足します。

**commanders** は、どのディレクトリ（またはどのパスの組）から、コマンドファイル内の `cron()` 宣言を集めるかを伝えます。必須です。文字列 `'./src/commanders'` がいちばんよく使う書き方で、下の `commanders('./src/commanders')` と揃えてください。ディレクトリを間違えるか、`commanders()` と別の場所だと、`cron:start` が計画を一つも拾えず、プロセスがすぐ終わり、時刻になってもコマンドは走りません。

**port** は手元の管理口です。`cron:stats`、`cron:stop` がこのポートへつなぎ、いま走っているタスクを見たり、スケジュールを止めるよう伝えたりします。これも必須で、有効範囲は **1–65535** です。そのマシンで空いている高いポート、たとえば `9786` を選んでください。複数の環境、複数のプロセスで同じポートを共用しないでください。`0`、`70000`、小数を書くと、`cron:start` の起動時に「無効なサービスポート」と出て、プロセスは起きません。ポートがすでに使われているときも、スケジュールは起きません。文言は `language` に従います。

**store** は、複数プロセスが「この回は誰が走らせるか」を取り合うためのものです。渡さないときは、いまのプロセスのメモリが既定で、この一台、この一つのスケジュールプロセスだけを縛ります。手元で Console のスケジュールプロセスを一つだけ走らせるなら、書かなくて構いません。複数レプリカ（複数の Pod、複数のマシン）に乗ったら、みんなが届くストレージに切り替えてください。そうしないと、各レプリカが時刻のたびにそれぞれ一回ずつ走ります。詳しくは後の [複数レプリカでは共有 store に切り替える](#複数レプリカでは共有-store-に切り替える) を見てください。

**child** は、タスクの子プロセスに Node の起動引数（ヒープ上限、スレッドプールなど）を与えます。`cron:start` というスケジュールプロセス自身は変えません。既定で足りることが多く、書かなくて構いません。一台で多くの子プロセスを並行させたいとき、またはあるタスクが特にメモリを食うときに設定します。各サブフィールドの使い方は [子プロセスの起動引数 child](#子プロセスの起動引数-child) を見てください。

`crons()` は `ConsoleApp` にだけ載せます。`WebApp` に載せると、HTTP と計画タスクの入口が混ざります。

## 日報を毎日 9 時に載せる

`cron()` はコマンドの `mount` に書きます。手打ちと定期実行は同じ `action` を通ります。下は毎日 9:00 に日報を送る例です。`src/commanders/report.cmd.ts` を開くか、新規作成してください。

```typescript
// src/commanders/report.cmd.ts
import { Commander } from '@aomex/console';
import { cron } from '@aomex/cron';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('report:daily', { // [!code focus:7]
  docs: { summary: '日報を送る' },
  mount: [cron('0 9 * * *')],
  action: async (ctx) => {
    logger.info(`daily report at ${ctx.cron.scheduleTime.toISOString()}`);
  },
});
```

`cron('0 9 * * *')` は文字列の書き方で、`{ time: '0 9 * * *' }` と同じです。時間式は、先に [crontab.guru](https://crontab.guru) で各段の意味を確かめても構いません。

`action` の中の `ctx.cron` は、手打ちでも読めます。三つの時刻はどれも「いま」に近く、`isAlive()` / `isCurrentEpoch()` は `true` です。同じコマンドを、手打ちで切り分けにも使え、スケジュールにも渡せます。`ctx.cron` の各フィールドは後の節です。

`create(['flush', 'clear'])` のように複数名のコマンドにも `cron()` を載せると、時刻になったときに走るのは、並べた最初の名前です。定期実行向けのスクリプトは、この名前を使ってください。

## 計画を確認してから、スケジュールを起動する

`crons()` は次の管理コマンドを登録します（名前は手元の `pnpm aomex -h` を正とします）。

| コマンド          | 何をするか                         |
| ------------- | ------------------------------ |
| `cron:start`  | スケジュールを起動する。プロセスはずっと残る       |
| `cron:stats`  | いま走っているタスクを見る           |
| `cron:stop`   | スケジュールに停止を伝える                   |
| `cron:eject`  | 集めた計画の一覧を出す         |

まず、計画が集まっていることを確認します。

```bash
pnpm aomex cron:eject
```

成功すると、ターミナルに次のような一行が出ます（前が正規化された時間式、後ろがコマンド名）。

```text
0 9 * * * aomex report:daily
```

何も出ないときは、`cron()` が export された Commander に載っているか、ディレクトリが `crons({ commanders })` と一致するか、`disabled` でコマンドを切っていないかを見てください。計画が一つも無いと、`cron:start` は待たずにすぐ終わります。

閉じないターミナルをもう一つ開き、プロジェクトルートでスケジュールを起動します。

```bash
pnpm aomex cron:start
```

成功すると、このターミナルはそのまま止まり、プロンプトに戻りません。スケジュールが次の時刻を待っています。`src/cli.ts` の `await app.run()` は、スケジュールが止まるまで戻らず、そのあと `app.exit()` します。これは想定どおりの動きです。

別のターミナルで状態を見ます。

```bash
pnpm aomex cron:stats
```

スケジュールが動いていなければ、「スケジュールされたタスクは開始されていません。ポート: 9786」のような文が出ます。スケジュールは起動済みで、いま走っているタスクが無いときは、空の表か見出しだけが出ます。タスクが走っているときは、PID、コマンド名、計画の式などの列が見えます。見終わったら、このターミナルで Ctrl+C すれば足ります。スケジュールプロセスは動き続けます。文言は `language` に従います。

スケジュールを止めるときは、別のターミナルで実行します。

```bash
pnpm aomex cron:stop
```

`cron:start` が動いているターミナルで Ctrl+C しても構いません。半永久ループのタスクは、ループの中で生存を確認してください。後の `isAlive()` を見てください。

切り分けのときは、次の正時を待たず、同じ業務コマンドを手で走らせても構いません。

```bash
pnpm aomex report:daily
```

## 時間の書き方

### 文字列 time

一本の cron 式で計画を宣言します。**5 段**（「分」から）か **6 段**（先頭に「秒」が付く）でなければなりません。一段足りなくても、一段多くても拒否されます。

```typescript
commander.create('report:daily', {
  mount: [cron({ time: '0 9 * * *' })], // [!code highlight]
  action: async () => {
    logger.info('send daily report');
  },
});
```

ログの一行は、自分のサービスメソッドに差し替えてください。五段の `0 9 * * *` は毎日 9:00 です。秒まで要るときは六段、たとえば `'0 0 9 * * *'` と書きます。

`'*/2'` や `'* *'` のように短すぎる式だと、計画を集める段階で「cron 式が無効」と出て、スケジュールは起きません。

### フィールドに分ける

式全体を覚えたくないときは、オブジェクトのフィールドで組み合わせます。書かなかったフィールドは、秒が `0`、それ以外が `*`（その段は何でもよい）です。

| フィールド         | 意味     | 型ヒント上の範囲 |
| ------------ | -------- | ---------------- |
| `second`     | 秒       | 0–59             |
| `minute`     | 分       | 0–59             |
| `hour`       | 時       | 0–23             |
| `dayOfMonth` | 日       | 1–31             |
| `month`      | 月       | 1–12。`1` は一月、`12` は十二月 |
| `dayOfWeek`  | 曜日     | 0–6。`0` は日曜、`1` は月曜 |

平日 9 時から 17 時、15 分おき：

```typescript
commander.create('heartbeat', {
  docs: { summary: '勤務時間のハートビート' },
  mount: [
    cron({ // [!code focus:5]
      minute: '*/15',
      hour: '9-17',
      dayOfWeek: '1-5',
    }),
  ],
  action: async () => {
    logger.info('heartbeat');
  },
});
```

秒単位が要るときは `second` を足します。たとえば 10 秒おきなら `second: '*/10'`。月は crontab の習慣どおり 1 から数え、JavaScript の `Date` のように 0–11 にはしません。自信が無いときは文字列の `time` に切り替え、[crontab.guru](https://crontab.guru/) で照合してください。

## 定期実行に引数を付ける args

定期実行のときにコマンドライン引数を付けると、手でこれらのオプションを打つのと同じ効果になります。コマンドに `options()` を載せているなら、定期実行でも同じフィールドを渡します。`args` は文字列または数値の配列で、ターミナルで打つ順に並べます。

```typescript
// src/commanders/export.cmd.ts
import { Commander, options } from '@aomex/console';
import { cron } from '@aomex/cron';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('export', {
  docs: { summary: 'CSV を書き出す' },
  mount: [
    cron({
      time: '0 2 * * *',
      args: ['--out', '/data/nightly.csv', '--limit', '1000'], // [!code highlight]
    }),
    options({
      out: rule.string(),
      limit: rule.int().min(1).default(100),
    }),
  ],
  action: async (ctx) => {
    logger.info(`export out=${ctx.options.out} limit=${ctx.options.limit}`);
  },
});
```

時刻になると、子プロセスが実行するのは次と同じです。

```bash
pnpm aomex export --out /data/nightly.csv --limit 1000
```

`args` に `--output` と書き、`options()` が宣言しているのが `out` だと、検証に失敗し、この回のタスクは失敗します。スケジュール自体は次の時刻を待ち続けます。フィールド名は手打ちのコマンドと揃えてください。本番のディレクトリ `/data` はあらかじめ存在し、プロセスに書き込み権限がある必要があります。

## 重なりを防ぐ concurrent

`concurrent` は、同じ計画が同時に何回走れるかを制限します。既定は `1` です。前回がまだ終わっていないのに新しい時刻が来ると、実行枠を取りに行きます。取れなければ最大 **1 分** 待ち、次の起動時刻になっても取れなければこの回を捨て、二回が重ならないようにします。タスクが終わると、枠はすぐ空きます。

別の時刻のタスクが重なってもよいとき（たとえばスループット型の書き出し）は、`concurrent` に `1` より大きい数字を書きます。まったく制限しないときは `'infinity'` です。

```typescript
commander.create('reconcile', {
  docs: { summary: '照合' },
  mount: [
    cron({
      time: '*/5 * * * *',
      concurrent: 1, // [!code highlight]
    }),
  ],
  action: async () => {
    logger.info('reconcile');
  },
});
```

前回が少しタイムアウトしがちで、新しい起動を 1 分以内にもう一度試してほしいときは、既定の `1` のままで足ります。

同じ計画を重ねて走らせてよいとき：

```typescript
cron({
  time: '0 * * * *',
  concurrent: 'infinity',
});
```

同じ時刻では、クラスタ全体で最大 `concurrent` 回まで走ります。枠を待つ最長時間は固定です。一回のタスクが最長どれだけ走れるかは、次の `stuckTimeout` です。

半永久ループが次の起動まで延びそうなとき、次の回は空いた枠を取りに行きます。ループの中では、引き続き [`isCurrentEpoch()`](#iscurrentepoch) に従い、このラウンドの時間窓内で仕事を終えてください。

## 停滞タイムアウト stuckTimeout

子プロセスが長く走っても終わらないとき（無限ループ、ある `await` で止まる、ループの中で止めるべきかを見忘れる）は、スケジュールがこの時限で強制的に片付けます。先にプロセス終了を求め、それでも終わらなければ強制終了します。

0 より大きくなければなりません。ミリ秒の数字、または `'10m'`、`'1 hour'` のような単位付きの長さを書けます。計時は**子プロセスの起動**から始まります。

このレポートは最長だいたい 40 分だと分かっているときは、明示的に上限を付け、ゾンビプロセスが枠を握り続けないようにします。

```typescript
commander.create('report:hourly', {
  docs: { summary: '時報' },
  mount: [
    cron({
      time: '0 * * * *',
      stuckTimeout: '45m', // [!code highlight]
    }),
  ],
  action: async () => {
    logger.info('heavy report');
  },
});
```

`stuckTimeout` を書かないときも、自動の上限があります。

| 状況 | 動き |
| --- | --- |
| スケジュール間隔が 20 分未満 | 起動から **20 分** 超えて止まっているときに終了する |
| スケジュール間隔 ≥ 20 分 | **次の起動の前**に先に停止を求め、次の起動時刻になっても終わらなければ強制終了する |
| すでに次の起動時刻に達した | この回は新しい子プロセスを起動しない |
| 起動後に `isAlive()` または `isCurrentEpoch()` を呼んだ（まだ `stuckTimeout` を手書きしていない） | いまから **20 分** でカウントダウンをやり直す |

半永久ループでは、`isAlive()` または `isCurrentEpoch()` を呼ぶたびに、停滞のカウントダウンをいまからやり直します（戻り値が真でも偽でも、この延長には影響しません）。ループが確認し続けている限り、既定の 20 分で誤って殺されることはありません。確認をやめるか、ある `await` で止まって呼ばなくなると、カウントダウンが尽きます。

```typescript
commander.create('queue:drain', {
  docs: { summary: 'キューを継続して消費する' },
  mount: [
    cron({
      minute: '*',
      stuckTimeout: '10m', // [!code highlight]
    }),
  ],
  action: async (ctx) => {
    while (ctx.cron.isAlive()) {
      // isAlive のたびに延長する。この回の仕事が 10 分を超えると、それでも終了する
      logger.info('drain queue');
    }
  },
});
```

`0` や負の数を書くと、計画を集める段階で「停滞タイムアウトが無効」と出て、スケジュールは起きません。

業務の `action` はすでに戻ったのに、閉じていない接続やタイマーのせいでプロセスが終わらないとき、スケジュールはもう少し待ってから警告し、強制終了します。これは停滞タイムアウトとは別の線です。通常は、`action` を終わらせ、プロセスが自分で終わるようにすれば足ります。

## 長いタスクで ctx.cron を使う

定期実行と手打ちの CLI は、同じ Console コンテキストを使います。長く走るタスクでは、**`ctx.cron`** でこのラウンドの時刻を見、二種類の生存判定を分けて使います。二つの判定は用途が違うので、場面ごとに分けてください。

このコマンドを手打ちするとき、三つの時刻はだいたい現在に近く、二つの判定はどちらも `true` です。手打ちの切り分けが、スケジュール窓の外だからといってすぐ終わることはありません。

### 三つの時刻：ログと監査

- `scheduleTime`：このラウンドの計画起動時刻
- `executionTime`：このラウンドが実際に実行を始めた時刻
- `nextScheduleTime`：次のラウンドの計画起動時刻

`logger.info` が受け取るのは文字列です。時刻を文言に埋め込めば足ります。

```typescript
commander.create('report:daily', {
  mount: [cron('0 9 * * *')],
  action: async (ctx) => {
    logger.info( // [!code highlight]
      `schedule=${ctx.cron.scheduleTime.toISOString()} execution=${ctx.cron.executionTime.toISOString()} next=${ctx.cron.nextScheduleTime.toISOString()}`,
    );
    logger.info('send daily report');
  },
});
```

### isAlive()：半永久ループは止められるようにする

キューの消費、外部状態のポーリングのように、誰かが止めるまで回り続ける処理では、`while (ctx.cron.isAlive())` を使います。運用が `cron:stop` を実行したあと、ここは `false` になり、ループは抜けるべきです。一度も確認しないと、子プロセスが空回りし続け、手でプロセスを殺すか、停滞タイムアウトで強制終了されるまで残ることがあります。

```typescript
action: async (ctx) => {
  while (ctx.cron.isAlive()) {
    logger.info('drain queue');
  }
};
```

### isCurrentEpoch()：このラウンドの時間窓内で終わったら収める {#iscurrentepoch}

次の計画起動より前に、一まとまりの仕事を終わらせる必要があるとき（照合、表の走査）は、一歩進める前に `isCurrentEpoch()` を見ます。まだ `true` なら次のスケジュールはまだ来ていません。`false` になったら止め、残りは次のラウンドに残し、次の回と重ならないようにします。

```typescript
action: async (ctx) => {
  const chunks = [1, 2, 3];
  for (const chunk of chunks) {
    if (!ctx.cron.isCurrentEpoch()) { // [!code highlight]
      break;
    }
    logger.info(`process chunk ${chunk}`);
  }
};
```

## 子プロセスはどの起動引数を引き継ぐか

各定期タスクは時刻になると、そのコマンドを走らせる独立した Node プロセスをもう一つ起こします。知っておくべき動きは次です。

1. 子プロセスは、まずスケジュールプロセスの Node 起動引数をそのまま引き継ぎます。`pnpm aomex cron:start` で起動すると、スクリプトの `--config-file`、`--env-file-if-exists=.env` などが子プロセスへ渡ります。
2. プロジェクトルートに `node.config.json` があるからといって、フレームワークが引数を自動で足すことはありません。スケジュールプロセス自身が持っていないフラグは、子プロセスにも突然現れません。だから起動コマンド（`package.json` の `aomex` スクリプト）に、必要な Node フラグを書いてください。
3. そのあと `child` オプションに従い、子プロセスに自分用の引数を足します。同じ名前のフラグは、子プロセス側が勝ちます。
4. ある一つのタスクのヒープ上限、スレッドプールは、`child` でフィールドごとに上書きします。スケジュールプロセスのフラグだけを変えても、その一つのタスクだけを抑えることはできません。

`package.json` のスクリプトは [Console アプリケーション入口](/ja/console/) を見てください。

## 子プロセスの起動引数 child

`child` は `crons({ child: { … } })` に書け、すべてのタスクの既定になります。ある一つの `cron({ child: { … } })` にも書けます。両方に書いたときはフィールドごとに上書きします。タスク側に書いたフィールドはタスクの値、書いていないフィールドは `crons()` の値のままです。

`child` を書かないときも、子プロセスはよりメモリを抑えた既定値を持ち、一台で複数タスクを同時に走らせやすくします。

| フィールド | 設定しないときの既定 | どう理解するか |
| --- | --- | --- |
| `optimizeForSize` | `true` | 一つのプロセスのメモリを先に抑え、実行は少し遅くなる |
| `maxOldSpaceSize` | 追加の制限なし | ヒープ上限は Node に任せる。スケジュールプロセスがすでにヒープ上限フラグを持っていれば、子プロセスは引き継ぐ |
| `uvThreadpoolSize` | `2` | 非同期ファイル、圧縮、一部の crypto、`dns.lookup()` が使うスレッドプールの大きさ |
| `v8PoolSize` | `1` | バックグラウンドコンパイル、ガベージコレクション関連のスレッドプールの大きさ |
| `mallocArenaMax` | `2` | Linux glibc のメモリ割り当て領域の数を抑え、長く走ったときにメモリが少しずつ増えるのを和らげる |

既定で足りるなら、`child` は書かなくて構いません。

数字や百分率が不正なときは、`crons()` / `cron()` を載せる段階で例外になり、プロセスは起きません。ターミナルに、対応するフィールド名と理由が出ます。

### optimizeForSize

オンにすると、子プロセスはメモリ使用量を先に小さくし、実行速度は落ちます。既定は `true` のままです。あるタスクが CPU 寄りで、正規表現が多く、一回の所要時間に敏感なときは、そのタスクだけ `false` にします。

```typescript
cron({
  time: '0 3 * * *',
  child: {
    optimizeForSize: false,
  },
});
```

この既定を使わず、スケジュールプロセスに完全に合わせたいときは `'system'` と書きます。この項目を追加で切り替えません。スケジュールプロセスの起動時に対応するフラグがすでに付いていれば、子プロセスは引き続き引き継ぎます。

```typescript
cron({
  time: '0 * * * *',
  child: {
    optimizeForSize: 'system',
  },
});
```

### maxOldSpaceSize

子プロセスのヒープ上限を制限します。この値は、使えるヒープの上限だけを止めます。プロセスは実際の使用量どおりにメモリを使います。

既定では設定しません。1 GiB の小さなコンテナ、または一台で多くの子プロセスを並行させたいときは、明示的に上限を付け、一つのタスクがマシン全体のメモリを食い尽くさないようにします。タスク自体が多くのヒープを使うときは、上限を上げます。

数字は MiB で、0 より大きい整数でなければなりません。百分率の文字列、たとえば `'15%'` も書けます。0 より大きく、100 以下である必要があります。

全体の既定（`src/cli.ts` の `crons()` に書く）：

```typescript
crons({
  commanders: './src/commanders',
  port: 9786,
  child: {
    maxOldSpaceSize: 512,
  },
});
```

`512` は 512 MiB です。1 GiB のコンテナでは、こうしてヒープ以外の余裕を残せます。

あるタスクがより大きなヒープを要するときは、その `cron()` に書き、全体の同じ名前のフィールドを上書きします。

```typescript
commander.create('report:heavy', {
  docs: { summary: '重いレポート' },
  mount: [
    cron({
      time: '0 3 * * *',
      child: {
        maxOldSpaceSize: '50%', // [!code highlight]
      },
    }),
  ],
  action: async () => {
    logger.info('heavy report');
  },
});
```

`0`、小数、`'20 %'`（パーセント記号の前に空白）、`'120%'` を書くと、プロセスは起きません。

### uvThreadpoolSize

子プロセスで、非同期のファイル読み書き、圧縮、一部の非同期 crypto、`dns.lookup()` が使うスレッドプールの大きさを設定します。HTTP / TCP 自体はこのプールを通りません。

既定は `2` です。タスクの中で上記の操作を同時に何度も行うときは `4` にします。並行がさらに高いときは、実際に合わせて `8` 以上にします。有効範囲は **1–1024** の整数です。

```typescript
cron({
  time: '0 * * * *',
  child: {
    uvThreadpoolSize: 4,
  },
});
```

`'system'` と書くと、この値は変えません。スケジュールプロセスがすでに設定していれば、子プロセスは引き続き引き継ぎます。`0` や `1025` を書くと、プロセスは起きません。

### v8PoolSize

子プロセスのバックグラウンドコンパイル、ガベージコレクション関連のスレッドプールの大きさを設定します。

既定は `1` です。起動時に大量のモジュールをコンパイルするとき、または一回のバッチ処理がバックグラウンドのコンパイル / 回収で明らかに止まるときは、`2` か `4` にします。有効範囲は **1–16** の整数です。

```typescript
cron({
  time: '0 * * * *',
  child: {
    v8PoolSize: 4,
  },
});
```

`'system'` と書くと、追加では設定しません。スケジュールプロセスが対応するフラグをすでに持っていれば、子プロセスは引き続き引き継ぎます。`0` や `17` を書くと、プロセスは起きません。

### mallocArenaMax

Linux かつ glibc の環境で、メモリ割り当て領域の数を制限し、複数の子プロセスが長く走ったときにメモリが少しずつ増える問題を和らげます。

Linux glibc では既定の `2` のままで足ります。タスクの中で多くのワーカースレッドを開き、割り当てが明らかに遅くなったときは `4` にします。0 より大きい整数でなければなりません。Alpine、macOS などでは、この値を変えても得がないことが多く、既定のままで構いません。

```typescript
cron({
  time: '0 * * * *',
  child: {
    mallocArenaMax: 4,
  },
});
```

`'system'` と書くと、この値は変えません。スケジュールプロセスがすでに設定していれば、子プロセスは引き続き引き継ぎます。`0` を書くと、プロセスは起きません。

### 一つのタスクで複数フィールドを上書きする

一部のタスクが全体の既定と違うときは、変えたいフィールドだけ変えます。

```typescript
commander.create('report:heavy', {
  mount: [
    cron({
      time: '0 3 * * *',
      child: { // [!code focus:5]
        optimizeForSize: false,
        maxOldSpaceSize: '50%',
        uvThreadpoolSize: 4,
      },
    }),
  ],
  action: async () => {
    logger.info('heavy report');
  },
});
```

`crons()` ですでに `maxOldSpaceSize: 512` を設定しているなら、上のタスクは `'50%'` を使い、`optimizeForSize` と `uvThreadpoolSize` もタスク自身の値を使います。書いていない `v8PoolSize`、`mallocArenaMax` は全体の値のままです（全体も書いていなければ既定）。

四項目ともスケジュールプロセスに戻す：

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

## 複数レプリカでは共有 store に切り替える

既定の `store` はいまのプロセスのメモリです。手元でスケジュールプロセスを一つだけ走らせるなら足ります。複数のレプリカに乗ると、各プロセスが時刻のたびにそれぞれ一回ずつ走ります。日報が二通届く、照合が二回走る、というのはだいたいこれが原因です。

複数レプリカを一緒に走らせ、同じ計画はクラスタ全体で `concurrent` に従って枠を取り合う、という形にするには、みんなが共有する [`Caching`](/ja/core/cache)（よく使うのは Redis）を `crons()` に渡します。スケジュールと排他はこのストレージが協調するので、業務の `action` で自分で分散ロックを足す必要はありません。

プロジェクトにまだ Redis アダプタが無ければ、先にプロジェクトルートでインストールします。

```bash
pnpm add @aomex/cache @aomex/cache-redis-adapter
```

スキャフォールドにすでに `src/services/cache.service.ts` があり、中身が Redis なら、この `cache` を `store` に渡します。

```typescript
// src/cli.ts
import { commanders, ConsoleApp } from '@aomex/console';
import { crons } from '@aomex/cron';
import { cache } from '@/services/cache.service';
import { logger } from '@/services/logger.service';

const app = new ConsoleApp({
  logger,
  language: 'ja-JP',
  mount: [
    crons({
      commanders: './src/commanders',
      port: 9786,
      store: cache, // [!code highlight]
    }),
    commanders('./src/commanders'),
  ],
});
```

`crons()` の中で直接 `new Caching(...)` しても構いません。手元の単一プロセスでは Redis を上げる必要はありません。

```typescript
import { Caching } from '@aomex/cache';
import { CacheRedisAdapter } from '@aomex/cache-redis-adapter';

crons({
  commanders: './src/commanders',
  port: 9786,
  store: new Caching( // [!code highlight]
    new CacheRedisAdapter({ host: '127.0.0.1', port: 6379 }),
  ),
});
```

`host` / `port` は自分の Redis の住所に差し替えてください。つながらないと、スケジュールは枠を確実に取れず、複数レプリカでも重複実行が起き得ます。

複数レプリカのまま既定のメモリ store を使うと、同じ計画が各レプリカで一回ずつ起動します。

ごく簡単な定期実行だけでよく、プロセス内の排他が無くてもよいなら、システムの crontab で `pnpm aomex あるコマンド` を定期実行しても構いません。`options()` と共用したい、排他と `cron:stats` の管理が要るときは、このページのプロセス内 Cron を使います。

コンテナでスケジュールを止めるときは、停止処理に十分な時間を残してください。そうしないとタスクが即座に切られることがあります。たとえば Docker では停止待ちを長くし（`docker stop -t 600`）、オーケストレーションでは優雅な終了時間を大きくします。

コマンドとプレフィックスは [コマンドルーティング](/ja/console/commander)。CLI 引数は [入力パラメータ](/ja/console/options)。入口は [Console アプリケーション入口](/ja/console/)。
