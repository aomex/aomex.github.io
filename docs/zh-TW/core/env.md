---
outline: deep
---

# 環境變數

**環境變數**是作業系統交給 Node 程序的一組「名字 → 字串」。資料庫地址、埠、第三方金鑰不要寫進原始碼，啟動前放進環境裡，程式再讀出來。Node 裡這份表就是 `process.env`。本機開發常把鍵值寫在專案根目錄的 `.env` 檔案中，啟動指令碼再載入進去（腳手架的 `aomex` 指令碼會帶 `--env-file-if-exists=.env`）。

`createEnvReader` 綁一份 Env 表（常見是 `process.env`）：讀的時候鍵名可補全，缺必填項會直接拋錯，比到處寫 `process.env.XXX!` 好查。從 `@aomex/common` 引入，不用另裝包。專案已經用 [快速安裝](/zh-TW/starting/installation) 拉起來的話，腳手架通常已經寫好 `src/configs/`。DSN、Webhook 等金鑰通常也從這裡讀，見 [日誌](/zh-TW/core/logger)。

## 先寫一份能跑的讀取

腳手架把環境讀取放在 `src/configs/shared.ts`（以及各環境檔案）。沒有的話，**新建**這個檔案。三種讀法先都用上：

```typescript
// src/configs/shared.ts
import { createEnvReader } from '@aomex/common';

export const env = createEnvReader(process.env);

export const databaseUrl = env('DATABASE_URL'); // [!code highlight]
export const port = env('PORT', '3000');
export const apiToken = env.optional('API_TOKEN');
```

| 寫法 | 缺失時 | 什麼時候用 |
| --- | --- | --- |
| `env(name)` | 拋錯（必填） | 沒有它程序就不該起來，例如資料庫 URL |
| `env(name, defaultValue)` | 返回預設值 | 本地可以省略，例如埠 |
| `env.optional(name)` | 返回 `undefined` | 功能開關、可有可無的 Token |

取值原樣返回，不做字串拆解或 `Number()`。`process.env` 裡的值都是字串，所以這時 `port` 的型別仍是 `string`。要變成數字，自己轉：

```typescript
export const httpPort = Number(env('PORT', '3000'));
```

空字串 `''` **不算缺失**：`env('PORT', '3000')` 在 `PORT=` 時得到 `''`，不會落到 `'3000'`。只讀傳入的 `source` 自有屬性，不會回落到別處的 `process.env`。

## 配上 .env 再啟動

在專案根目錄**新建** `.env`（不要提交到 git）：

```bash
DATABASE_URL=mysql://root:pass@127.0.0.1:3306/app
PORT=3000
```

確認 `package.json` 裡啟動命令會載入 `.env`（腳手架已帶）。然後：

```bash
pnpm start
```

缺 `DATABASE_URL` 且程式碼走了 `env('DATABASE_URL')` 時，程序會在讀配置階段拋錯，文案類似「缺少環境變數：DATABASE_URL」。這比帶著空地址去連庫更早失敗。

若你希望本地可以不寫 `PORT`，用帶預設值的讀法；生產部署則在編排系統裡顯式注入，不要依賴「碰巧本機有」。

## 給鍵補型別

`process.env` 在型別上是 `string | undefined`。想把鍵名限制在一張表裡，給 `createEnvReader` 傳一個 Env 表：

```typescript
// src/configs/shared.ts
import { createEnvReader } from '@aomex/common';

type Env = {
  DATABASE_URL: string;
  PORT: number;
  FLAG?: boolean;
  API_TOKEN?: string;
};

const env = createEnvReader<Env>(process.env);

env('DATABASE_URL'); // string，缺失拋錯
env('PORT', 3000); // number
env.optional('FLAG'); // boolean | undefined
env.optional('API_TOKEN'); // string | undefined
```

這時鍵名只能是表裡宣告過的；預設值型別也要跟表一致——`env('PORT', '3000')` 會型別報錯。執行時仍按 `source` 裡的實際值返回：表只約束怎麼讀，不會幫你把環境變數字串轉成 number。真要從 `process.env` 讀出數字，仍要 `Number(...)`，或在測試裡直接綁下面這種普通物件。

腳手架的寫法是：表裡 `PORT` 仍標成 `string`，讀出來再 `Number(...)`：

```typescript
import process from 'node:process';
import { createEnvReader } from '@aomex/common';

const env = createEnvReader<{
  NODE_ENV?: 'development' | 'production' | 'integration';
  PORT?: string;
}>(process.env);

export const environment = env('NODE_ENV', 'development');
export const http_port = Number(env('PORT', '3000'));
```

金鑰放到各環境檔案裡讀。例如開發環境必須有資料庫地址：

```typescript
// src/configs/development.ts
import { createEnvReader } from '@aomex/common';

const secrets = createEnvReader<{
  DATABASE_URL: string;
}>(process.env);

export const development = {
  database: secrets('DATABASE_URL'), // [!code highlight]
};
```

[快取](/zh-TW/core/cache) 裡 Redis 的 host、密碼，[Kafka](/zh-TW/core/kafka) 裡的賬號，也按同樣方式從 env 讀。

## 測試裡綁普通物件

測程式碼或本地假資料時，不必改真正的 `process.env`，直接綁普通物件。這時值可以是 number / boolean，和你傳入的物件一致：

```typescript
import { createEnvReader } from '@aomex/common';

const env = createEnvReader({ PORT: 3000, NAME: 'aomex' });
env('PORT'); // number
env('NAME'); // 'aomex'
env.optional('MISSING'); // undefined
```

`env('MISSING')` 會拋錯。測必填缺失時，斷言它會拋即可。
