---
outline: deep
---

# 定時任務 Cron

在 Console 程序裡按時間表跑已有指令：手敲 aomex report:daily 與定時觸發走**同一條** action 和 options()。crons() 起排程與管控口；cron() 掛在具體指令的 mount 上宣告計劃。多副本要共享 store，否則會重複觸發。

```bash
pnpm add @aomex/cron
```

## ConsoleApp 掛 crons()

`crons()` 在 Console 程序裡起排程器：掃 `commanders` 目錄裡帶了 `cron()` 的指令，到點用與 CLI 相同的路徑執行 action。還提供本機 HTTP 管控口（`port` 必填）。**只掛 Console**，不要掛 WebApp。

::: warning
掛到 `WebApp.mount` 會把 HTTP 與計劃任務入口混在一起，應分開。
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

`commanders` 要和下面的 `commanders()` **同目錄**，排程才能掃到 `cron()`。`port` 給本機查狀態、停任務用（有效範圍 1–65535）。

子任務**原樣繼承**排程程序的 `process.execArgv`（`--config-file`、`--env-file`、`--import` 等），框架不再根據 cwd 裡有沒有 `node.config.json` 自動補引數。起 Cron 程序時自己在 scripts / 啟動命令裡帶上需要的 Node 旗標，子任務才會一起帶上。子程序自己的堆上限、執行緒池等，用下面的 `child`，不要指望改排程程序的旗標就能單獨管住某一條任務。

在指令上宣告計劃（與 [指令路由](/zh-TW/console/commander) 同文件即可）：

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

字串寫法等價 `{ time: '...' }`（五段從分起，或六段含秒）。不想記整段表示式時，用欄位組合（未寫的欄位按 `*` / 秒位預設 `0`）：

```typescript
commander.create('heartbeat', {
  mount: [
    cron({
      // [!code focus:4]
      minute: '*/15',
      hour: '9-17',
      dayOfWeek: '1-5', // 週一到週五，工作時段每 15 分鐘
    }),
  ],
  action: async () => {
    await ping();
  },
});
```

同一計劃允許**多趟重疊跑**（例如吞吐型匯出）時把 `concurrent` 調大，或設 `'infinity'`：

```typescript
cron({
  time: '0 * * * *',
  concurrent: 'infinity', // [!code highlight]
});
```

執行：程序常作為常駐服務；也可只靠 aomex CLI 手跑同一條指令做排障。`crons()` 還會註冊管控類子命令（如 `cron:stats`、`cron:stop` 等，以包內 `--help` 為準）。

## 長任務裡用 ctx.cron

定時觸發的 action 和手跑 CLI 共用 Console 上下文。跑得久的任務裡，**ctx.cron** 給出本輪排程時間，以及兩種不同用途的存活判斷——按場景**分開用**，不要揉進同一個迴圈條件裡硬套。

- `scheduleTime` / `executionTime` / `nextScheduleTime`：打日誌、審計用
- `isAlive()`：響應運維叫停
- `isCurrentEpoch()`：本輪時間窗是否還沒過期

每次呼叫 `isAlive()` / `isCurrentEpoch()` 還會把下面的**卡住超時**倒計時從現在重新算一遍（返回值本身不影響續期）——半永久迴圈只要還在查存活，就不會被預設超時誤殺。

定時任務裡打審計日誌時，可以直接讀這三個 `Date`（手跑 CLI 時它們通常都接近 `now`）：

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

### isAlive()：半永久迴圈要聽停

消費佇列、輪詢外部狀態這類「一直轉到有人喊停」的邏輯，用 `while (ctx.cron.isAlive())`。運維執行 `cron:stop` 後會變 `false`，迴圈應退出；不查的話子程序可能空轉到你手動殺，也可能拖到卡住超時被強制終止。

```typescript
action: async (ctx) => {
  while (ctx.cron.isAlive()) {
    // [!code highlight]
    await drainQueue();
  }
};
```

### isCurrentEpoch()：本輪窗內做完就收

一批要在「下一次計劃觸發之前」收尾的工作（對賬、掃表），處理每一步前查 `isCurrentEpoch()`：仍為 `true` 說明下一次排程還沒到；變 `false` 就收工，把剩餘留給下一輪，避免和下一趟 cron 疊車。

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

## 防重疊：concurrent

長任務預設 **`concurrent: 1`**：上一輪還沒跑完，新到點的觸發會去搶執行槽。搶不到最多等 **1 分鐘**，並且**不能越過下次觸發**——到點還沒搶到就丟掉，避免疊車。任務一結束，槽立刻釋放，下一輪不必等上一趟把租約拖完。需要不同時間點允許重疊時，再把 `concurrent` 調大，或設 `'infinity'`。

同一到點時刻，全叢集最多只跑 `concurrent` 趟；多副本搶槽時，這一名額佔過就不退還。等槽的時間不能手寫配置，跑多久仍看下面的 [stuckTimeout](#卡住超時-stucktimeout)。

上一輪經常略超點、希望新觸發在 1 分鐘內再試一輪時，保持預設即可：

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

半永久迴圈若可能拖過下次觸發，下一趟會去搶已經空出來的槽，而不是因為上一輪「還佔著名額」被整輪跳過。迴圈裡仍應按 [`isCurrentEpoch()`](#iscurrentepoch本輪窗內做完就收) 在窗內收工，不要指望排程替你裁切業務。

## 子程序啟動引數 child

每條定時任務都會 `spawn` 一個獨立 Node 子程序去跑 action。`child` 只作用於這些子程序，不改 `cron:start` 排程程序本身。不寫 `child` 時，本庫仍會給子程序套一套更省記憶體的預設值——多條任務並行時，單程序少佔一點，整機才能多跑幾趟。

| 選項 | 不配時本庫預設 | 對應 |
| --- | --- | --- |
| `optimizeForSize` | `true` | `--optimize-for-size` |
| `maxOldSpaceSize` | 不注入 | 堆上限交給 Node；排程程序已帶的 `--max-old-space-size` / `--max-old-space-size-percentage` 仍會繼承 |
| `uvThreadpoolSize` | `2` | 環境變數 `UV_THREADPOOL_SIZE`（libuv 自己預設是 4） |
| `v8PoolSize` | `1` | `--v8-pool-size=1`（Node 未設定時常為 4） |
| `mallocArenaMax` | `2` | 環境變數 `MALLOC_ARENA_MAX`（只在 Linux glibc 上有意義） |

預設就夠用時，不必寫 `child`。單機要並行很多子程序、又想給堆加硬頂時，在 `crons()` 上配一份全集預設：

```typescript
crons({
  commanders: './src/commanders',
  port: 9786,
  child: { // [!code focus:3]
    maxOldSpaceSize: 512, // MiB；1 GiB 容器可這樣留出堆外餘量
  },
});
```

數字單位是 MiB，必須是大於 0 的整數。也可以寫百分比字串，如 `'15%'`（須大於 0 且不超過 100），會注入 `--max-old-space-size-percentage`。寫成 `0`、小數、`'20 %'`、`'120%'` 會在掛 `crons()` / `cron()` 時直接拋錯，程序起不來。

個別任務和全集預設不一樣時，寫在那條 `cron()` 的 `child` 裡，**按欄位覆蓋** `crons()` 的同名欄位，沒寫的欄位仍用全集值：

```typescript
commander.create('report:heavy', {
  mount: [
    cron({
      time: '0 3 * * *',
      child: { // [!code focus:5]
        optimizeForSize: false, // CPU 密集、要跑得快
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

`optimizeForSize: true`（預設）會壓低單程序常駐記憶體，執行速度會下降。正則很多、對單次耗時敏感時設 `false`，注入 `--no-optimize-for-size`。

`uvThreadpoolSize` 必須是 1–1024 的整數。任務裡經常同時做多次檔案讀寫、壓縮、非同步 crypto 或 `dns.lookup()` 時改成 4；再高按實際併發加到 8 或以上。HTTP / TCP 不走這個池。

`v8PoolSize` 必須是 1–16 的整數。啟動要編譯大量模組、或批處理明顯示卡在後臺編譯 / GC 時改成 2 或 4。

`mallocArenaMax` 必須是大於 0 的整數。Linux glibc 上預設 2，用來壓住多 arena 把 RSS 慢慢抬高；任務裡開了很多 `worker_threads` 且原生分配明顯變慢時改成 4。Alpine、macOS 等非 glibc 環境改這個值通常沒有收益。

不想用本庫預設、改回「跟排程程序走」時，把對應欄位設為 `'system'`：不注入該開關 / 不覆蓋該環境變數。排程程序若已經帶了同名旗標或環境變數，子程序仍會繼承。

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

`child` 追加在繼承來的 `execArgv` **之後**，同名 Node 旗標以子程序這份為準。`UV_THREADPOOL_SIZE` / `MALLOC_ARENA_MAX` 也會覆蓋從排程程序繼承來的同名環境變數。

## 定時帶參 args

定時跑還要帶 CLI 引數時，用 **`args`**——會再走一遍與手敲相同的 [options()](/zh-TW/console/options) 校驗，欄位名必須對齊：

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

## 卡住超時 stuckTimeout

子程序跑太久還不退出（死迴圈、卡在某個 await、業務忘了查 `isAlive`）時，排程會按 **stuckTimeout** 強制收尾：到點先發 `SIGTERM`，仍不退出再 `SIGKILL`。計時從**子程序啟動**算起；必須大於 0，可寫毫秒或 `10m`、`1 hour` 這類時長。

已知「這份報表最久 40 分鐘」時，顯式封頂，避免殭屍佔槽：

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

半永久迴圈裡**每次** `isAlive()` / `isCurrentEpoch()` 都會把卡住倒計時從現在重算（返回值本身不影響續期）。所以只要迴圈還在查存活，就不會被預設 20 分鐘誤殺；停查或死鎖在 `await` 裡不再呼叫時，倒計時才會走到頭：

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
      // 每次 isAlive 都續期；卡在 drainQueue 內部超過 10m 仍會被殺
      await drainQueue();
    }
  },
});
```

**不設定** `stuckTimeout` 時也有自動上限：

| 情況                                                                     | 行為                                                           |
| ------------------------------------------------------------------------ | -------------------------------------------------------------- |
| 排程間隔 **小於** 20 分鐘                                                | 從啟動起卡住超過 **20 分鐘** 才終止                            |
| 排程間隔 **≥** 20 分鐘                                                   | **下次觸發前**先發 `SIGTERM`，到達下次觸發仍未退出再 `SIGKILL` |
| 已經到達下次觸發                                                         | 本輪不再搶槽、不再啟動新的子程序                               |
| 跑起來後調了 `isAlive()` / `isCurrentEpoch()`（仍未手寫 `stuckTimeout`） | 倒計時從現在起按 **20 分鐘** 重新算                            |

業務結束後進程若還佔著事件迴圈不退出，排程也會另起一段強制終止（先警告再殺），與卡住超時是兩條線——正常 action 裡把活幹完並讓程序自然退出即可。

## 多副本換共享 store

預設 `store` 是程序內 `Caching`（memory）：單機 Console 夠用。上了多 Pod / 多機後，每個程序各自到點都會跑一遍——日報發兩封、對賬跑兩遍就從這兒來。

要多副本一起跑、但同一計劃在全叢集只按 `concurrent` 搶槽，就給 `crons()` 換**共享 `Caching`**（常用 Redis）。排程與互斥靠 store 協調，業務 action 不用自己加分散式鎖。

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
多副本仍用預設記憶體 store 時，同一 cron 會在**每個**副本各觸發一次。本地單程序不必上 Redis。
:::

| 方式                        | 什麼時候用                          |
| --------------------------- | ----------------------------------- |
| 程序內 `@aomex/cron`        | 與 `options()` 共用、要互斥與管控口 |
| 系統 crontab 調 `aomex xxx` | 極簡定時、可接受無程序內搶鎖        |

## 下一步

- 指令與別名：[指令路由](/zh-TW/console/commander)
- CLI 引數：[輸入引數](/zh-TW/console/options)
- Console 入口：[Console 應用](/zh-TW/console/)
