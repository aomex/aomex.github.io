---
outline: deep
---

# 環境變數

用 `createEnvReader` 綁一份 Env 表（常見是 `process.env`），讀的時候鍵名可補全，缺必填項會直接拋錯——比到處寫 `process.env.XXX!` 好查。從 `@aomex/common` 引入，不用另裝包。

腳手架把環境讀取放在 `src/configs/shared.ts`（以及各環境檔案）。下面用同一套 API 演示三種讀法：

```typescript
// src/configs/shared.ts
import { createEnvReader } from '@aomex/common';

export const env = createEnvReader(process.env);

export const databaseUrl = env('DATABASE_URL'); // [!code highlight]
export const port = env('PORT', '3000');
export const apiToken = env.optional('API_TOKEN');
```

三種讀法：

| 寫法                      | 缺失時           |
| ------------------------- | ---------------- |
| `env(name)`               | 拋錯（必填）     |
| `env(name, defaultValue)` | 返回預設值       |
| `env.optional(name)`      | 返回 `undefined` |

取值**原樣返回**，不做字串拆解或 `Number()`；空字串 `''` 不算缺失。只讀傳入的 `source` 自有屬性，不會回落到別處的 `process.env`。

## 給鍵補型別

`process.env` 在型別上是 `string | undefined`。想把 `PORT` 收成 `number`、把可選開關收成 `boolean`，給 `createEnvReader` 傳一個 Env 表：

```typescript
type Env = {
  DATABASE_URL: string;
  PORT: number;
  FLAG?: boolean;
  API_TOKEN?: string;
};

const env = createEnvReader<Env>(process.env);

env('DATABASE_URL'); // string，缺失抛错
env('PORT', 3000); // number
env.optional('FLAG'); // boolean | undefined
env.optional('API_TOKEN'); // string | undefined
```

這時鍵名只能是表裡宣告過的；預設值型別也要跟表一致——`env('PORT', '3000')` 會型別報錯。執行時仍按 `source` 裡的實際值返回；表只約束**怎麼讀**，不會幫你把環境變數字串轉成 number。

測程式碼或本地假資料時，也可以直接綁普通物件：

```typescript
const env = createEnvReader({ PORT: 3000, NAME: 'aomex' });
env('PORT'); // number
```

## 下一步

- [日誌](/zh-TW/core/logger)（DSN、Webhook 等金鑰常從 env 讀）
- [快速安裝](/zh-TW/starting/installation)（腳手架生成的專案怎麼起）
