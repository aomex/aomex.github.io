---
outline: deep
---

# 手動校驗

`validate` 拿一份還不可信的資料，對照規則檢查，通過後返回收窄後的值。Web 路由上的 `body()` / `query()` 內部也是同一套檢查。本頁講你在指令碼、單測、自己寫的中介軟體裡親手呼叫它。

規則可以是單個欄位、一張欄位表，或 [schema](./schema)。專案需已安裝 `@aomex/common`。還沒跑過第一次校驗的話，先看 [驗證器](./)。

## 失敗就停

新建 `src/scripts/validate-user.ts`。假設你已有 `src/schemas/user.schema.ts`（沒有的話，先按 [schema](./schema) 建好，或把規則直接寫成欄位表）：

```typescript
// src/scripts/validate-user.ts
import { validate } from '@aomex/common';
import { userSchema } from '@/schemas/user.schema';

const input = { name: 'Ada', email: 'ada@example.com' };

const user = await validate(input, userSchema); // [!code highlight]
console.log(user);
```

若暫時還沒有 schema 檔案，也可以把規則直接寫在第二個引數裡：

```typescript
import { rule, validate } from '@aomex/common';

const input = { name: 'Ada', email: 'ada@example.com' };

const user = await validate(input, {
  name: rule.string().trim().length({ min: 1 }),
  email: rule.email(),
});

console.log(user);
```

在**專案根目錄**執行：

```bash
node --import tsx/esm src/scripts/validate-user.ts
```

通過時，終端打出校驗後的物件。`user` 的型別是 `Validator.Infer<typeof userSchema>`（或欄位表對應的推斷型別），不再是寬的輸入型別。

`validate` 返回 Promise，漏寫 `await` 會把 Promise 當結果用。

預設行為是失敗拋錯（`throwOnError: true`）。丟擲的錯誤可以用 `ValidateDeniedError` 接住，並讀出全部原因：

```typescript
import { validate, ValidateDeniedError } from '@aomex/common';
import { userSchema } from '@/schemas/user.schema';

try { // [!code focus:10]
  await validate({ name: '', email: 'not-email' }, userSchema);
} catch (error) {
  if (error instanceof ValidateDeniedError) {
    console.error(error.message);
    console.error(error.getValidateErrors());
  } else {
    throw error;
  }
}
```

再跑同一條命令。終端裡會看到失敗文案；`getValidateErrors()` 給出字串陣列。

路由裡 `mount: [body(userSchema)]` 也是「不過關就中斷」，只是錯誤會被收成 HTTP **422**。

`validate` 只管形狀。庫存、許可權、重複註冊仍放在 service / action。

## 一次拿回全部錯誤

管理後臺表單常常要把所有紅字一起展示。這時傳入 `{ throwOnError: false }`。返回值是 `{ data, errors }`：

- 成功：`errors === null`，`data` 是校驗後的值
- 失敗：`data === null`，`errors` 是 `string[]`

判斷失敗請看 `errors === null`。不要用 `data === null`：欄位開了 `nullable()` 時，合法結果本來就可以是 `null`。

把指令碼改成：

```typescript
// src/scripts/validate-user.ts
import { validate } from '@aomex/common';
import { userSchema } from '@/schemas/user.schema';

const input = { name: 'Ada', email: 'ada@example.com' }; // [!code --]
const input = { name: '', email: 'not-email' }; // [!code ++]

const user = await validate(input, userSchema); // [!code --]
console.log(user); // [!code --]
const result = await validate(input, userSchema, { throwOnError: false }); // [!code ++]

if (result.errors === null) { // [!code ++]
  console.log('通過', result.data); // [!code ++]
} else { // [!code ++]
  console.log('未通過', result.errors); // [!code ++]
} // [!code ++]
```

再執行：

```bash
node --import tsx/esm src/scripts/validate-user.ts
```

名字為空、郵箱格式不對時，你會在 `errors` 裡看到不止一條原因（具體條數取決於規則）。把輸入改回合法值，應走到「通過」分支。

## 拋錯時自己拼文案

預設拋錯時，錯誤訊息是第一條原因。若要在拋錯前把全部原因收成一句，傳入 `errorFormatter`。它只在 `throwOnError` 為 `true`（預設）時生效。

```typescript
import { validate } from '@aomex/common';
import { userSchema } from '@/schemas/user.schema';

try {
  await validate({ name: '', email: 'not-email' }, userSchema, {
    errorFormatter: (errors) => { // [!code highlight]
      return errors.join('；');
    },
  });
} catch (error) {
  console.error(error);
}
```

這時 `error.message` 會是多條原因用分號連起來的一句話。表單要陣列時，仍用上一節的 `throwOnError: false`。

在 `throwOnError: false` 時再寫 `errorFormatter`，收集錯誤的路徑不會走這個格式化函式。需要自定義陣列內容時，自己處理返回的 `errors`。

## 三種寫法怎麼選

| 寫法 | 什麼時候用 |
| --- | --- |
| `await validate(input, schema)` | 指令碼、單測、中介軟體：失敗就停 |
| `validate(input, schema, { throwOnError: false })` | 表單要一次展示全部錯誤 |
| `validate(..., { errorFormatter })` | 仍要拋錯，但希望訊息裡帶上全部原因 |

HTTP 入口用 `body` / `query` / `params`。讀配置檔案、跑定時任務前檢查、單測造資料，用 `validate`。規則都放在 `src/schemas/`，同一份 schema 既給路由也給 `validate`，規則只維護一處。

Web API 裡到處手寫 `validate` 再自己 `throw(422)`，型別和 OpenAPI 容易對不齊。能掛中介軟體就掛。拋錯之後的 JSON 信封見 [錯誤格式](/zh-TW/web/errors)。欄位上的可選、預設值見 [通用鏈式](./chain)。
