---
outline: deep
---

# Console 應用入口

做一個能在終端跑的指令入口：和 Web **共用** services 袋、logger 與驗證器，但舞臺是 CLI 指令。適合遷移、預熱快取、落盤 OpenAPI、Cron——跑完就退出，不必佔 HTTP 埠。

```bash
pnpm add @aomex/console @aomex/common @aomex/logger
```

入口檔案放在專案根或 `src/`（`cli.ts` / `cli.js` 等），裡面 `new ConsoleApp` 並 `await app.run()`。`@aomex/console` **不再**釋出全域性 `aomex` bin——用子路徑 `@aomex/console/bin`：它會找到這份 cli 檔案，並設 `AOMEX_RUNTIME=cli`。

在 `package.json` 掛本地指令碼，之後就能 `pnpm aomex …`。`--config-file` 讀專案根 `node.config.json`；有 `.env` 再載入。Cron 子任務會先繼承這些 `execArgv`，再按 [`child`](/zh-TW/plugins/cron#子程序啟動引數-child) 追加自己的 Node 引數，所以 CLI 旗標寫在這一條腳本里即可：

```json
{
  "scripts": {
    "aomex": "node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs"
  }
}
```

```typescript
// src/cli.ts
import { Commander, commanders, ConsoleApp } from '@aomex/console';
import { logger } from '@/services/logger.service';

const commander = new Commander();
commander.create('hello', {
  action: async () => {
    logger.info('hello from console');
  },
});

// [!code focus:5]
const app = new ConsoleApp({
  logger, // [!code highlight]
  language: 'zh-CN',
  mount: [commanders([commander])], // [!code highlight]
});

const code = await app.run();
await app.exit(code);

declare module '@aomex/console' {
  namespace ConsoleApp {
    type T = ConsoleApp.Infer<typeof app>;
    interface Props extends T {}
  }
}
```

```bash
pnpm aomex hello
# 或直接：node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs hello
```

業務裡直接用上面引入的 `logger`（與 `ctx.logger` 同一引用；`ctx.logger` 給第三方中介軟體和 app 內中介軟體）。以後加上 options({ ... })，ctx.options 會收成你宣告的形狀。`app.run()` 只負責**跑完指令並返回退出碼**（0 成功）；它不會銷燬服務，也不會替你 `process.exit`——測試裡好斷言返回值。一次性指令入口在 `run` 之後再調 `await app.exit(code)`，見下一節。

::: warning
失敗時別靜默 return 卻仍是退出碼 0，CI 會當成功；應拋錯或讓 run 收到非零碼。
:::

## run 指定子命令

`app.run()` 負責解析並執行一條指令，返回退出碼。不傳引數時從 `process.argv` 讀（和終端裡 `pnpm aomex cache:warm` 一樣）；測試或編排腳本里也可以直接傳入指令名和引數，不必改 argv：

```typescript
await app.run();
await app.run('cache:warm');
await app.run('export', '--out', 'a.csv');
```

## exit：跑完後銷燬服務

指令跑完後，Logger、資料庫、快取連線等常還佔著控制代碼，事件迴圈不會空，程序就掛著。這時調 **`await app.exit(code)`**：銷燬已登記的 `combineServices` / `registerLifecycle`，把 `process.exitCode` 寫成傳入的 `0 | 1`，並觸發 **`exit` 事件**。框架**不會**呼叫 `process.exit`——控制代碼放乾淨後進程應能**自己退出**（並帶上剛才寫的碼）；還有殘留控制代碼時程序會掛起，方便你排查生命週期。若銷燬拋錯，會 `console.error`、把碼置為 `1` 並觸發事件（此時不用 Logger，避免銷燬後再懶連佔住控制代碼）。

```typescript
const code = await app.run();
await app.exit(code);
```

不傳 `code` 時：成功**不改寫**已有 `process.exitCode`（仍 `emit('exit', 0)`）；失敗置碼為 `1`。`SIGINT` / `SIGTERM` / `beforeExit` 走這條無參路徑，避免蓋掉你已經設好的失敗碼。`exit()` 冪等：重複呼叫不會再跑一遍 `onDestroy`，也只收尾一次。

測試裡可以只 `await app.run(...)` 斷言返回碼，不必調 `exit`（測完由測試框架收程序）。長期掛起的入口（例如 [Cron](/zh-TW/plugins/cron) 排程程序）不要在 `run` 後立刻 `exit`，否則服務被拆掉、排程停了。

::: warning
**儘量不要**聽 `exit` 再 `process.exit` 強行收尾——會蓋掉「連線 / 定時器沒關乾淨」的問題，也讓掛起診斷失效。程序掛住時應先查 `onDestroy` / `registerLifecycle`。只有明確要按退出碼強制結束程序的少數場景，才把下面當粗暴手段：

```typescript
app.on('exit', (code) => {
  // code：乾淨結束為傳入值（或無參時的 0）；銷燬失敗為 1
  process.exit(code);
});
```

:::

## language

CLI **沒有** Accept-Language，language 只能是字串（如 `zh-CN`、`en-US`），效果和 Web 的 fixed 一樣：options() 校驗失敗、框架提示都走這一種。別傳 Web 那種 `{ mode, header }` 物件。

```typescript
import { logger } from '@/services/logger.service';

new ConsoleApp({
  logger,
  language: 'zh-CN', // [!code highlight]
  mount: [commanders('./src/commanders')],
});
```

語言碼寫連字元，別寫 `zh_CN`。Web 若要按請求頭協商，見 [Web 應用入口 · language](/zh-TW/web/#language)。業務自己的詞條仍看 [高階：業務國際化](/zh-TW/advanced/i18n)。

## 和 Web 對照

|          | Web                             | Console                                                             |
| -------- | ------------------------------- | ------------------------------------------------------------------- |
| 匹配     | method + path                   | 指令名                                                              |
| 輸入     | query / body / params           | `options()`                                                         |
| 語言     | 可按請求協商                    | 只能固定                                                            |
| 生命週期 | listen + 訊號關停 → `exit` 事件 | `run` 後 `app.exit(code)` → `exit` 事件；訊號 / `beforeExit` 同路徑 |

業務 service、mixin 中介軟體兩邊都能掛。通常把「運維向」的活放 Console。查庫、調第三方跟 Web 一樣放進 [services](/zh-TW/core/service)/，別讓 HTTP 和 CLI 各維護一套。

## 下一步

- [指令路由](/zh-TW/console/commander)
- [輸入引數](/zh-TW/console/options)
- [生成OpenAPI](/zh-TW/openapi/)
- [定時任務 Cron](/zh-TW/plugins/cron)
