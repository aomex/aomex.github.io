---
outline: deep
---

# 驗證器

客戶端、指令碼、配置檔案丟進來的資料，形狀不一定對：頁碼可能是字串 `'2'`，年齡可能寫成 `'十八'`，JSON 裡還可能夾著你沒宣告的鍵。**驗證器**就是先按你寫好的規則檢查一遍，過關後再把值收成 TypeScript 能認的型別，後面的業務才能放心用。

日常你會碰到四步，和 [Zod 的入門](https://zod.dev/basics) 很像：先定義規則，再拿資料去驗，失敗時看錯誤，成功時拿到收窄後的型別。Web 的 `body()` / `query()`、Console 的 `options()`、OpenAPI 文件，通常共用同一套 `rule`。

若還沒有專案，先按 [快速安裝](/zh-TW/starting/installation) 建一份。校驗規則來自 `@aomex/common`。腳手架專案一般已經裝好；若你是自己裝依賴，在**專案根目錄**執行：

```bash
pnpm add @aomex/common
```

## 資料進來時常常是什麼樣

假設你寫了一個「建立使用者」介面。如果不檢查，業務裡拿到的可能是：

```json
{ "name": "  Ada  ", "age": "18", "hack": true }
```

`age` 看起來像數字，其實是字串；`name` 前後有空格；`hack` 是你沒宣告的鍵。後面算年齡、寫庫、回給前端時，都會出意外。

驗證器按欄位規則檢查：能收的型別收好（例如 `'18'` 收成數字 `18`），丟掉沒宣告的鍵，失敗就給出原因。形狀檢查做完之後，庫存夠不夠、有沒有許可權、郵箱是否已註冊，仍放在 action 或服務層。

## 定義規則

`rule` 從 `@aomex/common` 引入。`rule.string()` 表示這個欄位要是字串；後面還可以繼續掛方法，例如 `.trim()` 去掉兩端空格、`.length({ min: 1, max: 32 })` 限制長度。多個欄位就寫成一張欄位表。

下面這段可以先貼到任意腳本里，用來感受規則長什麼樣。下一節會把它放進可跑的檔案。

```typescript
import { rule } from '@aomex/common';

const userRules = {
  name: rule.string().trim().length({ min: 1, max: 32 }),
  age: rule.int().min(0).optional(),
};
```

- `rule.int()` 表示整數。預設（非嚴格）模式下，字串 `'18'` 會收成數字 `18`。
- `.optional()` 表示 `age` 可以不傳；不傳時結果裡是 `undefined`。可選、預設值這些寫法見 [通用鏈式](./chain)。
- 沒寫進規則的 `hack` 預設丟掉。真要保留任意額外部索引鍵，用 [rule.record()](./rules/record) 說清楚。

每個欄位該選哪一種工廠，見 [驗證器列表](./builtins)。一堆欄位要反覆用時，用 [schema](./schema) 收成一份，放在 `src/schemas/xxx.schema.ts`。

## 校驗資料

`validate` 拿一份還不可信的資料，對照規則檢查，通過後返回收窄後的值。這一步不用起 HTTP。

新建目錄 `src/scripts/`（若還沒有），再新建 `src/scripts/check-user.ts`，把下面整段貼進去：

```typescript
// src/scripts/check-user.ts
import { rule, validate } from '@aomex/common';

const input = { name: '  Ada  ', age: '18', hack: true };

const user = await validate(input, { // [!code highlight]
  name: rule.string().trim().length({ min: 1, max: 32 }),
  age: rule.int().min(0).optional(),
});

console.log(user);
```

在**專案根目錄**執行（腳手架專案用 TypeScript 原始碼時，常用這條）：

```bash
node --import tsx/esm src/scripts/check-user.ts
```

終端裡應看到類似：

```text
{ name: 'Ada', age: 18 }
```

`name` 兩端空格沒了，`age` 變成了數字，`hack` 不在結果裡。漏寫 `await` 時，你拿到的是 Promise，不是校驗後的物件。指令碼、單測、讀配置檔案時，用這種「不過關就停」即可。更多寫法見 [手動校驗](./validate)。

## 失敗時看到什麼

再故意把輸入改壞，確認失敗時長什麼樣。把 `check-user.ts` 改成：

```typescript
// src/scripts/check-user.ts
import { rule, validate } from '@aomex/common';

const input = { name: '  Ada  ', age: '18', hack: true }; // [!code --]
const input = { name: '', age: '十八' }; // [!code ++]

const user = await validate(input, { // [!code --]
  name: rule.string().trim().length({ min: 1, max: 32 }), // [!code --]
  age: rule.int().min(0).optional(), // [!code --]
}); // [!code --]
console.log(user); // [!code --]

try { // [!code ++]
  await validate(input, { // [!code ++]
    name: rule.string().trim().length({ min: 1, max: 32 }), // [!code ++]
    age: rule.int().min(0).optional(), // [!code ++]
  }); // [!code ++]
} catch (error) { // [!code ++]
  console.error(error); // [!code ++]
} // [!code ++]
```

再跑同一條命令。預設情況下 `validate` 會拋錯，終端裡能看到第一條失敗原因（例如名字太短）。需要一次拿出全部原因時，見 [手動校驗](./validate) 的 `throwOnError: false`。

欄位規則寫錯型別（例如該用 `rule.int()` 卻用了 `rule.string()`）時，合法輸入也可能失敗。

掛在 Web 路由上時，框架內部也是同一套檢查：不過關自動 **422**，action 不會執行。想改成統一 JSON 錯誤信封，見 [錯誤格式](/zh-TW/web/errors)。

## 推斷型別

校驗通過之後，返回值的型別跟著規則走。編輯器裡把滑鼠懸停在 `user` 上：`name` 是 `string`，`age` 是 `number | undefined`。沒有 `hack`。

規則收成 [schema](./schema) 之後，型別寫成 `Validator.Infer<typeof userSchema>`。路由上掛了同一份規則，`ctx.body` 會對齊這個型別，你不用在 action 裡再手寫一遍 `validate`。

## 掛到 Web 路由

HTTP 接口裡，更常見的是在路由上掛校驗中介軟體。`body()` 檢查請求體：過關後 `ctx.body` 已經是收窄後的物件。查詢引數用 `query()`，見 [查詢字串](/zh-TW/web/query)；請求體細節見 [請求實體](/zh-TW/web/body)。

確認 `src/web.ts` 裡已經用 `routers('./src/routers')` 掛上路由（見 [Web 應用入口](/zh-TW/web/)）。然後新建 `src/routers/users.router.ts`（檔名需要帶 `.router.ts`，`routers()` 才會掃到）：

```typescript
// src/routers/users.router.ts
import { rule } from '@aomex/common';
import { body, Router } from '@aomex/web';

export const router = new Router();

router.post('/users', { // [!code focus:12]
  mount: [
    body({
      name: rule.string().trim().length({ min: 1, max: 32 }),
      age: rule.int().min(0).optional(),
    }),
  ],
  action: async (ctx) => {
    const { name, age } = ctx.body;
    ctx.send(201, { name, age });
  },
});
```

在專案根目錄啟動（腳手架常用 `pnpm start`；若你按入門文件手敲，也可以）：

```bash
node --import tsx/esm --watch src/web.ts
```

另開一個終端，發一條合格請求：

```bash
curl -i -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"name":"  Ada  ","age":"18","hack":true}'
```

成功時狀態碼是 **201**，正文類似：

```json
{ "name": "Ada", "age": 18 }
```

再發一條不合格請求：

```bash
curl -i -X POST http://localhost:3000/users \
  -H 'Content-Type: application/json' \
  -d '{"name":"","age":"十八"}'
```

這時狀態碼是 **422**，action 不會跑。校驗失敗的文案語言跟應用的 `language` 走，見 [Web 應用入口](/zh-TW/web/#language)。

路由檔名不是 `*.router.ts` 時，`routers()` 掃不到，請求會 404。沒掛 `body()` 就去讀 `ctx.body`，型別和執行時都不會按你的規則收窄。Web API 裡能掛 `body()` / `query()` 時，優先掛中介軟體，型別和錯誤處理更統一。

## 按任務往下看

第一次先會 `validate` 或掛 `body()` 就夠。後面按手頭的事點開對應頁：

| 你想做的事 | 用什麼 |
| --- | --- |
| 單個欄位選哪種規則 | [驗證器列表](./builtins) |
| 可選、預設值、自定義斷言、改寫形狀 | [通用鏈式](./chain) |
| 一堆欄位要複用，或給 PATCH 派生一份 | [schema](./schema) |
| 指令碼 / 測試裡驗一把 | [手動校驗](./validate) |
| 巢狀物件、陣列、元組、二選一 | [object](./rules/object) / [array](./rules/array) / [tuple](./rules/tuple) / [oneOf](./rules/one-of) |
| 從表結構生成校驗 | [Prisma](/zh-TW/orm/prisma) / [Drizzle](/zh-TW/orm/drizzle) |
| 內建規則不夠用 | [自定義驗證器](/zh-TW/advanced/validator) |

`rule.any()` 能跑，但型別和 OpenAPI 都會變模糊。過渡期可以用，對外 API 儘快換成具體形狀。
