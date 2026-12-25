---
outline: deep
---

# 通用鏈式

`rule.int()`、`rule.string()` 決定「這個值是什麼型別」。通用鏈決定另一類問題：能不能缺、能不能是 `null`、沒傳時給不給預設值、要不要更嚴、要不要再加一條自定義檢查、要不要改寫成另一種形狀、OpenAPI 裡怎麼寫說明。

專屬方法（例如字串的 `trim()`、整數的 `min()`）管的是該型別自己的約束，見 [驗證器列表](./builtins) 各專頁。本頁講幾乎所有工廠都能掛的通用鏈。第一次寫 `rule.string()`，見 [驗證器](./)。

```typescript
import { rule, schema } from '@aomex/common';

export const listQuery = schema({
  page: rule.int().min(1).default(1), // [!code highlight]
  q: rule.string().trim().optional(),
});
```

這是列表介面最常見的組合：沒傳 `page` 時落到 `1`；`q` 可以不傳。

鏈上常見結果可以先記住：

- `optional()` 之後，推斷型別常見 `T | undefined`
- `default(...)` 之後，欄位在型別上多半「一定有值」
- `nullable()` 允許 JSON 裡的 `null`，和「沒傳」不是一回事
- `refine()` 只追加檢查，推斷型別不變
- `transform()` 的返回型別會替換欄位型別
- `docs()` 隻影響 OpenAPI，不改執行時校驗

不是每個工廠都露出全部鏈。例如 `rule.file()` 沒有 `default()` / `nullable()` / `refine()`；`rule.oneOf()` / `rule.anyOf()` / `rule.allOf()` 沒有 `default()`；`rule.stream()` 沒有 `default()`。以編輯器補全為準。

鏈的常見順序：先寫型別和專屬約束，再寫 `default` / `optional` / `nullable`，然後 `refine` / `transform`，最後 `docs`。`optional` / `nullable` 寫在 `refine` 前面還是後面，決定空值會不會進入這次斷言。

## optional()

欄位可以不傳。預設情況下，`undefined`、空串 `''`，以及未開 `nullable()` 時的 `null`，都會被當成「沒給有效值」。開了 `optional()` 就通過，結果是 `undefined`。

列表篩選、PATCH 只改一部分欄位、Console 可選引數，常用這一條。

```typescript
import { rule } from '@aomex/common';

// GET /users?q=ada —— q 可以完全不出現
rule.string().trim().optional();
```

已經寫了 `default(...)` 時，一般不必再寫 `optional()`：有預設值時，欄位本來就可以不傳。字串若希望「空串也算有值」，用 [allowEmptyString()](./rules/string)。

[oneOf](./rules/one-of) / [anyOf](./rules/any-of) / [allOf](./rules/all-of) 開了 `optional()` 時，`''` 和（組合器自身未 `nullable` 的）`null` 會先交給子規則：子規則接受就保留原值；全部子規則都把該值當成沒填，才收成 `undefined`。例如 `rule.oneOf([rule.literal(''), rule.int()]).optional()` 傳入 `''` 仍得到 `''`。子規則已經把該值看成有值、但組合本身失敗時（`oneOf` 命中多條），失敗原樣返回，不會收成預設。

該必填的註冊郵箱寫成 `optional()`，客戶端漏傳也能過，業務裡還要再判斷一次。

## required()

`optional()` 的反向：再變回必填。草稿 schema 先 `partial()`，正式提交時再收緊時用它。

```typescript
import { rule } from '@aomex/common';

const title = rule.string().optional();
title.required();
```

欄位上已有 `default(...)` 時，再調 `required()` 通常不會去掉預設值：預設仍走預設。

PATCH 草稿直接當正式提交規則用，漏傳欄位也能進庫。正式提交前對需要的欄位調 `required()`。

## nullable()

允許 JSON 裡的 `null`，並和「沒傳」分開。開了 `nullable()` 之後，`null` 是合法值；沒開時，`null` 常常被當成「空」。

PATCH 裡「傳 `null` 表示清空，不傳表示不改」時用它。

```typescript
import { rule } from '@aomex/common';

rule.string().nullable().optional();
```

這時三種輸入的結果是：

- 傳 `'Ada'` → `'Ada'`
- 傳 `null` → `null`（業務裡按「清空」處理）
- 不傳 → `undefined`（業務裡跳過該欄位）

只開 `nullable()`、不開 `optional()` 時，欄位仍是必填，只是允許值為 `null`：

```typescript
import { rule } from '@aomex/common';

rule.int().nullable();
```

只用 `optional()`、不開 `nullable()`，客戶端傳 `null` 往往過不了或被收成「沒傳」，清空欄位會失敗。

## default(值 | () => 值)

沒傳或值為空時改用預設值，欄位變為非必填。預設值補上之後，仍會按當前規則檢查，也會再走後面的 `refine()`。

分頁、排序、新建資源的初始狀態常用它。預設值也可以是函式，校驗當下再呼叫，適合「當前時間」。

```typescript
import { rule } from '@aomex/common';

rule.int().min(1).default(1); // [!code highlight]
rule.enum(['asc', 'desc']).default('desc');
rule.date().default(() => {
  return new Date();
});
```

分頁寫成 `rule.int().min(1).default(1)` 後，客戶端可以省略 `page`，`ctx.query.page` 仍是 `number`。日誌裡「客戶端沒傳」會顯示成預設值，排障時要記得。

預設值寫成和欄位對不上的型別（例如 `rule.int().default('1')` 在嚴格模式下），預設請求會失敗。預設值儘量寫成該欄位通過校驗後的型別。

## strict(is?: boolean)

開啟更硬的型別契約。常見效果是少做寬鬆轉換：例如字串 `'18'` 不再悄悄變成數字。不傳引數時預設開啟；傳 `strict(false)` 可關掉。

JSON body 的契約很硬、希望客戶端必須傳數字而不是數字字串時用它。query / 表單幾乎全是字串，常見做法是不開 `strict()`。

`strict()` 出現在這些工廠上：`rule.int()` / `rule.number()`、`rule.bigint()`、`rule.decimal()`、`rule.enum()`、`rule.object()`。`rule.string()` 等沒有這條鏈。

```typescript
import { rule } from '@aomex/common';

rule.int().strict();
```

這時傳入 `'18'` 會失敗，傳入 `18` 才通過。

物件上開 `strict()`，主要是不再把 JSON 字串解析成物件（除非你另外打開了物件自己的解析選項，見 [object](./rules/object)）：

```typescript
import { rule } from '@aomex/common';

rule.object({ id: rule.int() }).strict();
```

列舉上開 `strict()`：列舉裡若有數字或布林，字串形式不再先轉換再對比。詳見 [enum](./rules/enum)。

在 query 上給 `rule.int()` 鏈 `strict()`，常見結果是整頁 422。

## refine(check, message?)

當前規則（含預設值）通過後，再跑一條自定義斷言。回撥返回 `true` 表示通過，返回 `false` 表示失敗；推斷型別不變。第二參可以是固定字串，或按當前值生成文案的函式。不傳時用框架預設文案（語言跟應用 `language` 走）。

內建連結串列達不了的檢查，例如「必須以 `id_` 開頭」、轉換前後的業務不變數，放在這裡。許可權、配額仍放在 action / 服務層。

```typescript
import { rule } from '@aomex/common';

rule.string().refine((value) => {
  return value.length > 1;
}, '太短');
```

回撥可以返回 `Promise`。前面的型別規則失敗時，`refine` 不會執行。`default` 補上的值也要過 `refine`。

寫在 `optional()` / `nullable()` **之後**時，空值（`undefined` / `null`）會進入斷言；寫在它們**之前**時，後加的空值層會截住空值，這次 `refine` 看不到空值。組合器子規則接受或轉換後的值也會進入斷言。

```typescript
import { rule } from '@aomex/common';

// optional 在前：沒傳時 refine 看到 undefined // [!code focus:12]
rule.string().optional().refine((value) => {
  return value === undefined || value.startsWith('id_');
});

// refine 在前：沒傳時 optional 截住，refine 不會跑
rule
  .string()
  .refine((value) => {
    return value.length > 0;
  })
  .optional();
```

失敗文案按當前值生成：

```typescript
import { rule } from '@aomex/common';

rule.int().refine(
  (value) => {
    return value % 2 === 0;
  },
  (value) => {
    return `${value} 必須是偶數`; // [!code highlight]
  },
);
```

在 `refine` 裡做查庫、鑑權，失敗路徑和 HTTP 狀態碼會和普通校驗失敗纏在一起。形狀檢查留在驗證器，業務判斷留在 action。

## transform(fn)

校驗（含預設值、寫在它前面的 `refine`）成功後，再把值變成你要的形狀。推斷型別跟著返回值走。之後仍可繼續 `refine()` / `transform()`；連續多次轉換按呼叫順序執行，後一次看到前一次的結果。回撥可以返回 `Promise`。

query 收逗號分隔字串、大小寫歸一、入口處轉成業務需要的形狀時用它。

```typescript
import { rule } from '@aomex/common';

rule.string().transform((s) => {
  return s.split(',').map((x) => {
    return x.trim();
  });
});
```

通過後的型別是 `string[]`，不再是 `string`。

可選欄位轉換時，注意 `undefined`：

```typescript
import { rule } from '@aomex/common';

rule.string().optional().transform((s) => {
  return s ?? '';
});
```

連續兩次轉換：

```typescript
import { rule } from '@aomex/common';

rule
  .string()
  .transform((s) => {
    return s.length;
  })
  .transform((n) => { // [!code highlight]
    return `n=${n}`;
  });
```

`transform()` 之後，型別上只剩 `refine` / `transform` / `optional` / `nullable` / `required` / `docs`。原來的 `length()`、`default()` 不再出現。要對轉換前的值做斷言，把 `refine` 寫在 `transform` 前面；要對轉換結果斷言，寫在後面。

```typescript
import { rule } from '@aomex/common';

rule // [!code focus:11]
  .string()
  .refine((value) => {
    return value.includes('@');
  })
  .transform((value) => {
    return value.toLowerCase();
  })
  .refine((value) => {
    return value.endsWith('.com');
  });
```

在 `transform` 裡做許可權、配額判斷，失敗時很難區分是「形狀不對」還是「業務拒絕」。帶 `transform` 的欄位仍可 `schema.partial()`，見 [schema](./schema)。

## docs(schema, mode?)

把說明寫進 OpenAPI 的 `description` / `example` 等欄位。執行時校驗不變。

對接前端、生成文件時需要可讀的欄位說明時用它。

```typescript
import { rule } from '@aomex/common';

rule.string().docs({ description: '使用者暱稱', example: 'Ada' });
```

第二次呼叫預設和已有說明合併。要整份覆蓋時傳 `'replace'`：

```typescript
import { rule } from '@aomex/common';

rule.string().docs({ title: 'Name' }, 'replace');
```

| 引數 | 什麼時候用 |
| --- | --- |
| `mode: 'merge'`（預設） | 在已有 docs 上追加或覆蓋同名鍵 |
| `mode: 'replace'` | 整份換成這一次傳入的物件 |

`docs()` 能寫的鍵是：`title`、`description`、`deprecated`、`example`、`externalDocs`。

只改 `docs()`、不改校驗規則，文件好看但執行時仍按原來的規則攔請求。文件和規則要一起改。

## Validator.has(source, Type)

靜態方法：探測一個驗證器或欄位表裡，是否巢狀包含某一種驗證器類。返回 `boolean`。寫外掛、程式碼生成時偶爾用。業務 action 裡幾乎不需要。

```typescript
import { Validator, rule, StringValidator } from '@aomex/common';

Validator.has(rule.string(), StringValidator);
Validator.has({ name: rule.string(), age: rule.int() }, StringValidator);
```

第一行檢查單個驗證器；第二行會走進欄位表裡的每一個欄位，以及它們巢狀的子規則。

## 掛到路由上試一次

把分頁預設值和可選搜尋詞掛到 query。確認專案已有 `src/web.ts` 和 `routers('./src/routers')`。新建 `src/routers/search.router.ts`：

```typescript
// src/routers/search.router.ts
import { rule } from '@aomex/common';
import { query, Router } from '@aomex/web';

export const router = new Router();

router.get('/search', { // [!code focus:11]
  mount: [
    query({
      page: rule.int().min(1).default(1),
      q: rule.string().trim().optional(),
    }),
  ],
  action: async (ctx) => {
    ctx.send({ page: ctx.query.page, q: ctx.query.q });
  },
});
```

啟動服務後請求：

```bash
curl -s 'http://localhost:3000/search'
curl -s 'http://localhost:3000/search?page=2&q=ada'
```

第一條應看到 `page` 為 `1`，`q` 為預設。第二條應看到 `page` 為 `2`，`q` 為 `'ada'`。`page=0` 會 422。`partial` / `pick` / `extend` 見 [schema](./schema)；把鏈式規則掛到 body / query 見 [請求實體](/zh-TW/web/body) 和 [查詢引數](/zh-TW/web/query)。
