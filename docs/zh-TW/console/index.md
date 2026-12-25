---
outline: deep
---

# Console 應用入口

Console 是 aomex 的終端指令入口：你在專案根目錄敲 `pnpm aomex 某條指令`，程序跑完這條指令就退出。[Web 應用](/zh-TW/web/) 一直聽著 HTTP 埠；Console 適合資料庫遷移、預熱快取、把 OpenAPI 寫成檔案，以及 [定時任務 Cron](/zh-TW/console/cron)。查庫、調第三方、讀寫快取，兩邊都放進 [服務層](/zh-TW/core/service)，日誌走同一份 [Logger](/zh-TW/core/logger)，引數校驗走同一套 [驗證器](/zh-TW/validators/)。

還沒有專案時，先按 [快速安裝](/zh-TW/starting/installation) 生成一份。腳手架要求 Node.js `>=26.13.0`，並會帶好 `src/cli.ts`、`src/services/logger.service.ts`，以及 `package.json` 裡的 `aomex` 指令碼。下面按檔案再對一遍，方便你核對。

先把一條 `hello` 跑通。指令怎麼按檔案拆開，見 [指令路由](/zh-TW/console/commander)；`--out` 這類開關見 [輸入引數](/zh-TW/console/options)。

|          | Web                                      | Console                                                                 |
| -------- | ---------------------------------------- | ----------------------------------------------------------------------- |
| 怎麼觸發 | 瀏覽器或客戶端發 HTTP 請求               | 你在終端敲 `pnpm aomex 指令名`                                          |
| 怎麼匹配 | HTTP 方法 + 路徑（如 `GET /users`）      | 指令名（如 `hello`、`cache:warm`）                                      |
| 輸入從哪來 | query / body / params                    | 命令列選項，用 [`options()`](/zh-TW/console/options) 收成 `ctx.options`   |
| 語言     | 可按請求頭協商                           | 只能寫死一種語言碼                                                      |
| 跑完之後 | 程序繼續聽埠                           | 一次性指令通常 `run` 之後再 `exit`，然後程序退出                        |

## 裝包，並寫好 aomex 指令碼

自己新建、沒走腳手架時，在**專案根目錄**執行。`@aomex/console` 的 peer 是 `@aomex/common` 和 `@aomex/logger`，缺了要一起裝：

```bash
pnpm add @aomex/console @aomex/common @aomex/logger
```

腳手架專案通常已經裝好這幾項，可以跳過安裝。

`@aomex/console` 不再提供全域性的 `aomex` 命令。真正的入口是包裡的子路徑 **`@aomex/console/bin`**。開啟專案根目錄的 `package.json`，確認 `scripts` 裡有這一行（腳手架通常已經寫好）：

```json
{
  "scripts": {
    "aomex": "node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs"
  }
}
```

- `--config-file`：讓 Node 讀專案根的 `node.config.json`（腳手架一般已帶這份檔案）。
- `--env-file-if-exists=.env`：專案根有 `.env` 就載入；沒有也不會報錯。

定時任務的子程序會先原樣繼承排程程序的這些 Node 啟動引數，再按 Cron 頁的 [`child`](/zh-TW/console/cron#子程序啟動引數-child) 追加自己的引數。CLI 需要的 Node 旗標寫在這一條腳本里即可。

`@aomex/console/bin` 會在專案根或 `src/` 下找入口檔案，名字可以是 `cli.ts`、`cli.js`、`cli.mts`、`cli.mjs`。找不到時，終端會報類似：

```text
CLI entry file is not found, Did you forget to create file "cli.ts" or "src/cli.ts"
```

這時先確認檔案路徑是 `src/cli.ts`（或專案根的 `cli.ts`），並且你是在**專案根目錄**敲的命令。

## 寫出入口檔案，跑通 hello

如果還沒有 `src/cli.ts`，在 `src/` 下新建這個檔案。把下面整段貼進去。這裡先把一條 `hello` 指令直接寫在入口裡，方便你馬上跑通；後面會把指令拆到 `src/commanders/`。

腳手架若已經能跑 `pnpm aomex hello`，對照下面的檔案即可，不必整份覆蓋。建議把 `app.run()` / `app.exit()` 包進 `import.meta.main`，被別的指令碼 import 時才不會誤跑指令。

```typescript
// src/cli.ts
import { Commander, commanders, ConsoleApp } from '@aomex/console';
import { logger } from '@/services/logger.service';

const commander = new Commander();
commander.create('hello', { // [!code focus:5]
  action: async () => {
    logger.info('hello from console');
  },
});

const app = new ConsoleApp({
  logger,
  language: 'zh-CN',
  mount: [commanders([commander])],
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

`new ConsoleApp({ logger, language, mount })` 裡，`logger` 和 `language` 是必填；漏掉時編輯器會直接標紅。`mount` 就是把中介軟體或指令掛到應用上。這裡用 `commanders([commander])` 把上面那條指令掛上去。

`import.meta.main` 只有直接跑這份檔案時才為真。此時才 `await app.run()` 執行終端裡的指令，再 `await app.exit(code)` 收尾。測試或別的指令碼 `import` 這份模組時，`import.meta.main` 為假，不會誤跑指令、也不會誤關服務。

末尾的 `declare module` 給全域性 `mount` 往上下文裡掛的欄位補型別。現在還沒往上下文掛欄位，先照抄即可；漏寫時執行時可能有值、型別裡卻沒有。

業務程式碼裡直接用上面引入的 `logger`。`ctx.logger` 和它是同一份例項，留給只拿得到 `ctx` 的中介軟體用。

還沒有 logger 時，先按 [日誌](/zh-TW/core/logger) 建好 `src/services/logger.service.ts` 再回來。路徑別名 `@/` 指向 `src/`；沒有別名時，改成相對路徑，例如 `./services/logger.service.js`。

在**專案根目錄**執行：

```bash
pnpm aomex hello
```

也可以不走指令碼，直接調同一份入口，效果一樣：

```bash
node --config-file --env-file-if-exists=.env ./node_modules/@aomex/console/bin.mjs hello
```

成功時，終端大概會打出一行 info 日誌，內容類似 `hello from console`（具體格式取決於你的 Logger 出口），然後程序回到提示符。用下面這行可以確認退出碼是 `0`：

```bash
echo $?
```

什麼都不跟指令名、只敲 `pnpm aomex` 或 `pnpm aomex -h`，會列印當前已註冊的指令列表。給某條指令加 `--help`，會列印這條指令的選項說明。

配錯時常見現象：

- 指令名寫錯：終端打出「命令「xxx」不存在」，退出碼是 `1`。
- 忘了把指令掛進 `mount`：檔案裡寫了 `create`，CLI 裡仍然找不到這條指令。
- `src/cli.ts` 路徑不對或檔名不對：啟動時就會報找不到 CLI 入口。

指令失敗時，退出碼應是非零。靜默結束卻仍讓退出碼保持 `0`，CI 會當成成功。應拋錯，或讓 `run` 得到非零退出碼。

## Web 入口不要在 import 時起服

Console 落盤 OpenAPI、測試、別的指令碼經常會 `import { app } from '@/web'`。如果 `src/web.ts` 在檔案頂層就呼叫 `app.listen(...)`，你一跑 `pnpm aomex openapi`，HTTP 也會被副作用拉起來，埠可能被佔住。

把 **`app.listen()` 包進 `if (import.meta.main) { … }`**。只有你直接跑 `src/web.ts`（例如本地起 HTTP）時才聽埠；被 Console import 時不會起服。

開啟 `src/web.ts`，把聽埠的那幾行改成下面這樣。前面的 `new WebApp({ … })` 保持你專案裡原樣：

```typescript
// src/web.ts
import { routers, WebApp } from '@aomex/web';
import { logger } from '@/services/logger.service';

export const app = new WebApp({
  logger,
  language: { mode: 'fixed', language: 'zh-CN' },
  proxyIP: { mode: 'detect' },
  mount: [routers('./src/routers')],
});

app.listen(3000, () => { // [!code --]
  console.log('HTTP 服務已啟動'); // [!code --]
}); // [!code --]
if (import.meta.main) { // [!code ++]
  app.listen(3000, () => { // [!code ++]
    console.log('HTTP 服務已啟動'); // [!code ++]
  }); // [!code ++]
} // [!code ++]
```

改完後：`pnpm start`（或你平時起 HTTP 的方式）仍能開啟站點；再在另一個終端跑 `pnpm aomex -h`，不應該再看到 HTTP 啟動日誌。OpenAPI 落盤的完整寫法見 [生成OpenAPI](/zh-TW/openapi/)。

## logger

`logger` 是 [`Logger`](/zh-TW/core/logger) 例項（`new Logger({ transports })`）。把它傳進 ConsoleApp 後，框架打錯誤日誌、以及 `ctx.logger`，都走這一份。

```typescript
import { logger } from '@/services/logger.service';

new ConsoleApp({
  logger, // [!code highlight]
  language: 'zh-CN',
  mount: [commanders('./src/commanders')],
});
```

漏傳 `logger` 時，TypeScript 會報錯，應用建不起來。第一次寫日誌時才會真正連上出口；`app.exit()` 時會隨服務一起收尾。

## language

CLI 沒有瀏覽器那種 `Accept-Language` 請求頭，所以 `language` 只能是一個字串語言碼，例如 `zh-CN`、`en-US`。效果等於整站固定一種語言：`options()` 校驗失敗的提示、以及「命令不存在」這類框架文案，都走這一種。

```typescript
import { logger } from '@/services/logger.service';

new ConsoleApp({
  logger,
  language: 'zh-CN', // [!code highlight]
  mount: [commanders('./src/commanders')],
});
```

語言碼用連字元，寫成 `zh-CN`。`zh_CN` 過不了型別。這裡填字串語言碼；Web 那種 `{ mode, header }` 物件留給 HTTP。Web 若要按請求頭協商，見 [Web 應用入口 · language](/zh-TW/web/#language)。業務自己的詞條見 [高階：業務國際化](/zh-TW/advanced/i18n)。

## mount

`mount` 是掛到整個 Console 應用上的中介軟體列表。不寫 `mount` 時，應用能建起來，但終端裡沒有任何業務指令。

最常見的是：

- `commanders('./src/commanders')`：掃描目錄裡的指令，見 [指令路由](/zh-TW/console/commander)。
- `crons({ … })`：起定時排程，見 [定時任務 Cron](/zh-TW/console/cron)。
- `openapi({ … })`：把 OpenAPI 寫成檔案，見 [生成OpenAPI](/zh-TW/openapi/)。

全域性 `mount` 若往上下文掛了欄位，記得保留檔案末尾的 `declare module`。

## 執行指令：app.run()

`app.run()` 負責解析並執行一條指令，返回退出碼：`0` 表示成功，`1` 表示失敗。

不傳引數時，從當前程序的命令列讀取，和你在終端敲 `pnpm aomex cache:warm` 是同一回事。測試或編排腳本里，也可以直接把指令名和引數傳進去，不必改命令列：

```typescript
await app.run();
await app.run('cache:warm');
await app.run('export', '--out', 'a.csv');
```

`run()` 只負責跑完這一條指令並返回退出碼。它不會銷燬資料庫連線、Logger 等服務，也不會替你結束程序。測試裡可以只 `await app.run('hello')`，斷言返回值是 `0` 還是 `1`。

指令執行過程中如果拋錯，`run()` 會返回 `1`。預設會把錯誤打到你傳入的 `logger`。若你自己先寫了 `app.on('error', …)`，框架就不再自動補這條預設日誌，需要你在回撥裡自己記錄。

## 跑完後收尾：app.exit()

一次性指令跑完後，Logger、資料庫、快取連線常常還佔著控制代碼，事件迴圈空不下來，程序就會一直掛著。這時呼叫 **`await app.exit(code)`**：

1. 銷燬已經登記的服務（`combineServices` / `registerLifecycle` 那一套）。
2. 把 `process.exitCode` 寫成你傳入的 `0` 或 `1`。
3. 觸發應用上的 **`exit` 事件**。

框架不會呼叫 `process.exit`。控制代碼都放乾淨後，程序應能自己退出，並帶上剛才寫的退出碼。如果還有連線或定時器沒關，程序會掛住，方便你回頭查生命週期。銷燬過程若拋錯，會用 `console.error` 打出來，把退出碼寫成 `1`，再觸發 `exit` 事件。這時不再走 Logger，避免銷燬之後又重新連上、把控制代碼佔住。

```typescript
if (import.meta.main) {
  const code = await app.run();
  await app.exit(code);
}
```

不傳 `code` 時：成功不會改寫你已經設好的 `process.exitCode`，但仍會觸發 `exit`（事件引數為 `0`）；失敗則把碼寫成 `1`。你按 Ctrl+C、或程序收到結束訊號時，走的是這條不傳碼的路徑，避免蓋掉你事先設好的失敗碼。

`exit()` 可以重複呼叫：只會真正收尾一次。

測試裡通常只調 `run()`、不斷言之後的程序退出，由測試框架收程序即可。

[Cron](/zh-TW/console/cron) 的排程指令（例如 `cron:start`）會讓 `run()` 一直等到排程停下來才返回。這時仍然是：`run` 返回之後再 `exit`。排程還在跑的時候提前 `exit`，服務會被拆掉，定時任務也會停。

::: warning
儘量不要監聽 `exit` 再呼叫 `process.exit` 強行結束。那樣會把「連線或定時器沒關乾淨」的問題蓋掉，程序掛起時也不好排查。應先檢查服務的銷燬邏輯。只有你明確要按退出碼強制結束程序時，才考慮下面這種寫法：

```typescript
app.on('exit', (code) => {
  // code：乾淨結束為傳入值（或不傳碼時的 0）；銷燬失敗為 1
  process.exit(code);
});
```

:::

指令拆檔案見 [指令路由](/zh-TW/console/commander)。命令列開關見 [輸入引數](/zh-TW/console/options)。按時間表跑同一條指令見 [定時任務 Cron](/zh-TW/console/cron)。
