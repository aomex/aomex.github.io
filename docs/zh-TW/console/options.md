---
outline: deep
---

# 輸入引數

終端裡你會寫 `--out ./a.csv`、`-d 2024-01-01` 這種開關。`options()` 負責把它們收成 **`ctx.options`**，規則和 Web 的 query / body 用的是同一套 [驗證器](/zh-TW/validators/)。校驗通過後，`ctx.options.limit` 已經是 number，不必再自己 `Number(...)`。校驗失敗時，這條指令不會進入 `action`，程序以非零退出碼結束。

命令列幾乎只能傳扁平的字串。複雜結構優先拆成多個扁平欄位，塞進一個字串再手動 `JSON.parse` 時，型別和失敗提示都會丟。

先確認能跑 [Console 應用入口](/zh-TW/console/) 的 `pnpm aomex …`，並且會按 [指令路由](/zh-TW/console/commander) 在 `src/commanders/` 裡 `create` 一條指令。`optional()`、`default()`、`min()` 的通用寫法見 [通用鏈式](/zh-TW/validators/chain)。本頁只講它們在命令列上怎麼用。做完後，成功匯出時終端會看到開始日誌；故意漏傳或傳錯時，能對上校驗失敗的提示和退出碼 `1`。

## 給 export 掛上 options()

在 `src/commanders/` 下新建 `export.cmd.ts`（若目錄還不存在，先建目錄）。把下面整段貼進去。確認 `src/cli.ts` 的 `mount` 裡已有 `commanders('./src/commanders')`。

```typescript
// src/commanders/export.cmd.ts
import { Commander, options } from '@aomex/console';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('export', {
  docs: { summary: '匯出 CSV' },
  mount: [
    options( // [!code focus:13]
      {
        out: rule.string().docs({ description: '輸出路徑' }),
        date: rule.date('yyyy-MM-dd').optional(),
        limit: rule.int().min(1).default(100),
        verbose: rule.boolean().default(false),
      },
      {
        out: ['o'],
        date: ['d'],
        verbose: ['v'],
      },
    ),
  ],
  action: async (ctx) => {
    const { out, date, limit, verbose } = ctx.options;
    if (verbose) {
      logger.info(`export start out=${out} date=${date} limit=${limit}`);
    }
    logger.info(`would write ${limit} rows to ${out}`);
  },
});
```

`options()` 記住兩個引數：

1. **欄位表**：鍵名就是命令列上的長選項名。`out` 對應 `--out`，`limit` 對應 `--limit`。
2. **別名表（可選）**：`out: ['o']` 表示 `-o` 和 `--out` 寫入同一個欄位。別名在校驗之前展開，長短選項不會變成兩個欄位。

掛上之後，`ctx.options` 的形狀與欄位表一致：

- `out` 是必填 string。命令列沒給 `--out` 時校驗失敗。
- `limit` 有 `default(100)`，你不傳時也是 number `100`，型別上不會缺這一項。
- `verbose` 預設 `false`。命令列寫 `--verbose` 或 `-v` 時為 `true`。
- `date` 是可選的。你傳了 `2024-01-01` 且格式對，校驗通過後是 `Date`；沒傳則是 `undefined`。

`rule.int().min(1)` 表示 limit 必須是 ≥ 1 的整數。分頁、條數這類從 1 起的引數，把 `min(1)` 寫在規則上，比進了 `action` 再判斷更穩。

欄位說明用 `docs({ description: '…' })`，會出現在 `pnpm aomex export --help` 裡。規則鏈本身見 [通用鏈式](/zh-TW/validators/chain)；日期格式見 [rule.date()](/zh-TW/validators/rules/date)。

不要在 `action` 裡自己拆 `process.argv`。那樣沒有型別，校驗失敗也不會統一成非零退出。

## 先跑通，再故意傳錯

在**專案根目錄**執行：

```bash
pnpm aomex export --out ./a.csv -d 2024-01-01 --limit 50 -v
pnpm aomex export --help
```

第一條帶了 `-v`，成功時終端大概會先出現類似下面的 info 日誌（具體排版取決於 Logger 出口），然後程序回到提示符，退出碼為 `0`：

```text
export start out=./a.csv date=... limit=50
would write 50 rows to ./a.csv
```

不傳 `--limit` 時，`ctx.options.limit` 是 `100`。不傳 `-v` 時，`verbose` 為 `false`，上面第一行開始日誌不會打。

`pnpm aomex export --help` 會列出 `out` / `date` / `limit` / `verbose`，以及你寫的別名 `-o`、`-d`、`-v`，還有 `limit` 的預設值 `100`。

故意漏掉必填的 `--out`：

```bash
pnpm aomex export --limit 50
echo $?
```

這時 **`action` 不會執行**，所以你看不到 `would write …`。`language: 'zh-CN'` 時，終端會出現 error 級日誌，文案類似：

```text
out為必填項
```

`echo $?` 打出來是 `1`。CI 裡請斷言退出碼，不要只看有沒有列印某行字。

再試一次型別錯誤：把 limit 寫成 `0`（規則要求至少為 1）：

```bash
pnpm aomex export --out ./a.csv --limit 0
```

終端大概會看到類似「limit超出允許的數值範圍」的錯誤，退出碼仍是 `1`。把 `--limit` 改成 `50` 或乾脆省略（走預設 100），就能重新跑通。

語言碼決定這些提示用哪一種語言，見 [Console 應用入口 · language](/zh-TW/console/#language)。

## 布林開關怎麼傳

`rule.boolean()` 在命令列上通常這樣用：

- 寫上 `--verbose` 或 `-v`：得到 `true`
- 不寫：若你設了 `default(false)`，得到 `false`
- 需要顯式關掉時，可以寫 `--no-verbose`（得到 `false`）

把 `verbose` 加進你檔案裡已有的欄位表即可。下面用一條最短的指令確認開關：

```typescript
commander.create('export', {
  mount: [
    options({
      verbose: rule.boolean().default(false), // [!code highlight]
    }),
  ],
  action: async (ctx) => {
    logger.info(`verbose=${ctx.options.verbose}`);
  },
});
```

這段超過四行，highlight 標的是預設值那一行。不設 `default(false)` 又不寫 `optional()` 時，不傳 `--verbose` 會按必填項失敗。

## 遷移指令碼：方向、步數、只演練

資料庫遷移、批處理常常要三個開關：往哪邊遷、遷幾步、是不是隻演練不寫入。用 `rule.enum()` 和 `rule.boolean()` 宣告在 `options()` 裡，手跑和 CI 傳同一套 `--dry-run`。校驗失敗直接非零退出，比在 `action` 裡自己解析字串可靠。

新建 `src/commanders/migrate.cmd.ts`：

```typescript
// src/commanders/migrate.cmd.ts
import { Commander, options } from '@aomex/console';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('migrate', {
  docs: { summary: '執行資料庫遷移' },
  mount: [
    options({ // [!code focus:5]
      direction: rule.enum(['up', 'down'] as const).default('up'),
      steps: rule.int().min(1).optional(),
      dryRun: rule.boolean().default(false),
    }),
  ],
  action: async (ctx) => {
    const { direction, steps, dryRun } = ctx.options;
    if (dryRun) {
      logger.info(`dry-run direction=${direction} steps=${steps ?? ''}`);
      return;
    }
    logger.info(`migrate direction=${direction} steps=${steps ?? 'all'}`);
  },
});
```

```bash
pnpm aomex migrate --dry-run
pnpm aomex migrate --direction down --steps 1
```

`--dry-run` 時只會打演練日誌，不會走到後面的真正遷移。`--direction` 只能是 `up` 或 `down`；寫成 `sideways` 時校驗失敗，退出碼 `1`。

真正改庫的邏輯請放到 [服務層](/zh-TW/core/service)。上面的 `logger.info('migrate …')` 只是佔位，方便你先確認引數已經收進來。

## 和定時任務共用同一套引數

[Cron](/zh-TW/console/cron) 到點執行時，會把 `args` 拼成和你手敲一樣的命令列，再走一遍**同一套** `options()`。欄位名、型別必須和 `pnpm aomex export --out …` 一致。否則定時能觸發，卻在校驗這一層失敗。

```typescript
// src/commanders/export.cmd.ts
import { Commander, options } from '@aomex/console';
import { cron } from '@aomex/cron';
import { rule } from '@aomex/common';
import { logger } from '@/services/logger.service';

export const commander = new Commander();

commander.create('export', {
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

`cron()` 要生效，還需要在 Console 裡掛上排程，見 [定時任務 Cron](/zh-TW/console/cron)。`args` 裡的名字必須是 `out`、`limit`，寫成 `--output` 會對不上 `options()` 裡的 `out`。生產目錄 `/data` 要事先存在且程序有寫許可權。

定時任務的 `args` 與手跑指令碼使用同一套選項名。複雜結構拆成扁平欄位。本地多用 `--help` 核對欄位；失敗時看退出碼和校驗文案。

指令怎麼拆檔案、加字首，見 [指令路由](/zh-TW/console/commander)。規則鏈見 [通用鏈式](/zh-TW/validators/chain) 和 [驗證器快速上手](/zh-TW/validators/)。
