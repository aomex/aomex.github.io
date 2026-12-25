---
outline: deep
---

# 指令路由

Console 用**指令名**匹配你要跑的活，例如 `hello`、`cache:warm`。你在某個檔案裡用 `Commander` 登記這些指令，再在 [Console 應用入口](/zh-TW/console/) 的 `mount` 裡用 `commanders(...)` 掛上，終端才能跑到。

Web 是每個檔案一個 Router，再用 `routers('./src/routers')` 掛上。Console 同一套路：按領域拆檔案，入口只負責掛載。

先確認 [Console 應用入口](/zh-TW/console/) 裡的 `pnpm aomex hello` 已經能跑，並且 `package.json` 的 `aomex` 指令碼指向 `@aomex/console/bin`。`--key` 這類引數見 [輸入引數](/zh-TW/console/options)。本頁先把指令怎麼登記、怎麼掛上做完。做完後，專案根目錄能跑 `pnpm aomex cache:warm`，`pnpm aomex -h` 裡也能看到這條指令。

## 新建一條指令並掛上目錄

在 `src/commanders/` 下新建 `cache.cmd.ts`（腳手架約定檔名是 `xxx.cmd.ts`）。把下面整段貼進去。

- **Commander**：一組相關指令的容器。你可以給它加字首，例如 `cache:`。
- **prefix（字首）**：拼在指令名前面。`prefix: 'cache:'` 加上 `create('warm')`，對外就是 `cache:warm`。

```typescript
// src/commanders/cache.cmd.ts
import { Commander, options } from '@aomex/console';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander({
  prefix: 'cache:',
});

commander.create('warm', { // [!code focus:11]
  docs: { summary: '預熱快取' },
  mount: [
    options({
      key: rule.string().optional(),
    }),
  ],
  action: async (ctx) => {
    logger.info(`warming ${ctx.options.key ?? 'all'}`);
  },
});

commander.create(['flush', 'clear'], {
  docs: { summary: '清空快取' },
  action: async () => {
    logger.info('cache cleared');
  },
});
```

請一定 **`export` 出這個 Commander 例項**。`commanders('./src/commanders')` 會掃目錄，把檔案裡匯出的 Commander 收集起來。匯出名用 `commander` 即可，和腳手架一致。忘了 `export` 時，檔案在、指令卻掛不上。

`create` 的第一個引數是指令名。寫成字串陣列時，幾個名字指向同一條指令：上面的 `flush` 和 `clear` 都會執行同一段 `action`，方便舊指令碼名和新名字並存。

`create` 的第二個引數裡，這一步先記住：

- `docs.summary`：出現在 `pnpm aomex -h` 的列表標題裡。
- `mount`：這條指令自己的中介軟體。上面掛了 `options({ … })`，所以 `action` 裡能讀 `ctx.options.key`。
- `action`：真正幹活的函式。查庫、調第三方仍放到 [服務層](/zh-TW/core/service)，這裡只做編排。

`action` 裡拋錯（包括 `await` 失敗）時，這條指令會以失敗結束，程序退出碼是 `1`。失敗時直接 `return`、外面看起來像成功，CI 會當成跑完了。

指令檔案寫好了，還要在入口裡掛上。開啟 `src/cli.ts`，改成掃描目錄。入口裡原先手寫的 `hello` 可以拿掉；腳手架自帶的 `hello` 若已在 `src/commanders/hello.cmd.ts`，掃目錄後仍能跑。

```typescript
// src/cli.ts
import { Commander, commanders, ConsoleApp } from '@aomex/console'; // [!code --]
import { commanders, ConsoleApp } from '@aomex/console'; // [!code ++]
import { logger } from '@/services/logger.service';

const commander = new Commander(); // [!code --]
commander.create('hello', { // [!code --]
  action: async () => { // [!code --]
    logger.info('hello from console'); // [!code --]
  }, // [!code --]
}); // [!code --]

const app = new ConsoleApp({
  logger,
  language: 'zh-CN',
  mount: [commanders([commander])], // [!code --]
  mount: [commanders('./src/commanders')], // [!code ++]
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

`commanders('./src/commanders')` 的意思是：到這個目錄裡找出所有匯出的 Commander，掛到應用上。以後你再往這個目錄加 `user.cmd.ts`，不用改 `cli.ts`。

也可以傳入例項陣列，測試或只想掛一部分指令時用：

```typescript
import { commander as cacheCommander } from '@/commanders/cache.cmd';

mount: [commanders([cacheCommander])],
```

目錄裡有不想掃進去的檔案時，可以寫成物件。`pattern` 是要掃的路徑，`ignore` 是排除項：

```typescript
mount: [
  commanders({
    pattern: ['./src/commanders/*.cmd.ts'],
    ignore: ['./src/commanders/*.spec.ts'],
  }),
],
```

忘了在 `ConsoleApp` 的 `mount` 裡寫 `commanders(...)` 時，`cache.cmd.ts` 即使寫對了，終端裡也找不到 `cache:warm`。

## 跑起來，看終端

在**專案根目錄**執行：

```bash
pnpm aomex cache:warm --key users
pnpm aomex cache:clear
pnpm aomex -h
```

成功時：

- 第一條會打出類似 `warming users` 的日誌。不傳 `--key` 時，因為欄位是可選的，會打出 `warming all`。
- 第二條會打出 `cache cleared`。`cache:flush` 效果相同。
- `pnpm aomex -h` 的列表裡能看到 `cache:warm`、`cache:flush`、`cache:clear`，標題分別是你寫的 `summary`。

看某一條指令的選項說明：

```bash
pnpm aomex cache:warm --help
```

配錯時：

- 指令名少了字首，例如敲成 `pnpm aomex warm`：終端提示命令不存在，退出碼 `1`。若名字比較接近，還可能看到「你是說 aomex cache:warm 嗎？」。
- 字首漏了冒號：你寫成 `prefix: 'cache'` 再 `create('warm')`，對外會變成 `cachewarm`，和文件、腳本里的 `cache:warm` 對不上。

## 用字首把一組指令收在一起

`prefix` 是構造 Commander 時的可選字串，預設是空。按領域劃分（`cache:`、`user:`、`report:`）可以減少不同檔案之間重名，也方便在幫助列表裡一眼掃到同一組命令。

```typescript
// src/commanders/user.cmd.ts
import { Commander } from '@aomex/console';
import { logger } from '@/services/logger.service';

export const commander = new Commander({
  prefix: 'user:', // [!code highlight]
});

commander.create('sync', {
  docs: { summary: '同步使用者資料' },
  action: async () => {
    logger.info('user sync done');
  },
});
```

然後：

```bash
pnpm aomex user:sync
```

一個檔案一個 Commander、一個字首，是最省事的拆法。同一字首下不要再 `create` 出重複的最終指令名。

## 給整組指令掛同一套中介軟體

`new Commander({ mount: […] })` 裡的 `mount` 會作用在這個 Commander 下的每一條指令上。適合「這一組指令都要先做同一件事」——例如都打一行開始日誌。

```typescript
// src/commanders/cache.cmd.ts
import { Commander } from '@aomex/console';
import { middleware } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander({
  prefix: 'cache:',
  mount: [
    middleware.console(async (ctx, next) => { // [!code focus:4]
      logger.info(`start ${ctx.input.command}`);
      await next();
    }),
  ],
});

commander.create('warm', {
  action: async () => {
    logger.info('warming');
  },
});
```

`middleware.console` 表示這是掛在 Console 上的中介軟體。`await next()` 表示繼續往後走，最終進入 `action`。這裡 `ctx.input.command` 是當前指令名（已經帶上字首）。

單條指令自己的 `mount`（例如這條指令才需要的 `options()`）寫在 `create` 的第二個引數裡。中介軟體概念見 [中介軟體](/zh-TW/core/middleware)。

## 幫助文案 docs

`--help` 列表裡的標題來自 `docs.summary`。更長的說明寫在 `docs.description`，可以換行；執行 `pnpm aomex 指令名 --help` 時會看到這段說明。欄位級說明寫在 [options() 的規則](/zh-TW/console/options) 上，兩邊互補。

先把下面這段貼進對應的 Commander 檔案，確認 `--help` 能看到說明。檔案頂部需要已經 `import { logger } from '@/services/logger.service'`。真正生成報表的邏輯放到 [服務層](/zh-TW/core/service)。

```typescript
commander.create('report:monthly', {
  docs: { // [!code focus:8]
    summary: '生成上月報表',
    description: `
從數倉拉取上月彙總並寫入 exports/。

不加額外引數時處理全部租戶。
`,
  },
  action: async () => {
    logger.info('monthly report');
  },
});
```

某條指令不想出現在幫助列表裡時，把 `docs.showInHelp` 設為 `false`。指令本身仍可執行，只是 `pnpm aomex -h` 不列出它。適合內部排障指令。這時再敲 `pnpm aomex debug:dump --help`，會提示找不到這條指令的用法。下面片段同樣需要檔案頂部已經引入 `logger`。

```typescript
commander.create('debug:dump', {
  docs: {
    summary: '匯出除錯資訊',
    showInHelp: false, // [!code highlight]
  },
  action: async () => {
    logger.info('debug dump');
  },
});
```

`showInHelp` 預設為 `true`，普通業務指令不用寫這一項。

## 按環境關掉某條指令

`disabled: true` 時，這條指令不會註冊：幫助列表裡沒有，終端執行也會提示命令不存在。預設是 `false`。適合用環境變數做特性開關，出問題可以先關掉再發版。

```typescript
commander.create('sync', {
  disabled: process.env['FEATURE_SYNC'] !== '1', // [!code highlight]
  docs: { summary: '同步外部資料' },
  action: async () => {
    logger.info('sync done');
  },
});
```

本地要跑這條指令時，先在當前終端設好環境變數再執行，例如 `FEATURE_SYNC=1 pnpm aomex sync`（具體寫法隨你的 shell 而定）。變數沒設成 `1` 時，你會看到命令不存在。

## 和定時、OpenAPI 共用入口

定時任務和手跑共用同一條指令：在 `create` 的 `mount` 裡再掛 `cron({ … })`，見 [定時任務 Cron](/zh-TW/console/cron)。定時傳入的引數也要走同一套 `options()`。

把 OpenAPI 寫成檔案：在 `ConsoleApp` 的 `mount` 裡同時掛 `openapi({ … })` 和 `commanders('./src/commanders')`，見 [生成OpenAPI](/zh-TW/openapi/)。

引數怎麼宣告，見 [輸入引數](/zh-TW/console/options)。入口與退出碼見 [Console 應用入口](/zh-TW/console/)。
