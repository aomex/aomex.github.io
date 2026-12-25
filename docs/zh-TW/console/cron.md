---
outline: deep
---

# 定時任務 Cron

Cron 讓已經寫好的 Console 指令**按時間表自動跑**：你平時手敲 `pnpm aomex report:daily`，到點後框架會用同一條指令、同一套 [`options()`](/zh-TW/console/options) 再跑一遍。排程跑在 Console 程序裡。HTTP 入口繼續只負責 Web。

兩個入口分工如下：

- **`crons({ … })`**：掛在 `ConsoleApp` 的 `mount` 上，負責起排程、提供本機管控口，並註冊 `cron:start` 等管控指令。
- **`cron(…)`**：掛在某一條指令的 `mount` 上，宣告「這條指令什麼時候跑」。

先確認能跑 [Console 應用入口](/zh-TW/console/) 的 `pnpm aomex …`，且 `src/cli.ts` 裡用 `import.meta.main` 包住了 `run` / `exit`。定時任務複用同一條 `action`，另寫一套業務函式只給定時用，手跑和到點的結果會對不上。指令要帶引數時，先按 [輸入引數](/zh-TW/console/options) 掛好 `options()`。定時傳入的 `args` 必須和這套欄位名一致。

做完後，你會給一條指令加上每天的計劃，用 `pnpm aomex cron:start` 把排程跑起來，並知道每個公開選項怎麼配。

## 裝包，並在入口掛上 crons()

在**專案根目錄**執行：

```bash
pnpm add @aomex/cron
```

`@aomex/cron` 依賴 Console，請確認專案裡已有 `@aomex/console`。腳手架若已裝過 Cron，可以跳過安裝。

開啟 `src/cli.ts`。在 `mount` 裡同時掛上 `crons({ … })` 和 `commanders('./src/commanders')`。兩邊的目錄要指向同一處，排程才能掃到帶了 `cron()` 的指令。

```typescript
// src/cli.ts
import { commanders, ConsoleApp } from '@aomex/console';
import { crons } from '@aomex/cron';
import { logger } from '@/services/logger.service';

const app = new ConsoleApp({
  logger,
  language: 'zh-CN',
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

`crons()` 先用上面這份最小配置跑起來。後面再按需補 `store` 和 `child`。

**commanders** 告訴排程去哪個目錄（或哪組路徑）收集指令檔案裡的 `cron()` 宣告。它是必填項。字串 `'./src/commanders'` 是最常見寫法，與下面的 `commanders('./src/commanders')` 保持一致。目錄寫錯或和 `commanders()` 不是同一處時，`cron:start` 可能掃不到任何計劃，程序很快結束，到點也不會跑你的指令。

**port** 是本機管控口。`cron:stats`、`cron:stop` 會連這個埠，檢視正在跑的任務、或通知排程停下來。它也是必填項，有效範圍是 **1–65535**。選一個本機空閒的高位埠，例如 `9786`。多份環境、多份程序不要共用同一個埠。寫成 `0`、`70000` 或小數時，啟動 `cron:start` 會報「定時任務使用了無效的服務埠」，程序起不來。埠已被佔用時，排程也起不來。

**store** 給多程序之間搶「這一輪誰來跑」用。不傳時，預設用當前程序記憶體，只約束這一臺、這一個排程程序。本機只跑一個 Console 排程程序時，可以不寫。上了多副本（多個 Pod、多臺機器）後，必須換成大家都能訪問的儲存，否則每個副本到點都會各跑一遍。詳見下文 [多副本換共享 store](#多副本換共享-store)。

**child** 給任務子程序設 Node 啟動引數（堆上限、執行緒池等）。它不改 `cron:start` 這個排程程序自己。預設值通常夠用，可以不寫。單機要並行很多子程序、或某一條任務特別吃記憶體時再配。每個子欄位的用法見 [子程序啟動引數 child](#子程序啟動引數-child)。

`crons()` 只掛在 `ConsoleApp` 上。掛到 `WebApp` 會把 HTTP 和計劃任務入口混在一起。

## 給日報加上每天 9 點

`cron()` 寫在指令的 `mount` 裡。手跑和定時走同一段 `action`。下面以每天 9:00 發日報為例，開啟或新建 `src/commanders/report.cmd.ts`：

```typescript
// src/commanders/report.cmd.ts
import { Commander } from '@aomex/console';
import { cron } from '@aomex/cron';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('report:daily', { // [!code focus:7]
  docs: { summary: '傳送日報' },
  mount: [cron('0 9 * * *')],
  action: async (ctx) => {
    logger.info(`daily report at ${ctx.cron.scheduleTime.toISOString()}`);
  },
});
```

`cron('0 9 * * *')` 是字串寫法，等價於 `{ time: '0 9 * * *' }`。時間表達式可以先在 [crontab.guru](https://crontab.guru) 上對一下各段含義。

`action` 裡的 `ctx.cron` 在手跑時也能讀到：三個時間都接近「現在」，`isAlive()` / `isCurrentEpoch()` 為 `true`。這樣同一條指令既可以手跑排障，也可以交給排程。`ctx.cron` 各欄位見後文。

`create(['flush', 'clear'])` 這種多名指令若也掛了 `cron()`，到點跑的是列出的第一個名字。定時相關的指令碼請用這個名字。

## 確認計劃，再把排程跑起來

`crons()` 會註冊這些管控指令（名字以你本地 `pnpm aomex -h` 為準）：

| 指令          | 做什麼                         |
| ------------- | ------------------------------ |
| `cron:start`  | 啟動排程，程序會一直掛著       |
| `cron:stats`  | 檢視當前正在跑的任務           |
| `cron:stop`   | 通知排程停止                   |
| `cron:eject`  | 列印已收集到的計劃列表         |

先確認計劃已經被收集到：

```bash
pnpm aomex cron:eject
```

成功時，終端會打出類似下面的一行（前面是規範化後的時間表達式，後面是指令名）：

```text
0 9 * * * aomex report:daily
```

若什麼都沒列印，檢查 `cron()` 是否寫在已匯出的 Commander 上、目錄是否和 `crons({ commanders })` 一致、以及 `disabled` 是否把指令關掉了。一條計劃都沒有時，`cron:start` 會馬上結束，不會掛著等。

再開一個一直不要關的終端，在專案根目錄啟動排程：

```bash
pnpm aomex cron:start
```

成功時，這個終端會停在那裡，不再回到提示符——排程在等下一個時間點。`src/cli.ts` 裡的 `await app.run()` 會一直等到排程停下來才返回，然後再 `app.exit()`。這是預期行為。

另開一個終端檢視狀態：

```bash
pnpm aomex cron:stats
```

若排程沒在跑，大概會看到「定時任務未啟動，埠：9786」。排程已啟動、當前沒有任務在跑時，會看到一張空表或只有表頭；任務正在跑時，能看到 PID、指令名、計劃表示式等列。看完後在這個終端按 Ctrl+C 即可，排程程序繼續跑。

要停排程時，另開終端執行：

```bash
pnpm aomex cron:stop
```

也可以在跑著 `cron:start` 的那個終端按 Ctrl+C。半永久迴圈的任務應在迴圈裡檢查存活，見下文 `isAlive()`。

排障時仍可手跑同一條業務指令，不必等下一個整點：

```bash
pnpm aomex report:daily
```

## 時間怎麼寫

### 字串 time

用一段 cron 表示式宣告計劃。必須是 **5 段**（從「分」開始）或 **6 段**（最前面多一段「秒」）。少一段或多一段都會被拒絕。

```typescript
commander.create('report:daily', {
  mount: [cron({ time: '0 9 * * *' })], // [!code highlight]
  action: async () => {
    logger.info('send daily report');
  },
});
```

把日誌那一行換成你自己的服務方法。五段 `0 9 * * *` 表示每天 9:00。需要精確到秒時寫成六段，例如 `'0 0 9 * * *'`。

寫成 `'*/2'` 或 `'* *'` 這種過短的表示式時，收集計劃階段就會報「Cron 表示式無效」，排程起不來。

### 拆成欄位

不想記整段表示式時，用物件欄位組合。沒寫的欄位：秒預設為 `0`，其餘預設為 `*`（表示這一段任意）。

| 欄位         | 含義     | 型別提示裡的範圍 |
| ------------ | -------- | ---------------- |
| `second`     | 秒       | 0–59             |
| `minute`     | 分       | 0–59             |
| `hour`       | 時       | 0–23             |
| `dayOfMonth` | 日       | 1–31             |
| `month`      | 月       | 1–12；`1` 是一月，`12` 是十二月 |
| `dayOfWeek`  | 星期     | 0–6；`0` 為週日，`1` 為週一 |

工作日 9 點到 17 點、每 15 分鐘一次：

```typescript
commander.create('heartbeat', {
  docs: { summary: '工作時段心跳' },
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

需要秒級時再補 `second`，例如每 10 秒：`second: '*/10'`。月份按 crontab 習慣從 1 起算，不要寫成 JavaScript 的 `Date` 那種 0–11。拿不準時改用字串 `time`，到 [crontab.guru](https://crontab.guru/) 核對。

## 定時帶參 args

定時觸發時附帶命令列引數，效果等於你手敲這些選項。指令掛了 `options()`，定時跑也要給出同樣的欄位。`args` 是字串或數字組成的陣列，按你在終端裡會敲的順序排列。

```typescript
// src/commanders/export.cmd.ts
import { Commander, options } from '@aomex/console';
import { cron } from '@aomex/cron';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('export', {
  docs: { summary: '匯出 CSV' },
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

到點後，子程序執行的相當於：

```bash
pnpm aomex export --out /data/nightly.csv --limit 1000
```

`args` 裡寫成 `--output`，而 `options()` 宣告的是 `out`，校驗失敗，這一輪任務失敗，排程本身仍會繼續等下一次。欄位名與手跑命令保持一致。生產目錄 `/data` 要事先存在且程序有寫許可權。

## 防止重疊 concurrent

`concurrent` 限制同一條計劃同時能跑幾趟。預設是 `1`。上一輪還沒跑完，新到點的觸發會去搶執行名額。搶不到最多等 **1 分鐘**，並且等到下次觸發仍沒搶到就放棄這一輪，避免兩趟疊在一起。任務一結束，名額馬上釋放。

不同時間點的任務允許重疊（例如吞吐型匯出）時，把 `concurrent` 寫成大於 `1` 的數字；完全不限制時寫 `'infinity'`。

```typescript
commander.create('reconcile', {
  docs: { summary: '對賬' },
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

上一輪經常稍微超時、希望新觸發在 1 分鐘內再試一次時，保持預設 `1` 即可。

允許同一計劃重疊跑：

```typescript
cron({
  time: '0 * * * *',
  concurrent: 'infinity',
});
```

同一到點時刻，全叢集最多跑 `concurrent` 趟。等名額的最長時間是固定的。單次任務最多跑多久，看下面的 `stuckTimeout`。

半永久迴圈若可能拖過下一次觸發，下一趟會去搶已經空出來的名額。迴圈裡仍應按 [`isCurrentEpoch()`](#iscurrentepoch-本輪時間窗內做完就收) 在本輪時間窗內收工。

## 卡住超時 stuckTimeout

子程序跑太久還不退出時（死迴圈、卡在某個 `await`、迴圈裡忘了查是否該停），排程按這個時限強制收尾：先請求程序結束，仍不退出再強制殺掉。

必須大於 0。可以寫毫秒數，或 `'10m'`、`'1 hour'` 這種帶單位的時長。計時從**子程序啟動**算起。

已知這份報表最久大約 40 分鐘時，顯式封頂，避免殭屍程序一直佔著名額：

```typescript
commander.create('report:hourly', {
  docs: { summary: '小時報' },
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

不寫 `stuckTimeout` 時也有自動上限：

| 情況 | 行為 |
| --- | --- |
| 排程間隔小於 20 分鐘 | 從啟動起卡住超過 **20 分鐘** 才終止 |
| 排程間隔 ≥ 20 分鐘 | **下次觸發前**先請求停止；到達下次觸發仍未退出再強制終止 |
| 已經到達下次觸發 | 本輪不再啟動新的子程序 |
| 跑起來後呼叫了 `isAlive()` 或 `isCurrentEpoch()`（仍未手寫 `stuckTimeout`） | 倒計時從現在起按 **20 分鐘** 重新計算 |

半永久迴圈裡，每次呼叫 `isAlive()` 或 `isCurrentEpoch()` 都會把卡住倒計時從現在重新算一遍（返回值是真是假都不影響這次續期）。所以只要迴圈還在查，就不會被預設的 20 分鐘誤殺；停查、或卡在某個 `await` 裡不再呼叫時，倒計時才會走到頭：

```typescript
commander.create('queue:drain', {
  docs: { summary: '持續消費佇列' },
  mount: [
    cron({
      minute: '*',
      stuckTimeout: '10m', // [!code highlight]
    }),
  ],
  action: async (ctx) => {
    while (ctx.cron.isAlive()) {
      // 每次 isAlive 都續期；若這一輪幹活超過 10 分鐘，仍會被終止
      logger.info('drain queue');
    }
  },
});
```

寫成 `0` 或負數時，收集計劃階段會報「卡住超時無效」，排程起不來。

業務 `action` 已經返回、但程序還因為沒關的連線或定時器而不退出時，排程還會再等一小段時間，然後警告並強制結束。這和卡住超時是兩條線。正常情況下，讓 `action` 做完並讓程序自己退出即可。

## 長任務裡使用 ctx.cron

定時觸發和手跑 CLI 共用 Console 上下文。跑得久的任務裡，用 **`ctx.cron`** 看本輪時間，並區分兩種存活判斷。兩種判斷用途不同，按場景分開用。

手跑這條指令時，三個時間通常都接近當前時刻，兩個判斷都為 `true`，所以手跑排障不會因為不在排程窗內而直接退出。

### 三個時間：打日誌、做審計

- `scheduleTime`：這一輪計劃觸發的時間
- `executionTime`：這一輪實際開始執行的時間
- `nextScheduleTime`：下一輪計劃觸發的時間

`logger.info` 收的是字串。把時間拼進文案即可：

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

### isAlive()：半永久迴圈要能停下來

消費佇列、輪詢外部狀態這類一直轉到有人喊停的邏輯，用 `while (ctx.cron.isAlive())`。運維執行 `cron:stop` 之後，這裡會變成 `false`，迴圈應退出。從不檢查的話，子程序可能一直空轉，直到你手動殺程序，或拖到卡住超時被強制終止。

```typescript
action: async (ctx) => {
  while (ctx.cron.isAlive()) {
    logger.info('drain queue');
  }
};
```

### isCurrentEpoch()：本輪時間窗內做完就收

一批工作需要在下一次計劃觸發之前收尾（對賬、掃表）時，每處理一步之前查 `isCurrentEpoch()`。仍為 `true` 表示下一次排程還沒到；變成 `false` 就停，把剩下的留給下一輪，避免和下一趟疊在一起。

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

## 子程序會繼承哪些啟動引數

每條定時任務到點後，會再拉起一個獨立的 Node 程序去跑這條指令。你需要知道的行為是：

1. 子程序先原樣繼承排程程序的 Node 啟動引數。你用 `pnpm aomex cron:start` 啟動時，腳本里的 `--config-file`、`--env-file-if-exists=.env` 等會帶到子程序。
2. 框架不會因為專案根有沒有 `node.config.json` 就自動補引數。排程程序自己沒帶的旗標，子程序也不會憑空出現。所以啟動命令（`package.json` 的 `aomex` 指令碼）裡要帶上你需要的 Node 旗標。
3. 然後按 `child` 選項，給子程序追加自己的引數。同名旗標以子程序這份為準。
4. 某一條任務的堆上限、執行緒池，用 `child` 按欄位覆蓋。只改排程程序的旗標，無法單獨管住其中一條任務。

`package.json` 指令碼見 [Console 應用入口](/zh-TW/console/)。

## 子程序啟動引數 child

`child` 可以寫在 `crons({ child: { … } })` 上，作為所有任務的預設；也可以寫在某一條 `cron({ child: { … } })` 上。兩邊都寫時，按欄位覆蓋：任務上寫了的欄位用任務的，沒寫的欄位仍用 `crons()` 上的值。

不寫 `child` 時，子程序仍會帶上一套更省記憶體的預設值，方便一臺機器同時跑多條任務。

| 欄位 | 不配時的預設 | 你可以怎麼理解 |
| --- | --- | --- |
| `optimizeForSize` | `true` | 優先壓低單程序記憶體，執行會慢一些 |
| `maxOldSpaceSize` | 不額外限制 | 堆上限交給 Node；若排程程序已經帶了堆上限旗標，子程序會繼承 |
| `uvThreadpoolSize` | `2` | 非同步檔案、壓縮、部分 crypto、`dns.lookup()` 用的執行緒池大小 |
| `v8PoolSize` | `1` | 後臺編譯、垃圾回收相關的執行緒池大小 |
| `mallocArenaMax` | `2` | 限制 Linux glibc 的記憶體分配區數量，減輕長期執行時記憶體慢慢漲上去 |

預設就夠用時，不必寫 `child`。

數字或百分比不合法時，在掛上 `crons()` / `cron()` 的階段就會拋錯，程序起不來。終端裡能看到對應欄位名和原因。

### optimizeForSize

開啟後，子程序優先縮小記憶體佔用，執行速度會下降。預設保持 `true`。某一條任務是 CPU 密集、正則很多、或對單次耗時敏感時，只給這一條設 `false`。

```typescript
cron({
  time: '0 3 * * *',
  child: {
    optimizeForSize: false,
  },
});
```

不想用這套預設、改回完全跟排程程序走時，寫成 `'system'`：不再額外開關這項。若排程程序啟動時已經帶了對應旗標，子程序仍會繼承。

```typescript
cron({
  time: '0 * * * *',
  child: {
    optimizeForSize: 'system',
  },
});
```

### maxOldSpaceSize

限制子程序的堆上限。這個值只卡住最多能用多少堆，程序仍按實際使用量佔記憶體。

預設不設定。1 GiB 的小容器、或單機要並行很多子程序時，建議顯式加上限，避免單個任務把整機記憶體吃光。任務本身就要吃很多堆時，把上限提高。

數字表示 MiB，必須是大於 0 的整數。也可以寫百分比字串，例如 `'15%'`，須大於 0 且不超過 100。

全集預設（寫在 `src/cli.ts` 的 `crons()` 裡）：

```typescript
crons({
  commanders: './src/commanders',
  port: 9786,
  child: {
    maxOldSpaceSize: 512,
  },
});
```

`512` 表示 512 MiB。1 GiB 容器可以這樣留出堆以外的餘量。

某一條任務需要更大堆時，寫在那條 `cron()` 上，覆蓋全集的同名欄位：

```typescript
commander.create('report:heavy', {
  docs: { summary: '重量級報表' },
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

寫成 `0`、小數、`'20 %'`（百分號前有空格）或 `'120%'` 時，程序起不來。

### uvThreadpoolSize

設定子程序裡非同步檔案讀寫、壓縮、部分非同步 crypto、`dns.lookup()` 所用的執行緒池大小。HTTP / TCP 本身不走這個池。

預設 `2`。任務裡經常同時做多次上述操作時改成 `4`；併發更高再按實際加到 `8` 或更大。合法範圍是 **1–1024** 的整數。

```typescript
cron({
  time: '0 * * * *',
  child: {
    uvThreadpoolSize: 4,
  },
});
```

寫成 `'system'` 時，不再改這個值；排程程序若已設定，子程序仍會繼承。寫成 `0` 或 `1025` 時，程序起不來。

### v8PoolSize

設定子程序後臺編譯、垃圾回收相關的執行緒池大小。

預設 `1`。啟動時要編譯大量模組、或單次批處理明顯示卡在後臺編譯 / 回收時，改成 `2` 或 `4`。合法範圍是 **1–16** 的整數。

```typescript
cron({
  time: '0 * * * *',
  child: {
    v8PoolSize: 4,
  },
});
```

寫成 `'system'` 時，不再額外設定；排程程序若已帶對應旗標，子程序仍會繼承。寫成 `0` 或 `17` 時，程序起不來。

### mallocArenaMax

在 Linux 且使用 glibc 的環境裡，限制記憶體分配區數量，減輕多個子程序長期跑下來記憶體慢慢漲高的問題。

Linux glibc 上保持預設 `2` 即可。任務裡開了很多工作執行緒、並且分配明顯變慢時，改成 `4`。必須是大於 0 的整數。Alpine、macOS 等環境改這個值通常沒有收益，可以保持預設。

```typescript
cron({
  time: '0 * * * *',
  child: {
    mallocArenaMax: 4,
  },
});
```

寫成 `'system'` 時，不再改這個值；排程程序若已設定，子程序仍會繼承。寫成 `0` 時，程序起不來。

### 一條任務上覆蓋多個欄位

個別任務和全集預設不一樣時，只改需要改的欄位：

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

若 `crons()` 上已經設了 `maxOldSpaceSize: 512`，上面這條會改用 `'50%'`，`optimizeForSize` 和 `uvThreadpoolSize` 也用任務自己的值；沒寫的 `v8PoolSize`、`mallocArenaMax` 仍用全集值（全集也沒寫則用預設）。

四項都改回跟排程程序走：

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

## 多副本換共享 store

預設 `store` 是當前程序記憶體：本機只跑一個排程程序時夠用。上了多份副本後，每個程序各自到點都會跑一遍——日報發兩封、對賬跑兩遍，通常就是這個原因。

要多副本一起跑、但同一計劃在全叢集只按 `concurrent` 搶名額，就給 `crons()` 傳入大家共享的 [`Caching`](/zh-TW/core/cache)（常用 Redis）。排程和互斥由這份儲存協調，業務 `action` 裡不必自己加分散式鎖。

若專案裡還沒有 Redis 介面卡，先在專案根目錄安裝：

```bash
pnpm add @aomex/cache @aomex/cache-redis-adapter
```

腳手架若已有 `src/services/cache.service.ts` 且裡面已經是 Redis，直接把這份 `cache` 傳給 `store`：

```typescript
// src/cli.ts
import { commanders, ConsoleApp } from '@aomex/console';
import { crons } from '@aomex/cron';
import { cache } from '@/services/cache.service';
import { logger } from '@/services/logger.service';

const app = new ConsoleApp({
  logger,
  language: 'zh-CN',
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

也可以在 `crons()` 裡直接 `new Caching(...)`。本地單程序不必上 Redis。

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

把 `host` / `port` 換成你的 Redis 地址。連不上時，排程無法可靠搶名額，多副本仍可能重複執行。

多副本仍用預設記憶體 store 時，同一條計劃會在每個副本各觸發一次。

若你只需要極簡定時、可以接受沒有程序內互斥，也可以用系統的 crontab 定時執行 `pnpm aomex 某條指令`。需要和 `options()` 共用、需要互斥和 `cron:stats` 管控時，用本頁的程序內 Cron。

容器裡停排程時，給停止過程留足時間，否則任務可能被立刻掐斷。例如 Docker 可把停止等待加長（`docker stop -t 600`），編排裡對應加大優雅退出時間。

指令與字首見 [指令路由](/zh-TW/console/commander)。CLI 引數見 [輸入引數](/zh-TW/console/options)。入口見 [Console 應用入口](/zh-TW/console/)。
